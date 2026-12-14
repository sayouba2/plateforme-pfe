from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from secrets import token_urlsafe
from threading import Barrier

import pytest
from django.db import connection, connections
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

from apps.accounts.models import Role, SessionMobile

_API = "/api/v1/auth/mobile"

pytestmark = pytest.mark.django_db


@pytest.fixture
def client():
    return APIClient(enforce_csrf_checks=True)


@pytest.fixture
def etudiant(django_user_model):
    mot_de_passe = token_urlsafe(24)
    compte = django_user_model.objects.create_user(
        username="etu-mobile-fictif",
        email="etu-mobile-fictif@uca.ac.ma",
        password=mot_de_passe,
        role=Role.ETUDIANT,
    )
    return compte, mot_de_passe


def _connexion(client, etudiant):
    compte, mot_de_passe = etudiant
    return client.post(
        f"{_API}/login",
        {"email": compte.email, "password": mot_de_passe},
        format="json",
    )


def _operation(client, chemin, refresh):
    return client.post(f"{_API}/{chemin}", {"refresh": refresh}, format="json")


def _profil(client, access):
    return client.get(f"{_API}/me", HTTP_AUTHORIZATION=f"Bearer {access}")


def test_connexion_mobile_accede_au_profil_sans_cookie_de_session(client, etudiant):
    reponse = _connexion(client, etudiant)

    assert reponse.status_code == 200
    assert "sessionid" not in reponse.cookies
    assert reponse["Cache-Control"] == "no-store"
    assert reponse.data.keys() == {"access", "refresh"}
    access = AccessToken(reponse.data["access"])
    assert access["exp"] - access["iat"] == 15 * 60

    profil = _profil(client, reponse.data["access"])
    assert profil.status_code == 200
    assert profil.data["id"] == etudiant[0].pk
    assert profil["Cache-Control"] == "no-store"
    assert client.get(f"{_API}/me").status_code == 401
    assert _profil(client, reponse.data["refresh"]).status_code == 401
    assert client.get(
        "/api/v1/me", HTTP_AUTHORIZATION=f"Bearer {reponse.data['access']}"
    ).status_code == 401


def test_identifiants_invalides_ont_un_refus_401_identique(client, etudiant):
    compte, mot_de_passe = etudiant
    erreur = client.post(
        f"{_API}/login", {"email": compte.email, "password": token_urlsafe(24)}, format="json"
    )
    inconnue = client.post(
        f"{_API}/login",
        {"email": "inconnu-mobile-fictif@uca.ac.ma", "password": mot_de_passe},
        format="json",
    )
    assert erreur.status_code == inconnue.status_code == 401
    assert erreur["WWW-Authenticate"].startswith("Bearer")
    assert erreur.json() == inconnue.json()
    assert erreur.json()["code"] == "INVALID_CREDENTIALS"
    assert not SessionMobile.objects.exists()


def test_compte_inactif_refuse_en_403(client, etudiant):
    compte, _ = etudiant
    compte.is_active = False
    compte.save(update_fields=["is_active"])

    reponse = _connexion(client, etudiant)
    assert reponse.status_code == 403
    assert reponse.json()["code"] == "ACCOUNT_NOT_ACTIVE"
    assert not SessionMobile.objects.exists()


@pytest.mark.parametrize("role", [role for role in Role if role != Role.ETUDIANT])
def test_connexion_mobile_refuse_les_autres_roles(client, etudiant, role):
    compte, _ = etudiant
    compte.role = role
    compte.save(update_fields=["role"])

    reponse = _connexion(client, etudiant)
    assert reponse.status_code == 403
    assert reponse.json()["code"] == "ROLE_FORBIDDEN"
    assert not SessionMobile.objects.exists()


def test_rafraichissement_remplace_le_jeton_courant(client, etudiant):
    session = _connexion(client, etudiant)
    assert session.status_code == 200
    refresh = session.data["refresh"]
    nouveau = _operation(client, "refresh", refresh)

    assert nouveau.status_code == 200
    assert nouveau["Cache-Control"] == "no-store"
    assert _operation(client, "refresh", refresh).status_code == 401
    assert _profil(client, nouveau.data["access"]).status_code == 200
    assert _operation(client, "refresh", nouveau.data["refresh"]).status_code == 200
    assert SessionMobile.objects.count() == 1


