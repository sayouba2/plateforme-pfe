"""Tests du parcours F01/F02 : inscription, confirmation, connexion, déconnexion.

Ils couvrent aussi les refus de sécurité de la sous-tâche de Samia (compte
désactivé, anti-énumération, CSRF, champs forgés, limite de débit).
"""

import logging
import re
import secrets
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.contrib.sessions.models import Session
from django.core import mail
from django.test import Client
from django.utils import timezone

from apps.accounts.models import Role
from apps.accounts.services import hacher_jeton

User = get_user_model()
API = "/api/v1"
MESSAGE_INSCRIPTION = "Si l'adresse est admissible, un e-mail vient d'être envoyé."


# ---------------------------------------------------------------------------
# Aides
# ---------------------------------------------------------------------------


def _mot_de_passe() -> str:
    return secrets.token_urlsafe(24)


def _donnees_inscription(email, mot_de_passe=None, **champs):
    donnees = {
        "email": email,
        "first_name": "Amina",
        "last_name": "Exemple",
        "password": mot_de_passe or _mot_de_passe(),
    }
    donnees.update(champs)
    return donnees


def _inscrire(client, email="amina.fictive@uca.ac.ma", mot_de_passe=None, **champs):
    return client.post(
        f"{API}/auth/mobile/register/student",
        _donnees_inscription(email, mot_de_passe, **champs),
        content_type="application/json",
    )


def _creer_etudiant(email="etudiant.fictif@uca.ac.ma", actif=True):
    mot_de_passe = _mot_de_passe()
    utilisateur = User.objects.create_user(
        username=email,
        email=email,
        password=mot_de_passe,
        role=Role.ETUDIANT,
        is_active=actif,
    )
    return utilisateur, mot_de_passe


def _connexion(client, email, mot_de_passe):
    return client.post(
        f"{API}/auth/login",
        {"email": email, "password": mot_de_passe},
        content_type="application/json",
    )


def _jeton_de_confirmation() -> str:
    corps = mail.outbox[-1].body
    correspondance = re.search(r"token=([A-Za-z0-9_-]+)", corps)
    assert correspondance is not None
    return correspondance.group(1)


def _confirmer(client, jeton):
    return client.post(
        f"{API}/auth/register/student/confirm",
        {"token": jeton},
        content_type="application/json",
    )


# ---------------------------------------------------------------------------
# F01 — Inscription et confirmation
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("route", "entetes", "statut"),
    [
        ("/auth/register/student", {}, 404),
        ("/auth/mobile/register/student", {"HTTP_ORIGIN": "http://testserver"}, 403),
        ("/auth/mobile/register/student", {"HTTP_ORIGIN": "null"}, 403),
        ("/auth/mobile/register/student", {"HTTP_SEC_FETCH_SITE": "same-origin"}, 403),
    ],
)
def test_inscription_etudiante_indisponible_depuis_le_web(route, entetes, statut):
    client = Client(enforce_csrf_checks=True)
    client.get(f"{API}/auth/csrf")
    email = "inscription-web.fictive@uca.ac.ma"
    reponse = client.post(
        f"{API}{route}",
        _donnees_inscription(email),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
        **entetes,
    )

    assert reponse.status_code == statut
    if statut == 403:
        assert reponse.json()["code"] == "STUDENT_REGISTRATION_MOBILE_ONLY"
    assert not User.objects.filter(email=email).exists()
    assert mail.outbox == []


