"""Tests fonctionnels et de sécurité : inscription responsable entreprise (F01, #129, #136).

Couvre :
- #129 [Story F01] Inscrire un responsable entreprise sur le web
- #136 [Abus AS-ENT00] Créer en masse, énumérer ou pré-valider un compte entreprise à l'inscription
"""

import re
import secrets
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.test import Client
from django.utils import timezone
from rest_framework.throttling import AnonRateThrottle

from apps.accounts.models import Entreprise, FormeJuridique, Role
from apps.accounts.services import MESSAGE_INSCRIPTION, hacher_jeton
from apps.offers.models import Offre, StatutOffre

User = get_user_model()
API = "/api/v1"
URL_INSCRIPTION = f"{API}/auth/register/company"
URL_CONFIRMATION = f"{API}/auth/register/company/confirm"
URL_CONFIRMATION_ETUDIANT = f"{API}/auth/register/student/confirm"
URL_CONNEXION = f"{API}/auth/login"


def _secret_test() -> str:
    return f"PfeEnt129!{secrets.token_urlsafe(12)}"


def _donnees_entreprise(
    *,
    email: str = "rh.atlas@atlas-fictif.ma",
    password: str | None = None,
    **overrides,
) -> dict:
    base = {
        "email": email,
        "first_name": "Karim",
        "last_name": "Bennani",
        "password": password or _secret_test(),
        "company_name": "Atlas Tech (fictif)",
        "company_sector": "Cybersécurité",
        "company_city": "Marrakech",
        "company_legal_form": FormeJuridique.SARL,
        "company_ice": "001234567000062",
        "company_if": "12345678",
        "company_rc": "RC 45678 - Marrakech",
        "company_address": "12 Bd Mohammed VI, Marrakech",
    }
    base.update(overrides)
    return base


def _extraire_jeton_entreprise() -> str:
    assert mail.outbox, "Aucun e-mail de confirmation envoyé."
    corps = mail.outbox[-1].body
    correspondance = re.search(r"/confirmation-entreprise#token=([A-Za-z0-9_-]+)", corps)
    assert correspondance is not None, f"Lien de confirmation entreprise absent : {corps}"
    return correspondance.group(1)


def _post_json(client: Client, url: str, donnees: dict, **extra):
    return client.post(url, donnees, content_type="application/json", **extra)


@pytest.fixture(autouse=True)
def _vider_cache_et_boite():
    cache.clear()
    mail.outbox.clear()
    yield
    cache.clear()
    mail.outbox.clear()


