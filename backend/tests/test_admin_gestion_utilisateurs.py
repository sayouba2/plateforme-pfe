"""Tests fonctionnels et de sécurité — Lot 2 Sprint 2 : Gestion des utilisateurs F43.

Couvre :
- #50 [Story ADM-08] Désactiver un compte utilisateur
- #63 [Abus AS-ADM09] Continuer à agir après désactivation ou bloquer l'administration
- #51 [Story ADM-09] Initier la réinitialisation du mot de passe d'un utilisateur
- #58 [Abus AS-ADM04] Détourner ou rejouer la récupération d'un compte (volet admin F43)
"""

import re
import secrets
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.db import close_old_connections, connection
from django.test import Client, override_settings
from django.utils import timezone

from apps.accounts.exceptions import DernierAdministrateurProtege
from apps.accounts.models import Entreprise, Role, SessionMobile
from apps.accounts.services import desactiver_compte_utilisateur
from apps.accounts.throttles import LimiteReinitialisation
from apps.audit.models import ActionAudit, EvenementAudit, ResultatAudit

User = get_user_model()
API = "/api/v1"


def _secret_test() -> str:
    return f"PfeLot2!{secrets.token_urlsafe(12)}"


def _post_json(client: Client, url: str, data: dict, **extra):
    return client.post(url, data, content_type="application/json", **extra)


def _creer_compte(
    *,
    email: str,
    role: str,
    actif: bool = True,
    is_staff: bool = False,
    is_superuser: bool = False,
):
    mdp = _secret_test()
    compte = User.objects.create_user(
        username=email,
        email=email,
        first_name="Prenom",
        last_name="Nom",
        password=mdp,
        role=role,
        is_active=actif,
        is_staff=is_staff,
        is_superuser=is_superuser,
        email_verifie_le=timezone.now(),
    )
    return compte, mdp


def _connecter_web(email: str, mdp: str, *, enforce_csrf: bool = False) -> Client:
    client = Client(enforce_csrf_checks=enforce_csrf)
    headers = {}
    if enforce_csrf:
        client.get(f"{API}/auth/csrf")
        headers["HTTP_X_CSRFTOKEN"] = client.cookies["csrftoken"].value
    rep = _post_json(client, f"{API}/auth/login", {"email": email, "password": mdp}, **headers)
    assert rep.status_code == 200
    return client


@pytest.fixture(autouse=True)
def _nettoyer_boite_et_cache():
    cache.clear()
    mail.outbox.clear()
    yield
    cache.clear()
    mail.outbox.clear()


