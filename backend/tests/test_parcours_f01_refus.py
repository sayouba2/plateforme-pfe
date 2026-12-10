"""
Tests de sécurité — Parcours F01/F02 : refus attendus.
Sous-tâche de Samia Rouigui, liée à l'issue #93.

Périmètre :
  - Compte désactivé (DISABLED) : connexion et accès aux ressources protégées.
  - Jeton révoqué après déconnexion.
  - Accès croisé de rôle (BFLA) : 403 sans détail sur le rôle requis.
  - Accès à un objet hors périmètre (BOLA) : 404 identique objet absent ou hors périmètre.
  - Champs interdits côté client (role, status, owner) : rejetés en 422.

Référence spécification : archetecture_api_et_specification_backend.pdf v0.1.0-draft.

Ces tests s'appuient sur les endpoints implémentés par Hamza (issue #93) :
  POST /api/v1/auth/register/student
  POST /api/v1/auth/login
  POST /api/v1/auth/logout
  GET  /api/v1/me

Les tests sont marqués ``xfail`` tant que les endpoints n'existent pas.
Supprimer le marqueur ``xfail`` de chaque groupe dès que l'endpoint correspondant est livré.
"""

import secrets

import pytest
from django.contrib.auth import get_user_model

from apps.accounts.models import Role

User = get_user_model()

# ---------------------------------------------------------------------------
# Préfixe de l'API — ARCHITECTURE.md §4 : endpoints métier sous /api/v1/.
# La sonde /api/health/ est la seule route sans version.
# À confirmer avec Hamza avant de supprimer les marqueurs xfail :
# si ses endpoints sont sous /api/v1/auth/login, mettre API = "/api/v1".
# ---------------------------------------------------------------------------
API = "/api/v1"

# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture()
def etudiant_actif(db):
    """Compte étudiant ACTIVE avec un mot de passe valide."""
    mot_de_passe = secrets.token_urlsafe(16)
    user = User.objects.create_user(
        username="etudiant-test@uca.ac.ma",
        email="etudiant-test@uca.ac.ma",
        password=mot_de_passe,
        role=Role.ETUDIANT,
        is_active=True,
    )
    # On retourne l'objet et le mot de passe en clair pour les tests de connexion.
    user._mot_de_passe_clair = mot_de_passe
    return user


@pytest.fixture()
def etudiant_desactive(db):
    """Compte étudiant DISABLED : is_active=False, mot de passe correct."""
    mot_de_passe = secrets.token_urlsafe(16)
    user = User.objects.create_user(
        username="etudiant-desactive@uca.ac.ma",
        email="etudiant-desactive@uca.ac.ma",
        password=mot_de_passe,
        role=Role.ETUDIANT,
        is_active=False,
    )
    user._mot_de_passe_clair = mot_de_passe
    return user


@pytest.fixture()
def responsable_actif(db):
    """Compte COMPANY_MANAGER ACTIVE."""
    mot_de_passe = secrets.token_urlsafe(16)
    user = User.objects.create_user(
        username="responsable@entreprise.ma",
        email="responsable@entreprise.ma",
        password=mot_de_passe,
        role=Role.RESPONSABLE_ENTREPRISE,
        is_active=True,
    )
    user._mot_de_passe_clair = mot_de_passe
    return user


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _login(client, email, mot_de_passe):
    """Appelle POST /auth/login et retourne la réponse."""
    return client.post(
        f"{API}/auth/login",
        {"email": email, "password": mot_de_passe},
        content_type="application/json",
    )


def _logout(client):
    """Appelle POST /auth/logout et retourne la réponse."""
    return client.post(f"{API}/auth/logout", content_type="application/json")


def _get_me(client):
    """Appelle GET /me et retourne la réponse."""
    return client.get(f"{API}/me")


# ===========================================================================
# 1. Inscription étudiant
# ===========================================================================


