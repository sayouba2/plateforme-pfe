"""Publication et fermeture d'offres (#131) — AS-ENT04 (#140), AS-ENT05 (#141).

Samia Rouigui — Sprint 2, issue #131.

Scénarios couverts :
  1. Parcours nominal : DRAFT → PUBLISHED → CLOSED.
  2. published_at fixé par le serveur à la publication, inchangé à la fermeture.
  3. AS-ENT04 (#140) : un responsable ne peut pas publier ni fermer l'offre d'une autre
     entreprise — 404 identique à une offre inexistante (anti-énumération).
  4. AS-ENT05 (#141) : toute transition depuis un état incompatible retourne
     409 INVALID_STATE sans modifier l'offre.
  5. Contrôles de rôle : autres rôles → 403, anonyme → 401.
  6. CSRF obligatoire sur les deux actions d'écriture.
  7. Méthodes HTTP non autorisées refusées (GET, PUT, PATCH, DELETE).
"""

import secrets

import pytest
from django.contrib.auth import get_user_model
from django.test import Client
from django.utils import timezone

from apps.accounts.models import Entreprise, Role
from apps.offers.models import Offre, StatutOffre

pytestmark = pytest.mark.django_db

User = get_user_model()
URL = "/api/v1/company/offers"
AUTRES_ROLES = [role for role in Role if role != Role.RESPONSABLE_ENTREPRISE]


# ---------------------------------------------------------------------------
# Helpers et fixtures
# ---------------------------------------------------------------------------


def _offre_data(**champs):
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


def _creer_brouillon(client):
    reponse = client.post(URL, _offre_data(), content_type="application/json")
    assert reponse.status_code == 201
    return Offre.objects.get(pk=reponse.json()["id"])


def _publier(client, pk):
    return client.post(f"{URL}/{pk}/publish", content_type="application/json")


def _fermer(client, pk):
    return client.post(f"{URL}/{pk}/close", content_type="application/json")


def _etat(pk):
    return Offre.objects.filter(pk=pk).values().get()


@pytest.fixture
def alice():
    return _responsable("alice")


@pytest.fixture
def brouillon(alice):
    return _creer_brouillon(_client(alice))


@pytest.fixture
def offre_publiee(alice, brouillon):
    _publier(_client(alice), brouillon.pk)
    brouillon.refresh_from_db()
    return brouillon


# ===========================================================================
# 1. Parcours nominal DRAFT → PUBLISHED → CLOSED
# ===========================================================================


def test_publication_passe_statut_a_published(alice, brouillon):
    reponse = _publier(_client(alice), brouillon.pk)

    assert reponse.status_code == 200
    assert reponse.json()["status"] == "PUBLISHED"
    assert reponse.json()["published_at"] is not None
    assert reponse.headers["Cache-Control"] == "no-store"
    brouillon.refresh_from_db()
    assert brouillon.status == StatutOffre.PUBLIEE


def test_fermeture_passe_statut_a_closed(alice, offre_publiee):
    reponse = _fermer(_client(alice), offre_publiee.pk)

    assert reponse.status_code == 200
    assert reponse.json()["status"] == "CLOSED"
    assert reponse.headers["Cache-Control"] == "no-store"
    offre_publiee.refresh_from_db()
    assert offre_publiee.status == StatutOffre.FERMEE


def test_published_at_fixe_a_la_publication_et_non_modifie_a_la_fermeture(alice, brouillon):
    avant_publication = timezone.now()
    _publier(_client(alice), brouillon.pk)
    brouillon.refresh_from_db()

    published_at_initial = brouillon.published_at
    assert published_at_initial >= avant_publication

    _fermer(_client(alice), brouillon.pk)
    brouillon.refresh_from_db()

    # published_at ne change pas à la fermeture
    assert brouillon.published_at == published_at_initial
    assert brouillon.status == StatutOffre.FERMEE


def test_parcours_complet_brouillon_publiee_fermee(alice):
    client = _client(alice)
    brouillon = _creer_brouillon(client)

    assert brouillon.status == StatutOffre.BROUILLON

    reponse_pub = _publier(client, brouillon.pk)
    assert reponse_pub.status_code == 200
    assert reponse_pub.json()["status"] == "PUBLISHED"

    reponse_close = _fermer(client, brouillon.pk)
    assert reponse_close.status_code == 200
    assert reponse_close.json()["status"] == "CLOSED"


# ===========================================================================
# 2. AS-ENT04 (#140) — périmètre entreprise : 404 anti-énumération
# ===========================================================================


def test_as_ent04_publication_offre_autre_entreprise_retourne_404(brouillon):
    """Un responsable ne peut pas publier l'offre d'une autre entreprise."""
    bob = _client(_responsable("bob"))
    avant = _etat(brouillon.pk)

    reponse = _publier(bob, brouillon.pk)

    assert reponse.status_code == 404
    assert reponse.json() == {"detail": "Ressource introuvable.", "code": "NOT_FOUND"}
    assert _etat(brouillon.pk) == avant


def test_as_ent04_fermeture_offre_autre_entreprise_retourne_404(offre_publiee):
    """Un responsable ne peut pas fermer l'offre d'une autre entreprise."""
    bob = _client(_responsable("bob"))
    avant = _etat(offre_publiee.pk)

    reponse = _fermer(bob, offre_publiee.pk)

    assert reponse.status_code == 404
    assert reponse.json() == {"detail": "Ressource introuvable.", "code": "NOT_FOUND"}
    assert _etat(offre_publiee.pk) == avant