# ---------------------------------------------------------------------------
# ADM-08 (#50) & AS-ADM09 (#63) — Liste, désactivation et révocation immédiate
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_adm08_liste_utilisateurs_paginee_filtree_sans_secrets_et_auditee():
    admin, mdp_admin = _creer_compte(email="admin.f43@uca.ac.ma", role=Role.ADMINISTRATEUR)
    etu, _ = _creer_compte(email="salma.f43@uca.ac.ma", role=Role.ETUDIANT)
    enc, _ = _creer_compte(email="prof.f43@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE, actif=False)
    # Compte technique Django exclu de la liste métier F43
    _creer_compte(
        email="tech.f43@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
        is_staff=True,
        is_superuser=True,
    )

    client = _connecter_web(admin.email, mdp_admin)
    rep = client.get(f"{API}/admin/users?role={Role.ETUDIANT}&q=salma")
    assert rep.status_code == 200
    assert rep["Cache-Control"] == "no-store"
    donnees = rep.json()
    assert donnees["count"] == 1
    entree = donnees["results"][0]
    assert entree["id"] == etu.id
    for champ_interdit in (
        "password",
        "is_staff",
        "is_superuser",
        "mfa_secret",
        "reset_token_hash",
    ):
        assert champ_interdit not in entree

    # Filtre is_active=false retrouve l'encadrant inactif
    rep_inactif = client.get(f"{API}/admin/users?is_active=false")
    assert [u["id"] for u in rep_inactif.json()["results"]] == [enc.id]

    # Paramètre inconnu rejeté en 422
    assert client.get(f"{API}/admin/users?inconnu=1").status_code == 422

    assert EvenementAudit.objects.filter(
        action=ActionAudit.CONSULTATION_UTILISATEURS,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
    ).exists()


@pytest.mark.django_db
def test_adm08_desactivation_revoque_web_et_mobile_immediatement_et_conserve_historique():
    """AS-ADM09 : session web, access JWT non expiré et refresh mobile cessent immédiatement."""
    admin, mdp_admin = _creer_compte(email="admin.desact@uca.ac.ma", role=Role.ADMINISTRATEUR)
    etudiant, mdp_etu = _creer_compte(email="etu.desact@uca.ac.ma", role=Role.ETUDIANT)
    resp, _ = _creer_compte(email="rh.hist@atlas-fictif.ma", role=Role.RESPONSABLE_ENTREPRISE)
    entreprise = Entreprise.objects.create(
        responsable=resp,
        nom="Historique SARL (fictif)",
        validee_le=timezone.now(),
        validee_par=admin,
    )

    # Sessions actives de l'étudiant : web + mobile JWT
    client_etu_web = _connecter_web(etudiant.email, mdp_etu)
    rep_mob = _post_json(
        Client(), f"{API}/auth/mobile/login", {"email": etudiant.email, "password": mdp_etu}
    )
    assert rep_mob.status_code == 200
    access_mob = rep_mob.json()["access"]
    refresh_mob = rep_mob.json()["refresh"]

    client_admin = _connecter_web(admin.email, mdp_admin)
    rep = _post_json(
        client_admin, f"{API}/admin/users/{etudiant.id}/deactivate", {"confirmation": True}
    )
    assert rep.status_code == 200
    assert rep.json()["is_active"] is False

    # Session web révoquée immédiatement (401/403) et impossible de se reconnecter
    assert client_etu_web.get(f"{API}/me").status_code in (401, 403)
    assert (
        _post_json(Client(), f"{API}/auth/login", {"email": etudiant.email, "password": mdp_etu})
        .status_code
        == 403
    )

    # Jeton d'accès mobile NON expiré ET jeton de rafraîchissement refusés immédiatement (401)
    assert (
        Client()
        .get(f"{API}/auth/mobile/me", HTTP_AUTHORIZATION=f"Bearer {access_mob}")
        .status_code
        == 401
    )
    assert (
        _post_json(Client(), f"{API}/auth/mobile/refresh", {"refresh": refresh_mob}).status_code
        == 401
    )
    assert SessionMobile.objects.filter(utilisateur=etudiant, revoquee_le__isnull=True).count() == 0

    # Désactivation d'un responsable entreprise conserve l'historique Entreprise en base
    assert (
        _post_json(
            client_admin, f"{API}/admin/users/{resp.id}/deactivate", {"confirmation": True}
        ).status_code
        == 200
    )
    assert Entreprise.objects.filter(pk=entreprise.pk).exists()

    assert EvenementAudit.objects.filter(
        action=ActionAudit.DESACTIVATION_COMPTE,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
        cible_id=str(etudiant.id),
    ).exists()


@pytest.mark.django_db
def test_as_adm09_politique_comptes_privilegies_roles_csrf_et_mfa():
    """Refuse auto-désactivation, dernier admin actif, compte technique, autre rôle, CSRF, MFA."""
    admin1, mdp_admin1 = _creer_compte(email="admin1.pol@uca.ac.ma", role=Role.ADMINISTRATEUR)
    tech, _ = _creer_compte(
        email="tech.pol@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
        is_staff=True,
        is_superuser=True,
    )
    etu, mdp_etu = _creer_compte(email="etu.pol@uca.ac.ma", role=Role.ETUDIANT)

    client_admin = _connecter_web(admin1.email, mdp_admin1)

    # 1. Auto-désactivation refusée (409 CANNOT_DEACTIVATE_SELF)
    rep_self = _post_json(
        client_admin, f"{API}/admin/users/{admin1.id}/deactivate", {"confirmation": True}
    )
    assert rep_self.status_code == 409
    assert rep_self.json()["code"] == "CANNOT_DEACTIVATE_SELF"

    # 2. Compte technique Django refusé (409 TECHNICAL_ACCOUNT_PROTECTED)
    rep_tech = _post_json(
        client_admin, f"{API}/admin/users/{tech.id}/deactivate", {"confirmation": True}
    )
    assert rep_tech.status_code == 409
    assert rep_tech.json()["code"] == "TECHNICAL_ACCOUNT_PROTECTED"

    # 3. Un autre admin peut être désactivé tant qu'un admin actif subsiste ; pas le dernier
    admin2, _ = _creer_compte(email="admin2.pol@uca.ac.ma", role=Role.ADMINISTRATEUR)
    rep_adm2 = _post_json(
        client_admin, f"{API}/admin/users/{admin2.id}/deactivate", {"confirmation": True}
    )
    assert rep_adm2.status_code == 200
    # Rejeu sur compte déjà inactif -> 409 ACCOUNT_ALREADY_INACTIVE
    assert (
        _post_json(
            client_admin, f"{API}/admin/users/{admin2.id}/deactivate", {"confirmation": True}
        ).status_code
        == 409
    )

    # 4. Autre rôle -> 403 ROLE_FORBIDDEN ; CSRF manquant -> 403 CSRF_FAILED
    client_etu = _connecter_web(etu.email, mdp_etu)
    assert (
        _post_json(
            client_etu, f"{API}/admin/users/{admin1.id}/deactivate", {"confirmation": True}
        ).status_code
        == 403
    )

    client_csrf = _connecter_web(admin1.email, mdp_admin1, enforce_csrf=True)
    assert (
        _post_json(
            client_csrf, f"{API}/admin/users/{etu.id}/deactivate", {"confirmation": True}
        ).status_code
        == 403
    )

    # 5. MFA obligatoire lorsque ADMIN_MFA_REQUIRED=True
    with override_settings(ADMIN_MFA_REQUIRED=True):
        rep_mfa = _post_json(
            client_admin, f"{API}/admin/users/{etu.id}/deactivate", {"confirmation": True}
        )
        assert rep_mfa.status_code == 403
        assert rep_mfa.json()["code"] == "MFA_REQUIRED"

    # 6. Champs forgés rejetés en 422
    rep_forged = _post_json(
        client_admin,
        f"{API}/admin/users/{etu.id}/deactivate",
        {"confirmation": True, "role": Role.ADMINISTRATEUR},
    )
    assert rep_forged.status_code == 422


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_as_adm09_concurrence_postgresql_protege_dernier_administrateur():
    """Deux désactivations simultanées des 2 derniers admins laissent au moins 1 admin actif."""
    if connection.vendor != "postgresql":
        pytest.skip("Test de verrouillage select_for_update exécuté sur PostgreSQL.")

    admin1, _ = _creer_compte(email="admin.conc1@uca.ac.ma", role=Role.ADMINISTRATEUR)
    admin2, _ = _creer_compte(email="admin.conc2@uca.ac.ma", role=Role.ADMINISTRATEUR)
    barriere = Barrier(2)

    def _tenter(paire):
        acteur, cible_id = paire
        close_old_connections()
        try:
            barriere.wait(timeout=5)
            desactiver_compte_utilisateur(compte_id=cible_id, administrateur=acteur)
            return "succes"
        except DernierAdministrateurProtege:
            return "protege"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultats = sorted(pool.map(_tenter, [(admin1, admin2.id), (admin2, admin1.id)]))

    assert resultats == ["protege", "succes"]
    assert User.objects.filter(role=Role.ADMINISTRATEUR, is_active=True).count() == 1


# ---------------------------------------------------------------------------
# ADM-09 (#51) & AS-ADM04 (#58) — Réinitialisation initiée par l'administrateur
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_adm09_reset_par_admin_envoie_a_adresse_enregistree_sans_exposer_lien(monkeypatch):
    """ADM-09 & AS-ADM04 : envoi à cible.email uniquement, aucun lien en réponse/audit, throttle."""
    admin, mdp_admin = _creer_compte(email="admin.adm09@uca.ac.ma", role=Role.ADMINISTRATEUR)
    etu, mdp_etu = _creer_compte(email="etu.adm09@uca.ac.ma", role=Role.ETUDIANT)
    inactif, _ = _creer_compte(email="inactif.adm09@uca.ac.ma", role=Role.ETUDIANT, actif=False)
    tech, _ = _creer_compte(
        email="tech.adm09@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
        is_staff=True,
    )

    client_etu = _connecter_web(etu.email, mdp_etu)
    client_admin = _connecter_web(admin.email, mdp_admin)

    # Injection d'une adresse de destination dans la requête -> rejetée 422 !
    rep_inj = _post_json(
        client_admin,
        f"{API}/admin/users/{etu.id}/password-reset",
        {"confirmation": True, "email": "attaquant@evil-fictif.ma"},
    )
    assert rep_inj.status_code == 422
    assert len(mail.outbox) == 0

    # Compte inactif et compte technique refusés en 409
    assert (
        _post_json(
            client_admin, f"{API}/admin/users/{inactif.id}/password-reset", {"confirmation": True}
        ).status_code
        == 409
    )
    assert (
        _post_json(
            client_admin, f"{API}/admin/users/{tech.id}/password-reset", {"confirmation": True}
        ).status_code
        == 409
    )

    # Initiation légitime -> 200, e-mail envoyé à etu.email, aucun lien dans réponse/audit
    rep_ok = _post_json(
        client_admin, f"{API}/admin/users/{etu.id}/password-reset", {"confirmation": True}
    )
    assert rep_ok.status_code == 200
    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == [etu.email]
    match = re.search(r"/reinitialiser-mot-de-passe#token=([A-Za-z0-9_-]+)", mail.outbox[0].body)
    assert match is not None
    jeton = match.group(1)

    assert jeton not in rep_ok.content.decode()
    assert "#token=" not in rep_ok.content.decode()
    trace = EvenementAudit.objects.filter(
        action=ActionAudit.REINITIALISATION_MOT_DE_PASSE,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
        cible_id=str(etu.id),
    ).first()
    assert trace is not None
    assert jeton not in str(trace.details)

    # Avant consommation du lien, l'ancien mot de passe et la session restent valides
    assert client_etu.get(f"{API}/me").status_code == 200

    # Consommation du lien -> change le mot de passe et révoque l'ancienne session
    nouveau_mdp = _secret_test()
    assert (
        _post_json(
            Client(),
            f"{API}/auth/password-reset/confirm",
            {"token": jeton, "new_password": nouveau_mdp},
        ).status_code
        == 204
    )
    assert client_etu.get(f"{API}/me").status_code == 401

    # Limitation de débit effective sur l'initiation admin
    cache.clear()
    monkeypatch.setattr(LimiteReinitialisation, "THROTTLE_RATES", {"reset": "1/hour"})
    assert (
        _post_json(
            client_admin, f"{API}/admin/users/{etu.id}/password-reset", {"confirmation": True}
        ).status_code
        == 200
    )
    rep_429 = _post_json(
        client_admin, f"{API}/admin/users/{etu.id}/password-reset", {"confirmation": True}
    )
    assert rep_429.status_code == 429
    assert rep_429.json()["code"] == "THROTTLED"