@pytest.mark.django_db
@pytest.mark.xfail(reason="POST /auth/register/student pas encore implémenté (#93)", strict=False)
class TestInscriptionEtudiant:
    """F01 — Inscription d'un compte étudiant."""

    def test_inscription_valide_retourne_201(self, client):
        """Une inscription avec des données valides retourne 201."""
        reponse = client.post(
            f"{API}/auth/register/student",
            {
                "email": "nouveau@uca.ac.ma",
                "first_name": "Test",
                "last_name": "Fictif",
                "password": "MotDePasseValide123!",
            },
            content_type="application/json",
        )
        assert reponse.status_code == 201

    def test_inscription_ne_confirme_pas_existence_compte(self, client, etudiant_actif):
        """
        La réponse d'une inscription avec un email déjà utilisé doit être minimale
        et ne pas révéler qu'un compte existe (spec §3.4).
        Elle renvoie soit 201 (email envoyé quand même) soit 422,
        mais jamais un message du type "cet email est déjà pris".
        """
        reponse = client.post(
            f"{API}/auth/register/student",
            {
                "email": etudiant_actif.email,
                "first_name": "Doublon",
                "last_name": "Fictif",
                "password": "AutreMotDePasse123!",
            },
            content_type="application/json",
        )
        # La spec §3.4 : les réponses d'inscription sont volontairement minimales.
        # On accepte 201 (anti-énumération) ou 422 (validation), mais jamais un message
        # confirmant l'existence du compte.
        assert reponse.status_code in (201, 422)
        if reponse.status_code == 422:
            corps = reponse.json()
            assert "déjà" not in str(corps).lower()
            assert "existe" not in str(corps).lower()

    def test_role_impose_cote_serveur(self, client):
        """
        Le client ne peut pas choisir son rôle à l'inscription (spec §3.3).
        Un champ 'role' dans le corps doit être ignoré ou rejeté en 422.
        """
        reponse = client.post(
            f"{API}/auth/register/student",
            {
                "email": "tentative-role@uca.ac.ma",
                "first_name": "Test",
                "last_name": "Fictif",
                "password": "MotDePasseValide123!",
                "role": "ADMIN",  # champ interdit côté client
            },
            content_type="application/json",
        )
        # Soit le champ est ignoré (201 avec rôle STUDENT en base),
        # soit il est rejeté en 422 (additionalProperties: false).
        assert reponse.status_code in (201, 422)
        if reponse.status_code == 201:
            user = User.objects.get(email="tentative-role@uca.ac.ma")
            assert user.role == Role.ETUDIANT

    def test_mot_de_passe_trop_court_rejete_422(self, client):
        """Un mot de passe de moins de 12 caractères est refusé (spec §3.1)."""
        reponse = client.post(
            f"{API}/auth/register/student",
            {
                "email": "court@uca.ac.ma",
                "first_name": "Test",
                "last_name": "Fictif",
                "password": "Court1!",  # 7 caractères
            },
            content_type="application/json",
        )
        assert reponse.status_code == 422

    def test_champ_inconnu_rejete_422(self, client):
        """Un champ non déclaré dans le schéma est rejeté en 422 (spec §3.3)."""
        reponse = client.post(
            f"{API}/auth/register/student",
            {
                "email": "inconnnu@uca.ac.ma",
                "first_name": "Test",
                "last_name": "Fictif",
                "password": "MotDePasseValide123!",
                "champ_inconnu": "valeur_arbitraire",
            },
            content_type="application/json",
        )
        assert reponse.status_code == 422


# ===========================================================================
# 2. Connexion et compte désactivé
# ===========================================================================


