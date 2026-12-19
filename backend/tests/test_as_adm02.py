"""Tests de sécurité transverses : AS-ADM02 (#56).

Couvre les contre-mesures complémentaires d'autorisation fonctionnelle (OWASP API5),
de séparation stricte entre rôle métier et privilèges techniques Django, de session
invalide ou révoquée en cours de route, et de protection CSRF réelle sur les routes
administratives existantes (F40 et F45).
"""

import secrets
from datetime import date

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.test import Client, RequestFactory
from django.utils import timezone

from apps.accounts.models import Entreprise, Role
from apps.accounts.permissions import EstAdministrateur
from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement
from apps.offers.models import Offre, StatutOffre

User = get_user_model()
API = "/api/v1"
URL_ATTENTE = f"{API}/admin/company-accounts/pending"
URL_AUDIT = f"{API}/admin/audit-logs"


def _secret_test() -> str:
    return f"PfeSec56!{secrets.token_urlsafe(12)}"


def _creer_utilisateur(
    *,
    email: str,
    role: str,
    actif: bool = True,
    is_staff: bool = False,
    is_superuser: bool = False,
):
    mot_de_passe = _secret_test()
    utilisateur = User.objects.create_user(
        username=email,
        email=email,
        password=mot_de_passe,
        role=role,
        first_name="Compte",
        last_name="Fictif",
        is_active=actif,
        is_staff=is_staff,
        is_superuser=is_superuser,
        email_verifie_le=timezone.now(),
    )
    return utilisateur, mot_de_passe


def _creer_entreprise_en_attente(email: str):
    compte, mot_de_passe = _creer_utilisateur(
        email=email,
        role=Role.RESPONSABLE_ENTREPRISE,
        actif=False,
    )
    entreprise = Entreprise.objects.create(
        responsable=compte,
        nom="Atelier Fictif AS-ADM02",
        secteur="Logiciel",
        ville="Marrakech",
    )
    return compte, entreprise, mot_de_passe


def _client_connecte(email: str, mot_de_passe: str, *, enforce_csrf: bool = False) -> Client:
    client = Client(enforce_csrf_checks=enforce_csrf)
    headers = {}
    if enforce_csrf:
        client.get(f"{API}/auth/csrf")
        headers["HTTP_X_CSRFTOKEN"] = client.cookies["csrftoken"].value
    reponse = client.post(
        f"{API}/auth/login",
        {"email": email, "password": mot_de_passe},
        content_type="application/json",
        **headers,
    )
    assert reponse.status_code == 200
    return client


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
def test_as_adm02_privileges_django_ne_contournent_pas_le_role_admin(role_non_admin):
    """Séparation stricte entre privilèges Django (is_staff/is_superuser) et rôle admin."""
    # 1. Contrainte SQL : impossible d'accorder is_staff ou is_superuser à un rôle non-admin
    with pytest.raises(IntegrityError), transaction.atomic():
        _creer_utilisateur(
            email=f"staff.{role_non_admin}@uca.ac.ma",
            role=role_non_admin,
            actif=True,
            is_staff=True,
            is_superuser=False,
        )
    with pytest.raises(IntegrityError), transaction.atomic():
        _creer_utilisateur(
            email=f"super.{role_non_admin}@uca.ac.ma",
            role=role_non_admin,
            actif=True,
            is_staff=False,
            is_superuser=True,
        )

    # 2. Défense en profondeur : même en mémoire, EstAdministrateur refuse is_staff/is_superuser
    # si le rôle métier n'est pas ADMINISTRATEUR.
    utilisateur_memoire = User(
        username=f"mem.{role_non_admin}@uca.ac.ma",
        email=f"mem.{role_non_admin}@uca.ac.ma",
        role=role_non_admin,
        is_active=True,
        is_staff=True,
        is_superuser=True,
    )
    requete = RequestFactory().get(URL_ATTENTE)
    requete.user = utilisateur_memoire
    assert EstAdministrateur().has_permission(requete, None) is False

    # 3. Un compte administrateur métier créé normalement n'a aucun privilège technique Django
    admin, _ = _creer_utilisateur(
        email=f"admin.sans.staff.{role_non_admin}@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
    )
    assert admin.is_staff is False
    assert admin.is_superuser is False


