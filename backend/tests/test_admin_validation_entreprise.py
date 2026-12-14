"""Tests fonctionnels et de sécurité : validation des comptes entreprise (F40, #45, #56, #59).

Couvre :
- #45 [Story ADM-04] Valider les comptes entreprise (F40, R3, R9)
- #56 [Abus AS-ADM02] Appeler une action administrative sans autorisation ou par CSRF
- #59 [Abus AS-ADM05] Activer une entreprise sans remplir les conditions (et concurrence)
"""

import secrets
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, close_old_connections, connection, transaction
from django.test import Client
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.exceptions import EntrepriseDejaValidee
from apps.accounts.models import Entreprise, Role
from apps.accounts.permissions import EstResponsableEntrepriseValidee
from apps.accounts.services import (
    _preparer_confirmation,
    confirmer_adresse,
    valider_compte_entreprise,
)
from apps.audit.models import ActionAudit, EvenementAudit, ResultatAudit

User = get_user_model()
API = "/api/v1"
URL_ATTENTE = f"{API}/admin/company-accounts/pending"


def _url_valider(compte_id: int) -> str:
    return f"{API}/admin/company-accounts/{compte_id}/validate"


def _secret_test() -> str:
    return secrets.token_urlsafe(20)


def _creer_utilisateur(
    *,
    email: str,
    role: str,
    actif: bool = True,
    en_attente_confirmation: bool = False,
    email_verifie_le=None,
    entreprise: Entreprise | None = None,
):
    secret = _secret_test()
    compte = User.objects.create_user(
        username=email,
        email=email,
        first_name="Test",
        last_name="Fictif",
        password=secret,
        role=role,
        is_active=actif,
        en_attente_confirmation=en_attente_confirmation,
        email_verifie_le=email_verifie_le,
        entreprise=entreprise,
    )
    return compte, secret


def _creer_compte_entreprise(
    *,
    email: str = "rh.atlas@atlas-fictif.ma",
    nom_entreprise: str = "Atlas Tech (fictif)",
    email_verifie: bool = True,
    validee_par=None,
    actif: bool = False,
):
    entreprise = Entreprise.objects.create(
        nom=nom_entreprise,
        secteur="Informatique",
        ville="Marrakech",
        validee_le=timezone.now() if validee_par is not None else None,
        validee_par=validee_par,
    )
    compte, secret = _creer_utilisateur(
        email=email,
        role=Role.RESPONSABLE_ENTREPRISE,
        actif=actif,
        en_attente_confirmation=not email_verifie,
        email_verifie_le=timezone.now() if email_verifie else None,
        entreprise=entreprise,
    )
    return compte, entreprise, secret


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
# F40 (#45) — Consultation des comptes en attente et validation nominale
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_admin_liste_comptes_entreprise_en_attente_paginee_et_auditee():
    admin, secret_admin = _creer_utilisateur(
        email="admin.f40@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
    )
    pret, entreprise_prete, _ = _creer_compte_entreprise(
        email="rh.pret@atlas-fictif.ma",
        nom_entreprise="Atlas Tech (fictif)",
        email_verifie=True,
    )
    non_verifie, _, _ = _creer_compte_entreprise(
        email="rh.attente@beta-fictif.ma",
        nom_entreprise="Beta Labs (fictif)",
        email_verifie=False,
    )
    _creer_compte_entreprise(
        email="rh.valide@gamma-fictif.ma",
        nom_entreprise="Gamma Corp (fictif)",
        email_verifie=True,
        validee_par=admin,
        actif=True,
    )
    _creer_utilisateur(email="etudiant.f40@uca.ac.ma", role=Role.ETUDIANT, actif=False)

    client = _client_connecte(admin.email, secret_admin)
    reponse = client.get(URL_ATTENTE)

    assert reponse.status_code == 200
    assert reponse["Cache-Control"] == "no-store"
    donnees = reponse.json()
    assert donnees["count"] == 2
    ids = [item["id"] for item in donnees["results"]]
    assert ids == [pret.id, non_verifie.id]

    premier = donnees["results"][0]
    assert premier["email_verifie"] is True
    assert premier["pret_pour_validation"] is True
    assert premier["entreprise"]["id"] == entreprise_prete.id
    assert premier["entreprise"]["nom"] == "Atlas Tech (fictif)"
    # Aucun champ sensible ni droit technique Django exposé
    for champ_interdit in ("password", "is_staff", "is_superuser", "confirmation_token_hash"):
        assert champ_interdit not in premier

    second = donnees["results"][1]
    assert second["email_verifie"] is False
    assert second["pret_pour_validation"] is False

    trace = EvenementAudit.objects.filter(
        action=ActionAudit.CONSULTATION_ENTREPRISES_ATTENTE,
        resultat=ResultatAudit.SUCCES,
        acteur=admin,
    ).first()
    assert trace is not None
    assert trace.details == {"resultats": 2}