@pytest.mark.django_db
@pytest.mark.xfail(reason="POST /auth/login pas encore implémenté (issue #93)", strict=False)
class TestConnexion:
    """F02 — Connexion et comportement en cas de compte désactivé."""

    def test_connexion_valide_retourne_200(self, client, etudiant_actif):
        """Une connexion avec des identifiants valides retourne 200."""
        reponse = _login(client, etudiant_actif.email, etudiant_actif._mot_de_passe_clair)
        assert reponse.status_code == 200

    def test_identifiants_incorrects_retourne_401(self, client, etudiant_actif):
        """
        Un mot de passe incorrect retourne 401 INVALID_CREDENTIALS (spec §3.1).
        La réponse est identique que l'email existe ou non.
        """
        reponse = _login(client, etudiant_actif.email, "mauvais-mot-de-passe-xyz")
        assert reponse.status_code == 401
        corps = reponse.json()
        assert corps.get("code") == "INVALID_CREDENTIALS"

    def test_email_inexistant_retourne_401_identique(self, client):
        """
        Un email qui n'existe pas retourne exactement le même 401 INVALID_CREDENTIALS
        que celui d'un mauvais mot de passe (spec §3.1 — anti-énumération).
        """
        reponse = _login(client, "inexistant@uca.ac.ma", "n-importe-quel-mot-de-passe")
        assert reponse.status_code == 401
        corps = reponse.json()
        assert corps.get("code") == "INVALID_CREDENTIALS"

    def test_compte_desactive_mot_de_passe_correct_retourne_403(self, client, etudiant_desactive):
        """
        Un compte DISABLED avec le bon mot de passe retourne 403 ACCOUNT_NOT_ACTIVE
        (spec §3.1). Ce code distinct du 401 n'est retourné que si le mot de passe
        est correct — il ne confirme pas l'existence du compte dans le cas contraire.
        """
        reponse = _login(client, etudiant_desactive.email, etudiant_desactive._mot_de_passe_clair)
        assert reponse.status_code == 403
        corps = reponse.json()
        assert corps.get("code") == "ACCOUNT_NOT_ACTIVE"

    def test_compte_desactive_mauvais_mot_de_passe_retourne_401(self, client, etudiant_desactive):
        """
        Un compte DISABLED avec un mauvais mot de passe retourne 401 INVALID_CREDENTIALS,
        pas 403. Cela ne révèle pas que le compte est désactivé (spec §3.1).
        """
        reponse = _login(client, etudiant_desactive.email, "mauvais-mot-de-passe-xyz")
        assert reponse.status_code == 401
        corps = reponse.json()
        assert corps.get("code") == "INVALID_CREDENTIALS"


# ===========================================================================
# 3. Accès à une ressource protégée avec un compte désactivé
# ===========================================================================


@pytest.mark.django_db
@pytest.mark.xfail(reason="GET /me pas encore implémenté (issue #93)", strict=False)
class TestAccesCompteDesactive:
    """Un compte désactivé ne peut pas accéder aux ressources protégées (BFLA/session)."""

    def test_compte_desactive_ne_peut_pas_acceder_au_profil(self, client, etudiant_desactive):
        """
        Même si un jeton ou une session existait, is_active=False bloque l'accès
        (la permission PermissionDeRole vérifie is_active à chaque requête — spec §3.2).
        """
        # On force la connexion au niveau du test client Django pour simuler
        # une session existante qui deviendrait invalide suite à une désactivation.
        client.force_login(etudiant_desactive)
        reponse = _get_me(client)
        assert reponse.status_code in (401, 403)

    def test_desactivation_revoque_acces_immediat(self, client, etudiant_actif):
        """
        Après qu'un admin désactive un compte, le prochain appel API échoue
        même si la session ou le jeton n'a pas encore expiré.
        """
        # Session active
        client.force_login(etudiant_actif)
        assert _get_me(client).status_code == 200

        # Désactivation côté base (simule l'action admin PUT /admin/users/{id}/status)
        etudiant_actif.is_active = False
        etudiant_actif.save(update_fields=["is_active"])

        # L'accès doit être refusé immédiatement
        reponse = _get_me(client)
        assert reponse.status_code in (401, 403)


# ===========================================================================
# 4. Déconnexion révoque le jeton
# ===========================================================================


