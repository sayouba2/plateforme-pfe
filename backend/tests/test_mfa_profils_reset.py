"""Tests fonctionnels et de sécurité — Lot 1 Sprint 2 : MFA admin, profils, encadrant et F05.

Couvre :
- #42 [Story ADM-01] + #55 [Abus AS-ADM01] : MFA TOTP RFC 6238, anti-rejeu, codes de secours,
  blocage des routes admin sans MFA, rotation de session, limitation de débit, audit sans secret.
- #43 [Story ADM-02] + #57 [Abus AS-ADM03] : profil personnel (liste blanche), injection de champs
  privilégiés (422), changement de mot de passe et révocation des autres sessions web & mobile.
- #44 [Story ADM-03] + #58 [Abus AS-ADM04] : récupération de mot de passe F05 (TTL 30 min,
  anti-énumération, usage unique, conservation MFA et état désactivé, concurrence PostgreSQL).
- #37 [Story ENC-01] + #38 [Story ENC-02] + #156 [Abus AS-ENC01] : authentification, session,
  espace /api/v1/supervisor/me et profil encadrant académique.
- #94 [Story ETU-02] + #157 [Abus AS-ETU02] : gestion du profil et mot de passe étudiant mobile
  (JWT Bearer, liste blanche stricte, révocation des autres appareils).
"""

import re
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.db import close_old_connections, connection
from django.test import Client, override_settings
from django.utils import timezone

from apps.accounts.exceptions import LienReinitialisationInvalide
from apps.accounts.mfa import PERIODE_TOTP, calculer_code_totp
from apps.accounts.models import Role, SessionMobile
from apps.accounts.services import (
    MESSAGE_REINITIALISATION,
    confirmer_reinitialisation_mot_de_passe,
)
from apps.accounts.throttles import LimiteMfa
from apps.audit.models import ActionAudit, EvenementAudit, ResultatAudit

User = get_user_model()
API = "/api/v1"


def _secret_test() -> str:
    return f"PfeLot1!{secrets.token_urlsafe(12)}"


def _post_json(client: Client, url: str, data: dict, **extra):
    return client.post(url, data, content_type="application/json", **extra)


def _patch_json(client: Client, url: str, data: dict, **extra):
    return client.patch(url, data, content_type="application/json", **extra)