@pytest.mark.django_db
def test_admin_liste_comptes_attente_rejette_parametre_inconnu():
    admin, secret_admin = _creer_utilisateur(
        email="admin.params@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
    )
    client = _client_connecte(admin.email, secret_admin)

    reponse = client.get(f"{URL_ATTENTE}?filtre_inconnu=1")
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"


@pytest.mark.django_db
def test_validation_compte_entreprise_active_compte_entreprise_et_audit():
    admin, secret_admin = _creer_utilisateur(email="admin.val@uca.ac.ma", role=Role.ADMINISTRATEUR)
    compte, entreprise, secret_rh = _creer_compte_entreprise(email="rh.val@atlas-fictif.ma")

    # Avant validation : connexion refusée (R3)
    client_rh = Client()
    assert (
        client_rh.post(
            f"{API}/auth/login",
            {"email": compte.email, "password": secret_rh},
            content_type="application/json",
        ).status_code
        == 403
    )

    client_admin = _client_connecte(admin.email, secret_admin)
    reponse = client_admin.post(
        _url_valider(compte.id),
        {"confirmation": True},
        content_type="application/json",
    )

    assert reponse.status_code == 200
    assert reponse["Cache-Control"] == "no-store"
    corps = reponse.json()
    assert corps["id"] == compte.id
    assert corps["is_active"] is True
    assert corps["entreprise"]["validee_le"] is not None

    compte.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte.is_active is True
    assert compte.role == Role.RESPONSABLE_ENTREPRISE
    assert compte.is_staff is False
    assert compte.is_superuser is False
    assert entreprise.est_validee is True
    assert entreprise.validee_par_id == admin.id
    assert str(entreprise) == "Atlas Tech (fictif)"

    # Le compte n'apparaît plus dans la liste en attente
    assert client_admin.get(URL_ATTENTE).json()["count"] == 0

    # Le responsable entreprise peut désormais se connecter
    assert (
        client_rh.post(
            f"{API}/auth/login",
            {"email": compte.email, "password": secret_rh},
            content_type="application/json",
        ).status_code
        == 200
    )

    # Permission métier EstResponsableEntrepriseValidee satisfaite
    class _Req:
        user = compte

    assert EstResponsableEntrepriseValidee().has_permission(_Req(), None) is True

    # Événement d'audit immuable créé
    trace = EvenementAudit.objects.get(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.SUCCES,
    )
    assert trace.acteur_id == admin.id
    assert trace.acteur_role == Role.ADMINISTRATEUR
    assert trace.cible_type == "compte_entreprise"
    assert trace.cible_id == str(compte.id)
    assert trace.details == {"entreprise_id": entreprise.id}


@pytest.mark.django_db
def test_r3_confirmation_email_responsable_entreprise_laisse_compte_inactif():
    compte, entreprise, secret_rh = _creer_compte_entreprise(
        email="rh.r3@atlas-fictif.ma",
        email_verifie=False,
    )
    assert entreprise.est_validee is False
    assert str(entreprise) == "Atlas Tech (fictif)"
    jeton = _preparer_confirmation(compte)

    confirmer_adresse(jeton)

    compte.refresh_from_db()
    assert compte.en_attente_confirmation is False
    assert compte.email_verifie_le is not None
    assert compte.is_active is False

    # Toujours impossible de se connecter avant validation administrative (R3)
    client = Client()
    reponse = client.post(
        f"{API}/auth/login",
        {"email": compte.email, "password": secret_rh},
        content_type="application/json",
    )
    assert reponse.status_code == 403
    assert reponse.json()["code"] == "ACCOUNT_NOT_ACTIVE"


