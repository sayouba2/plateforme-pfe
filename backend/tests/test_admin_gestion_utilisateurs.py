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
from apps.accounts.models import Entreprise, FormeJuridique, ProfilTuteur, Role, SessionMobile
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


@pytest.mark.django_db
def test_creation_encadrant_academique_par_admin_et_controles_securite():
    admin, mdp_admin = _creer_compte(email="admin.sup@uca.ac.ma", role=Role.ADMINISTRATEUR)
    etu, mdp_etu = _creer_compte(email="etu.sup@uca.ac.ma", role=Role.ETUDIANT)

    client_etu = _connecter_web(etu.email, mdp_etu)
    # Rôle non administrateur refusé en 403 + journalisé
    rep_403 = _post_json(
        client_etu,
        f"{API}/admin/supervisors",
        {"first_name": "Nadia", "last_name": "Bennani", "email": "nadia.bennani@uca.ac.ma"},
    )
    assert rep_403.status_code == 403

    client_admin = _connecter_web(admin.email, mdp_admin)

    # Domaine non institutionnel refusé en 422
    rep_domaine = _post_json(
        client_admin,
        f"{API}/admin/supervisors",
        {"first_name": "Nadia", "last_name": "Bennani", "email": "nadia@gmail.com"},
    )
    assert rep_domaine.status_code == 422

    # Tentative de mass assignment (role / is_staff) refusée en 422
    rep_mass = _post_json(
        client_admin,
        f"{API}/admin/supervisors",
        {
            "first_name": "Nadia",
            "last_name": "Bennani",
            "email": "nadia.bennani@uca.ac.ma",
            "role": Role.ADMINISTRATEUR,
            "is_staff": True,
        },
    )
    assert rep_mass.status_code == 422

    # Création valide -> 201, rôle encadrant sans privilèges Django, lien d'activation envoyé
    mail.outbox.clear()
    rep_ok = _post_json(
        client_admin,
        f"{API}/admin/supervisors",
        {
            "first_name": "Nadia",
            "last_name": "Bennani",
            "email": "Nadia.Bennani@uca.ac.ma",
        },
    )
    assert rep_ok.status_code == 201
    assert rep_ok["Cache-Control"] == "no-store"
    donnees = rep_ok.json()
    assert donnees["email"] == "nadia.bennani@uca.ac.ma"
    assert donnees["role"] == Role.ENCADRANT_ACADEMIQUE
    assert donnees["is_active"] is True

    cree = User.objects.get(pk=donnees["id"])
    assert cree.is_staff is False
    assert cree.is_superuser is False
    assert cree.has_usable_password() is False
    assert cree.email_verifie_le is None

    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == ["nadia.bennani@uca.ac.ma"]
    match = re.search(r"/reinitialiser-mot-de-passe#token=([A-Za-z0-9_-]+)", mail.outbox[0].body)
    assert match is not None
    jeton = match.group(1)
    assert jeton not in rep_ok.content.decode()

    trace = EvenementAudit.objects.filter(
        action=ActionAudit.CREATION_ENCADRANT,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
        cible_id=str(cree.pk),
    ).first()
    assert trace is not None
    assert jeton not in str(trace.details)

    # Doublon (insensible à la casse) -> 409 + journalisé en REFUS
    rep_dup = _post_json(
        client_admin,
        f"{API}/admin/supervisors",
        {
            "first_name": "Autre",
            "last_name": "Nom",
            "email": "NADIA.BENNANI@uca.ac.ma",
        },
    )
    assert rep_dup.status_code == 409
    assert rep_dup.json()["code"] == "SUPERVISOR_EMAIL_ALREADY_USED"
    assert EvenementAudit.objects.filter(
        action=ActionAudit.CREATION_ENCADRANT,
        resultat=ResultatAudit.REFUS,
        acteur=admin,
    ).exists()

    # L'encadrant utilise le lien reçu pour définir son mot de passe puis accède à /supervisor/me
    nouveau_mdp = _secret_test()
    assert (
        _post_json(
            Client(),
            f"{API}/auth/password-reset/confirm",
            {"token": jeton, "new_password": nouveau_mdp},
        ).status_code
        == 204
    )
    cree.refresh_from_db()
    assert cree.email_verifie_le is not None
    client_sup = _connecter_web(cree.email, nouveau_mdp)
    assert client_sup.get(f"{API}/supervisor/me").status_code == 200


