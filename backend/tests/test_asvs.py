"""Tests de vérification des exigences OWASP ASVS 5.0 (niveau 2).

Chaque test est rattaché à une sous-section ASVS 5.0 documentée dans
``docs/conception/exigences-asvs.md`` et couvre le périmètre livré
(socle API/configuration, inscription F01, session web F02, JWT mobile).
"""

import base64
import importlib.util
import json
import logging
import re
import secrets
from pathlib import Path
from uuid import uuid4

import jwt
import pytest
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.sessions.models import Session
from django.core import mail
from django.core.exceptions import ImproperlyConfigured
from django.test import Client
from django.urls import path
from rest_framework.test import APIClient

from apps.accounts.models import Role
from apps.accounts.services import hacher_jeton
from apps.core.exceptions import csrf_failure

User = get_user_model()
API = "/api/v1"
MOBILE_API = f"{API}/auth/mobile"


def _vue_erreur_interne(request):
    raise RuntimeError("secret-interne-ne-doit-pas-fuiter")


urlpatterns = [
    path("erreur-interne-asvs/", _vue_erreur_interne),
]


def _secret_test() -> str:
    return secrets.token_urlsafe(24)


def _creer_etudiant(email="asvs.etudiant@uca.ac.ma", actif=True, role=Role.ETUDIANT):
    secret = _secret_test()
    compte = User.objects.create_user(
        username=email,
        email=email,
        first_name="Amina",
        last_name="Exemple",
        password=secret,
        role=role,
        is_active=actif,
    )
    return compte, secret


def _inscrire(client, email="asvs.inscription@uca.ac.ma", secret=None, **extra):
    donnees = {
        "email": email,
        "first_name": "Amina",
        "last_name": "Exemple",
        "password": secret if secret is not None else _secret_test(),
    }
    donnees.update(extra)
    return client.post(
        f"{MOBILE_API}/register/student",
        donnees,
        content_type="application/json",
    )


def _connexion_web(client, email, secret, **entetes):
    return client.post(
        f"{API}/auth/login",
        {"email": email, "password": secret},
        content_type="application/json",
        **entetes,
    )


def _connexion_mobile(client, email, secret):
    return client.post(
        f"{MOBILE_API}/login",
        {"email": email, "password": secret},
        format="json",
    )


def _extraire_jeton_email() -> str:
    corps = mail.outbox[-1].body
    correspondance = re.search(r"#token=([A-Za-z0-9_-]+)", corps)
    assert correspondance is not None
    return correspondance.group(1)


def _charger_settings_isoles():
    chemin = Path(settings.BASE_DIR) / "config" / "settings.py"
    spec = importlib.util.spec_from_file_location("_asvs_settings_test", chemin)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# ---------------------------------------------------------------------------
# V2 — Validation et logique métier (V2.2, V2.4)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize(
    "champ_interdit",
    [
        {"is_staff": True},
        {"is_superuser": True},
        {"is_active": True},
        {"en_attente_confirmation": False},
        {"groups": [1]},
        {"user_permissions": [1]},
        {"id": 999},
    ],
)
def test_v2_2_affectation_de_masse_refusee_inscription(client, champ_interdit):
    email = "bopla.asvs@uca.ac.ma"
    reponse = _inscrire(client, email=email, **champ_interdit)
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"
    assert not User.objects.filter(email=email).exists()


@pytest.mark.django_db
@pytest.mark.parametrize(
    "email_invalide",
    [
        "etudiant@uca.ac.ma.evil.example",
        "etudiant@evil-uca.ac.ma",
        "etudiant@sub.uca.ac.ma",
        "etudiant@uca.ac.ma\r\nBcc:attaquant@example.org",
        "",
        f"{'a' * 145}@uca.ac.ma",
    ],
)
def test_v2_2_adresses_email_invalides_ou_trompeuses_refusees(client, email_invalide):
    reponse = _inscrire(client, email=email_invalide)
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"


@pytest.mark.django_db
def test_v2_4_limite_debit_confirmation(client):
    for _ in range(10):
        reponse = client.post(
            f"{API}/auth/register/student/confirm",
            {"token": "jeton-inconnu-asvs"},
            content_type="application/json",
        )
        assert reponse.status_code == 422

    bloquee = client.post(
        f"{API}/auth/register/student/confirm",
        {"token": "jeton-inconnu-asvs"},
        content_type="application/json",
    )
    assert bloquee.status_code == 429
    assert bloquee.json()["code"] == "THROTTLED"
    assert int(bloquee["Retry-After"]) > 0