@pytest.mark.django_db
def test_inscription_cree_un_compte_inactif_sans_reveler_le_jeton():
    client = Client(enforce_csrf_checks=True)
    mot_de_passe = _mot_de_passe()
    reponse = _inscrire(client, mot_de_passe=mot_de_passe)

    assert reponse.status_code == 201
    assert reponse.json() == {"detail": MESSAGE_INSCRIPTION}
    assert not reponse.cookies

    utilisateur = User.objects.get(email="amina.fictive@uca.ac.ma")
    assert utilisateur.role == Role.ETUDIANT
    assert utilisateur.is_active is False
    assert utilisateur.en_attente_confirmation is True
    assert utilisateur.check_password(mot_de_passe)
    assert utilisateur.confirmation_token_hash != ""
    assert len(mail.outbox) == 1

    jeton = _jeton_de_confirmation()
    # Le jeton n'est ni stocké en clair, ni renvoyé par l'API.
    assert utilisateur.confirmation_token_hash != jeton
    assert jeton not in reponse.content.decode()


@pytest.mark.django_db
def test_confirmation_active_le_compte_et_permet_la_session(client):
    mot_de_passe = _mot_de_passe()
    _inscrire(client, mot_de_passe=mot_de_passe)
    jeton = _jeton_de_confirmation()

    confirmation = _confirmer(client, jeton)
    assert confirmation.status_code == 204

    utilisateur = User.objects.get(email="amina.fictive@uca.ac.ma")
    assert utilisateur.is_active is True
    assert utilisateur.en_attente_confirmation is False
    assert utilisateur.confirmation_token_hash == ""
    assert utilisateur.confirmation_token_expire_le is None

    connexion = _connexion(client, utilisateur.email, mot_de_passe)
    assert connexion.status_code == 200
    assert connexion.json()["role"] == "etudiant"

    assert client.get(f"{API}/me").status_code == 200

    mobile = Client(enforce_csrf_checks=True)
    connexion_mobile = mobile.post(
        f"{API}/auth/mobile/login",
        {"email": utilisateur.email, "password": mot_de_passe},
        content_type="application/json",
    )
    assert connexion_mobile.status_code == 200
    assert connexion_mobile.json().keys() == {"access", "refresh"}


@pytest.mark.django_db
def test_confirmation_ne_peut_pas_etre_rejouee(client):
    _inscrire(client)
    jeton = _jeton_de_confirmation()
    assert _confirmer(client, jeton).status_code == 204

    rejoue = _confirmer(client, jeton)
    assert rejoue.status_code == 422
    assert rejoue.json()["code"] == "CONFIRMATION_LINK_INVALID"


@pytest.mark.django_db
def test_confirmation_refuse_un_jeton_inconnu(client):
    reponse = _confirmer(client, "jeton-invente")
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "CONFIRMATION_LINK_INVALID"


@pytest.mark.django_db
def test_confirmation_expiree_ne_modifie_pas_le_compte(client):
    assert _inscrire(client).status_code == 201
    utilisateur = User.objects.get(email="amina.fictive@uca.ac.ma")
    expiration = timezone.now() - timedelta(minutes=1)
    User.objects.filter(pk=utilisateur.pk).update(confirmation_token_expire_le=expiration)

    reponse = _confirmer(client, _jeton_de_confirmation())

    assert reponse.status_code == 422
    assert reponse.json()["code"] == "CONFIRMATION_LINK_INVALID"
    utilisateur.refresh_from_db()
    assert utilisateur.is_active is False
    assert utilisateur.en_attente_confirmation is True
    assert utilisateur.confirmation_token_expire_le == expiration


@pytest.mark.django_db
def test_renvoi_de_confirmation_invalide_lancien_lien(client):
    mot_de_passe = _mot_de_passe()
    _inscrire(client, mot_de_passe=mot_de_passe)
    ancien_jeton = _jeton_de_confirmation()

    # Même adresse, compte encore en attente : un nouvel e-mail part.
    assert _inscrire(client).status_code == 201
    nouveau_jeton = _jeton_de_confirmation()
    assert nouveau_jeton != ancien_jeton

    assert _confirmer(client, ancien_jeton).status_code == 422
    assert _confirmer(client, nouveau_jeton).status_code == 204
    assert _connexion(client, "amina.fictive@uca.ac.ma", mot_de_passe).status_code == 200