def test_as_ent04_offre_inexistante_retourne_404_identique(alice):
    """Une offre inexistante et une offre hors périmètre donnent le même 404."""
    client = _client(alice)

    pub = _publier(client, 99999)
    close = _fermer(client, 99999)

    assert pub.status_code == 404
    assert close.status_code == 404
    assert pub.json() == close.json() == {"detail": "Ressource introuvable.", "code": "NOT_FOUND"}


# ===========================================================================
# 3. AS-ENT05 (#141) — transitions invalides : 409 INVALID_STATE
# ===========================================================================


def test_as_ent05_publier_offre_deja_publiee_retourne_409(alice, offre_publiee):
    """Double publication : 409 sans modifier l'offre."""
    avant = _etat(offre_publiee.pk)

    reponse = _publier(_client(alice), offre_publiee.pk)

    assert reponse.status_code == 409
    assert reponse.json()["code"] == "INVALID_STATE"
    assert _etat(offre_publiee.pk) == avant


def test_as_ent05_publier_offre_fermee_retourne_409(alice, offre_publiee):
    """CLOSED → PUBLISHED interdit : 409 sans modifier l'offre."""
    client = _client(alice)
    _fermer(client, offre_publiee.pk)
    avant = _etat(offre_publiee.pk)

    reponse = _publier(client, offre_publiee.pk)

    assert reponse.status_code == 409
    assert reponse.json()["code"] == "INVALID_STATE"
    assert _etat(offre_publiee.pk) == avant


def test_as_ent05_fermer_brouillon_retourne_409(alice, brouillon):
    """DRAFT → CLOSED interdit : 409 sans modifier l'offre."""
    avant = _etat(brouillon.pk)

    reponse = _fermer(_client(alice), brouillon.pk)

    assert reponse.status_code == 409
    assert reponse.json()["code"] == "INVALID_STATE"
    assert _etat(brouillon.pk) == avant


def test_as_ent05_fermer_offre_deja_fermee_retourne_409(alice, offre_publiee):
    """Double fermeture : 409 sans modifier l'offre."""
    client = _client(alice)
    _fermer(client, offre_publiee.pk)
    avant = _etat(offre_publiee.pk)

    reponse = _fermer(client, offre_publiee.pk)

    assert reponse.status_code == 409
    assert reponse.json()["code"] == "INVALID_STATE"
    assert _etat(offre_publiee.pk) == avant


# ===========================================================================
# 4. Contrôle de rôle et compte désactivé
# ===========================================================================


@pytest.mark.parametrize("role", AUTRES_ROLES)
def test_autres_roles_recoivent_403_sur_publication(brouillon, role):
    client = _client(_compte("intrus", role))
    avant = _etat(brouillon.pk)

    reponse = _publier(client, brouillon.pk)

    assert reponse.status_code == 403
    assert reponse.json()["code"] == "ROLE_FORBIDDEN"
    assert _etat(brouillon.pk) == avant


@pytest.mark.parametrize("role", AUTRES_ROLES)
def test_autres_roles_recoivent_403_sur_fermeture(offre_publiee, role):
    client = _client(_compte("intrus", role))
    avant = _etat(offre_publiee.pk)

    reponse = _fermer(client, offre_publiee.pk)

    assert reponse.status_code == 403
    assert reponse.json()["code"] == "ROLE_FORBIDDEN"
    assert _etat(offre_publiee.pk) == avant


def test_visiteur_anonyme_recoit_401(brouillon, offre_publiee):
    client = Client()

    assert _publier(client, brouillon.pk).status_code == 401
    assert _fermer(client, offre_publiee.pk).status_code == 401


def test_compte_desactive_refuse_publication(alice, brouillon):
    client = _client(alice)
    User.objects.filter(pk=alice.pk).update(is_active=False)

    reponse = _publier(client, brouillon.pk)

    assert reponse.status_code in (401, 403)
    brouillon.refresh_from_db()
    assert brouillon.status == StatutOffre.BROUILLON


def test_responsable_entreprise_non_validee_refuse(brouillon):
    carl = _responsable("carl", validee=False)
    client = _client(carl)

    assert _publier(client, brouillon.pk).status_code == 403


# ===========================================================================
# 5. CSRF obligatoire
# ===========================================================================


def test_publication_sans_csrf_refusee(alice, brouillon):
    client = Client(enforce_csrf_checks=True)
    client.force_login(alice)
    avant = _etat(brouillon.pk)

    reponse = _publier(client, brouillon.pk)

    assert reponse.status_code == 403
    assert reponse.json()["code"] == "CSRF_FAILED"
    assert _etat(brouillon.pk) == avant


def test_fermeture_sans_csrf_refusee(alice, offre_publiee):
    client = Client(enforce_csrf_checks=True)
    client.force_login(alice)
    avant = _etat(offre_publiee.pk)

    reponse = _fermer(client, offre_publiee.pk)

    assert reponse.status_code == 403
    assert reponse.json()["code"] == "CSRF_FAILED"
    assert _etat(offre_publiee.pk) == avant


# ===========================================================================
# 6. Méthodes HTTP non autorisées
# ===========================================================================


def test_methodes_non_autorisees_sur_publish(alice, brouillon):
    client = _client(alice)
    url = f"{URL}/{brouillon.pk}/publish"

    for methode in ("get", "put", "patch", "delete"):
        reponse = getattr(client, methode)(url, content_type="application/json")
        assert reponse.status_code == 405


def test_methodes_non_autorisees_sur_close(alice, offre_publiee):
    client = _client(alice)
    url = f"{URL}/{offre_publiee.pk}/close"

    for methode in ("get", "put", "patch", "delete"):
        reponse = getattr(client, methode)(url, content_type="application/json")
        assert reponse.status_code == 405