@pytest.mark.django_db
def test_v2_4_usurpation_x_forwarded_for_ne_contourne_pas_le_debit(client):
    """Avec NUM_PROXIES=1, seule l'IP ajoutée par le proxy de confiance est retenue."""
    assert settings.REST_FRAMEWORK["NUM_PROXIES"] == 1
    compte, _ = _creer_etudiant(email="xff.asvs@uca.ac.ma")
    mauvais = _secret_test()

    for indice in range(5):
        # L'attaquant change le préfixe X-Forwarded-For, le proxy ajoute l'IP réelle à droite.
        entete_xff = f"198.51.100.{indice + 1}, 203.0.113.42"
        reponse = _connexion_web(client, compte.email, mauvais, HTTP_X_FORWARDED_FOR=entete_xff)
        assert reponse.status_code == 401

    bloquee = _connexion_web(
        client,
        compte.email,
        mauvais,
        HTTP_X_FORWARDED_FOR="198.51.100.99, 203.0.113.42",
    )
    assert bloquee.status_code == 429
    assert bloquee.json()["code"] == "THROTTLED"


# ---------------------------------------------------------------------------
# V3 — Sécurité front-end web, cookies, en-têtes et origines (V3.3, V3.4, V3.5)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_v3_3_attributs_cookies_session_et_csrf(client):
    assert settings.SESSION_COOKIE_HTTPONLY is True
    assert settings.SESSION_COOKIE_SAMESITE == "Lax"
    assert settings.CSRF_COOKIE_SAMESITE == "Lax"
    assert settings.SESSION_COOKIE_SECURE is True
    assert settings.CSRF_COOKIE_SECURE is True

    compte, secret = _creer_etudiant(email="cookies.asvs@uca.ac.ma")
    reponse = _connexion_web(client, compte.email, secret)
    assert reponse.status_code == 200

    cookie_session = reponse.cookies[settings.SESSION_COOKIE_NAME]
    assert cookie_session["httponly"] is True
    assert cookie_session["samesite"] == "Lax"
    assert cookie_session["secure"] is True
    assert int(cookie_session["max-age"]) == 8 * 60 * 60

    reponse_csrf = client.get(f"{API}/auth/csrf")
    assert reponse_csrf.status_code == 204
    cookie_csrf = reponse_csrf.cookies[settings.CSRF_COOKIE_NAME]
    assert cookie_csrf["samesite"] == "Lax"
    assert cookie_csrf["secure"] is True


def test_v3_4_entetes_securite_navigateur_et_hsts(settings):
    client = APIClient()
    reponse = client.get("/api/health/")
    assert reponse["X-Frame-Options"] == "DENY"
    assert reponse["X-Content-Type-Options"] == "nosniff"
    assert reponse["Referrer-Policy"] == "same-origin"
    assert reponse["Cross-Origin-Opener-Policy"] == "same-origin"

    settings.SECURE_HSTS_SECONDS = 31536000
    settings.SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    # Nouveau client afin que SecurityMiddleware recharge les réglages HSTS modifiés.
    reponse_https = APIClient().get("/api/health/", secure=True)
    hsts = reponse_https["Strict-Transport-Security"]
    assert "max-age=31536000" in hsts
    assert "includeSubDomains" in hsts


def test_v3_5_cors_ferme_par_defaut_et_refuse_origine_externe():
    assert settings.CORS_ALLOWED_ORIGINS == []
    assert not getattr(settings, "CORS_ALLOW_ALL_ORIGINS", False)

    client = APIClient()
    reponse_get = client.get("/api/health/", HTTP_ORIGIN="https://attaquant.example")
    assert "Access-Control-Allow-Origin" not in reponse_get
    assert "Access-Control-Allow-Credentials" not in reponse_get

    reponse_options = client.options(
        "/api/health/",
        HTTP_ORIGIN="https://attaquant.example",
        HTTP_ACCESS_CONTROL_REQUEST_METHOD="GET",
    )
    assert "Access-Control-Allow-Origin" not in reponse_options


