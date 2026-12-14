"""Tests fonctionnels et de sécurité : journal d'audit immuable (F45, #54, #56, #67).

Couvre :
- #54 [Story ADM-12] Consulter le journal d'audit (F45, R9)
- #56 [Abus AS-ADM02] Appeler une action administrative sans autorisation
- #67 [Abus AS-ADM13] Falsifier, effacer ou injecter des événements d'audit
"""

import secrets
from datetime import timedelta

import pytest
from django.conf import settings
from django.contrib.admin.sites import AdminSite
from django.contrib.auth import get_user_model
from django.db import Error as DatabaseError
from django.db import connection
from django.db.models import ProtectedError
from django.test import Client, RequestFactory
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Role
from apps.audit.admin import EvenementAuditAdmin
from apps.audit.models import ActionAudit, EvenementAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement, nettoyer_texte_audit

User = get_user_model()
API = "/api/v1"
URL_AUDIT = f"{API}/admin/audit-logs"


def _url_detail(evenement_id: int) -> str:
    return f"{URL_AUDIT}/{evenement_id}"


def _secret_test() -> str:
    return secrets.token_urlsafe(20)


def _creer_utilisateur(*, email: str, role: str, actif: bool = True):
    secret = _secret_test()
    compte = User.objects.create_user(
        username=email,
        email=email,
        first_name="Audit",
        last_name="Fictif",
        password=secret,
        role=role,
        is_active=actif,
    )
    return compte, secret


def _client_connecte(email: str, secret: str, *, enforce_csrf: bool = False) -> Client:
    client = Client(enforce_csrf_checks=enforce_csrf)
    client.get(f"{API}/auth/csrf")
    headers = {}
    if enforce_csrf:
        headers["HTTP_X_CSRFTOKEN"] = client.cookies["csrftoken"].value
    reponse = client.post(
        f"{API}/auth/login",
        {"email": email, "password": secret},
        content_type="application/json",
        **headers,
    )
    assert reponse.status_code == 200
    return client