@pytest.mark.django_db
def test_inscription_peut_renvoyer_un_email_apres_un_echec_de_livraison(client):
    mot_de_passe = _mot_de_passe()
    with patch("apps.accounts.services.send_mail", side_effect=OSError("Transport indisponible")):
        sans_livraison = _inscrire(client, mot_de_passe=mot_de_passe)

    assert sans_livraison.status_code == 201
    assert mail.outbox == []
    assert _inscrire(client).json() == sans_livraison.json()
    assert _confirmer(client, _jeton_de_confirmation()).status_code == 204
    assert _connexion(client, "amina.fictive@uca.ac.ma", mot_de_passe).status_code == 200


@pytest.mark.django_db
def test_inscription_etudiante_ne_renouvelle_pas_le_lien_entreprise(client):
    email = "entreprise.fictive@uca.ac.ma"
    empreinte = hacher_jeton(secrets.token_urlsafe(32))
    entreprise = User.objects.create_user(
        username=email,
        email=email,
        password=_mot_de_passe(),
        role=Role.RESPONSABLE_ENTREPRISE,
        is_active=False,
        en_attente_confirmation=True,
        confirmation_token_hash=empreinte,
    )

    assert _inscrire(client, email=email).json() == {"detail": MESSAGE_INSCRIPTION}
    entreprise.refresh_from_db()
    assert entreprise.confirmation_token_hash == empreinte
    assert entreprise.role == Role.RESPONSABLE_ENTREPRISE
    assert entreprise.en_attente_confirmation is True
    assert entreprise.is_active is False
    assert len(mail.outbox) == 1
    assert "/confirmation#token=" not in mail.outbox[0].body


@pytest.mark.django_db
def test_inscription_doublon_repond_la_meme_chose_sans_modifier_le_compte(client):
    utilisateur, mot_de_passe = _creer_etudiant()

    nouvelle = _inscrire(client, email="nouvelle.fictive@uca.ac.ma")
    doublon = _inscrire(
        client, email=f"  {utilisateur.email.upper()}  ", mot_de_passe=_mot_de_passe()
    )
    assert nouvelle.status_code == doublon.status_code == 201
    assert nouvelle.json() == doublon.json() == {"detail": MESSAGE_INSCRIPTION}

    assert User.objects.filter(email=utilisateur.email).count() == 1
    utilisateur.refresh_from_db()
    assert utilisateur.is_active is True
    assert utilisateur.check_password(mot_de_passe)


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("champs", "email"),
    [
        ({"role": "administrateur"}, "role.forge@uca.ac.ma"),
        ({"status": "actif"}, "statut.forge@uca.ac.ma"),
        ({"champ_inconnu": "valeur"}, "inconnu@uca.ac.ma"),
        ({}, "externe@gmail.com"),
        ({}, "sous-domaine@etu.uca.ac.ma"),
    ],
)
def test_inscription_refuse_les_champs_et_domaines_non_autorises(client, champs, email):
    reponse = _inscrire(client, email=email, **champs)
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"
    assert not User.objects.filter(email__iexact=email).exists()


@pytest.mark.django_db
def test_inscription_refuse_un_mot_de_passe_trop_court(client):
    reponse = _inscrire(client, mot_de_passe="Court1!")
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"
    assert "password" in reponse.json()["errors"]


@pytest.mark.django_db
def test_inscription_normalise_ladresse(client):
    assert _inscrire(client, email="  Amina.Fictive@UCA.AC.MA  ").status_code == 201
    assert User.objects.filter(email="amina.fictive@uca.ac.ma").exists()


@pytest.mark.django_db
def test_limite_de_debit_de_linscription(client):
    for indice in range(5):
        assert _inscrire(client, email=f"inscription-{indice}@uca.ac.ma").status_code == 201

    adresse_bloquee = "inscription-excedentaire@uca.ac.ma"
    bloquee = _inscrire(client, email=adresse_bloquee)

    assert bloquee.status_code == 429
    assert bloquee.json()["code"] == "THROTTLED"
    assert int(bloquee["Retry-After"]) > 0
    assert not User.objects.filter(email=adresse_bloquee).exists()
    assert len(mail.outbox) == 5


