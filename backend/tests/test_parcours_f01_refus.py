"""Tests de sécurité et de parcours complet — F01/F02 web (issue #117, parent #93).

Base initiale rédigée par Samia Rouigui (`test/93-parcours-f01-refus`), finalisée
après livraison des endpoints d'inscription et de session web (#115, #116, #126, #133).

Scénarios couverts (ticket #117) :
  1. Parcours complet F01 -> F02 : inscription `@uca.ac.ma`, refus avant confirmation,
     confirmation via e-mail fictif, connexion, accès à `/me` et `/student/me`, déconnexion.
  2. Refus des adresses hors domaine et réponse publique identique sur doublon
     sans altération du compte existant (anti-énumération).
  3. Refus d'un lien de confirmation expiré, déjà utilisé ou inconnu sans changer l'état ;
     refus de connexion et révocation immédiate pour un compte désactivé (AUT-02).
  4. Identifiants invalides génériques (`401 INVALID_CREDENTIALS`) et dépassement du seuil
     de tentatives (`429 THROTTLED` avec `Retry-After`).
  5. Vérification CSRF serveur sur toutes les écritures web (`403 CSRF_FAILED`),
     expiration et révocation serveur des sessions.
  6. Contrôle d'accès à l'espace étudiant (`/api/v1/student/me`) : étudiant autorisé,
     visiteur en `401`, autres rôles en `403 ROLE_FORBIDDEN` sans révéler le rôle requis,
     et rejet en `422` des champs interdits/inconnus (`additionalProperties: false`).
"""

import re
import secrets
from datetime import timedelta

import pytest
from django.conf import settings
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
# Aides et fixtures
# ---------------------------------------------------------------------------


def _mot_de_passe() -> str:
    return secrets.token_urlsafe(18)


def _inscrire(client, email="samia.fictive@uca.ac.ma", mot_de_passe=None, **extra):
    donnees = {
        "email": email,
        "first_name": "Samia",
        "last_name": "Exemple",
        "password": mot_de_passe if mot_de_passe is not None else _mot_de_passe(),
    }
    donnees.update(extra)
    return client.post(
        f"{API}/auth/register/student",
        donnees,
        content_type="application/json",
    )


def _confirmer(client, jeton, **entetes):
    return client.post(
        f"{API}/auth/register/student/confirm",
        {"token": jeton},
        content_type="application/json",
        **entetes,
    )


def _login(client, email, mot_de_passe, **entetes):
    return client.post(
        f"{API}/auth/login",
        {"email": email, "password": mot_de_passe},
        content_type="application/json",
        **entetes,
    )


def _connecter(client, utilisateur):
    reponse = _login(client, utilisateur.email, utilisateur._mot_de_passe_clair)
    assert reponse.status_code == 200
    return reponse


def _logout(client, **entetes):
    return client.post(f"{API}/auth/logout", content_type="application/json", **entetes)


def _get_me(client):
    return client.get(f"{API}/me")


def _get_student_me(client):
    return client.get(f"{API}/student/me")


def _extraire_jeton_email() -> str:
    corps = mail.outbox[-1].body
    correspondance = re.search(r"#token=([A-Za-z0-9_-]+)", corps)
    assert correspondance is not None
    return correspondance.group(1)


@pytest.fixture
def etudiant_actif(db):
    """Compte étudiant actif avec un mot de passe généré aléatoirement."""
    mot_de_passe = _mot_de_passe()
    user = User.objects.create_user(
        username="etudiant-test@uca.ac.ma",
        email="etudiant-test@uca.ac.ma",
        first_name="Samia",
        last_name="Exemple",
        password=mot_de_passe,
        role=Role.ETUDIANT,
        is_active=True,
    )
    user._mot_de_passe_clair = mot_de_passe
    return user


@pytest.fixture
def etudiant_desactive(db):
    """Compte étudiant désactivé (`is_active=False`) avec un mot de passe valide."""
    mot_de_passe = _mot_de_passe()
    user = User.objects.create_user(
        username="etudiant-desactive@uca.ac.ma",
        email="etudiant-desactive@uca.ac.ma",
        first_name="Compte",
        last_name="Desactive",
        password=mot_de_passe,
        role=Role.ETUDIANT,
        is_active=False,
    )
    user._mot_de_passe_clair = mot_de_passe
    return user