# ---------------------------------------------------------------------------
# F01 (#129) — Parcours complet inscription → confirmation → R3 → validation admin
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_inscription_confirmation_refus_avant_validation_puis_acces_apres_f40(client):
    """Parcours complet #129 + R3 + #45 : inactif après confirmation, actif après F40."""
    mot_de_passe = _secret_test()
    payload = _donnees_entreprise(email="rh.parcours@atlas-fictif.ma", password=mot_de_passe)

    # 1. Inscription -> 201, compte inactif + entreprise non validée + e-mail avec fragment #token=
    rep_inscr = _post_json(client, URL_INSCRIPTION, payload)
    assert rep_inscr.status_code == 201
    assert rep_inscr["Cache-Control"] == "no-store"
    assert rep_inscr.json() == {"detail": MESSAGE_INSCRIPTION}

    compte = User.objects.get(email="rh.parcours@atlas-fictif.ma")
    assert compte.role == Role.RESPONSABLE_ENTREPRISE
    assert compte.is_active is False
    assert compte.is_staff is False
    assert compte.is_superuser is False
    assert compte.en_attente_confirmation is True
    assert compte.email_verifie_le is None
    assert compte.confirmation_token_hash != ""

    entreprise = Entreprise.objects.get(responsable=compte)
    assert entreprise.nom == "Atlas Tech (fictif)"
    assert entreprise.secteur == "Cybersécurité"
    assert entreprise.ville == "Marrakech"
    assert entreprise.forme_juridique == FormeJuridique.SARL
    assert entreprise.ice == "001234567000062"
    assert entreprise.ice_cle_valide is True
    assert entreprise.identifiant_fiscal == "12345678"
    assert entreprise.registre_commerce == "RC 45678 - Marrakech"
    assert entreprise.adresse == "12 Bd Mohammed VI, Marrakech"
    assert entreprise.validee_le is None
    assert entreprise.validee_par is None

    jeton = _extraire_jeton_entreprise()
    assert jeton not in rep_inscr.content.decode()
    assert compte.confirmation_token_hash == hacher_jeton(jeton)

    # 2. Connexion refusée avant confirmation d'e-mail
    rep_login_avant = _post_json(
        client,
        URL_CONNEXION,
        {"email": compte.email, "password": mot_de_passe},
    )
    assert rep_login_avant.status_code == 403
    assert rep_login_avant.json()["code"] == "ACCOUNT_NOT_ACTIVE"

    # 3. Confirmation d'e-mail -> 204, e-mail vérifié MAIS compte toujours inactif (R3)
    rep_confirm = _post_json(client, URL_CONFIRMATION, {"token": jeton})
    assert rep_confirm.status_code == 204
    assert rep_confirm["Cache-Control"] == "no-store"

    compte.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte.is_active is False
    assert compte.en_attente_confirmation is False
    assert compte.email_verifie_le is not None
    assert compte.confirmation_token_hash == ""
    assert compte.confirmation_token_expire_le is None
    assert entreprise.validee_le is None

    # 4. Connexion toujours refusée avant validation administrative (R3)
    rep_login_r3 = _post_json(
        client,
        URL_CONNEXION,
        {"email": compte.email, "password": mot_de_passe},
    )
    assert rep_login_r3.status_code == 403
    assert rep_login_r3.json()["code"] == "ACCOUNT_NOT_ACTIVE"

    # 5. Validation administrative (F40, #45) -> activation du compte et accès espace entreprise
    mdp_admin = _secret_test()
    admin = User.objects.create_user(
        username="admin.f01@uca.ac.ma",
        email="admin.f01@uca.ac.ma",
        password=mdp_admin,
        role=Role.ADMINISTRATEUR,
        is_active=True,
        email_verifie_le=timezone.now(),
    )
    client_admin = Client()
    assert _post_json(
        client_admin, URL_CONNEXION, {"email": admin.email, "password": mdp_admin}
    ).status_code == 200
    rep_attente = client_admin.get(f"{API}/admin/company-accounts/pending")
    assert rep_attente.status_code == 200
    entreprise_admin = rep_attente.json()["results"][0]["entreprise"]
    assert entreprise_admin["forme_juridique"] == FormeJuridique.SARL
    assert entreprise_admin["ice"] == "001234567000062"
    assert entreprise_admin["ice_cle_valide"] is True
    assert entreprise_admin["identifiant_fiscal"] == "12345678"
    assert entreprise_admin["registre_commerce"] == "RC 45678 - Marrakech"
    assert entreprise_admin["adresse"] == "12 Bd Mohammed VI, Marrakech"

    assert (
        _post_json(
            client_admin,
            f"{API}/admin/company-accounts/{compte.id}/validate",
            {"confirmation": True},
        ).status_code
        == 200
    )

    rep_login_ok = _post_json(
        client,
        URL_CONNEXION,
        {"email": compte.email, "password": mot_de_passe},
    )
    assert rep_login_ok.status_code == 200
    assert rep_login_ok.json()["role"] == Role.RESPONSABLE_ENTREPRISE
    assert client.get(f"{API}/company/offers").status_code == 200