# ---------------------------------------------------------------------------
# F02 — Connexion et comptes inactifs
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_connexion_reussie_ouvre_une_session(client):
    utilisateur, mot_de_passe = _creer_etudiant()

    reponse = _connexion(client, utilisateur.email, mot_de_passe)
    assert reponse.status_code == 200
    assert reponse.json() == {
        "id": utilisateur.pk,
        "email": utilisateur.email,
        "first_name": "",
        "last_name": "",
        "role": "etudiant",
    }
    assert client.get(f"{API}/me").status_code == 200


@pytest.mark.django_db
def test_mauvais_mot_de_passe_et_adresse_inconnue_donnent_la_meme_401(client):
    utilisateur, _ = _creer_etudiant()

    mauvais_mot_de_passe = _connexion(client, utilisateur.email, "mauvais-mot-de-passe")
    adresse_inconnue = _connexion(client, "inconnu@uca.ac.ma", "mauvais-mot-de-passe")

    assert mauvais_mot_de_passe.status_code == 401
    assert adresse_inconnue.status_code == 401
    assert mauvais_mot_de_passe.json() == adresse_inconnue.json()
    assert mauvais_mot_de_passe.json()["code"] == "INVALID_CREDENTIALS"


@pytest.mark.django_db
def test_compte_inactif_mot_de_passe_correct_est_refuse_en_403(client):
    utilisateur, mot_de_passe = _creer_etudiant(actif=False)

    reponse = _connexion(client, utilisateur.email, mot_de_passe)
    assert reponse.status_code == 403
    assert reponse.json()["code"] == "ACCOUNT_NOT_ACTIVE"


@pytest.mark.django_db
def test_compte_inactif_mauvais_mot_de_passe_reste_401(client):
    utilisateur, _ = _creer_etudiant(actif=False)

    reponse = _connexion(client, utilisateur.email, "mauvais-mot-de-passe")
    assert reponse.status_code == 401
    assert reponse.json()["code"] == "INVALID_CREDENTIALS"


@pytest.mark.django_db
def test_compte_en_attente_ne_peut_pas_se_connecter(client):
    mot_de_passe = _mot_de_passe()
    _inscrire(client, mot_de_passe=mot_de_passe)

    reponse = _connexion(client, "amina.fictive@uca.ac.ma", mot_de_passe)
    assert reponse.status_code == 403
    assert reponse.json()["code"] == "ACCOUNT_NOT_ACTIVE"


# ---------------------------------------------------------------------------
# Session, désactivation et déconnexion
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_me_refuse_un_anonyme_en_401(client):
    reponse = client.get(f"{API}/me")
    assert reponse.status_code == 401
    assert reponse.json()["code"] == "NOT_AUTHENTICATED"
    assert reponse["WWW-Authenticate"] == "Session"


@pytest.mark.django_db
def test_profil_etudiant_refuse_un_anonyme(client):
    reponse = client.get(f"{API}/student/me")

    assert reponse.status_code == 401
    assert reponse.json()["code"] == "NOT_AUTHENTICATED"


@pytest.mark.django_db
@pytest.mark.parametrize("role", Role.values)
def test_profil_etudiant_verifie_le_role_cote_serveur(client, role):
    utilisateur, mot_de_passe = _creer_etudiant()
    utilisateur.role = role
    utilisateur.save(update_fields=["role"])
    assert _connexion(client, utilisateur.email, mot_de_passe).status_code == 200
    assert client.get(f"{API}/me").status_code == 200

    reponse = client.get(f"{API}/student/me")

    if role == Role.ETUDIANT:
        assert reponse.status_code == 200
        assert reponse.json()["id"] == utilisateur.pk
        assert reponse["Cache-Control"] == "no-store"
    else:
        assert reponse.status_code == 403
        assert reponse.json() == {
            "detail": "Action non autorisée.",
            "code": "ROLE_FORBIDDEN",
        }


