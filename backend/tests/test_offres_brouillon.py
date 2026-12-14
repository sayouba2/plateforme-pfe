"""Brouillons d'offres (#130) et abus AS-ENT01 (#137), AS-ENT02 (#138), AS-ENT03 (#139)."""

import secrets

import pytest
from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.test import Client
from django.utils import timezone

from apps.accounts.models import Entreprise, Role
from apps.offers.models import Offre, StatutOffre

pytestmark = pytest.mark.django_db

User = get_user_model()
URL = "/api/v1/company/offers"
AUTRES_ROLES = [role for role in Role if role != Role.RESPONSABLE_ENTREPRISE]


def _offre(**champs):
    return {
        "title": "Stage développement web",
        "description": "Développement d'une application interne fictive.",
        "location": "Marrakech",
        "start_date": "2027-02-01",
        "application_deadline": "2027-01-15",
        **champs,
    }


def _compte(nom, role=Role.RESPONSABLE_ENTREPRISE, **champs):
    email = f"{nom}@example.com"
    return User.objects.create_user(
        username=email, email=email, password=secrets.token_urlsafe(24), role=role, **champs
    )


def _responsable(nom, *, validee=True):
    compte = _compte(nom)
    Entreprise.objects.create(
        nom=f"Entreprise {nom}",
        responsable=compte,
        validee_le=timezone.now() if validee else None,
    )
    return compte


def _client(compte):
    client = Client()
    client.force_login(compte)
    return client


def _creer(client, **champs):
    return client.post(URL, _offre(**champs), content_type="application/json")


def _envoyer(client, methode, url, donnees):
    return getattr(client, methode)(url, donnees, content_type="application/json")


def _etat(pk):
    return Offre.objects.filter(pk=pk).values().get()


@pytest.fixture
def alice():
    return _responsable("alice")


@pytest.fixture
def brouillon(alice):
    return Offre.objects.get(pk=_creer(_client(alice)).json()["id"])


# --- Parcours nominal --------------------------------------------------------


def test_creation_rattache_a_l_entreprise_et_impose_le_brouillon(alice):
    reponse = _creer(_client(alice), skills="Python, React")

    assert reponse.status_code == 201
    assert reponse.json()["status"] == "DRAFT"
    assert reponse.json()["company_id"] == alice.entreprise.pk
    assert reponse.json()["company_name"] == "Entreprise alice"
    assert reponse.json()["published_at"] is None
    assert reponse.headers["Cache-Control"] == "no-store"
    assert Offre.objects.get().company == alice.entreprise


def test_brouillon_retrouve_puis_modifie(alice, brouillon):
    client = _client(alice)
    url = f"{URL}/{brouillon.pk}"

    assert client.get(url).json()["title"] == "Stage développement web"
    reponse = _envoyer(client, "patch", url, {"title": "Stage backend Django"})

    assert reponse.status_code == 200
    assert client.get(url).json()["title"] == "Stage backend Django"
    assert client.get(url).json()["location"] == "Marrakech"
    assert client.get(URL).json()["count"] == 1


def test_put_remplace_les_champs_d_edition(alice, brouillon):
    url = f"{URL}/{brouillon.pk}"

    reponse = _envoyer(_client(alice), "put", url, _offre(location="Rabat"))

    assert reponse.status_code == 200
    assert _etat(brouillon.pk)["location"] == "Rabat"


# --- Validation des champs ----------------------------------------------------


@pytest.mark.parametrize(
    ("champ", "valeur"),
    [
        ("title", "ab"),
        ("title", "x" * 151),
        ("title", "   "),
        ("description", "court"),
        ("description", "x" * 5001),
        ("skills", "x" * 1001),
        ("location", "x"),
        ("location", "x" * 151),
        ("start_date", "pas-une-date"),
        ("application_deadline", "2027-02-02"),
        ("title", "Stage\x00web"),
    ],
)
def test_saisie_invalide_refusee(alice, champ, valeur):
    reponse = _creer(_client(alice), **{champ: valeur})

    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"
    assert champ in reponse.json()["errors"]
    assert not Offre.objects.exists()


@pytest.mark.parametrize(
    "champ", ["title", "description", "location", "start_date", "application_deadline"]
)
def test_champ_obligatoire_absent(alice, champ):
    donnees = _offre()
    del donnees[champ]

    reponse = _envoyer(_client(alice), "post", URL, donnees)

    assert reponse.status_code == 422
    assert champ in reponse.json()["errors"]


def test_modification_partielle_compare_la_date_enregistree(alice, brouillon):
    avant = _etat(brouillon.pk)

    reponse = _envoyer(
        _client(alice), "patch", f"{URL}/{brouillon.pk}", {"start_date": "2027-01-01"}
    )

    assert reponse.status_code == 422
    assert _etat(brouillon.pk) == avant


def test_corps_non_objet_refuse(alice):
    assert _envoyer(_client(alice), "post", URL, "[1, 2]").status_code == 422


# --- AS-ENT02 : propriétés contrôlées par le serveur --------------------------

CHAMPS_INTERDITS = [
    ("status", "PUBLISHED"),
    ("statut", "publiee"),
    ("company", 999),
    ("company_id", 999),
    ("entreprise", 999),
    ("id", 999),
    ("published_at", "2026-01-01T00:00:00Z"),
    ("created_by", 999),
    ("champ_inconnu", "x"),
]


@pytest.mark.parametrize(("champ", "valeur"), CHAMPS_INTERDITS)
def test_creation_avec_champ_protege_refusee(alice, champ, valeur):
    reponse = _creer(_client(alice), **{champ: valeur})

    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"
    assert not Offre.objects.exists()