@pytest.mark.django_db
def test_confirmation_entreprise_usage_unique_expiration_renvoi_et_cloisonnement(client):
    """Jeton à usage unique, TTL 24 h, invalidation au renvoi et rejet inter-parcours."""
    payload = _donnees_entreprise(email="rh.jeton@atlas-fictif.ma")
    assert _post_json(client, URL_INSCRIPTION, payload).status_code == 201
    ancien_jeton = _extraire_jeton_entreprise()

    # Renvoi : invalide l'ancien lien
    assert _post_json(client, URL_INSCRIPTION, payload).status_code == 201
    nouveau_jeton = _extraire_jeton_entreprise()
    assert nouveau_jeton != ancien_jeton

    rep_ancien = _post_json(client, URL_CONFIRMATION, {"token": ancien_jeton})
    assert rep_ancien.status_code == 422
    assert rep_ancien.json()["code"] == "CONFIRMATION_LINK_INVALID"

    # Cloisonnement : le jeton entreprise est refusé sur la route de confirmation étudiante
    rep_mauvaise_route = _post_json(client, URL_CONFIRMATION_ETUDIANT, {"token": nouveau_jeton})
    assert rep_mauvaise_route.status_code == 422
    assert rep_mauvaise_route.json()["code"] == "CONFIRMATION_LINK_INVALID"

    # Expiration > 24 h -> 422 sans modifier le compte
    compte = User.objects.get(email="rh.jeton@atlas-fictif.ma")
    User.objects.filter(pk=compte.pk).update(
        confirmation_token_expire_le=timezone.now() - timedelta(minutes=1)
    )
    rep_expire = _post_json(client, URL_CONFIRMATION, {"token": nouveau_jeton})
    assert rep_expire.status_code == 422
    assert rep_expire.json()["code"] == "CONFIRMATION_LINK_INVALID"

    # Remet une expiration valide -> 204 puis rejeu refusé en 422
    User.objects.filter(pk=compte.pk).update(
        confirmation_token_expire_le=timezone.now() + timedelta(hours=1)
    )
    assert _post_json(client, URL_CONFIRMATION, {"token": nouveau_jeton}).status_code == 204
    rep_rejeu = _post_json(client, URL_CONFIRMATION, {"token": nouveau_jeton})
    assert rep_rejeu.status_code == 422
    assert rep_rejeu.json()["code"] == "CONFIRMATION_LINK_INVALID"

    # Jeton inventé -> 422
    rep_inconnu = _post_json(client, URL_CONFIRMATION, {"token": secrets.token_urlsafe(16)})
    assert rep_inconnu.status_code == 422
    assert rep_inconnu.json()["code"] == "CONFIRMATION_LINK_INVALID"


# ---------------------------------------------------------------------------
# AS-ENT00 (#136) — Champs réservés (API3), anti-énumération, CSRF et débit
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("champ_interdit", "valeur"),
    [
        ("role", Role.ADMINISTRATEUR),
        ("role", Role.ETUDIANT),
        ("is_active", True),
        ("is_staff", True),
        ("is_superuser", True),
        ("est_validee", True),
        ("validee_le", "2026-12-18T00:00:00Z"),
        ("validee_par", 1),
        ("status", "ACTIVE"),
        ("company_id", 42),
        ("en_attente_confirmation", False),
    ],
)
def test_as_ent00_champs_reserves_rejetes_a_linscription(client, champ_interdit, valeur):
    payload = _donnees_entreprise(email="rh.bopla@atlas-fictif.ma")
    payload[champ_interdit] = valeur

    reponse = _post_json(client, URL_INSCRIPTION, payload)
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"
    assert User.objects.count() == 0
    assert Entreprise.objects.count() == 0


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("champ_interdit", "valeur"),
    [
        ("is_active", True),
        ("role", Role.ADMINISTRATEUR),
        ("est_validee", True),
        ("status", "VALIDATED"),
    ],
)
def test_as_ent00_champs_reserves_rejetes_a_la_confirmation(client, champ_interdit, valeur):
    payload = _donnees_entreprise(email="rh.confirm.bopla@atlas-fictif.ma")
    assert _post_json(client, URL_INSCRIPTION, payload).status_code == 201
    jeton = _extraire_jeton_entreprise()

    reponse = _post_json(client, URL_CONFIRMATION, {"token": jeton, champ_interdit: valeur})
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"

    compte = User.objects.get(email="rh.confirm.bopla@atlas-fictif.ma")
    assert compte.en_attente_confirmation is True
    assert compte.is_active is False