@pytest.mark.django_db
def test_session_etudiante_expiree_exige_une_nouvelle_connexion(client):
    utilisateur, mot_de_passe = _creer_etudiant()
    assert _connexion(client, utilisateur.email, mot_de_passe).status_code == 200
    assert client.get(f"{API}/student/me").status_code == 200

    expiration = timezone.now() - timedelta(seconds=1)
    assert Session.objects.update(expire_date=expiration) == 1

    reponse = client.get(f"{API}/student/me")
    assert reponse.status_code == 401
    assert reponse.json()["code"] == "NOT_AUTHENTICATED"
    assert _connexion(client, utilisateur.email, mot_de_passe).status_code == 200
    assert client.get(f"{API}/student/me").status_code == 200


@pytest.mark.django_db
def test_desactivation_revoque_immediatement_lacces(client):
    utilisateur, mot_de_passe = _creer_etudiant()
    assert _connexion(client, utilisateur.email, mot_de_passe).status_code == 200
    assert client.get(f"{API}/me").status_code == 200

    utilisateur.is_active = False
    utilisateur.save(update_fields=["is_active"])

    assert client.get(f"{API}/me").status_code in (401, 403)


@pytest.mark.django_db
def test_deconnexion_detruit_et_journalise_la_session(client, caplog):
    utilisateur, mot_de_passe = _creer_etudiant()
    assert _connexion(client, utilisateur.email, mot_de_passe).status_code == 200

    assert logging.getLogger("pfe.audit.authentication").isEnabledFor(logging.INFO)
    with caplog.at_level(logging.INFO):
        assert client.post(f"{API}/auth/logout").status_code == 204
    assert f"Déconnexion web (utilisateur {utilisateur.pk})." in caplog.messages
    assert client.get(f"{API}/me").status_code == 401

    second = client.post(f"{API}/auth/logout")
    assert second.status_code in (401, 403)


# ---------------------------------------------------------------------------
# CSRF, format d'erreur et limite de débit
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_csrf_est_obligatoire_meme_pour_la_connexion():
    client = Client(enforce_csrf_checks=True)
    utilisateur, mot_de_passe = _creer_etudiant()

    sans_jeton = _connexion(client, utilisateur.email, mot_de_passe)
    assert sans_jeton.status_code == 403
    assert sans_jeton.json()["code"] == "CSRF_FAILED"

    initialisation = client.get(f"{API}/auth/csrf")
    assert initialisation.status_code == 204
    jeton = client.cookies["csrftoken"].value

    avec_jeton = client.post(
        f"{API}/auth/login",
        {"email": utilisateur.email, "password": mot_de_passe},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=jeton,
    )
    assert avec_jeton.status_code == 200


@pytest.mark.django_db
def test_json_illisible_et_type_de_contenu_refuse(client):
    illisible = client.post(
        f"{API}/auth/login",
        "{pas du json",
        content_type="application/json",
    )
    assert illisible.status_code == 400
    assert illisible.json()["code"] == "MALFORMED_REQUEST"

    mauvais_type = client.post(
        f"{API}/auth/login",
        "email=etudiant@uca.ac.ma",
        content_type="text/plain",
    )
    assert mauvais_type.status_code == 415
    assert mauvais_type.json()["code"] == "UNSUPPORTED_MEDIA_TYPE"


@pytest.mark.django_db
def test_limite_de_debit_de_la_connexion(client):
    utilisateur, _ = _creer_etudiant()

    for _ in range(5):
        assert _connexion(client, utilisateur.email, "mauvais-mot-de-passe").status_code == 401

    bloquee = _connexion(client, utilisateur.email, "mauvais-mot-de-passe")
    assert bloquee.status_code == 429
    assert bloquee.json()["code"] == "THROTTLED"
    assert "Retry-After" in bloquee