# ===========================================================================
# 1. Parcours complet F01 -> F02 de bout en bout avec CSRF réel
# ===========================================================================


@pytest.mark.django_db
class TestParcoursCompletWeb:
    """Scénario 1 + 5 (#117) : de l'inscription à la déconnexion avec CSRF actif."""

    def test_parcours_inscription_confirmation_connexion_espace_deconnexion_avec_csrf(self):
        client = Client(enforce_csrf_checks=True)
        email = "parcours.complet@uca.ac.ma"
        mot_de_passe = _mot_de_passe()

        # 1. Initialisation du cookie CSRF
        csrf_init = client.get(f"{API}/auth/csrf")
        assert csrf_init.status_code == 204
        jeton_csrf = client.cookies[settings.CSRF_COOKIE_NAME].value

        # 2. Inscription : compte créé en attente, e-mail envoyé dans la boîte fictive
        inscription = client.post(
            f"{API}/auth/register/student",
            {
                "email": email,
                "first_name": "Samia",
                "last_name": "Exemple",
                "password": mot_de_passe,
            },
            content_type="application/json",
            HTTP_X_CSRFTOKEN=jeton_csrf,
        )
        assert inscription.status_code == 201
        assert inscription.json() == {"detail": MESSAGE_INSCRIPTION}
        compte = User.objects.get(email=email)
        assert compte.role == Role.ETUDIANT
        assert compte.is_active is False
        assert compte.en_attente_confirmation is True
        assert len(mail.outbox) == 1

        # 3. Connexion refusée avant confirmation ; espace étudiant inaccessible
        avant_confirmation = _login(client, email, mot_de_passe, HTTP_X_CSRFTOKEN=jeton_csrf)
        assert avant_confirmation.status_code == 403
        assert avant_confirmation.json()["code"] == "ACCOUNT_NOT_ACTIVE"
        assert _get_me(client).status_code == 401
        assert _get_student_me(client).status_code == 401

        # 4. Confirmation via le lien reçu dans la boîte de test
        jeton_confirmation = _extraire_jeton_email()
        confirmation = _confirmer(client, jeton_confirmation, HTTP_X_CSRFTOKEN=jeton_csrf)
        assert confirmation.status_code == 204
        compte.refresh_from_db()
        assert compte.is_active is True
        assert compte.en_attente_confirmation is False

        # 5. Connexion réussie et rotation du jeton CSRF par Django
        connexion = _login(client, email, mot_de_passe, HTTP_X_CSRFTOKEN=jeton_csrf)
        assert connexion.status_code == 200
        assert connexion.json() == {
            "id": compte.pk,
            "email": email,
            "first_name": "Samia",
            "last_name": "Exemple",
            "role": "etudiant",
        }
        nouveau_csrf = client.cookies[settings.CSRF_COOKIE_NAME].value
        assert nouveau_csrf != jeton_csrf

        # 6. Accès à l'espace étudiant
        me = _get_me(client)
        espace = _get_student_me(client)
        assert me.status_code == 200
        assert espace.status_code == 200
        assert espace.json()["id"] == compte.pk
        assert espace["Cache-Control"] == "no-store"

        # 7. Déconnexion avec le jeton CSRF renouvelé, puis accès refusé
        deconnexion = _logout(client, HTTP_X_CSRFTOKEN=nouveau_csrf)
        assert deconnexion.status_code == 204
        assert _get_me(client).status_code == 401
        assert _get_student_me(client).status_code == 401


# ===========================================================================
# 2. Inscription étudiante : domaine, doublon anti-énumération, validation, débit
# ===========================================================================