@pytest.mark.django_db
def test_r3_defense_en_profondeur_entreprise_non_validee_bloquee_meme_si_active_en_base():
    compte, _entreprise, secret_rh = _creer_compte_entreprise(
        email="rh.defense@atlas-fictif.ma",
        email_verifie=True,
        actif=True,  # Simule une incohérence manuelle sans validation d'entreprise
    )

    client = Client()
    reponse = client.post(
        f"{API}/auth/login",
        {"email": compte.email, "password": secret_rh},
        content_type="application/json",
    )
    assert reponse.status_code == 403
    assert reponse.json()["code"] == "ACCOUNT_NOT_ACTIVE"

    class _Req:
        user = compte

    assert EstResponsableEntrepriseValidee().has_permission(_Req(), None) is False

    # Et un non-responsable (étudiant) échoue dès super().has_permission
    etudiant, _ = _creer_utilisateur(email="etudiant.perm@uca.ac.ma", role=Role.ETUDIANT)

    class _ReqEtudiant:
        user = etudiant

    assert EstResponsableEntrepriseValidee().has_permission(_ReqEtudiant(), None) is False


# ---------------------------------------------------------------------------
# AS-ADM05 (#59) — Refus des conditions invalides, mass assignment, contraintes
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_as_adm05_refuse_validation_si_email_non_verifie():
    admin, secret_admin = _creer_utilisateur(email="admin.e1@uca.ac.ma", role=Role.ADMINISTRATEUR)
    compte, entreprise, _ = _creer_compte_entreprise(
        email="rh.nonverifie@atlas-fictif.ma",
        email_verifie=False,
    )
    client = _client_connecte(admin.email, secret_admin)

    reponse = client.post(
        _url_valider(compte.id),
        {"confirmation": True},
        content_type="application/json",
    )

    assert reponse.status_code == 409
    assert reponse.json()["code"] == "EMAIL_NOT_VERIFIED"
    compte.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte.is_active is False
    assert entreprise.validee_le is None

    trace = EvenementAudit.objects.get(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.REFUS,
    )
    assert trace.acteur_id == admin.id
    assert trace.details == {"motif": "email_non_verifie"}


@pytest.mark.django_db
@pytest.mark.parametrize(
    "role_cible",
    [
        Role.ETUDIANT,
        Role.TUTEUR_ENTREPRISE,
        Role.ENCADRANT_ACADEMIQUE,
        Role.ADMINISTRATEUR,
        Role.RESPONSABLE_ENTREPRISE,  # sans entreprise rattachée
    ],
)
def test_as_adm05_refuse_validation_compte_non_eligible(role_cible):
    admin, secret_admin = _creer_utilisateur(
        email=f"admin.elig.{role_cible}@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
    )
    cible, _ = _creer_utilisateur(
        email=f"cible.{role_cible}@uca.ac.ma",
        role=role_cible,
        actif=False,
        email_verifie_le=timezone.now(),
        entreprise=None,
    )
    client = _client_connecte(admin.email, secret_admin)

    reponse = client.post(
        _url_valider(cible.id),
        {"confirmation": True},
        content_type="application/json",
    )

    assert reponse.status_code == 409
    assert reponse.json()["code"] == "COMPANY_VALIDATION_NOT_ELIGIBLE"
    cible.refresh_from_db()
    assert cible.is_active is False
    assert EvenementAudit.objects.filter(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.REFUS,
        cible_id=str(cible.id),
        details={"motif": "role_ou_entreprise_invalide"},
    ).exists()


@pytest.mark.django_db
def test_as_adm05_refuse_double_validation_et_compte_inexistant():
    admin, secret_admin = _creer_utilisateur(email="admin.dup@uca.ac.ma", role=Role.ADMINISTRATEUR)
    compte, entreprise, _ = _creer_compte_entreprise(
        email="rh.deja@atlas-fictif.ma",
        email_verifie=True,
        validee_par=admin,
        actif=True,
    )
    date_initiale = entreprise.validee_le
    client = _client_connecte(admin.email, secret_admin)

    reponse_deja = client.post(
        _url_valider(compte.id),
        {"confirmation": True},
        content_type="application/json",
    )
    assert reponse_deja.status_code == 409
    assert reponse_deja.json()["code"] == "ALREADY_VALIDATED"
    entreprise.refresh_from_db()
    assert entreprise.validee_le == date_initiale
    assert EvenementAudit.objects.filter(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.REFUS,
        details={"motif": "deja_valide"},
    ).exists()

    reponse_404 = client.post(
        _url_valider(999999),
        {"confirmation": True},
        content_type="application/json",
    )
    assert reponse_404.status_code == 404
    assert EvenementAudit.objects.filter(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.REFUS,
        cible_id="999999",
        details={"motif": "compte_introuvable"},
    ).exists()