@pytest.mark.django_db
@pytest.mark.parametrize(
    "overrides",
    [
        {"company_name": "A"},
        {"company_name": "   "},
        {"company_name": "Atlas\r\nInject"},
        {"company_city": "Marrakech\x00"},
        {"first_name": "Karim\nAdmin"},
        {"password": "a" * 8},
        {"email": "pas-un-email"},
        {"company_legal_form": "INCONNUE"},
        {"company_legal_form": ""},
        {"company_ice": "12345"},
        {"company_ice": "00123456700006A"},
        {"company_if": "123456"},
        {"company_if": "12345678901"},
        {"company_if": "1234567A"},
        {"company_rc": "R"},
        {"company_rc": "<script>alert(1)</script>"},
        {"company_rc": "RC 123\nInject"},
        {"company_address": "Rue"},
        {"company_address": "12 Bd\x00Marrakech"},
    ],
)
def test_as_ent00_validation_stricte_des_champs(client, overrides):
    payload = _donnees_entreprise(**overrides)
    reponse = _post_json(client, URL_INSCRIPTION, payload)
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"
    assert User.objects.count() == 0


@pytest.mark.django_db
def test_infos_juridiques_cle_ice_admin_contrainte_sql_et_bopla_catalogue(client):
    """Signale une clé ICE mod 97 invalide en F40, protège le catalogue (API3) et la BD."""
    # 1. ICE au format 15 chiffres mais clé mod 97 erronée -> accepté à l'inscription,
    #    signalé ``ice_cle_valide: False`` à l'administrateur (F40) sans oracle d'énumération.
    payload_cle_ko = _donnees_entreprise(
        email="rh.iceko@atlas-fictif.ma",
        company_ice="001234567000063",
    )
    assert _post_json(client, URL_INSCRIPTION, payload_cle_ko).status_code == 201
    entreprise_ko = Entreprise.objects.get(responsable__email="rh.iceko@atlas-fictif.ma")
    assert entreprise_ko.ice_cle_valide is False

    # Même ICE réutilisé sur une autre adresse -> 201 uniforme (aucun oracle AS-ENT00).
    payload_meme_ice = _donnees_entreprise(
        email="rh.succursale@atlas-fictif.ma",
        company_ice="001234567000063",
    )
    assert _post_json(client, URL_INSCRIPTION, payload_meme_ice).status_code == 201

    # Vérification côté F40 admin
    mdp_admin = _secret_test()
    admin = User.objects.create_user(
        username="admin.juridique@uca.ac.ma",
        email="admin.juridique@uca.ac.ma",
        password=mdp_admin,
        role=Role.ADMINISTRATEUR,
        is_active=True,
        email_verifie_le=timezone.now(),
    )
    client_admin = Client()
    assert _post_json(
        client_admin, URL_CONNEXION, {"email": admin.email, "password": mdp_admin}
    ).status_code == 200
    resultats_attente = client_admin.get(f"{API}/admin/company-accounts/pending").json()["results"]
    entree_ko = next(r for r in resultats_attente if r["email"] == "rh.iceko@atlas-fictif.ma")
    assert entree_ko["entreprise"]["ice"] == "001234567000063"
    assert entree_ko["entreprise"]["ice_cle_valide"] is False

    # 2. Contrainte SQL : une forme juridique hors référentiel est rejetée en base.
    autre_resp = User.objects.create_user(
        username="rh.sqlforme@atlas-fictif.ma",
        email="rh.sqlforme@atlas-fictif.ma",
        password=_secret_test(),
        role=Role.RESPONSABLE_ENTREPRISE,
        is_active=False,
    )
    with pytest.raises(IntegrityError), transaction.atomic():
        Entreprise.objects.create(
            responsable=autre_resp,
            nom="Société SQL Invalide",
            forme_juridique="FORME_FORGEE",
        )

    # Entreprise historique sans ICE -> ice_cle_valide vaut None.
    ent_historique = Entreprise.objects.create(
        responsable=autre_resp,
        nom="Société Historique",
    )
    assert ent_historique.ice_cle_valide is None

    # 3. API3 (BOPLA) : aucune information juridique n'est exposée dans le catalogue étudiant.
    entreprise_ko.responsable.is_active = True
    entreprise_ko.responsable.save(update_fields=["is_active"])
    entreprise_ko.validee_le = timezone.now()
    entreprise_ko.validee_par = admin
    entreprise_ko.save(update_fields=["validee_le", "validee_par"])
    offre = Offre.objects.create(
        company=entreprise_ko,
        title="Stage PFE Sécurité",
        description="Audit applicatif et durcissement CI/CD.",
        skills="Django, React",
        location="Marrakech",
        start_date=timezone.localdate() + timedelta(days=30),
        application_deadline=timezone.localdate() + timedelta(days=15),
        status=StatutOffre.PUBLIEE,
        published_at=timezone.now(),
    )
    mdp_etu = _secret_test()
    etudiant = User.objects.create_user(
        username="etudiant.bopla@uca.ac.ma",
        email="etudiant.bopla@uca.ac.ma",
        password=mdp_etu,
        role=Role.ETUDIANT,
        is_active=True,
        email_verifie_le=timezone.now(),
    )
    client_etu = Client()
    assert _post_json(
        client_etu, URL_CONNEXION, {"email": etudiant.email, "password": mdp_etu}
    ).status_code == 200

    rep_liste = client_etu.get(f"{API}/offers")
    assert rep_liste.status_code == 200
    assert rep_liste.json()["count"] == 1
    rep_detail = client_etu.get(f"{API}/offers/{offre.id}")
    assert rep_detail.status_code == 200

    for rep in (rep_liste, rep_detail):
        contenu = rep.content.decode()
        for champ_sensible in (
            "ice",
            "ice_cle_valide",
            "identifiant_fiscal",
            "registre_commerce",
            "forme_juridique",
            "adresse",
            "001234567000063",
            "12345678",
            "RC 45678",
        ):
            assert champ_sensible not in contenu