@pytest.mark.django_db
def test_v3_5_csrf_exige_sur_toutes_les_ecritures_web_sans_fuite_de_raison():
    client = Client(enforce_csrf_checks=True)
    compte, secret = _creer_etudiant(email="csrf.asvs@uca.ac.ma")

    # 1. Inscription entreprise sans jeton CSRF -> 403 CSRF_FAILED avant validation.
    sans_csrf_inscription = client.post(
        f"{API}/auth/register/company", {}, content_type="application/json"
    )
    assert sans_csrf_inscription.status_code == 403
    assert sans_csrf_inscription.json() == {
        "detail": "Vérification CSRF échouée.",
        "code": "CSRF_FAILED",
    }

    # 2. Confirmation avec jeton CSRF forgé -> 403 CSRF_FAILED
    faux_csrf_confirmation = client.post(
        f"{API}/auth/register/student/confirm",
        {"token": "jeton-fictif"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN="jeton-csrf-invalide",
    )
    assert faux_csrf_confirmation.status_code == 403
    assert faux_csrf_confirmation.json()["code"] == "CSRF_FAILED"

    # 3. Connexion avec CSRF valide, puis déconnexion sans CSRF -> 403 CSRF_FAILED
    assert client.get(f"{API}/auth/csrf").status_code == 204
    jeton_csrf = client.cookies[settings.CSRF_COOKIE_NAME].value
    assert (
        _connexion_web(client, compte.email, secret, HTTP_X_CSRFTOKEN=jeton_csrf).status_code == 200
    )

    deconnexion_sans_csrf = client.post(f"{API}/auth/logout")
    assert deconnexion_sans_csrf.status_code == 403
    assert deconnexion_sans_csrf.json()["code"] == "CSRF_FAILED"

    # 4. La vue csrf_failure ne révèle jamais le motif interne ``reason``.
    reponse_directe = csrf_failure(None, reason="CSRF cookie not set (detail interne)")
    assert reponse_directe.status_code == 403
    corps = json.loads(reponse_directe.content)
    assert corps == {"detail": "Vérification CSRF échouée.", "code": "CSRF_FAILED"}
    assert "detail interne" not in reponse_directe.content.decode()


# ---------------------------------------------------------------------------
# V4 — API et services web (V4.1, V4.2)
# ---------------------------------------------------------------------------


def test_v4_1_browsable_api_desactivee_et_json_uniquement():
    assert settings.REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"] == [
        "rest_framework.renderers.JSONRenderer",
    ]
    client = APIClient()
    reponse = client.get("/api/health/", HTTP_ACCEPT="text/html")
    assert reponse.status_code == 406
    assert reponse["Content-Type"].startswith("application/json")
    assert reponse.json()["code"] == "NOT_ACCEPTABLE"
    assert b"<html" not in reponse.content.lower()


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("methode", "url"),
    [
        ("post", "/api/health/"),
        ("put", "/api/health/"),
        ("delete", "/api/health/"),
        ("get", f"{API}/auth/register/company"),
        ("get", f"{API}/auth/register/student/confirm"),
        ("get", f"{API}/auth/login"),
        ("get", f"{MOBILE_API}/register/student"),
        ("get", f"{MOBILE_API}/login"),
        ("get", f"{MOBILE_API}/refresh"),
        ("get", f"{MOBILE_API}/logout"),
    ],
)
def test_v4_1_methodes_http_non_autorisees_refusees(client, methode, url):
    """Interdit notamment les appels GET qui exposeraient des identifiants en URL."""
    reponse = getattr(client, methode)(url)
    assert reponse.status_code == 405
    assert reponse.json()["code"] == "METHOD_NOT_ALLOWED"


@pytest.mark.django_db
def test_v4_1_deconnexion_en_get_refusee_meme_authentifie(client):
    """Une déconnexion ne doit jamais s'effectuer en GET (protection anti-CSRF/préchargement)."""
    compte, secret = _creer_etudiant(email="logout.get.asvs@uca.ac.ma")
    assert _connexion_web(client, compte.email, secret).status_code == 200

    reponse = client.get(f"{API}/auth/logout")
    assert reponse.status_code == 405
    assert reponse.json()["code"] == "METHOD_NOT_ALLOWED"
    # La session doit rester intacte après une tentative en GET.
    assert client.get(f"{API}/me").status_code == 200