@pytest.mark.django_db
@pytest.mark.parametrize(
    "charge",
    [
        {},
        {"confirmation": False},
        {"confirmation": True, "is_active": True},
        {"confirmation": True, "role": "administrateur"},
        {"confirmation": True, "is_staff": True},
        {"confirmation": True, "validee_le": "2026-01-01T00:00:00Z"},
    ],
)
def test_as_adm05_rejette_confirmation_absente_ou_champs_forges(charge):
    admin, secret_admin = _creer_utilisateur(email="admin.mass@uca.ac.ma", role=Role.ADMINISTRATEUR)
    compte, entreprise, _ = _creer_compte_entreprise(email="rh.mass@atlas-fictif.ma")
    client = _client_connecte(admin.email, secret_admin)

    reponse = client.post(
        _url_valider(compte.id),
        charge,
        content_type="application/json",
    )

    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"
    compte.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte.is_active is False
    assert entreprise.validee_le is None


@pytest.mark.django_db
def test_as_adm05_contraintes_sql_entreprise_et_role():
    admin, _ = _creer_utilisateur(email="admin.sql@uca.ac.ma", role=Role.ADMINISTRATEUR)

    # Validation incohérente : validee_le sans validee_par
    with pytest.raises(IntegrityError), transaction.atomic():
        Entreprise.objects.create(
            nom="Entreprise Incohérente 1",
            validee_le=timezone.now(),
            validee_par=None,
        )

    # Validation incohérente : validee_par sans validee_le
    with pytest.raises(IntegrityError), transaction.atomic():
        Entreprise.objects.create(
            nom="Entreprise Incohérente 2",
            validee_le=None,
            validee_par=admin,
        )

    # Un étudiant ne peut pas être rattaché à une entreprise
    entreprise = Entreprise.objects.create(nom="Entreprise Valide")
    with pytest.raises(IntegrityError), transaction.atomic():
        _creer_utilisateur(
            email="etudiant.ent@uca.ac.ma",
            role=Role.ETUDIANT,
            entreprise=entreprise,
        )


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_as_adm05_concurrence_postgresql_une_seule_validation_aboutit():
    if connection.vendor != "postgresql":
        pytest.skip("Test de verrouillage select_for_update exécuté sur PostgreSQL.")

    admin, _ = _creer_utilisateur(email="admin.conc@uca.ac.ma", role=Role.ADMINISTRATEUR)
    compte, entreprise, _ = _creer_compte_entreprise(email="rh.conc@atlas-fictif.ma")
    barriere = Barrier(2)

    def _tenter(_):
        close_old_connections()
        try:
            barriere.wait(timeout=5)
            valider_compte_entreprise(compte_id=compte.id, administrateur=admin)
            return "succes"
        except EntrepriseDejaValidee:
            return "deja_valide"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultats = sorted(pool.map(_tenter, range(2)))

    assert resultats == ["deja_valide", "succes"]
    compte.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte.is_active is True
    assert entreprise.est_validee is True
    assert (
        EvenementAudit.objects.filter(
            action=ActionAudit.VALIDATION_ENTREPRISE,
            resultat=ResultatAudit.SUCCES,
            cible_id=str(compte.id),
        ).count()
        == 1
    )
    assert (
        EvenementAudit.objects.filter(
            action=ActionAudit.VALIDATION_ENTREPRISE,
            resultat=ResultatAudit.REFUS,
            cible_id=str(compte.id),
        ).count()
        == 1
    )