@pytest.mark.django_db(transaction=True)
def test_deux_renouvellements_simultanes_ne_reussissent_pas_tous_les_deux(client, etudiant):
    if connection.vendor != "postgresql":
        pytest.skip("Le verrouillage de ligne doit être vérifié sur PostgreSQL.")

    session = _connexion(client, etudiant)
    assert session.status_code == 200
    barriere = Barrier(2)

    def renouveler():
        try:
            barriere.wait(timeout=5)
            return _operation(APIClient(), "refresh", session.data["refresh"]).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as executor:
        demandes = [executor.submit(renouveler) for _ in range(2)]
        assert sorted(demande.result(timeout=10) for demande in demandes) == [200, 401]


def test_deconnexion_revoque_le_jeton_et_les_acces_de_cette_session(client, etudiant):
    premiere = _connexion(client, etudiant)
    autre = _connexion(client, etudiant)
    assert premiere.status_code == autre.status_code == 200
    ancienne = premiere.data
    rotation = _operation(client, "refresh", ancienne["refresh"])
    assert rotation.status_code == 200
    nouvelle = rotation.data

    assert _operation(client, "logout", nouvelle["refresh"]).status_code == 204
    assert _profil(client, ancienne["access"]).status_code == 401
    assert _profil(client, nouvelle["access"]).status_code == 401
    assert _operation(client, "refresh", nouvelle["refresh"]).status_code == 401
    assert _profil(client, autre.data["access"]).status_code == 200


def test_jetons_expires_nouvrent_plus_de_session(client, etudiant):
    reponse = _connexion(client, etudiant)
    assert reponse.status_code == 200
    acces = AccessToken(reponse.data["access"])
    acces.set_exp(from_time=timezone.now() - timedelta(minutes=16))
    expire = RefreshToken(reponse.data["refresh"])
    expire.set_exp(from_time=timezone.now() - timedelta(days=2))

    assert _profil(client, str(acces)).status_code == 401
    assert _operation(client, "refresh", str(expire)).status_code == 401


def test_session_existante_refuse_un_compte_desactive_ou_dun_autre_role(client, etudiant):
    compte, _ = etudiant
    reponse = _connexion(client, etudiant)
    assert reponse.status_code == 200
    compte.role = Role.ENCADRANT_ACADEMIQUE
    compte.save(update_fields=["role"])

    assert _profil(client, reponse.data["access"]).status_code == 403
    assert _operation(client, "refresh", reponse.data["refresh"]).status_code == 403

    compte.is_active = False
    compte.save(update_fields=["is_active"])

    assert _profil(client, reponse.data["access"]).status_code == 401
    assert _operation(client, "refresh", reponse.data["refresh"]).status_code == 401


def test_connexion_mobile_applique_la_limitation_de_debit(client, etudiant):
    for _ in range(5):
        reponse = _connexion(client, etudiant)
        assert reponse.status_code == 200

    reponse = _connexion(client, etudiant)
    assert reponse.status_code == 429
    assert reponse.json()["code"] == "THROTTLED"
    assert int(reponse["Retry-After"]) > 0


def test_journal_mobile_trace_les_evenements_sans_donnees_sensibles(client, etudiant, caplog):
    compte, mot_de_passe = etudiant
    mot_de_passe_incorrect = token_urlsafe(24)
    echec = client.post(
        f"{_API}/login",
        {"email": compte.email, "password": mot_de_passe_incorrect},
        format="json",
    )
    assert echec.status_code == 401
    connexion = _connexion(client, etudiant)
    assert connexion.status_code == 200
    paire = connexion.data
    deconnexion = _operation(client, "logout", paire["refresh"])
    assert deconnexion.status_code == 204

    traces = "\n".join(
        evenement.getMessage()
        for evenement in caplog.records
        if evenement.name == "pfe.audit.authentication"
    )
    assert "Connexion échouée." in traces
    assert "Connexion mobile réussie" in traces
    assert "Déconnexion mobile" in traces
    valeurs_sensibles = (
        compte.email, mot_de_passe, mot_de_passe_incorrect, paire["access"], paire["refresh"]
    )
    contient_donnees_sensibles = any(valeur in traces for valeur in valeurs_sensibles)
    assert not contient_donnees_sensibles