@pytest.mark.django_db
@pytest.mark.parametrize(
    "url",
    [
        f"{API}/auth/register/company",
        f"{API}/auth/register/student/confirm",
        f"{API}/auth/login",
        f"{MOBILE_API}/register/student",
        f"{MOBILE_API}/login",
        f"{MOBILE_API}/refresh",
        f"{MOBILE_API}/logout",
    ],
)
@pytest.mark.parametrize(
    "content_type",
    ["application/x-www-form-urlencoded", "text/plain", "application/xml"],
)
def test_v4_2_types_de_contenu_non_json_refuses(client, url, content_type):
    reponse = client.post(url, "donnees=brutes", content_type=content_type)
    assert reponse.status_code == 415
    assert reponse.json()["code"] == "UNSUPPORTED_MEDIA_TYPE"


# ---------------------------------------------------------------------------
# V6 — Authentification (V6.2, V6.3, V6.4)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize(
    "secret_invalide",
    [
        "Court12345!",  # 11 caractères (< 12)
        "123456789012",  # purement numérique et commun
        "482910384756",  # purement numérique (12 chiffres)
        "password1234",  # mot de passe courant (liste Django)
        "pwd.asvs@uca.ac.ma",  # trop proche de l'adresse e-mail du compte
        "a" * 129,  # dépasse la borne maximale (128 caractères)
    ],
)
def test_v6_2_politique_mot_de_passe_refuse_valeurs_faibles(client, secret_invalide):
    reponse = _inscrire(client, email="pwd.asvs@uca.ac.ma", secret=secret_invalide)
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"
    assert "password" in reponse.json()["errors"]
    assert not User.objects.filter(email="pwd.asvs@uca.ac.ma").exists()


@pytest.mark.django_db
def test_v6_2_phrase_secrete_longue_espaces_et_unicode_sans_troncature(client):
    """ASVS V6.2 : accepter >= 64 car., préserver espaces/Unicode, aucune troncature à 72 octets."""
    prefixe = "  Forêt d'automne à Marrakech — café brûlant et étoiles filantes "
    phrase_96 = f"{prefixe}{'9' * (96 - len(prefixe) - 1)}A"
    variante_fin = f"{phrase_96[:-1]}B"
    assert len(phrase_96) == 96

    reponse = _inscrire(client, email="phrase.asvs@uca.ac.ma", secret=phrase_96)
    assert reponse.status_code == 201

    utilisateur = User.objects.get(email="phrase.asvs@uca.ac.ma")
    assert utilisateur.password.startswith("argon2$")
    assert utilisateur.check_password(phrase_96) is True
    # Les espaces en début/fin ne doivent pas être supprimés (trim_whitespace=False).
    assert utilisateur.check_password(phrase_96.strip()) is False
    # Aucune troncature au-delà de 72 octets.
    assert utilisateur.check_password(variante_fin) is False


@pytest.mark.django_db
def test_v6_3_compte_desactive_par_admin_non_reactive_par_confirmation(client):
    compte, _ = _creer_etudiant(email="desactive.asvs@uca.ac.ma", actif=False)
    jeton_brut = secrets.token_urlsafe(32)
    compte.en_attente_confirmation = False
    compte.confirmation_token_hash = hacher_jeton(jeton_brut)
    compte.save(update_fields=["en_attente_confirmation", "confirmation_token_hash"])

    reponse = client.post(
        f"{API}/auth/register/student/confirm",
        {"token": jeton_brut},
        content_type="application/json",
    )
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "CONFIRMATION_LINK_INVALID"
    compte.refresh_from_db()
    assert compte.is_active is False


@pytest.mark.django_db
def test_v6_4_lien_confirmation_utilise_fragment_et_https_hors_debug(client):
    assert _inscrire(client, email="lien.asvs@uca.ac.ma").status_code == 201
    corps_email = mail.outbox[-1].body
    assert "https://" in corps_email
    assert "/confirmation#token=" in corps_email
    assert "?token=" not in corps_email