@pytest.mark.django_db
def test_as_ent00_doublon_reponse_uniforme_et_compte_existant_intact(client):
    """Un doublon (casse/espaces différents) renvoie 201 identique sans altérer l'existant."""
    mdp_initial = _secret_test()
    existant = User.objects.create_user(
        username="rh.existant@atlas-fictif.ma",
        email="rh.existant@atlas-fictif.ma",
        password=mdp_initial,
        first_name="Nadia",
        last_name="Originale",
        role=Role.RESPONSABLE_ENTREPRISE,
        is_active=False,
        en_attente_confirmation=False,
        email_verifie_le=timezone.now(),
    )
    entreprise = Entreprise.objects.create(
        responsable=existant,
        nom="Société Originale (fictif)",
        secteur="Finance",
        ville="Rabat",
    )

    rep_nouveau = _post_json(
        client,
        URL_INSCRIPTION,
        _donnees_entreprise(email="rh.nouveau@atlas-fictif.ma"),
    )
    rep_doublon = _post_json(
        client,
        URL_INSCRIPTION,
        _donnees_entreprise(
            email="  RH.EXISTANT@ATLAS-FICTIF.MA  ",
            first_name="Usurpateur",
            last_name="Externe",
            company_name="Autre Société",
            password=_secret_test(),
        ),
    )

    assert rep_nouveau.status_code == 201
    assert rep_doublon.status_code == 201
    assert rep_doublon.json() == rep_nouveau.json() == {"detail": MESSAGE_INSCRIPTION}

    existant.refresh_from_db()
    entreprise.refresh_from_db()
    assert existant.first_name == "Nadia"
    assert existant.last_name == "Originale"
    assert existant.check_password(mdp_initial) is True
    assert existant.is_active is False
    assert existant.en_attente_confirmation is False
    assert entreprise.nom == "Société Originale (fictif)"
    # E-mail d'information envoyé à l'adresse existante, sans jeton de confirmation
    assert "possède déjà un compte" in mail.outbox[-1].body
    assert "#token=" not in mail.outbox[-1].body