@pytest.mark.django_db
class TestInscriptionEtudiant:
    """Scénarios 1 & 2 (#117) — F01 : inscription et règles de refus."""

    def test_inscription_valide_retourne_201(self, client):
        reponse = _inscrire(client, email="nouveau@uca.ac.ma")
        assert reponse.status_code == 201
        assert reponse.json() == {"detail": MESSAGE_INSCRIPTION}
        compte = User.objects.get(email="nouveau@uca.ac.ma")
        assert compte.role == Role.ETUDIANT
        assert compte.is_active is False
        assert compte.en_attente_confirmation is True

    @pytest.mark.parametrize(
        "email_hors_domaine",
        [
            "etudiant@gmail.com",
            "rh@entreprise.ma",
            "etudiant@etu.uca.ac.ma",
            "etudiant@uca.ac.ma.example.org",
        ],
    )
    def test_adresse_hors_domaine_est_refusee_en_422(self, client, email_hors_domaine):
        reponse = _inscrire(client, email=email_hors_domaine)
        assert reponse.status_code == 422
        assert reponse.json()["code"] == "VALIDATION_ERROR"
        assert "email" in reponse.json()["errors"]
        assert not User.objects.filter(email__iexact=email_hors_domaine).exists()
        assert len(mail.outbox) == 0

    def test_inscription_compte_existant_meme_reponse_publique_et_compte_conserve(
        self, client, etudiant_actif
    ):
        """Une inscription sur un compte existant renvoie la même 201 sans altérer le compte."""
        nouvelle = _inscrire(client, email="nouvelle.fictive@uca.ac.ma")
        autre_secret = _mot_de_passe()
        doublon = _inscrire(
            client,
            email=f"  {etudiant_actif.email.upper()}  ",
            mot_de_passe=autre_secret,
            first_name="Autre",
            last_name="Nom",
        )

        assert nouvelle.status_code == doublon.status_code == 201
        assert nouvelle.json() == doublon.json() == {"detail": MESSAGE_INSCRIPTION}
        assert "déjà" not in str(doublon.json()).lower()
        assert "existe" not in str(doublon.json()).lower()

        assert User.objects.filter(email=etudiant_actif.email).count() == 1
        etudiant_actif.refresh_from_db()
        assert etudiant_actif.is_active is True
        assert etudiant_actif.role == Role.ETUDIANT
        assert etudiant_actif.first_name == "Samia"
        assert etudiant_actif.check_password(etudiant_actif._mot_de_passe_clair)
        assert not etudiant_actif.check_password(autre_secret)

    def test_inscription_compte_en_attente_meme_reponse_et_renouvelle_le_lien(self, client):
        email = "attente.doublon@uca.ac.ma"
        premiere = _inscrire(client, email=email)
        ancien_jeton = _extraire_jeton_email()

        seconde = _inscrire(client, email=email)
        nouveau_jeton = _extraire_jeton_email()

        assert premiere.status_code == seconde.status_code == 201
        assert premiere.json() == seconde.json()
        assert nouveau_jeton != ancien_jeton
        assert _confirmer(client, ancien_jeton).status_code == 422
        assert _confirmer(client, nouveau_jeton).status_code == 204

    @pytest.mark.parametrize(
        "champ_interdit",
        [
            {"role": "administrateur"},
            {"status": "ACTIVE"},
            {"is_staff": True},
            {"is_superuser": True},
            {"owner": 1},
            {"company_id": 1},
            {"champ_inconnu": "valeur_arbitraire"},
        ],
    )
    def test_champs_reserves_ou_inconnus_rejetes_en_422(self, client, champ_interdit):
        email = "tentative-champ@uca.ac.ma"
        reponse = _inscrire(client, email=email, **champ_interdit)
        assert reponse.status_code == 422
        assert reponse.json()["code"] == "VALIDATION_ERROR"
        assert not User.objects.filter(email=email).exists()

    def test_mot_de_passe_trop_court_rejete_422(self, client):
        reponse = _inscrire(client, email="court@uca.ac.ma", mot_de_passe="Court1!")
        assert reponse.status_code == 422
        assert reponse.json()["code"] == "VALIDATION_ERROR"
        assert "password" in reponse.json()["errors"]

    def test_limite_de_debit_inscription_retourne_429_avec_retry_after(self, client):
        for indice in range(5):
            assert _inscrire(client, email=f"debit-{indice}@uca.ac.ma").status_code == 201

        bloquee = _inscrire(client, email="debit-bloque@uca.ac.ma")
        assert bloquee.status_code == 429
        assert bloquee.json()["code"] == "THROTTLED"
        assert int(bloquee["Retry-After"]) > 0


# ===========================================================================
# 3. Confirmation d'adresse : lien expiré, déjà utilisé, inconnu
# ===========================================================================