# ---------------------------------------------------------------------------
# V7 — Gestion de session (V7.2, V7.3, V7.4)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_v7_2_rotation_session_et_csrf_a_la_connexion_anti_fixation():
    client = Client(enforce_csrf_checks=True)
    compte, secret = _creer_etudiant(email="fixation.asvs@uca.ac.ma")

    # Simule une session anonyme préexistante (scénario de fixation de session).
    session_anonyme = client.session
    session_anonyme["trace_anonyme"] = "avant-connexion"
    session_anonyme.save()
    ancien_session_id = session_anonyme.session_key
    assert ancien_session_id is not None

    assert client.get(f"{API}/auth/csrf").status_code == 204
    ancien_csrf = client.cookies[settings.CSRF_COOKIE_NAME].value

    connexion = _connexion_web(client, compte.email, secret, HTTP_X_CSRFTOKEN=ancien_csrf)
    assert connexion.status_code == 200

    nouveau_session_id = client.cookies[settings.SESSION_COOKIE_NAME].value
    nouveau_csrf = client.cookies[settings.CSRF_COOKIE_NAME].value
    assert nouveau_session_id != ancien_session_id
    assert nouveau_csrf != ancien_csrf
    assert not Session.objects.filter(session_key=ancien_session_id).exists()


def test_v7_3_duree_session_web_bornee_a_8_heures():
    assert settings.SESSION_COOKIE_AGE == 8 * 60 * 60


@pytest.mark.django_db
def test_v7_4_deconnexion_detruit_session_en_base_et_bloque_rejeu_cookie(client):
    compte, secret = _creer_etudiant(email="rejeu.asvs@uca.ac.ma")
    assert _connexion_web(client, compte.email, secret).status_code == 200
    session_id_vole = client.cookies[settings.SESSION_COOKIE_NAME].value
    assert Session.objects.filter(session_key=session_id_vole).exists()

    assert client.post(f"{API}/auth/logout").status_code == 204
    assert not Session.objects.filter(session_key=session_id_vole).exists()

    # Rejouer l'ancien cookie de session depuis un autre client doit échouer en 401.
    client_attaquant = Client()
    client_attaquant.cookies[settings.SESSION_COOKIE_NAME] = session_id_vole
    rejeu = client_attaquant.get(f"{API}/me")
    assert rejeu.status_code == 401
    assert rejeu.json()["code"] == "NOT_AUTHENTICATED"


# ---------------------------------------------------------------------------
# V8 — Autorisation (V8.2, V8.3)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_v8_2_isolation_stricte_session_web_et_jwt_mobile():
    compte, secret = _creer_etudiant(email="isolation.asvs@uca.ac.ma")

    # 1. Cookie de session web refusé sur la route mobile.
    client_web = Client()
    assert _connexion_web(client_web, compte.email, secret).status_code == 200
    assert client_web.get(f"{MOBILE_API}/me").status_code == 401

    # 2. Jeton Bearer mobile refusé sur toutes les routes web protégées.
    client_mobile = APIClient()
    connexion = _connexion_mobile(client_mobile, compte.email, secret)
    assert connexion.status_code == 200
    entete_bearer = {"HTTP_AUTHORIZATION": f"Bearer {connexion.data['access']}"}

    assert client_mobile.get(f"{API}/me", **entete_bearer).status_code == 401
    assert client_mobile.get(f"{API}/student/me", **entete_bearer).status_code == 401
    assert client_mobile.post(f"{API}/auth/logout", **entete_bearer).status_code == 401


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("methode", "url"),
    [
        ("get", f"{API}/me"),
        ("get", f"{API}/student/me"),
        ("post", f"{API}/auth/logout"),
        ("get", f"{MOBILE_API}/me"),
    ],
)
def test_v8_3_routes_protegees_refusent_anonyme(client, methode, url):
    reponse = getattr(client, methode)(url)
    assert reponse.status_code == 401
    assert reponse.json()["code"] == "NOT_AUTHENTICATED"