@pytest.mark.django_db
def test_creation_etudiant_et_entreprise_par_admin_asvs():
    """ASVS V6.4 / V8.2 : provisioning admin étudiant & entreprise sans mot de passe."""
    admin, mdp_admin = _creer_compte(email="admin.prov@uca.ac.ma", role=Role.ADMINISTRATEUR)
    etu_existant, mdp_etu = _creer_compte(email="etu.nonadmin@uca.ac.ma", role=Role.ETUDIANT)

    payload_etu = {
        "first_name": "Youssef",
        "last_name": "Amrani",
        "email": "Youssef.Amrani@uca.ac.ma",
    }
    payload_ent = {
        "first_name": "Salma",
        "last_name": "El Idrissi",
        "email": "Salma.RH@atlas-cyber.ma",
        "company_name": "Atlas Cyber Solutions",
        "company_sector": "Cybersécurité",
        "company_city": "Marrakech",
        "company_legal_form": FormeJuridique.SARL,
        "company_ice": "001234567000062",
        "company_if": "12345678",
        "company_rc": "RC Marrakech 98765",
        "company_address": "14 Avenue Mohammed VI, Marrakech",
    }

    # Rôle non-admin refusé en 403
    client_etu = _connecter_web(etu_existant.email, mdp_etu)
    assert _post_json(client_etu, f"{API}/admin/students", payload_etu).status_code == 403
    assert _post_json(client_etu, f"{API}/admin/companies", payload_ent).status_code == 403

    client_admin = _connecter_web(admin.email, mdp_admin)

    # MFA obligatoire si activé
    with override_settings(ADMIN_MFA_REQUIRED=True):
        rep_mfa_etu = _post_json(client_admin, f"{API}/admin/students", payload_etu)
        rep_mfa_ent = _post_json(client_admin, f"{API}/admin/companies", payload_ent)
        assert rep_mfa_etu.status_code == 403
        assert rep_mfa_etu.json()["code"] == "MFA_REQUIRED"
        assert rep_mfa_ent.status_code == 403
        assert rep_mfa_ent.json()["code"] == "MFA_REQUIRED"

    # Étudiant : domaine hors @uca.ac.ma et mass assignment (role / is_staff / password) -> 422
    assert (
        _post_json(
            client_admin,
            f"{API}/admin/students",
            {**payload_etu, "email": "youssef@gmail.com"},
        ).status_code
        == 422
    )
    assert (
        _post_json(
            client_admin,
            f"{API}/admin/students",
            {
                **payload_etu,
                "role": Role.ADMINISTRATEUR,
                "is_staff": True,
                "password": _secret_test(),
            },
        ).status_code
        == 422
    )

    # Création étudiant valide -> 201, unusable password, email_verifie_le=None, lien #token=
    mail.outbox.clear()
    rep_etu = _post_json(client_admin, f"{API}/admin/students", payload_etu)
    assert rep_etu.status_code == 201
    assert rep_etu["Cache-Control"] == "no-store"
    etu_cree = User.objects.get(pk=rep_etu.json()["id"])
    assert etu_cree.email == "youssef.amrani@uca.ac.ma"
    assert etu_cree.role == Role.ETUDIANT
    assert etu_cree.is_active is True
    assert etu_cree.is_staff is False
    assert etu_cree.is_superuser is False
    assert etu_cree.has_usable_password() is False
    assert etu_cree.email_verifie_le is None

    assert len(mail.outbox) == 1
    match_etu = re.search(
        r"/reinitialiser-mot-de-passe#token=([A-Za-z0-9_-]+)", mail.outbox[0].body
    )
    assert match_etu is not None
    jeton_etu = match_etu.group(1)
    assert jeton_etu not in rep_etu.content.decode()
    trace_etu = EvenementAudit.objects.filter(
        action=ActionAudit.CREATION_ETUDIANT,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
        cible_id=str(etu_cree.pk),
    ).first()
    assert trace_etu is not None
    assert jeton_etu not in str(trace_etu.details)

    # Doublon étudiant -> 409 ACCOUNT_EMAIL_ALREADY_USED + audit REFUS
    rep_etu_dup = _post_json(client_admin, f"{API}/admin/students", payload_etu)
    assert rep_etu_dup.status_code == 409
    assert rep_etu_dup.json()["code"] == "ACCOUNT_EMAIL_ALREADY_USED"
    assert EvenementAudit.objects.filter(
        action=ActionAudit.CREATION_ETUDIANT,
        resultat=ResultatAudit.REFUS,
        acteur=admin,
    ).exists()

    # Consommation du lien -> email_verifie_le posé + connexion opérationnelle
    mdp_nouvel_etu = _secret_test()
    assert (
        _post_json(
            Client(),
            f"{API}/auth/password-reset/confirm",
            {"token": jeton_etu, "new_password": mdp_nouvel_etu},
        ).status_code
        == 204
    )
    etu_cree.refresh_from_db()
    assert etu_cree.email_verifie_le is not None
    assert _connecter_web(etu_cree.email, mdp_nouvel_etu).get(f"{API}/me").status_code == 200

    # Entreprise : clé ICE invalide et mass assignment refusés en 422
    assert (
        _post_json(
            client_admin,
            f"{API}/admin/companies",
            {**payload_ent, "company_ice": "001234567000063"},
        ).status_code
        == 422
    )
    assert (
        _post_json(
            client_admin,
            f"{API}/admin/companies",
            {**payload_ent, "is_staff": True, "password": _secret_test()},
        ).status_code
        == 422
    )

    # Création entreprise valide -> 201, entreprise immédiatement validée, lien #token=
    mail.outbox.clear()
    rep_ent = _post_json(client_admin, f"{API}/admin/companies", payload_ent)
    assert rep_ent.status_code == 201
    assert rep_ent["Cache-Control"] == "no-store"
    resp_cree = User.objects.get(pk=rep_ent.json()["id"])
    assert resp_cree.email == "salma.rh@atlas-cyber.ma"
    assert resp_cree.role == Role.RESPONSABLE_ENTREPRISE
    assert resp_cree.is_active is True
    assert resp_cree.is_staff is False
    assert resp_cree.is_superuser is False
    assert resp_cree.has_usable_password() is False
    assert resp_cree.email_verifie_le is None

    entreprise = Entreprise.objects.get(responsable=resp_cree)
    assert entreprise.est_validee is True
    assert entreprise.validee_par_id == admin.id
    assert entreprise.ice == "001234567000062"

    assert len(mail.outbox) == 1
    match_ent = re.search(
        r"/reinitialiser-mot-de-passe#token=([A-Za-z0-9_-]+)", mail.outbox[0].body
    )
    assert match_ent is not None
    jeton_ent = match_ent.group(1)
    assert jeton_ent not in rep_ent.content.decode()
    trace_ent = EvenementAudit.objects.filter(
        action=ActionAudit.CREATION_ENTREPRISE,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
        cible_id=str(resp_cree.pk),
    ).first()
    assert trace_ent is not None
    assert trace_ent.details.get("entreprise_id") == entreprise.pk
    assert jeton_ent not in str(trace_ent.details)

    # Doublon entreprise -> 409 ACCOUNT_EMAIL_ALREADY_USED
    rep_ent_dup = _post_json(client_admin, f"{API}/admin/companies", payload_ent)
    assert rep_ent_dup.status_code == 409
    assert rep_ent_dup.json()["code"] == "ACCOUNT_EMAIL_ALREADY_USED"

    # Activation du lien entreprise -> connexion et accès immédiat à /company/offers
    mdp_resp = _secret_test()
    assert (
        _post_json(
            Client(),
            f"{API}/auth/password-reset/confirm",
            {"token": jeton_ent, "new_password": mdp_resp},
        ).status_code
        == 204
    )
    resp_cree.refresh_from_db()
    assert resp_cree.email_verifie_le is not None
    client_resp = _connecter_web(resp_cree.email, mdp_resp)
    assert client_resp.get(f"{API}/company/offers").status_code == 200