@pytest.mark.django_db
class TestConfirmationAdresse:
    """Scénario 3 (#117) — un lien invalide, expiré ou rejoué ne modifie pas le compte."""

    def test_lien_confirmation_expire_ne_modifie_pas_le_compte(self, client):
        email = "lien.expire@uca.ac.ma"
        assert _inscrire(client, email=email).status_code == 201
        jeton = _extraire_jeton_email()
        compte = User.objects.get(email=email)
        expiration = timezone.now() - timedelta(minutes=5)
        User.objects.filter(pk=compte.pk).update(confirmation_token_expire_le=expiration)

        reponse = _confirmer(client, jeton)
        assert reponse.status_code == 422
        assert reponse.json()["code"] == "CONFIRMATION_LINK_INVALID"

        compte.refresh_from_db()
        assert compte.is_active is False
        assert compte.en_attente_confirmation is True
        assert compte.confirmation_token_expire_le == expiration

    def test_lien_confirmation_deja_utilise_ne_modifie_pas_le_compte(self, client):
        email = "lien.rejoue@uca.ac.ma"
        assert _inscrire(client, email=email).status_code == 201
        jeton = _extraire_jeton_email()
        assert _confirmer(client, jeton).status_code == 204

        rejeu = _confirmer(client, jeton)
        assert rejeu.status_code == 422
        assert rejeu.json()["code"] == "CONFIRMATION_LINK_INVALID"

        compte = User.objects.get(email=email)
        assert compte.is_active is True
        assert compte.en_attente_confirmation is False

    def test_lien_confirmation_inconnu_retourne_422(self, client):
        reponse = _confirmer(client, "jeton-inconnu-invalide")
        assert reponse.status_code == 422
        assert reponse.json()["code"] == "CONFIRMATION_LINK_INVALID"

    def test_confirmation_ne_reactive_pas_un_compte_desactive(self, client, etudiant_desactive):
        jeton = secrets.token_urlsafe(32)
        etudiant_desactive.en_attente_confirmation = False
        etudiant_desactive.confirmation_token_hash = hacher_jeton(jeton)
        etudiant_desactive.confirmation_token_expire_le = timezone.now() + timedelta(hours=1)
        etudiant_desactive.save(
            update_fields=[
                "en_attente_confirmation",
                "confirmation_token_hash",
                "confirmation_token_expire_le",
            ]
        )

        reponse = _confirmer(client, jeton)
        assert reponse.status_code == 422
        assert reponse.json()["code"] == "CONFIRMATION_LINK_INVALID"
        etudiant_desactive.refresh_from_db()
        assert etudiant_desactive.is_active is False


# ===========================================================================
# 4. Connexion, identifiants invalides, compte désactivé et 429
# ===========================================================================


@pytest.mark.django_db
class TestConnexionEtLimitationDebit:
    """Scénarios 3 & 4 (#117) — F02 : connexion, anti-énumération et 429."""

    def test_connexion_valide_retourne_200(self, client, etudiant_actif):
        reponse = _login(client, etudiant_actif.email, etudiant_actif._mot_de_passe_clair)
        assert reponse.status_code == 200
        assert reponse.json()["role"] == Role.ETUDIANT

    def test_identifiants_invalides_et_email_inexistant_donnent_la_meme_401(
        self, client, etudiant_actif
    ):
        mauvais_secret = _mot_de_passe()
        mauvais_mdp = _login(client, etudiant_actif.email, mauvais_secret)
        email_inconnu = _login(client, "inexistant@uca.ac.ma", mauvais_secret)

        assert mauvais_mdp.status_code == email_inconnu.status_code == 401
        assert mauvais_mdp.json() == email_inconnu.json()
        assert mauvais_mdp.json()["code"] == "INVALID_CREDENTIALS"
        assert mauvais_mdp["WWW-Authenticate"] == "Session"
        assert email_inconnu["WWW-Authenticate"] == "Session"

    def test_compte_desactive_mot_de_passe_correct_retourne_403(self, client, etudiant_desactive):
        reponse = _login(
            client, etudiant_desactive.email, etudiant_desactive._mot_de_passe_clair
        )
        assert reponse.status_code == 403
        assert reponse.json()["code"] == "ACCOUNT_NOT_ACTIVE"

    def test_compte_desactive_mauvais_mot_de_passe_retourne_401(self, client, etudiant_desactive):
        reponse = _login(client, etudiant_desactive.email, _mot_de_passe())
        assert reponse.status_code == 401
        assert reponse.json()["code"] == "INVALID_CREDENTIALS"

    def test_depassement_seuil_connexion_retourne_429_avec_retry_after(
        self, client, etudiant_actif
    ):
        """Contrat #115 : 5 tentatives/min par IP et adresse ; la 6e retourne 429 + Retry-After."""
        mauvais_secret = _mot_de_passe()
        for _ in range(5):
            tentative = _login(client, etudiant_actif.email, mauvais_secret)
            assert tentative.status_code == 401

        bloquee = _login(client, etudiant_actif.email, mauvais_secret)
        assert bloquee.status_code == 429
        assert bloquee.json()["code"] == "THROTTLED"
        assert int(bloquee["Retry-After"]) > 0