# ---------------------------------------------------------------------------
# V9 — Jetons autonomes JWT (V9.1, V9.2)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_v9_1_jwt_algorithme_none_signature_invalide_et_algorithme_different_refuses():
    compte, secret = _creer_etudiant(email="jwt.v91@uca.ac.ma")
    client = APIClient()
    connexion = _connexion_mobile(client, compte.email, secret)
    assert connexion.status_code == 200
    access_valide = connexion.data["access"]
    payload = jwt.decode(
        access_valide,
        settings.SECRET_KEY,
        algorithms=["HS256"],
        audience="plateforme-pfe-mobile",
        issuer="plateforme-pfe",
    )

    # 1. Jeton non signé (alg: none)
    entete_none = base64.urlsafe_b64encode(
        json.dumps({"alg": "none", "typ": "JWT"}).encode()
    ).rstrip(b"=")
    corps_b64 = base64.urlsafe_b64encode(json.dumps(payload).encode()).rstrip(b"=")
    jeton_none = f"{entete_none.decode()}.{corps_b64.decode()}."

    # 2. Jeton signé avec une autre clé secrète
    jeton_fausse_cle = jwt.encode(payload, secrets.token_urlsafe(32), algorithm="HS256")

    # 3. Jeton signé avec un algorithme non autorisé (HS512 au lieu de HS256)
    jeton_hs512 = jwt.encode(payload, settings.SECRET_KEY, algorithm="HS512")

    # 4. Charge utile altérée après signature
    parties = access_valide.split(".")
    payload_altere = {**payload, "user_id": compte.pk + 1}
    corps_altere = base64.urlsafe_b64encode(json.dumps(payload_altere).encode()).rstrip(b"=")
    jeton_altere = f"{parties[0]}.{corps_altere.decode()}.{parties[2]}"

    for jeton_forge in (jeton_none, jeton_fausse_cle, jeton_hs512, jeton_altere):
        reponse = client.get(f"{MOBILE_API}/me", HTTP_AUTHORIZATION=f"Bearer {jeton_forge}")
        assert reponse.status_code == 401


@pytest.mark.django_db
def test_v9_2_jwt_claims_iss_aud_sid_et_type_valides():
    assert settings.SIMPLE_JWT["ALGORITHM"] == "HS256"
    assert settings.SIMPLE_JWT["ISSUER"] == "plateforme-pfe"
    assert settings.SIMPLE_JWT["AUDIENCE"] == "plateforme-pfe-mobile"

    compte, secret = _creer_etudiant(email="jwt.v92@uca.ac.ma")
    client = APIClient()
    connexion = _connexion_mobile(client, compte.email, secret)
    assert connexion.status_code == 200
    access_valide = connexion.data["access"]

    payload = jwt.decode(
        access_valide,
        settings.SECRET_KEY,
        algorithms=["HS256"],
        audience="plateforme-pfe-mobile",
        issuer="plateforme-pfe",
    )
    assert payload["iss"] == "plateforme-pfe"
    assert payload["aud"] == "plateforme-pfe-mobile"
    assert "sid" in payload and "jti" in payload and "exp" in payload and "iat" in payload

    # Mauvais émetteur, mauvaise audience, sid absent, sid malformé, sid inexistant -> 401
    variantes_invalides = [
        {**payload, "iss": "autre-emetteur"},
        {**payload, "aud": "autre-audience"},
        {cle: val for cle, val in payload.items() if cle != "sid"},
        {**payload, "sid": "pas-un-uuid"},
        {**payload, "sid": str(uuid4())},
    ]
    for payload_invalide in variantes_invalides:
        jeton = jwt.encode(payload_invalide, settings.SECRET_KEY, algorithm="HS256")
        reponse = client.get(f"{MOBILE_API}/me", HTTP_AUTHORIZATION=f"Bearer {jeton}")
        assert reponse.status_code == 401

    # Un jeton d'accès ne peut jamais servir sur /refresh ni /logout.
    assert (
        client.post(
            f"{MOBILE_API}/refresh", {"refresh": access_valide}, format="json"
        ).status_code
        == 401
    )
    assert (
        client.post(
            f"{MOBILE_API}/logout", {"refresh": access_valide}, format="json"
        ).status_code
        == 401
    )


# ---------------------------------------------------------------------------
# V11 — Cryptographie (V11.4)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_v11_4_argon2id_et_entropie_jeton_confirmation(client):
    assert _inscrire(client, email="crypto.asvs@uca.ac.ma").status_code == 201
    utilisateur = User.objects.get(email="crypto.asvs@uca.ac.ma")
    jeton = _extraire_jeton_email()

    assert utilisateur.password.startswith("argon2$argon2id$")
    # secrets.token_urlsafe(32) produit 256 bits d'entropie (>= 43 caractères base64url).
    assert len(jeton) >= 43
    # Stockage en empreinte SHA-256 hexadécimale (64 caractères), jamais en clair.
    assert len(utilisateur.confirmation_token_hash) == 64
    assert utilisateur.confirmation_token_hash == hacher_jeton(jeton)