@pytest.mark.django_db
@pytest.mark.xfail(reason="POST /auth/logout pas encore implémenté (issue #93)", strict=False)
class TestDeconnexion:
    """F02 — Après logout, le jeton d'accès courant est révoqué (spec §3.1)."""

    def test_logout_invalide_la_session(self, client, etudiant_actif):
        """Après POST /auth/logout, GET /me retourne 401 ou 403."""
        # Connexion
        reponse_login = _login(client, etudiant_actif.email, etudiant_actif._mot_de_passe_clair)
        assert reponse_login.status_code == 200

        # Accès valide
        assert _get_me(client).status_code == 200

        # Déconnexion
        reponse_logout = _logout(client)
        assert reponse_logout.status_code in (200, 204)

        # Après logout, le jeton / la session est révoqué
        reponse_apres = _get_me(client)
        assert reponse_apres.status_code in (401, 403)

    def test_double_logout_ne_genere_pas_derreur_serveur(self, client, etudiant_actif):
        """Un second logout après déconnexion doit retourner 401/403, pas 500."""
        _login(client, etudiant_actif.email, etudiant_actif._mot_de_passe_clair)
        _logout(client)
        reponse = _logout(client)
        assert reponse.status_code in (401, 403)


# ===========================================================================
# 5. Accès croisé de rôle — BFLA (spec §3.2)
# ===========================================================================


@pytest.mark.django_db
@pytest.mark.xfail(reason="Endpoints métier pas encore implémentés (issue #93)", strict=False)
class TestBFLA:
    """Un rôle non autorisé reçoit 403 sans détail sur le rôle requis (spec §3.2)."""

    def test_etudiant_ne_peut_pas_acceder_aux_utilisateurs_admin(self, client, etudiant_actif):
        """GET /admin/users est réservé à ADMIN. Un étudiant reçoit 403."""
        client.force_login(etudiant_actif)
        reponse = client.get(f"{API}/admin/users")
        assert reponse.status_code == 403
        # La réponse ne doit pas révéler quel rôle est requis
        corps = str(reponse.json())
        assert "admin" not in corps.lower()
        assert "administrateur" not in corps.lower()

    def test_etudiant_ne_peut_pas_creer_une_offre(self, client, etudiant_actif):
        """POST /offers est réservé à COMPANY_MANAGER. Un étudiant reçoit 403."""
        client.force_login(etudiant_actif)
        reponse = client.post(
            f"{API}/offers",
            {"title": "Offre test", "description": "Description test"},
            content_type="application/json",
        )
        assert reponse.status_code == 403

    def test_etudiant_ne_peut_pas_valider_une_convention(self, client, etudiant_actif):
        """
        POST /admin/conventions/{id}/validate est réservé à ADMIN.
        Un étudiant reçoit 403 (spec §3.2 — exemple du projet).
        """
        client.force_login(etudiant_actif)
        reponse = client.post(
            f"{API}/admin/conventions/1/validate",
            content_type="application/json",
        )
        assert reponse.status_code == 403

    def test_responsable_ne_peut_pas_consulter_utilisateurs_admin(
        self, client, responsable_actif
    ):
        """GET /admin/users est réservé à ADMIN. Un COMPANY_MANAGER reçoit 403."""
        client.force_login(responsable_actif)
        reponse = client.get(f"{API}/admin/users")
        assert reponse.status_code == 403

    def test_utilisateur_non_authentifie_recoit_401(self, client):
        """Un utilisateur anonyme sur un endpoint protégé reçoit 401 (spec §2.1)."""
        reponse = client.get(f"{API}/me")
        assert reponse.status_code == 401


# ===========================================================================
# 6. Accès hors périmètre — BOLA (spec §3.2 et §1.6)
# ===========================================================================