@pytest.mark.parametrize("methode", ["patch", "put"])
@pytest.mark.parametrize(("champ", "valeur"), CHAMPS_INTERDITS)
def test_modification_avec_champ_protege_refusee(alice, brouillon, methode, champ, valeur):
    avant = _etat(brouillon.pk)

    reponse = _envoyer(
        _client(alice),
        methode,
        f"{URL}/{brouillon.pk}",
        _offre(title="Titre changé", **{champ: valeur}),
    )

    assert reponse.status_code == 422
    assert _etat(brouillon.pk) == avant


@pytest.mark.parametrize("statut", [StatutOffre.PUBLIEE, StatutOffre.FERMEE])
def test_offre_publiee_ou_fermee_non_modifiable(alice, brouillon, statut):
    Offre.objects.filter(pk=brouillon.pk).update(status=statut)
    avant = _etat(brouillon.pk)

    reponse = _envoyer(_client(alice), "patch", f"{URL}/{brouillon.pk}", {"title": "Autre titre"})

    assert reponse.status_code == 409
    assert reponse.json()["code"] == "INVALID_STATE"
    assert _etat(brouillon.pk) == avant


# --- AS-ENT01 : périmètre et rôles (OBJ-01) -----------------------------------


@pytest.mark.parametrize("methode", ["get", "patch", "put"])
def test_autre_entreprise_recoit_404(brouillon, methode, caplog):
    client = _client(_responsable("bob"))
    url = f"{URL}/{brouillon.pk}"
    avant = _etat(brouillon.pk)

    reponse = (
        client.get(url)
        if methode == "get"
        else _envoyer(client, methode, url, _offre(title="Piraté"))
    )

    assert reponse.status_code == 404
    assert reponse.json() == {"detail": "Ressource introuvable.", "code": "NOT_FOUND"}
    assert _etat(brouillon.pk) == avant
    assert "hors périmètre" in caplog.text


def test_liste_limitee_a_son_entreprise(brouillon):
    bob = _client(_responsable("bob"))
    identifiant_bob = _creer(bob).json()["id"]

    resultats = bob.get(URL).json()["results"]

    assert [offre["id"] for offre in resultats] == [identifiant_bob]


def _toutes_les_operations(client, pk):
    detail = f"{URL}/{pk}"
    return [
        client.get(URL),
        _creer(client),
        client.get(detail),
        _envoyer(client, "patch", detail, {"title": "Piraté"}),
        _envoyer(client, "put", detail, _offre(title="Piraté")),
    ]


@pytest.mark.parametrize("role", AUTRES_ROLES)
def test_autres_roles_recoivent_403(brouillon, role):
    client = _client(_compte("intrus", role))
    avant = _etat(brouillon.pk)

    for reponse in _toutes_les_operations(client, brouillon.pk):
        assert reponse.status_code == 403
        assert reponse.json()["code"] == "ROLE_FORBIDDEN"
    assert Offre.objects.count() == 1
    assert _etat(brouillon.pk) == avant


def test_visiteur_anonyme_recoit_401(brouillon):
    for reponse in _toutes_les_operations(Client(), brouillon.pk):
        assert reponse.status_code == 401
    assert Offre.objects.count() == 1


@pytest.mark.parametrize("cas", ["non_validee", "sans_entreprise"])
def test_responsable_sans_entreprise_validee_refuse(cas):
    compte = _responsable("carl", validee=False) if cas == "non_validee" else _compte("dina")
    client = _client(compte)

    assert client.get(URL).status_code == 403
    assert _creer(client).status_code == 403
    assert not Offre.objects.exists()


def test_compte_desactive_refuse(alice):
    client = _client(alice)
    User.objects.filter(pk=alice.pk).update(is_active=False)

    assert _creer(client).status_code in (401, 403)
    assert not Offre.objects.exists()


def test_ecriture_sans_jeton_csrf_refusee(alice):
    client = Client(enforce_csrf_checks=True)
    client.force_login(alice)

    reponse = _creer(client)

    assert reponse.status_code == 403
    assert reponse.json()["code"] == "CSRF_FAILED"
    assert not Offre.objects.exists()


def test_suppression_non_exposee(alice, brouillon):
    assert _client(alice).delete(f"{URL}/{brouillon.pk}").status_code == 405
    assert Offre.objects.filter(pk=brouillon.pk).exists()


# --- AS-ENT03 : contenu hostile restitué comme donnée -------------------------


@pytest.mark.parametrize(
    "charge", ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "javascript:alert(1)"]
)
def test_balises_renvoyees_en_json_sans_interpretation(alice, charge):
    client = _client(alice)
    identifiant = _creer(client, title=charge, description=charge, skills=charge).json()["id"]

    reponse = client.get(f"{URL}/{identifiant}")

    assert reponse.headers["Content-Type"] == "application/json"
    assert reponse.headers["X-Content-Type-Options"] == "nosniff"
    assert reponse.json()["title"] == charge
    assert reponse.json()["description"] == charge


# --- Compte de démonstration ---------------------------------------------------


def test_compte_demo_refuse_hors_developpement(settings):
    settings.DEBUG = False

    with pytest.raises(CommandError):
        call_command("creer_responsable_demo")
    assert not Entreprise.objects.exists()


def test_compte_demo_en_developpement(settings, monkeypatch):
    settings.DEBUG = True
    mot_de_passe = secrets.token_urlsafe(24)
    monkeypatch.setattr(
        "apps.accounts.management.commands.creer_responsable_demo.getpass",
        lambda _invite: mot_de_passe,
    )

    call_command("creer_responsable_demo")

    assert Entreprise.objects.get().validee_le is not None