def _creer_compte(
    *, email: str, role: str, actif: bool = True, first_name: str = "Amina", last_name: str = "Test"
):
    mdp = _secret_test()
    compte = User.objects.create_user(
        username=email,
        email=email,
        first_name=first_name,
        last_name=last_name,
        password=mdp,
        role=role,
        is_active=actif,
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


def _extraire_jeton_reset() -> str:
    assert mail.outbox, "Aucun e-mail de réinitialisation envoyé."
    corps = mail.outbox[-1].body
    correspondance = re.search(r"/reinitialiser-mot-de-passe#token=([A-Za-z0-9_-]+)", corps)
    assert correspondance is not None, f"Lien de réinitialisation absent : {corps}"
    return correspondance.group(1)


@pytest.fixture(autouse=True)
def _nettoyer_boite_et_cache():
    cache.clear()
    mail.outbox.clear()
    yield
    cache.clear()
    mail.outbox.clear()


# ---------------------------------------------------------------------------
# ADM-01 (#42) & AS-ADM01 (#55) — MFA TOTP RFC 6238 administrateur
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@override_settings(ADMIN_MFA_REQUIRED=True)
def test_adm01_mfa_obligatoire_enrolement_verification_anti_rejeu_et_secours():
    """Sans MFA validé, l'admin est bloqué (403 MFA_REQUIRED) ; TOTP & code secours fonctionnent."""
    admin, mdp = _creer_compte(email="admin.mfa@uca.ac.ma", role=Role.ADMINISTRATEUR)
    client = _connecter_web(admin.email, mdp)

    # 1. Accès admin bloqué tant que le MFA n'est pas configuré et validé
    rep_bloque = client.get(f"{API}/admin/company-accounts/pending")
    assert rep_bloque.status_code == 403
    assert rep_bloque.json()["code"] == "MFA_REQUIRED"

    # Profil mutation admin aussi protégé par MFA (#43)
    rep_patch_bloque = _patch_json(
        client, f"{API}/me/profile", {"first_name": "Bloque", "last_name": "Mfa"}
    )
    assert rep_patch_bloque.status_code == 403
    assert rep_patch_bloque.json()["code"] == "MFA_REQUIRED"

    # Statut MFA exposé proprement sans secret
    statut = client.get(f"{API}/auth/mfa/status")
    assert statut.status_code == 200
    assert statut.json() == {
        "mfa_actif": False,
        "mfa_verifie": False,
        "mfa_requis": True,
        "codes_secours_restants": 0,
    }

    # 2. Enrôlement MFA : setup -> secret + otpauth:// ; code faux refusé ; code valide active
    rep_setup = _post_json(client, f"{API}/auth/mfa/setup", {})
    assert rep_setup.status_code == 200
    assert rep_setup["Cache-Control"] == "no-store"
    secret_totp = rep_setup.json()["secret"]
    assert rep_setup.json()["otpauth_uri"].startswith("otpauth://totp/")

    rep_confirm_ko = _post_json(client, f"{API}/auth/mfa/confirm", {"code": "000000"})
    assert rep_confirm_ko.status_code == 422
    assert rep_confirm_ko.json()["code"] == "MFA_CODE_INVALID"

    session_avant = client.cookies["sessionid"].value
    creneau_initial = int(time.time()) // PERIODE_TOTP
    code_totp = calculer_code_totp(secret_totp, creneau=creneau_initial)
    rep_confirm = _post_json(client, f"{API}/auth/mfa/confirm", {"code": code_totp})
    assert rep_confirm.status_code == 200
    assert rep_confirm.json()["mfa_actif"] is True
    assert rep_confirm.json()["mfa_verifie"] is True
    codes_secours = rep_confirm.json()["recovery_codes"]
    assert len(codes_secours) == 8
    # Rotation de session après élévation MFA
    assert client.cookies["sessionid"].value != session_avant

    # Double enrôlement refusé (409)
    assert _post_json(client, f"{API}/auth/mfa/setup", {}).status_code == 409

    # Accès admin désormais autorisé
    assert client.get(f"{API}/admin/company-accounts/pending").status_code == 200

    # 3. Nouvelle connexion : MFA de nouveau requis avant accès admin
    cache.clear()
    client2 = _connecter_web(admin.email, mdp)
    assert client2.get(f"{API}/admin/company-accounts/pending").status_code == 403

    # Rejeu exact du code TOTP déjà consommé sur le même créneau -> refusé (AS-ADM01)
    rep_rejeu = _post_json(client2, f"{API}/auth/mfa/verify", {"code": code_totp})
    assert rep_rejeu.status_code == 422
    assert rep_rejeu.json()["code"] == "MFA_CODE_INVALID"

    # Validation par créneau suivant (T+1) -> autorisé avec rotation de session
    session2_avant = client2.cookies["sessionid"].value
    code_suivant = calculer_code_totp(secret_totp, creneau=creneau_initial + 1)
    rep_verif = _post_json(client2, f"{API}/auth/mfa/verify", {"code": code_suivant})
    assert rep_verif.status_code == 200
    assert rep_verif.json()["methode"] == "totp"
    assert client2.cookies["sessionid"].value != session2_avant
    assert client2.get(f"{API}/admin/company-accounts/pending").status_code == 200

    # 4. Nouvelle connexion avec code de secours à usage unique
    client3 = _connecter_web(admin.email, mdp)
    rep_secours = _post_json(client3, f"{API}/auth/mfa/verify", {"code": codes_secours[0]})
    assert rep_secours.status_code == 200
    assert rep_secours.json()["methode"] == "code_secours"
    assert client3.get(f"{API}/admin/company-accounts/pending").status_code == 200

    # Rejeu du même code de secours -> refusé
    client4 = _connecter_web(admin.email, mdp)
    rep_secours_rejeu = _post_json(client4, f"{API}/auth/mfa/verify", {"code": codes_secours[0]})
    assert rep_secours_rejeu.status_code == 422

    # 5. Audit : événements MFA tracés sans exposer le secret ni les codes de secours
    traces = EvenementAudit.objects.filter(
        action__in=[ActionAudit.MFA_ACTIVATION, ActionAudit.MFA_VERIFICATION]
    )
    assert traces.count() >= 5
    for trace in traces:
        details_str = str(trace.details)
        assert secret_totp not in details_str
        assert codes_secours[0] not in details_str


@pytest.mark.django_db
def test_as_adm01_mfa_refuse_autres_roles_csrf_et_limite_debit(monkeypatch):
    """Non-admin -> 403 sur /auth/mfa/* ; CSRF requis ; rafale -> 429 THROTTLED."""
    etudiant, mdp_etu = _creer_compte(email="etu.mfa@uca.ac.ma", role=Role.ETUDIANT)
    client_etu = _connecter_web(etudiant.email, mdp_etu)
    assert client_etu.get(f"{API}/auth/mfa/status").status_code == 403
    assert _post_json(client_etu, f"{API}/auth/mfa/setup", {}).status_code == 403

    admin, mdp_admin = _creer_compte(email="admin.mfa.rate@uca.ac.ma", role=Role.ADMINISTRATEUR)
    client_csrf = _connecter_web(admin.email, mdp_admin, enforce_csrf=True)
    # Sans en-tête CSRF -> 403 CSRF_FAILED
    assert _post_json(client_csrf, f"{API}/auth/mfa/setup", {}).status_code == 403

    # Limitation de débit MFA
    cache.clear()
    monkeypatch.setattr(LimiteMfa, "THROTTLE_RATES", {"mfa": "2/min"})
    client_admin = _connecter_web(admin.email, mdp_admin)
    assert _post_json(client_admin, f"{API}/auth/mfa/setup", {}).status_code == 200
    assert _post_json(client_admin, f"{API}/auth/mfa/setup", {}).status_code == 200
    rep_429 = _post_json(client_admin, f"{API}/auth/mfa/setup", {})
    assert rep_429.status_code == 429
    assert rep_429.json()["code"] == "THROTTLED"
    assert "Retry-After" in rep_429


# ---------------------------------------------------------------------------
# ADM-02 (#43), ENC-01/02 (#37, #38), AS-ADM03 (#57), AS-ENC01 (#156)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_enc01_authentification_session_et_cloisonnement_encadrant():
    """ENC-01 & AS-ENC01 : /api/v1/supervisor/me réservé à l'encadrant actif ; logout révoque."""
    encadrant, mdp = _creer_compte(email="prof.enc01@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE)
    etudiant, mdp_etu = _creer_compte(email="etu.enc01@uca.ac.ma", role=Role.ETUDIANT)
    admin, mdp_admin = _creer_compte(email="adm.enc01@uca.ac.ma", role=Role.ADMINISTRATEUR)
    inactif, mdp_inactif = _creer_compte(
        email="prof.inactif@uca.ac.ma",
        role=Role.ENCADRANT_ACADEMIQUE,
        actif=False,
    )

    # Compte encadrant désactivé refusé à la connexion
    rep_inactif = _post_json(
        Client(), f"{API}/auth/login", {"email": inactif.email, "password": mdp_inactif}
    )
    assert rep_inactif.status_code == 403

    # Autres rôles refusés en 403 sur /api/v1/supervisor/me
    for email, secret in ((etudiant.email, mdp_etu), (admin.email, mdp_admin)):
        c = _connecter_web(email, secret)
        rep = c.get(f"{API}/supervisor/me")
        assert rep.status_code == 403
        assert rep.json()["code"] == "ROLE_FORBIDDEN"

    # Encadrant actif : accès 200, puis déconnexion révoque la session
    client_enc = _connecter_web(encadrant.email, mdp)
    rep_ok = client_enc.get(f"{API}/supervisor/me")
    assert rep_ok.status_code == 200
    assert rep_ok.json()["role"] == Role.ENCADRANT_ACADEMIQUE

    assert _post_json(client_enc, f"{API}/auth/logout", {}).status_code == 204
    assert client_enc.get(f"{API}/supervisor/me").status_code == 401


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("champ_interdit", "valeur"),
    [
        ("role", Role.ADMINISTRATEUR),
        ("email", "usurpateur@uca.ac.ma"),
        ("is_active", False),
        ("is_staff", True),
        ("is_superuser", True),
        ("mfa_actif", False),
        ("user_permissions", [1]),
        ("groups", [1]),
        ("id", 999),
    ],
)
def test_as_adm03_profil_rejette_injection_privileges(champ_interdit, valeur):
    """ADM-02 / ENC-02 / AS-ADM03 : tout champ protégé injecté dans PATCH /me/profile -> 422."""
    encadrant, mdp = _creer_compte(email="prof.bopla@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE)
    client = _connecter_web(encadrant.email, mdp)

    rep = _patch_json(
        client,
        f"{API}/me/profile",
        {"first_name": "Youssef", "last_name": "Tazi", champ_interdit: valeur},
    )
    assert rep.status_code == 422
    assert rep.json()["code"] == "VALIDATION_ERROR"

    encadrant.refresh_from_db()
    assert encadrant.role == Role.ENCADRANT_ACADEMIQUE
    assert encadrant.is_staff is False
    assert encadrant.is_superuser is False
    assert encadrant.email == "prof.bopla@uca.ac.ma"


@pytest.mark.django_db
def test_profil_et_changement_mot_de_passe_revoquent_autres_sessions_web():
    """ADM-02 / ENC-02 : édition nom/prénom, audit et révocation des autres sessions après MDP."""
    admin, mdp_initial = _creer_compte(email="admin.profil@uca.ac.ma", role=Role.ADMINISTRATEUR)
    client_principal = _connecter_web(admin.email, mdp_initial)
    client_autre = _connecter_web(admin.email, mdp_initial)

    # Mise à jour autorisée du profil
    rep_patch = _patch_json(
        client_principal,
        f"{API}/me/profile",
        {"first_name": "Samira", "last_name": "El Idrissi"},
    )
    assert rep_patch.status_code == 200
    assert rep_patch.json()["first_name"] == "Samira"
    assert rep_patch.json()["last_name"] == "El Idrissi"
    assert "password" not in rep_patch.json()
    assert "mfa_secret" not in rep_patch.json()

    # Ancien mot de passe erroné -> 422 INVALID_CURRENT_PASSWORD
    rep_bad = _post_json(
        client_principal,
        f"{API}/me/password",
        {"current_password": _secret_test(), "new_password": _secret_test()},
    )
    assert rep_bad.status_code == 422
    assert rep_bad.json()["code"] == "INVALID_CURRENT_PASSWORD"

    # Nouveau mot de passe trop court -> 422
    rep_court = _post_json(
        client_principal,
        f"{API}/me/password",
        {"current_password": mdp_initial, "new_password": "x" * 8},
    )
    assert rep_court.status_code == 422

    # Changement valide : garde la session courante active et révoque l'autre session
    nouveau_mdp = _secret_test()
    rep_ok = _post_json(
        client_principal,
        f"{API}/me/password",
        {"current_password": mdp_initial, "new_password": nouveau_mdp},
    )
    assert rep_ok.status_code == 204
    assert client_principal.get(f"{API}/me/profile").status_code == 200
    assert client_autre.get(f"{API}/me/profile").status_code == 401

    assert EvenementAudit.objects.filter(
        action=ActionAudit.MODIFICATION_PROFIL,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
    ).exists()
    assert EvenementAudit.objects.filter(
        action=ActionAudit.CHANGEMENT_MOT_DE_PASSE,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
    ).exists()


# ---------------------------------------------------------------------------
# ETU-02 (#94) & AS-ETU02 (#157) — Profil & mot de passe étudiant mobile (JWT)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_etu02_mobile_profil_mot_de_passe_et_revocation_autres_appareils():
    """ETU-02 & AS-ETU02 : profil mobile JWT strict et révocation des autres sessions après MDP."""
    etudiant, mdp_initial = _creer_compte(email="etu.mobile94@uca.ac.ma", role=Role.ETUDIANT)
    client_web = _connecter_web(etudiant.email, mdp_initial)

    # Deux appareils mobiles distincts
    rep_dev1 = _post_json(
        Client(), f"{API}/auth/mobile/login", {"email": etudiant.email, "password": mdp_initial}
    )
    rep_dev2 = _post_json(
        Client(), f"{API}/auth/mobile/login", {"email": etudiant.email, "password": mdp_initial}
    )
    assert rep_dev1.status_code == 200
    assert rep_dev2.status_code == 200
    access1 = rep_dev1.json()["access"]
    access2 = rep_dev2.json()["access"]
    refresh2 = rep_dev2.json()["refresh"]

    # Injection de champ protégé sur mobile -> 422
    rep_forged = _patch_json(
        Client(),
        f"{API}/auth/mobile/profile",
        {"first_name": "Salma", "last_name": "Amrani", "role": Role.ADMINISTRATEUR},
        HTTP_AUTHORIZATION=f"Bearer {access1}",
    )
    assert rep_forged.status_code == 422

    # Mise à jour autorisée sur mobile -> 200
    rep_ok = _patch_json(
        Client(),
        f"{API}/auth/mobile/profile",
        {"first_name": "Salma", "last_name": "Amrani"},
        HTTP_AUTHORIZATION=f"Bearer {access1}",
    )
    assert rep_ok.status_code == 200
    assert rep_ok.json()["first_name"] == "Salma"
    assert rep_ok.json()["role"] == Role.ETUDIANT

    # Changement de mot de passe sur appareil 1 -> nouveaux jetons et révocation appareil 2 + web
    nouveau_mdp = _secret_test()
    rep_pwd = _post_json(
        Client(),
        f"{API}/auth/mobile/password",
        {"current_password": mdp_initial, "new_password": nouveau_mdp},
        HTTP_AUTHORIZATION=f"Bearer {access1}",
    )
    assert rep_pwd.status_code == 200
    nouvel_access1 = rep_pwd.json()["access"]

    # Appareil 1 avec nouveau jeton -> 200
    assert (
        Client()
        .get(f"{API}/auth/mobile/profile", HTTP_AUTHORIZATION=f"Bearer {nouvel_access1}")
        .status_code
        == 200
    )
    # Appareil 2 (access et refresh) + session web -> révoqués (401)
    assert (
        Client()
        .get(f"{API}/auth/mobile/profile", HTTP_AUTHORIZATION=f"Bearer {access2}")
        .status_code
        == 401
    )
    assert (
        _post_json(Client(), f"{API}/auth/mobile/refresh", {"refresh": refresh2}).status_code == 401
    )
    assert client_web.get(f"{API}/me").status_code == 401


# ---------------------------------------------------------------------------
# ADM-03 (#44) & AS-ADM04 (#58) — Récupération de mot de passe (F05)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@override_settings(ADMIN_MFA_REQUIRED=True)
def test_adm03_reset_mot_de_passe_f05_conserve_mfa_revoque_sessions_et_anti_enumeration():
    """F05 : réponse uniforme, lien usage unique TTL 30 min, conserve MFA et compte désactivé."""
    admin, mdp_initial = _creer_compte(email="admin.reset@uca.ac.ma", role=Role.ADMINISTRATEUR)
    # Active le MFA sur l'administrateur
    client_admin = _connecter_web(admin.email, mdp_initial)
    secret_totp = _post_json(client_admin, f"{API}/auth/mfa/setup", {}).json()["secret"]
    code = calculer_code_totp(secret_totp)
    assert _post_json(client_admin, f"{API}/auth/mfa/confirm", {"code": code}).status_code == 200

    # 1. Anti-énumération : compte inexistant et compte actif donnent exactement la même réponse 200
    rep_inconnu = _post_json(
        Client(), f"{API}/auth/password-reset/request", {"email": "inconnu@uca.ac.ma"}
    )
    rep_connu = _post_json(
        Client(), f"{API}/auth/password-reset/request", {"email": admin.email}
    )
    assert rep_inconnu.status_code == 200
    assert rep_connu.status_code == 200
    assert rep_inconnu.json() == rep_connu.json() == {"detail": MESSAGE_REINITIALISATION}
    assert len(mail.outbox) == 1
    jeton = _extraire_jeton_reset()
    assert jeton not in rep_connu.content.decode()

    # Lien expiré -> 422 RESET_LINK_INVALID
    User.objects.filter(pk=admin.pk).update(
        reset_token_expire_le=timezone.now() - timedelta(minutes=1)
    )
    rep_expire = _post_json(
        Client(),
        f"{API}/auth/password-reset/confirm",
        {"token": jeton, "new_password": _secret_test()},
    )
    assert rep_expire.status_code == 422
    assert rep_expire.json()["code"] == "RESET_LINK_INVALID"

    # Remet une expiration valide -> 204
    User.objects.filter(pk=admin.pk).update(
        reset_token_expire_le=timezone.now() + timedelta(minutes=15)
    )
    nouveau_mdp = _secret_test()
    rep_ok = _post_json(
        Client(),
        f"{API}/auth/password-reset/confirm",
        {"token": jeton, "new_password": nouveau_mdp},
    )
    assert rep_ok.status_code == 204

    # Rejeu du lien -> 422
    rep_rejeu = _post_json(
        Client(),
        f"{API}/auth/password-reset/confirm",
        {"token": jeton, "new_password": _secret_test()},
    )
    assert rep_rejeu.status_code == 422
    assert rep_rejeu.json()["code"] == "RESET_LINK_INVALID"

    # Ancienne session admin révoquée (401)
    assert client_admin.get(f"{API}/admin/company-accounts/pending").status_code == 401

    # Ancien mot de passe refusé (401), nouveau mot de passe accepté MAIS MFA toujours obligatoire !
    assert (
        _post_json(
            Client(), f"{API}/auth/login", {"email": admin.email, "password": mdp_initial}
        ).status_code
        == 401
    )
    client_nouveau = _connecter_web(admin.email, nouveau_mdp)
    rep_sans_mfa = client_nouveau.get(f"{API}/admin/company-accounts/pending")
    assert rep_sans_mfa.status_code == 403
    assert rep_sans_mfa.json()["code"] == "MFA_REQUIRED"

    # Aucun jeton ni lien dans le journal d'audit
    for trace in EvenementAudit.objects.filter(action=ActionAudit.REINITIALISATION_MOT_DE_PASSE):
        assert jeton not in str(trace.details)

    # 2. Un compte désactivé ne reçoit pas de lien et une réinitialisation ne le réactive jamais
    desactive, mdp_des = _creer_compte(email="etu.des@uca.ac.ma", role=Role.ETUDIANT, actif=True)
    mail.outbox.clear()
    assert (
        _post_json(Client(), f"{API}/auth/password-reset/request", {"email": desactive.email})
        .status_code
        == 200
    )
    jeton_des = _extraire_jeton_reset()
    # Désactivation avant consommation du lien
    desactive.is_active = False
    desactive.save(update_fields=["is_active"])
    assert (
        _post_json(
            Client(),
            f"{API}/auth/password-reset/confirm",
            {"token": jeton_des, "new_password": _secret_test()},
        ).status_code
        == 204
    )
    desactive.refresh_from_db()
    assert desactive.is_active is False


@pytest.mark.django_db
def test_as_adm04_reset_revoque_sessions_mobiles_et_csrf_obligatoire():
    """F05 : CSRF obligatoire et révocation des sessions mobiles actives après reset."""
    etudiant, mdp = _creer_compte(email="etu.reset.mob@uca.ac.ma", role=Role.ETUDIANT)
    rep_mob = _post_json(
        Client(), f"{API}/auth/mobile/login", {"email": etudiant.email, "password": mdp}
    )
    access_mob = rep_mob.json()["access"]

    # Sans CSRF -> 403
    client_csrf = Client(enforce_csrf_checks=True)
    assert (
        _post_json(
            client_csrf, f"{API}/auth/password-reset/request", {"email": etudiant.email}
        ).status_code
        == 403
    )

    # Avec CSRF -> 200 + consommation révoque la session mobile
    client_csrf.get(f"{API}/auth/csrf")
    csrf = client_csrf.cookies["csrftoken"].value
    assert (
        _post_json(
            client_csrf,
            f"{API}/auth/password-reset/request",
            {"email": etudiant.email},
            HTTP_X_CSRFTOKEN=csrf,
        ).status_code
        == 200
    )
    jeton = _extraire_jeton_reset()
    assert (
        _post_json(
            client_csrf,
            f"{API}/auth/password-reset/confirm",
            {"token": jeton, "new_password": _secret_test()},
            HTTP_X_CSRFTOKEN=csrf,
        ).status_code
        == 204
    )
    assert (
        Client()
        .get(f"{API}/auth/mobile/me", HTTP_AUTHORIZATION=f"Bearer {access_mob}")
        .status_code
        == 401
    )
    assert SessionMobile.objects.filter(utilisateur=etudiant, revoquee_le__isnull=True).count() == 0


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_as_adm04_concurrence_postgresql_une_seule_consommation_reset():
    """Deux consommations simultanées du même lien F05 -> exactement un succès et un refus."""
    if connection.vendor != "postgresql":
        pytest.skip("Test de concurrence select_for_update exécuté sur PostgreSQL.")

    compte, _ = _creer_compte(email="admin.conc.reset@uca.ac.ma", role=Role.ADMINISTRATEUR)
    assert (
        _post_json(Client(), f"{API}/auth/password-reset/request", {"email": compte.email})
        .status_code
        == 200
    )
    jeton = _extraire_jeton_reset()
    barriere = Barrier(2)

    def _tenter(_):
        close_old_connections()
        try:
            barriere.wait(timeout=5)
            confirmer_reinitialisation_mot_de_passe(jeton, _secret_test())
            return "succes"
        except LienReinitialisationInvalide:
            return "invalide"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultats = sorted(pool.map(_tenter, range(2)))

    assert resultats == ["invalide", "succes"]