# ---------------------------------------------------------------------------
# F45 (#54) — Consultation, filtres, pagination et absence de boucle récursive
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_admin_consulte_journal_audit_filtre_pagine_sans_boucle_recursive():
    admin, secret_admin = _creer_utilisateur(
        email="admin.audit@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
    )
    autre_admin, _ = _creer_utilisateur(email="admin2.audit@uca.ac.ma", role=Role.ADMINISTRATEUR)

    ev_val = enregistrer_evenement(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
        cible_type="compte_entreprise",
        cible_id=101,
        details={"entreprise_id": 12},
    )
    ev_refus = enregistrer_evenement(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.REFUS,
        acteur=autre_admin,
        cible_type="compte_entreprise",
        cible_id=102,
        details={"motif": "email_non_verifie"},
    )
    assert str(ev_val)
    assert settings.AUDIT_RETENTION_YEARS >= 5

    client = _client_connecte(admin.email, secret_admin)
    total_avant = EvenementAudit.objects.count()

    # 1. Consultation globale : renvoie les événements existants et ajoute exactement +1 trace
    reponse = client.get(URL_AUDIT)
    assert reponse.status_code == 200
    assert reponse["Cache-Control"] == "no-store"
    donnees = reponse.json()
    assert donnees["count"] == total_avant
    assert EvenementAudit.objects.count() == total_avant + 1
    assert EvenementAudit.objects.filter(
        action=ActionAudit.CONSULTATION_JOURNAL_AUDIT,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
    ).count() == 1

    # 2. Filtres action + resultat + acteur_id + plage de dates
    maintenant = timezone.now()
    date_debut = (maintenant - timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
    date_fin = (maintenant + timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")

    rep_filtre = client.get(
        f"{URL_AUDIT}?action=validation_entreprise&resultat=succes"
        f"&acteur_id={admin.id}&date_debut={date_debut}&date_fin={date_fin}"
    )
    assert rep_filtre.status_code == 200
    resultats = rep_filtre.json()["results"]
    assert [item["id"] for item in resultats] == [ev_val.id]
    assert resultats[0]["acteur_id"] == admin.id
    assert resultats[0]["acteur_role"] == Role.ADMINISTRATEUR
    assert resultats[0]["details"] == {"entreprise_id": 12}

    # 3. Consultation du détail d'un événement + 404 sur inexistant
    rep_detail = client.get(_url_detail(ev_refus.id))
    assert rep_detail.status_code == 200
    assert rep_detail["Cache-Control"] == "no-store"
    assert rep_detail.json()["id"] == ev_refus.id
    assert rep_detail.json()["details"] == {"motif": "email_non_verifie"}

    assert client.get(_url_detail(999999)).status_code == 404


@pytest.mark.django_db
@pytest.mark.parametrize(
    "query",
    [
        "action=action_inexistante",
        "resultat=inconnu",
        "acteur_id=0",
        "date_debut=2026-12-20T00:00:00Z&date_fin=2026-12-01T00:00:00Z",
        "champ_inconnu=1",
    ],
)
def test_journal_audit_rejette_filtres_invalides_en_422(query):
    admin, secret_admin = _creer_utilisateur(
        email="admin.filtre@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
    )
    client = _client_connecte(admin.email, secret_admin)

    reponse = client.get(f"{URL_AUDIT}?{query}")
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"


# ---------------------------------------------------------------------------
# AS-ADM02 (#56) — Autorisation stricte sur le journal d'audit
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize(
    "role_non_admin",
    [
        Role.ETUDIANT,
        Role.RESPONSABLE_ENTREPRISE,
        Role.TUTEUR_ENTREPRISE,
        Role.ENCADRANT_ACADEMIQUE,
    ],
)
def test_as_adm02_roles_non_admin_refuses_sur_journal_audit(role_non_admin):
    ev = enregistrer_evenement(
        action=ActionAudit.AUTH_CONNEXION,
        resultat=ResultatAudit.SUCCES,
    )
    acteur, secret = _creer_utilisateur(
        email=f"audit.refus.{role_non_admin}@uca.ac.ma",
        role=role_non_admin,
    )
    client = _client_connecte(acteur.email, secret)

    rep_liste = client.get(URL_AUDIT)
    assert rep_liste.status_code == 403
    assert rep_liste.json()["code"] == "ROLE_FORBIDDEN"

    rep_detail = client.get(_url_detail(ev.id))
    assert rep_detail.status_code == 403
    assert rep_detail.json()["code"] == "ROLE_FORBIDDEN"

    assert (
        EvenementAudit.objects.filter(
            action=ActionAudit.CONSULTATION_JOURNAL_AUDIT,
            resultat=ResultatAudit.REFUS,
            acteur=acteur,
            details={"motif": "role_non_autorise"},
        ).count()
        == 2
    )


@pytest.mark.django_db
def test_as_adm02_anonyme_et_admin_inactif_refuses_sur_journal_audit():
    ev = enregistrer_evenement(
        action=ActionAudit.AUTH_CONNEXION,
        resultat=ResultatAudit.SUCCES,
    )
    client_anonyme = Client()
    assert client_anonyme.get(URL_AUDIT).status_code == 401
    assert client_anonyme.get(_url_detail(ev.id)).status_code == 401

    admin_inactif, _ = _creer_utilisateur(
        email="admin.inactif.audit@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
        actif=False,
    )
    api_client = APIClient()
    api_client.force_authenticate(user=admin_inactif)
    assert api_client.get(URL_AUDIT).status_code == 403
    assert api_client.get(_url_detail(ev.id)).status_code == 403


# ---------------------------------------------------------------------------
# AS-ADM13 (#67) — Immuabilité API, ORM, Admin, PROTECT et déclencheur PG
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_as_adm13_api_audit_strictement_en_lecture_seule():
    admin, secret_admin = _creer_utilisateur(email="admin.ro@uca.ac.ma", role=Role.ADMINISTRATEUR)
    ev = enregistrer_evenement(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
        cible_type="compte_entreprise",
        cible_id=55,
    )
    client = _client_connecte(admin.email, secret_admin, enforce_csrf=True)
    client.get(f"{API}/auth/csrf")
    headers = {"HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value}
    total_avant = EvenementAudit.objects.count()

    # Aucune création, modification ni suppression possible via l'API
    assert (
        client.post(
            URL_AUDIT,
            {"action": ActionAudit.AUTH_CONNEXION, "resultat": ResultatAudit.SUCCES},
            content_type="application/json",
            **headers,
        ).status_code
        == 405
    )
    assert (
        client.put(
            _url_detail(ev.id),
            {"resultat": ResultatAudit.REFUS},
            content_type="application/json",
            **headers,
        ).status_code
        == 405
    )
    assert (
        client.patch(
            _url_detail(ev.id),
            {"resultat": ResultatAudit.REFUS},
            content_type="application/json",
            **headers,
        ).status_code
        == 405
    )
    assert client.delete(_url_detail(ev.id), **headers).status_code == 405

    assert EvenementAudit.objects.count() == total_avant
    ev.refresh_from_db()
    assert ev.resultat == ResultatAudit.SUCCES


@pytest.mark.django_db
def test_as_adm13_immuabilite_orm_admin_et_protection_acteur():
    admin, _ = _creer_utilisateur(email="admin.immu@uca.ac.ma", role=Role.ADMINISTRATEUR)
    ev = enregistrer_evenement(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
        cible_type="compte_entreprise",
        cible_id=88,
    )

    # ORM : save() sur existant, delete(), QuerySet.update(), QuerySet.delete() bloqués
    ev.resultat = ResultatAudit.REFUS
    with pytest.raises(PermissionError):
        ev.save()

    with pytest.raises(PermissionError):
        ev.delete()

    with pytest.raises(PermissionError):
        EvenementAudit.objects.filter(pk=ev.pk).update(resultat=ResultatAudit.REFUS)

    with pytest.raises(PermissionError):
        EvenementAudit.objects.filter(pk=ev.pk).delete()

    # Suppression de l'acteur bloquée par PROTECT (préservation de la trace)
    with pytest.raises(ProtectedError):
        admin.delete()

    # Interface Django Admin strictement en lecture seule
    admin_ui = EvenementAuditAdmin(EvenementAudit, AdminSite())
    requete = RequestFactory().get("/admin/")
    requete.user = admin
    assert admin_ui.has_add_permission(requete) is False
    assert admin_ui.has_change_permission(requete, ev) is False
    assert admin_ui.has_delete_permission(requete, ev) is False


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_as_adm13_immuabilite_declencheur_sql_postgresql():
    if connection.vendor != "postgresql":
        pytest.skip("Déclencheur SQL d'immuabilité vérifié sur PostgreSQL.")

    ev = enregistrer_evenement(
        action=ActionAudit.AUTH_CONNEXION,
        resultat=ResultatAudit.SUCCES,
    )

    with pytest.raises(DatabaseError), connection.cursor() as cursor:
        cursor.execute(
            "UPDATE audit_evenementaudit SET resultat = %s WHERE id = %s",
            [ResultatAudit.REFUS, ev.id],
        )

    with pytest.raises(DatabaseError), connection.cursor() as cursor:
        cursor.execute(
            "DELETE FROM audit_evenementaudit WHERE id = %s",
            [ev.id],
        )


# ---------------------------------------------------------------------------
# AS-ADM13 (#67) — Anti-injection CRLF/HTML et filtrage des secrets
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_as_adm13_assainit_crlf_borne_details_et_filtre_cles_sensibles():
    admin, _ = _creer_utilisateur(email="admin.clean@uca.ac.ma", role=Role.ADMINISTRATEUR)

    valeur_sensible = _secret_test()
    details_bruts = {
        "password": valeur_sensible,
        "mot_de_passe": valeur_sensible,
        "access_token": valeur_sensible,
        "session_cookie": valeur_sensible,
        "csrf_header": valeur_sensible,
        "mfa_secret": valeur_sensible,
        "cv_content": valeur_sensible,
        "lien_recuperation": f"https://pfe.example/r/{valeur_sensible}",
        "   ": "cle-vide-ignoree",
        "motif": "refus\r\n[FAKE] action=validation_entreprise\x00",
        "html": "<script>alert(1)</script>",
        "entreprise_id": 42,
        "verifie": True,
        "vide": None,
        "longue_valeur": "A" * 400,
    }
    # Ajoute des clés supplémentaires pour vérifier le plafond de 10 clés
    for idx in range(12):
        details_bruts[f"extra_{idx}"] = f"val_{idx}"

    ev = enregistrer_evenement(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.REFUS,
        acteur=admin,
        cible_type="compte\r\ninjecte",
        cible_id="77\nFAKE\tENTRY",
        details=details_bruts,
    )

    assert "\r" not in ev.cible_type
    assert "\n" not in ev.cible_type
    assert "\n" not in ev.cible_id
    assert "\t" not in ev.cible_id
    assert "\r" not in ev.details["motif"]
    assert "\n" not in ev.details["motif"]
    assert "\x00" not in ev.details["motif"]
    assert ev.details["html"] == "<script>alert(1)</script>"
    assert ev.details["entreprise_id"] == 42
    assert ev.details["verifie"] is True
    assert ev.details["vide"] is None
    assert len(ev.details["longue_valeur"]) == 200
    assert len(ev.details) <= 10

    for cle_interdite in (
        "password",
        "mot_de_passe",
        "access_token",
        "session_cookie",
        "csrf_header",
        "mfa_secret",
        "cv_content",
        "lien_recuperation",
    ):
        assert cle_interdite not in ev.details

    # Entrée non-dict -> {}
    ev_vide = enregistrer_evenement(
        action=ActionAudit.AUTH_ECHEC,
        resultat=ResultatAudit.ECHEC,
        acteur=None,
        details="invalide",  # type: ignore[arg-type]
    )
    assert ev_vide.acteur is None
    assert ev_vide.acteur_role == ""
    assert ev_vide.details == {}

    assert nettoyer_texte_audit("a\r\nb", longueur_max=10) == "a b"

    with pytest.raises(ValueError, match="Action d'audit inconnue"):
        enregistrer_evenement(action="action_forgee", resultat=ResultatAudit.SUCCES)

    with pytest.raises(ValueError, match="Résultat d'audit inconnu"):
        enregistrer_evenement(action=ActionAudit.AUTH_CONNEXION, resultat="inconnu")