# ===========================================================================
# 5. Compte désactivé : révocation immédiate (AUT-02)
# ===========================================================================


@pytest.mark.django_db
class TestAccesCompteDesactive:
    """Scénario 3 (#117) / AUT-02 : un compte désactivé perd immédiatement ses accès."""

    def test_compte_desactive_ne_peut_pas_acceder_aux_routes_protegees(
        self, client, etudiant_desactive
    ):
        client.force_login(etudiant_desactive)
        assert _get_me(client).status_code in (401, 403)
        assert _get_student_me(client).status_code in (401, 403)

    def test_desactivation_revoque_acces_immediat(self, client, etudiant_actif):
        _connecter(client, etudiant_actif)
        assert _get_me(client).status_code == 200
        assert _get_student_me(client).status_code == 200

        etudiant_actif.is_active = False
        etudiant_actif.save(update_fields=["is_active"])

        assert _get_me(client).status_code in (401, 403)
        assert _get_student_me(client).status_code in (401, 403)


# ===========================================================================
# 6. CSRF, expiration de session et déconnexion
# ===========================================================================


@pytest.mark.django_db
class TestCsrfEtSessionWeb:
    """Scénario 5 (#117) : CSRF serveur, expiration et révocation à la déconnexion."""

    def test_csrf_verifie_sur_toutes_les_ecritures_web(self, etudiant_actif):
        client = Client(enforce_csrf_checks=True)

        # Inscription, confirmation et connexion refusées sans CSRF -> 403 CSRF_FAILED
        assert _inscrire(client, email="sans-csrf@uca.ac.ma").status_code == 403
        assert _inscrire(client, email="sans-csrf@uca.ac.ma").json()["code"] == "CSRF_FAILED"

        confirmation = _confirmer(client, "jeton-fictif", HTTP_X_CSRFTOKEN="csrf-invalide")
        assert confirmation.status_code == 403
        assert confirmation.json()["code"] == "CSRF_FAILED"

        connexion_sans_csrf = _login(
            client, etudiant_actif.email, etudiant_actif._mot_de_passe_clair
        )
        assert connexion_sans_csrf.status_code == 403
        assert connexion_sans_csrf.json()["code"] == "CSRF_FAILED"

        # Avec jeton valide : connexion acceptée, mais déconnexion sans CSRF refusée
        assert client.get(f"{API}/auth/csrf").status_code == 204
        jeton = client.cookies[settings.CSRF_COOKIE_NAME].value
        assert (
            _login(
                client,
                etudiant_actif.email,
                etudiant_actif._mot_de_passe_clair,
                HTTP_X_CSRFTOKEN=jeton,
            ).status_code
            == 200
        )

        logout_sans_csrf = _logout(client)
        assert logout_sans_csrf.status_code == 403
        assert logout_sans_csrf.json()["code"] == "CSRF_FAILED"

    def test_session_expiree_refuse_acces_espace_etudiant(self, client, etudiant_actif):
        _connecter(client, etudiant_actif)
        assert _get_student_me(client).status_code == 200

        expiration = timezone.now() - timedelta(seconds=1)
        assert Session.objects.update(expire_date=expiration) == 1

        me = _get_me(client)
        espace = _get_student_me(client)
        assert me.status_code == 401
        assert me.json()["code"] == "NOT_AUTHENTICATED"
        assert espace.status_code == 401
        assert espace.json()["code"] == "NOT_AUTHENTICATED"

    def test_logout_invalide_la_session_et_bloque_rejeu_cookie(self, client, etudiant_actif):
        _connecter(client, etudiant_actif)
        cookie_session = client.cookies[settings.SESSION_COOKIE_NAME].value
        assert _get_student_me(client).status_code == 200

        deconnexion = _logout(client)
        assert deconnexion.status_code == 204
        assert not Session.objects.filter(session_key=cookie_session).exists()
        assert _get_me(client).status_code == 401
        assert _get_student_me(client).status_code == 401

        client_rejeu = Client()
        client_rejeu.cookies[settings.SESSION_COOKIE_NAME] = cookie_session
        assert _get_student_me(client_rejeu).status_code == 401

    def test_double_logout_retourne_401_sans_erreur_serveur(self, client, etudiant_actif):
        _connecter(client, etudiant_actif)
        assert _logout(client).status_code == 204

        second = _logout(client)
        assert second.status_code == 401
        assert second.json()["code"] == "NOT_AUTHENTICATED"