@pytest.mark.django_db
def test_as_ent00_csrf_obligatoire_sur_inscription_et_confirmation():
    """Sans CSRF ou avec jeton CSRF invalide, inscription et confirmation renvoient 403."""
    client_csrf = Client(enforce_csrf_checks=True)
    payload = _donnees_entreprise(email="rh.csrf@atlas-fictif.ma")

    # Sans CSRF -> 403 CSRF_FAILED
    rep_sans = _post_json(client_csrf, URL_INSCRIPTION, payload)
    assert rep_sans.status_code == 403
    assert rep_sans.json()["code"] == "CSRF_FAILED"
    assert User.objects.count() == 0

    # Avec faux CSRF -> 403 CSRF_FAILED
    rep_faux = _post_json(
        client_csrf,
        URL_INSCRIPTION,
        payload,
        HTTP_X_CSRFTOKEN=secrets.token_urlsafe(16),
    )
    assert rep_faux.status_code == 403
    assert rep_faux.json()["code"] == "CSRF_FAILED"
    assert User.objects.count() == 0

    # Avec CSRF valide -> 201
    assert client_csrf.get(f"{API}/auth/csrf").status_code == 204
    jeton_csrf = client_csrf.cookies["csrftoken"].value
    rep_ok = _post_json(client_csrf, URL_INSCRIPTION, payload, HTTP_X_CSRFTOKEN=jeton_csrf)
    assert rep_ok.status_code == 201
    jeton_email = _extraire_jeton_entreprise()

    # Confirmation sans CSRF -> 403 CSRF_FAILED, compte non confirmé
    rep_conf_sans = _post_json(client_csrf, URL_CONFIRMATION, {"token": jeton_email})
    assert rep_conf_sans.status_code == 403
    assert rep_conf_sans.json()["code"] == "CSRF_FAILED"
    assert User.objects.get(email="rh.csrf@atlas-fictif.ma").en_attente_confirmation is True

    # Confirmation avec CSRF valide -> 204
    rep_conf_ok = _post_json(
        client_csrf,
        URL_CONFIRMATION,
        {"token": jeton_email},
        HTTP_X_CSRFTOKEN=jeton_csrf,
    )
    assert rep_conf_ok.status_code == 204

    # Type de contenu hors JSON refusé en 415
    rep_form = client_csrf.post(
        URL_INSCRIPTION,
        "email=rh@fictif.ma",
        content_type="application/x-www-form-urlencoded",
        HTTP_X_CSRFTOKEN=jeton_csrf,
    )
    assert rep_form.status_code == 415


@pytest.mark.django_db
def test_as_ent00_limitation_debit_avec_retry_after(client, monkeypatch):
    """Une rafale d'inscriptions ou de confirmations renvoie 429 THROTTLED + Retry-After."""
    cache.clear()
    monkeypatch.setattr(
        AnonRateThrottle,
        "THROTTLE_RATES",
        {"anon": "60/min", "inscription": "2/hour", "confirmation": "2/min"},
    )

    assert (
        _post_json(
            client, URL_INSCRIPTION, _donnees_entreprise(email="rh.rate1@atlas-fictif.ma")
        ).status_code
        == 201
    )
    assert (
        _post_json(
            client, URL_INSCRIPTION, _donnees_entreprise(email="rh.rate2@atlas-fictif.ma")
        ).status_code
        == 201
    )
    rep_bloquee = _post_json(
        client, URL_INSCRIPTION, _donnees_entreprise(email="rh.rate3@atlas-fictif.ma")
    )
    assert rep_bloquee.status_code == 429
    assert rep_bloquee.json()["code"] == "THROTTLED"
    assert "Retry-After" in rep_bloquee

    assert _post_json(client, URL_CONFIRMATION, {"token": "a"}).status_code == 422
    assert _post_json(client, URL_CONFIRMATION, {"token": "b"}).status_code == 422
    rep_conf_bloquee = _post_json(client, URL_CONFIRMATION, {"token": "c"})
    assert rep_conf_bloquee.status_code == 429
    assert rep_conf_bloquee.json()["code"] == "THROTTLED"
    assert "Retry-After" in rep_conf_bloquee