# ---------------------------------------------------------------------------
# V13 — Configuration (V13.2, V13.3, V13.4)
# ---------------------------------------------------------------------------


def test_v13_4_documentation_api_desactivee_par_defaut(client):
    assert settings.API_DOCS_ENABLED is False
    assert client.get("/api/schema/").status_code == 404
    assert client.get("/api/docs/").status_code == 404


def test_v13_4_debug_desactive_et_host_forge_refuse(client):
    assert settings.DEBUG is False
    reponse = client.get("/api/health/", HTTP_HOST="attaquant.example")
    assert reponse.status_code == 400


@pytest.mark.parametrize(
    ("variables", "supprimer"),
    [
        ({}, ["DJANGO_SECRET_KEY"]),
        ({"DJANGO_EMAIL_BACKEND": "django.core.mail.backends.console.EmailBackend"}, []),
        (
            {
                "DJANGO_EMAIL_BACKEND": "django.core.mail.backends.filebased.EmailBackend",
            },
            ["DJANGO_EMAIL_FILE_PATH"],
        ),
        (
            {
                "DJANGO_DEBUG": "False",
                "DJANGO_EMAIL_BACKEND": "django.core.mail.backends.smtp.EmailBackend",
            },
            ["PUBLIC_WEB_URL"],
        ),
        ({"DJANGO_DEBUG": "False", "PUBLIC_WEB_URL": "http://pfe.example.org"}, []),
        (
            {
                "DJANGO_DEBUG": "False",
                "PUBLIC_WEB_URL": "https://" + "utilisateur@pfe.example.org",
            },
            [],
        ),
        ({"DJANGO_DEBUG": "False", "PUBLIC_WEB_URL": "https://pfe.example.org?param=1"}, []),
        ({"DJANGO_DEBUG": "False", "PUBLIC_WEB_URL": "https://pfe.example.org#frag"}, []),
    ],
)
def test_v13_2_configuration_dangereuse_refusee_au_demarrage(monkeypatch, variables, supprimer):
    monkeypatch.setenv("DJANGO_READ_DOT_ENV", "False")
    monkeypatch.setenv("DJANGO_SECRET_KEY", secrets.token_urlsafe(50))
    monkeypatch.delenv("PUBLIC_WEB_URL", raising=False)
    monkeypatch.delenv("DJANGO_EMAIL_BACKEND", raising=False)
    monkeypatch.delenv("DJANGO_EMAIL_FILE_PATH", raising=False)
    for cle, valeur in variables.items():
        monkeypatch.setenv(cle, valeur)
    for cle in supprimer:
        monkeypatch.delenv(cle, raising=False)

    with pytest.raises(ImproperlyConfigured):
        _charger_settings_isoles()


# ---------------------------------------------------------------------------
# V14 — Protection des données (V14.2)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_v14_2_cache_control_no_store_sur_toutes_routes_authentification_et_profil(client):
    assert client.get(f"{API}/auth/csrf")["Cache-Control"] == "no-store"

    secret = _secret_test()
    inscription = _inscrire(client, email="cache.asvs@uca.ac.ma", secret=secret)
    assert inscription.status_code == 201
    assert inscription["Cache-Control"] == "no-store"

    jeton = _extraire_jeton_email()
    confirmation = client.post(
        f"{API}/auth/register/student/confirm",
        {"token": jeton},
        content_type="application/json",
    )
    assert confirmation.status_code == 204
    assert confirmation["Cache-Control"] == "no-store"

    connexion = _connexion_web(client, "cache.asvs@uca.ac.ma", secret)
    assert connexion.status_code == 200
    assert connexion["Cache-Control"] == "no-store"

    assert client.get(f"{API}/me")["Cache-Control"] == "no-store"
    assert client.get(f"{API}/student/me")["Cache-Control"] == "no-store"

    deconnexion = client.post(f"{API}/auth/logout")
    assert deconnexion.status_code == 204
    assert deconnexion["Cache-Control"] == "no-store"

    # Parcours mobile complet
    client_mobile = APIClient()
    m_login = _connexion_mobile(client_mobile, "cache.asvs@uca.ac.ma", secret)
    assert m_login.status_code == 200
    assert m_login["Cache-Control"] == "no-store"

    m_me = client_mobile.get(
        f"{MOBILE_API}/me", HTTP_AUTHORIZATION=f"Bearer {m_login.data['access']}"
    )
    assert m_me.status_code == 200
    assert m_me["Cache-Control"] == "no-store"

    m_refresh = client_mobile.post(
        f"{MOBILE_API}/refresh", {"refresh": m_login.data["refresh"]}, format="json"
    )
    assert m_refresh.status_code == 200
    assert m_refresh["Cache-Control"] == "no-store"

    m_logout = client_mobile.post(
        f"{MOBILE_API}/logout", {"refresh": m_refresh.data["refresh"]}, format="json"
    )
    assert m_logout.status_code == 204
    assert m_logout["Cache-Control"] == "no-store"