@pytest.mark.django_db
@pytest.mark.xfail(reason="Endpoints candidatures pas encore implémentés (issue #93)", strict=False)
class TestBOLA:
    """
    Un objet hors périmètre retourne 404 — même réponse qu'un objet absent
    (anti-énumération, spec §3.2 et §2.1).
    """

    def test_etudiant_ne_voit_pas_candidature_dun_autre(self, client, db):
        """
        Un étudiant qui accède à /applications/{id} d'un autre étudiant
        reçoit 404 (spec §3.2 — exemple du projet : /applications/43).

        Note XPASS : ce test passe déjà car la route /api/applications/ n'est pas
        encore enregistrée — Django renvoie 404 "route inconnue". Ce n'est pas le
        vrai contrôle d'accès. Dès que l'endpoint sera livré (issue #93 / apps),
        ce test devra vérifier un 404 issu du queryset filtré par propriétaire,
        pas d'une route manquante. Supprimer le marqueur xfail à ce moment-là.
        """
        # Créer deux étudiants
        mdp_a = secrets.token_urlsafe(16)
        mdp_b = secrets.token_urlsafe(16)
        etudiant_a = User.objects.create_user(
            username="etudiant-a@uca.ac.ma",
            email="etudiant-a@uca.ac.ma",
            password=mdp_a,
            role=Role.ETUDIANT,
        )
        User.objects.create_user(
            username="etudiant-b@uca.ac.ma",
            email="etudiant-b@uca.ac.ma",
            password=mdp_b,
            role=Role.ETUDIANT,
        )

        # Simuler une candidature appartenant à étudiant_b avec l'id 999
        # (en pratique Hamza créera une fixture avec une vraie candidature)
        client.force_login(etudiant_a)
        reponse = client.get(f"{API}/applications/999")
        # 404 identique : objet absent ou hors périmètre (anti-énumération)
        assert reponse.status_code == 404

    def test_etudiant_ne_voit_pas_cv_dun_autre(self, client, db):
        """
        GET /cvs/{cvId}/content retourne 404 si le CV appartient à un autre étudiant
        ou n'existe pas (anti-énumération).

        Note XPASS : même situation que test_etudiant_ne_voit_pas_candidature_dun_autre —
        la route n'existe pas encore, Django répond 404 "route inconnue". Le vrai test
        sera valide une fois l'endpoint /api/cvs/ enregistré et le queryset filtré par
        propriétaire. Supprimer le marqueur xfail à ce moment-là.
        """
        etudiant = User.objects.create_user(
            username="etudiant-c@uca.ac.ma",
            email="etudiant-c@uca.ac.ma",
            password=secrets.token_urlsafe(16),
            role=Role.ETUDIANT,
        )
        client.force_login(etudiant)
        reponse = client.get(f"{API}/cvs/99999/content")
        assert reponse.status_code == 404


# ===========================================================================
# 7. Champs interdits côté client (spec §3.3)
# ===========================================================================


@pytest.mark.django_db
@pytest.mark.xfail(reason="PATCH /me pas encore implémenté (issue #93)", strict=False)
class TestChampsInterdits:
    """
    Le client ne peut jamais fournir role, status, owner, company_id.
    Tout champ inconnu est rejeté en 422 (additionalProperties: false).
    """

    def test_patch_me_avec_role_rejete(self, client, etudiant_actif):
        """PATCH /me avec un champ 'role' doit être rejeté (422) ou ignoré."""
        client.force_login(etudiant_actif)
        reponse = client.patch(
            f"{API}/me",
            {"first_name": "Test", "role": "ADMIN"},
            content_type="application/json",
        )
        assert reponse.status_code in (200, 422)
        if reponse.status_code == 200:
            # Le rôle ne doit pas avoir changé
            etudiant_actif.refresh_from_db()
            assert etudiant_actif.role == Role.ETUDIANT

    def test_patch_me_avec_status_rejete(self, client, etudiant_actif):
        """PATCH /me avec un champ 'status' doit être rejeté (422) ou ignoré."""
        client.force_login(etudiant_actif)
        reponse = client.patch(
            f"{API}/me",
            {"first_name": "Test", "status": "ACTIVE"},
            content_type="application/json",
        )
        assert reponse.status_code in (200, 422)

    def test_patch_me_champ_inconnu_rejete_422(self, client, etudiant_actif):
        """PATCH /me avec un champ totalement inconnu retourne 422 (spec §3.3)."""
        client.force_login(etudiant_actif)
        reponse = client.patch(
            f"{API}/me",
            {"first_name": "Test", "champ_forge": "valeur"},
            content_type="application/json",
        )
        assert reponse.status_code == 422