# ===========================================================================
# 7. Contrôle d'accès à l'espace étudiant (BFLA) et champs interdits (BOPLA)
# ===========================================================================


@pytest.mark.django_db
class TestControleAccesEspaceEtudiant:
    """Scénario 6 (#117) : étudiant autorisé, visiteur en 401, autres rôles en 403 générique."""

    def test_etudiant_authentifie_accede_a_son_espace(self, client, etudiant_actif):
        _connecter(client, etudiant_actif)
        reponse = _get_student_me(client)
        assert reponse.status_code == 200
        assert reponse.json()["id"] == etudiant_actif.pk
        assert reponse.json()["role"] == Role.ETUDIANT

    def test_visiteur_anonyme_recoit_401_sur_me_et_espace_etudiant(self, client):
        for reponse in (_get_me(client), _get_student_me(client)):
            assert reponse.status_code == 401
            assert reponse.json()["code"] == "NOT_AUTHENTICATED"
            assert reponse["WWW-Authenticate"] == "Session"

    @pytest.mark.parametrize(
        "role",
        [role for role in Role.values if role != Role.ETUDIANT],
    )
    def test_autres_roles_refuses_en_403_sans_reveler_le_role_attendu(self, client, role):
        mot_de_passe = _mot_de_passe()
        email = f"{role}@entreprise.example"
        User.objects.create_user(
            username=email,
            email=email,
            password=mot_de_passe,
            role=role,
            is_active=True,
        )
        assert _login(client, email, mot_de_passe).status_code == 200
        assert _get_me(client).status_code == 200

        reponse = _get_student_me(client)
        assert reponse.status_code == 403
        corps = reponse.json()
        assert corps == {"detail": "Action non autorisée.", "code": "ROLE_FORBIDDEN"}
        texte = str(corps).lower()
        assert "etudiant" not in texte
        assert "étudiant" not in texte


@pytest.mark.django_db
class TestChampsInterditsParcoursWeb:
    """Contrat #115 (`additionalProperties: false`) : champs forgés rejetés en 422."""

    @pytest.mark.parametrize(
        "champ_forge",
        [
            {"role": "administrateur"},
            {"status": "ACTIVE"},
            {"owner": 1},
            {"company_id": 1},
            {"champ_forge": "valeur"},
        ],
    )
    def test_champs_interdits_rejetes_en_422_sur_login_et_confirmation(
        self, client, etudiant_actif, champ_forge
    ):
        login_reponse = client.post(
            f"{API}/auth/login",
            {
                "email": etudiant_actif.email,
                "password": etudiant_actif._mot_de_passe_clair,
                **champ_forge,
            },
            content_type="application/json",
        )
        assert login_reponse.status_code == 422
        assert login_reponse.json()["code"] == "VALIDATION_ERROR"

        confirm_reponse = client.post(
            f"{API}/auth/register/student/confirm",
            {"token": "jeton-fictif", **champ_forge},
            content_type="application/json",
        )
        assert confirm_reponse.status_code == 422
        assert confirm_reponse.json()["code"] == "VALIDATION_ERROR"