@pytest.mark.django_db
def test_as_adm02_administrateur_refuse_sur_actions_entreprise_et_etudiant():
    """Le rôle administrateur est distinct des routes réservées à l'entreprise et à l'étudiant."""
    admin, mot_de_passe_admin = _creer_utilisateur(
        email="admin.separation@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
    )
    responsable, _ = _creer_utilisateur(
        email="resp.separation@fictif.ma",
        role=Role.RESPONSABLE_ENTREPRISE,
    )
    entreprise = Entreprise.objects.create(
        responsable=responsable,
        nom="Entreprise Séparation Fictive",
        secteur="Énergie",
        ville="Marrakech",
        validee_le=timezone.now(),
    )
    offre = Offre.objects.create(
        company=entreprise,
        title="Stage sécurité applicative",
        description="Analyse et durcissement d'une plateforme web fictive.",
        skills="Python, Django",
        location="Marrakech",
        start_date=date(2027, 2, 1),
        application_deadline=date(2027, 1, 15),
    )

    client = _client_connecte(admin.email, mot_de_passe_admin, enforce_csrf=True)
    client.get(f"{API}/auth/csrf")
    headers = {"HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value}

    assert client.get(f"{API}/student/me").status_code == 403
    assert client.get(f"{API}/company/offers").status_code == 403
    assert (
        client.post(
            f"{API}/company/offers",
            {
                "title": "Offre forgée par admin",
                "description": "Ne doit jamais être créée par un administrateur.",
                "location": "Marrakech",
                "start_date": "2027-03-01",
                "application_deadline": "2027-02-15",
            },
            content_type="application/json",
            **headers,
        ).status_code
        == 403
    )
    assert client.get(f"{API}/company/offers/{offre.id}").status_code == 403
    assert (
        client.patch(
            f"{API}/company/offers/{offre.id}",
            {"title": "Titre modifié"},
            content_type="application/json",
            **headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"{API}/company/offers/{offre.id}/publish",
            {},
            content_type="application/json",
            **headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"{API}/company/offers/{offre.id}/close",
            {},
            content_type="application/json",
            **headers,
        ).status_code
        == 403
    )

    offre.refresh_from_db()
    assert offre.status == StatutOffre.BROUILLON
    assert Offre.objects.count() == 1


@pytest.mark.django_db
def test_as_adm02_session_forgee_et_desactivation_en_cours_de_session_refusees():
    """Une session forgée ou un compte admin désactivé après connexion est refusé sans mutation."""
    compte_cible, entreprise, _ = _creer_entreprise_en_attente(email="cible.session@fictif.ma")
    evenement = enregistrer_evenement(
        action=ActionAudit.AUTH_CONNEXION,
        resultat=ResultatAudit.SUCCES,
    )

    # 1. Cookie de session forgé -> 401 sur toutes les routes admin
    client_forge = Client()
    client_forge.cookies["sessionid"] = "session-invalide-as-adm02"
    assert client_forge.get(URL_ATTENTE).status_code == 401
    assert (
        client_forge.post(
            f"{API}/admin/company-accounts/{compte_cible.id}/validate",
            {"confirmation": True},
            content_type="application/json",
        ).status_code
        == 401
    )
    assert client_forge.get(URL_AUDIT).status_code == 401
    assert client_forge.get(f"{URL_AUDIT}/{evenement.id}").status_code == 401

    # 2. Administrateur désactivé après connexion -> refus immédiat sans changement métier
    admin, mot_de_passe_admin = _creer_utilisateur(
        email="admin.revoque@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
    )
    client_admin = _client_connecte(admin.email, mot_de_passe_admin, enforce_csrf=True)
    client_admin.get(f"{API}/auth/csrf")
    headers = {"HTTP_X_CSRFTOKEN": client_admin.cookies["csrftoken"].value}

    admin.is_active = False
    admin.save(update_fields=["is_active"])

    assert client_admin.get(URL_ATTENTE).status_code in {401, 403}
    assert (
        client_admin.post(
            f"{API}/admin/company-accounts/{compte_cible.id}/validate",
            {"confirmation": True},
            content_type="application/json",
            **headers,
        ).status_code
        in {401, 403}
    )
    assert client_admin.get(URL_AUDIT).status_code in {401, 403}
    assert client_admin.get(f"{URL_AUDIT}/{evenement.id}").status_code in {401, 403}

    compte_cible.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte_cible.is_active is False
    assert entreprise.validee_le is None


@pytest.mark.django_db
def test_as_adm02_csrf_strict_et_absence_de_mutation_sur_get():
    """Avec session admin valide, CSRF est requis en écriture et GET ne mute jamais l'état."""
    admin, mot_de_passe_admin = _creer_utilisateur(
        email="admin.csrf.strict@uca.ac.ma",
        role=Role.ADMINISTRATEUR,
    )
    compte_cible, entreprise, _ = _creer_entreprise_en_attente(email="cible.csrf@fictif.ma")
    client = _client_connecte(admin.email, mot_de_passe_admin, enforce_csrf=True)

    # Aucun effet de bord possible par GET
    assert client.get(f"{API}/admin/company-accounts/{compte_cible.id}/validate").status_code == 405

    # Sans en-tête CSRF -> 403 CSRF_FAILED
    rep_sans_csrf = client.post(
        f"{API}/admin/company-accounts/{compte_cible.id}/validate",
        {"confirmation": True},
        content_type="application/json",
    )
    assert rep_sans_csrf.status_code == 403
    assert rep_sans_csrf.json()["code"] == "CSRF_FAILED"

    # Avec jeton CSRF invalide -> 403 CSRF_FAILED
    rep_faux_csrf = client.post(
        f"{API}/admin/company-accounts/{compte_cible.id}/validate",
        {"confirmation": True},
        content_type="application/json",
        HTTP_X_CSRFTOKEN="jeton-csrf-invalide",
    )
    assert rep_faux_csrf.status_code == 403
    assert rep_faux_csrf.json()["code"] == "CSRF_FAILED"

    compte_cible.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte_cible.is_active is False
    assert entreprise.validee_le is None

    # Avec jeton CSRF valide -> 200 et validation effective
    client.get(f"{API}/auth/csrf")
    rep_valide = client.post(
        f"{API}/admin/company-accounts/{compte_cible.id}/validate",
        {"confirmation": True},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
    )
    assert rep_valide.status_code == 200
    compte_cible.refresh_from_db()
    entreprise.refresh_from_db()
    assert compte_cible.is_active is True
    assert entreprise.validee_le is not None