@pytest.mark.django_db
def test_v14_2_me_nexpose_aucun_champ_sensible(client):
    compte, secret = _creer_etudiant(email="champs.asvs@uca.ac.ma")
    assert _connexion_web(client, compte.email, secret).status_code == 200

    champs_attendus = {"id", "email", "first_name", "last_name", "role"}
    for url in (f"{API}/me", f"{API}/student/me"):
        corps = client.get(url).json()
        assert set(corps.keys()) == champs_attendus


# ---------------------------------------------------------------------------
# V16 — Journalisation et gestion des erreurs (V16.2, V16.3, V16.4, V16.5)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_v16_2_journal_authentification_web_sans_secrets_ni_injection_crlf(client, caplog):
    compte, secret = _creer_etudiant(email="logs.asvs@uca.ac.ma")
    compte_inactif, secret_inactif = _creer_etudiant(email="inactif.asvs@uca.ac.ma", actif=False)
    mauvais_secret = f"{_secret_test()}\r\nINFO FAKE-INJECTED-LOG"

    with caplog.at_level(logging.INFO, logger="pfe.audit.authentication"):
        assert _connexion_web(client, compte.email, mauvais_secret).status_code == 401
        assert _connexion_web(client, compte_inactif.email, secret_inactif).status_code == 403
        assert _connexion_web(client, compte.email, secret).status_code == 200
        session_id = client.cookies[settings.SESSION_COOKIE_NAME].value
        assert client.post(f"{API}/auth/logout").status_code == 204

    messages = [
        record.getMessage()
        for record in caplog.records
        if record.name == "pfe.audit.authentication"
    ]
    traces = "\n".join(messages)
    assert "Connexion échouée." in traces
    assert "Connexion refusée : compte inactif." in traces
    assert f"Connexion réussie (utilisateur {compte.pk})." in traces
    assert f"Déconnexion web (utilisateur {compte.pk})." in traces

    # Aucune fuite de secret/donnée personnelle ni d'injection de saut de ligne.
    for valeur_sensible in (
        compte.email,
        compte_inactif.email,
        secret,
        secret_inactif,
        mauvais_secret,
        session_id,
        "FAKE-INJECTED-LOG",
    ):
        assert valeur_sensible not in traces
    assert all("\n" not in msg and "\r" not in msg for msg in messages)


@pytest.mark.django_db
def test_v16_5_erreurs_404_et_500_sans_trace_ni_fuite_interne(settings):
    client = Client(raise_request_exception=False)

    # 404 sans liste d'URL de debug Django
    reponse_404 = client.get(f"{API}/route-inexistante-asvs")
    assert reponse_404.status_code == 404
    corps_404 = reponse_404.content.decode()
    assert "Using the URLconf" not in corps_404
    assert settings.SECRET_KEY not in corps_404

    # 500 générique sans stack trace ni message d'exception interne
    settings.ROOT_URLCONF = __name__
    reponse_500 = client.get("/erreur-interne-asvs/")
    assert reponse_500.status_code == 500
    corps_500 = reponse_500.content.decode()
    assert "Traceback" not in corps_500
    assert "RuntimeError" not in corps_500
    assert "secret-interne-ne-doit-pas-fuiter" not in corps_500
    assert settings.SECRET_KEY not in corps_500