@pytest.mark.django_db
def test_reactivation_compte_par_admin_et_protection_f40_r3():
    """Réactivation contrôlée d'un compte désactivé sans jamais contourner F40/R3."""
    admin, mdp_admin = _creer_compte(email="admin.react@uca.ac.ma", role=Role.ADMINISTRATEUR)
    resp_val, _ = _creer_compte(email="rh.val.react@atlas.ma", role=Role.RESPONSABLE_ENTREPRISE)
    ent_val = Entreprise.objects.create(
        nom="Atlas Validée",
        responsable=resp_val,
        validee_le=timezone.now(),
        validee_par=admin,
    )
    tuteur, mdp_tuteur = _creer_compte(
        email="tuteur.react@atlas.ma", role=Role.TUTEUR_ENTREPRISE, actif=False
    )
    ProfilTuteur.objects.create(utilisateur=tuteur, entreprise=ent_val, poste="Lead Tech")

    actif_deja, mdp_actif = _creer_compte(email="etu.actif.react@uca.ac.ma", role=Role.ETUDIANT)
    tech_inactif, _ = _creer_compte(
        email="staff.inactif@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
        actif=False,
        is_staff=True,
    )

    # Compte étudiant non confirmé (en_attente_confirmation=True)
    non_confirme = User.objects.create_user(
        username="etu.unconf@uca.ac.ma",
        email="etu.unconf@uca.ac.ma",
        password=_secret_test(),
        role=Role.ETUDIANT,
        is_active=False,
        en_attente_confirmation=True,
        email_verifie_le=None,
    )

    # Compte entreprise dont l'e-mail est vérifié mais NON validée par admin (F40)
    rh_non_valide, _ = _creer_compte(
        email="rh.nonval@beta.ma",
        role=Role.RESPONSABLE_ENTREPRISE,
        actif=False,
    )
    Entreprise.objects.create(nom="Beta En Attente", responsable=rh_non_valide)

    # Non-admin refusé en 403
    client_etu = _connecter_web(actif_deja.email, mdp_actif)
    assert (
        _post_json(
            client_etu, f"{API}/admin/users/{tuteur.id}/reactivate", {"confirmation": True}
        ).status_code
        == 403
    )

    client_admin = _connecter_web(admin.email, mdp_admin)

    # Sans confirmation explicite -> 422
    assert (
        _post_json(client_admin, f"{API}/admin/users/{tuteur.id}/reactivate", {}).status_code
        == 422
    )

    # Réactivation valide d'un tuteur désactivé -> 200, audit SUCCES, reconnexion OK
    rep_ok = _post_json(
        client_admin, f"{API}/admin/users/{tuteur.id}/reactivate", {"confirmation": True}
    )
    assert rep_ok.status_code == 200
    assert rep_ok["Cache-Control"] == "no-store"
    assert rep_ok.json()["is_active"] is True
    tuteur.refresh_from_db()
    assert tuteur.is_active is True
    assert EvenementAudit.objects.filter(
        action=ActionAudit.REACTIVATION_COMPTE,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
        cible_id=str(tuteur.id),
    ).exists()
    assert _connecter_web(tuteur.email, mdp_tuteur).get(f"{API}/me").status_code == 200

    # Compte déjà actif -> 409 ACCOUNT_ALREADY_ACTIVE
    rep_deja = _post_json(
        client_admin, f"{API}/admin/users/{actif_deja.id}/reactivate", {"confirmation": True}
    )
    assert rep_deja.status_code == 409
    assert rep_deja.json()["code"] == "ACCOUNT_ALREADY_ACTIVE"

    # Compte technique Django -> 409 TECHNICAL_ACCOUNT_PROTECTED
    rep_tech = _post_json(
        client_admin, f"{API}/admin/users/{tech_inactif.id}/reactivate", {"confirmation": True}
    )
    assert rep_tech.status_code == 409
    assert rep_tech.json()["code"] == "TECHNICAL_ACCOUNT_PROTECTED"
    tech_inactif.refresh_from_db()
    assert tech_inactif.is_active is False

    # Contournement confirmation e-mail refusé -> 409 EMAIL_NOT_VERIFIED
    rep_unconf = _post_json(
        client_admin, f"{API}/admin/users/{non_confirme.id}/reactivate", {"confirmation": True}
    )
    assert rep_unconf.status_code == 409
    assert rep_unconf.json()["code"] == "EMAIL_NOT_VERIFIED"
    non_confirme.refresh_from_db()
    assert non_confirme.is_active is False

    # Contournement validation entreprise F40/R3 refusé -> 409 COMPANY_VALIDATION_NOT_ELIGIBLE
    rep_f40 = _post_json(
        client_admin, f"{API}/admin/users/{rh_non_valide.id}/reactivate", {"confirmation": True}
    )
    assert rep_f40.status_code == 409
    assert rep_f40.json()["code"] == "COMPANY_VALIDATION_NOT_ELIGIBLE"
    rh_non_valide.refresh_from_db()
    assert rh_non_valide.is_active is False

    # Compte inexistant -> 404
    assert (
        _post_json(client_admin, f"{API}/admin/users/999999/reactivate", {"confirmation": True})
        .status_code
        == 404
    )