# ---------------------------------------------------------------------------
# AS-ADM02 (#56) — Autorisation stricte, moindre privilège et CSRF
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
def test_as_adm02_roles_non_admin_refuses_sur_f40_et_journalises(role_non_admin):
    compte_cible, entreprise, _ = _creer_compte_entreprise(
        email=f"rh.cible.{role_non_admin}@atlas-fictif.ma"
    )
    acteur, secret = _creer_utilisateur(
        email=f"acteur.{role_non_admin}@uca.ac.ma",
        role=role_non_admin,
        actif=True,
    )
    client = _client_connecte(acteur.email, secret)

    rep_liste = client.get(URL_ATTENTE)
    assert rep_liste.status_code == 403
    assert rep_liste.json()["code"] == "ROLE_FORBIDDEN"

    rep_val = client.post(
        _url_valider(compte_cible.id),
        {"confirmation": True},
        content_type="application/json",
    )
    assert rep_val.status_code == 403
    assert rep_val.json()["code"] == "ROLE_FORBIDDEN"

    compte_cible.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte_cible.is_active is False
    assert entreprise.validee_le is None

    assert EvenementAudit.objects.filter(
        action=ActionAudit.CONSULTATION_ENTREPRISES_ATTENTE,
        resultat=ResultatAudit.REFUS,
        acteur=acteur,
        details={"motif": "role_non_autorise"},
    ).exists()
    assert EvenementAudit.objects.filter(
        action=ActionAudit.VALIDATION_ENTREPRISE,
        resultat=ResultatAudit.REFUS,
        acteur=acteur,
        cible_id=str(compte_cible.id),
        details={"motif": "role_non_autorise"},
    ).exists()


@pytest.mark.django_db
def test_as_adm02_anonyme_et_admin_inactif_refuses():
    compte_cible, _, _ = _creer_compte_entreprise(email="rh.anon@atlas-fictif.ma")

    # Anonyme -> 401
    client_anonyme = Client()
    assert client_anonyme.get(URL_ATTENTE).status_code == 401
    assert (
        client_anonyme.post(
            _url_valider(compte_cible.id),
            {"confirmation": True},
            content_type="application/json",
        ).status_code
        == 401
    )

    # Admin désactivé -> 403
    admin_inactif, _ = _creer_utilisateur(
        email="admin.inactif@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
        actif=False,
    )
    api_client = APIClient()
    api_client.force_authenticate(user=admin_inactif)
    assert api_client.get(URL_ATTENTE).status_code == 403
    assert (
        api_client.post(
            _url_valider(compte_cible.id),
            {"confirmation": True},
            format="json",
        ).status_code
        == 403
    )


@pytest.mark.django_db
def test_as_adm02_csrf_obligatoire_sur_validation_entreprise():
    admin, secret_admin = _creer_utilisateur(email="admin.csrf@uca.ac.ma", role=Role.ADMINISTRATEUR)
    compte, entreprise, _ = _creer_compte_entreprise(email="rh.csrf@atlas-fictif.ma")
    client = _client_connecte(admin.email, secret_admin, enforce_csrf=True)

    # Sans jeton CSRF -> 403 CSRF_FAILED
    rep_sans = client.post(
        _url_valider(compte.id),
        {"confirmation": True},
        content_type="application/json",
    )
    assert rep_sans.status_code == 403
    assert rep_sans.json()["code"] == "CSRF_FAILED"

    # Avec jeton CSRF invalide -> 403 CSRF_FAILED
    rep_faux = client.post(
        _url_valider(compte.id),
        {"confirmation": True},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=_secret_test(),
    )
    assert rep_faux.status_code == 403
    assert rep_faux.json()["code"] == "CSRF_FAILED"

    compte.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte.is_active is False
    assert entreprise.validee_le is None

    # Avec jeton CSRF valide -> 200
    client.get(f"{API}/auth/csrf")
    rep_ok = client.post(
        _url_valider(compte.id),
        {"confirmation": True},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
    )
    assert rep_ok.status_code == 200


@pytest.mark.django_db
def test_as_adm02_methodes_interdites_et_moindre_privilege_administrateur():
    admin, secret_admin = _creer_utilisateur(email="admin.mp@uca.ac.ma", role=Role.ADMINISTRATEUR)
    compte, _, _ = _creer_compte_entreprise(email="rh.mp@atlas-fictif.ma")
    assert admin.is_staff is False
    assert admin.is_superuser is False

    client = _client_connecte(admin.email, secret_admin)
    assert client.get(_url_valider(compte.id)).status_code == 405
    assert (
        client.put(_url_valider(compte.id), {}, content_type="application/json").status_code == 405
    )
    assert client.delete(_url_valider(compte.id)).status_code == 405
    assert client.post(
        _url_valider(compte.id),
        "confirmation=true",
        content_type="application/x-www-form-urlencoded",
    ).status_code == 415

    # Le rôle administrateur ne donne pas accès aux routes réservées aux étudiants
    assert client.get(f"{API}/student/me").status_code == 403
