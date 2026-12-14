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
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Barrier

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection, connections, transaction
from django.test import Client
from django.utils import timezone
from rest_framework.test import APIClient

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


# ===========================================================================
# 7. Compléments AS-ENT04 (#140) et AS-ENT05 (#141)
# ===========================================================================


def test_as_ent04_responsable_entreprise_non_validee_ne_peut_publier_ni_fermer_ses_offres(caplog):
    """R3 : une entreprise non validée ne peut ni publier son brouillon ni fermer son offre."""
    carl = _responsable("carl-r3", validee=False)
    propre_brouillon = Offre.objects.create(
        company=carl.entreprise,
        title="Brouillon non validé",
        description="Offre fictive d'une entreprise non validée.",
        location="Marrakech",
        start_date=date(2027, 2, 1),
        application_deadline=date(2027, 1, 15),
        status=StatutOffre.BROUILLON,
    )
    propre_publiee = Offre.objects.create(
        company=carl.entreprise,
        title="Offre publiée forcée",
        description="Offre fictive d'une entreprise non validée.",
        location="Marrakech",
        start_date=date(2027, 2, 1),
        application_deadline=date(2027, 1, 15),
        status=StatutOffre.PUBLIEE,
        published_at=timezone.now(),
    )
    client = _client(carl)

    rep_pub = _publier(client, propre_brouillon.pk)
    rep_close = _fermer(client, propre_publiee.pk)

    assert rep_pub.status_code == 403
    assert rep_pub.json()["code"] == "ROLE_FORBIDDEN"
    assert rep_close.status_code == 403
    assert rep_close.json()["code"] == "ROLE_FORBIDDEN"
    propre_brouillon.refresh_from_db()
    propre_publiee.refresh_from_db()
    assert propre_brouillon.status == StatutOffre.BROUILLON
    assert propre_publiee.status == StatutOffre.PUBLIEE
    assert "Accès aux offres refusé" in caplog.text


def test_as_ent04_responsable_sans_entreprise_refuse_et_compte_desactive_sur_close(
    alice, offre_publiee, brouillon
):
    sans_entreprise = _client(_compte("dina-sans-ent"))
    assert _publier(sans_entreprise, brouillon.pk).status_code == 403
    assert _fermer(sans_entreprise, offre_publiee.pk).status_code == 403

    client_alice = _client(alice)
    User.objects.filter(pk=alice.pk).update(is_active=False)
    assert _fermer(client_alice, offre_publiee.pk).status_code in (401, 403)
    offre_publiee.refresh_from_db()
    assert offre_publiee.status == StatutOffre.PUBLIEE


@pytest.mark.parametrize(
    "charge",
    [
        {"status": "CLOSED"},
        {"published_at": "2026-01-01T00:00:00Z"},
        {"company_id": 999},
        {"champ_inconnu": "valeur"},
    ],
)
def test_as_ent05_champs_forges_rejetes_en_422_sur_publish_et_close(
    alice, brouillon, offre_publiee, charge
):
    client = _client(alice)
    avant_brouillon = _etat(brouillon.pk)
    avant_publiee = _etat(offre_publiee.pk)

    rep_pub = client.post(f"{URL}/{brouillon.pk}/publish", charge, content_type="application/json")
    rep_close = client.post(
        f"{URL}/{offre_publiee.pk}/close", charge, content_type="application/json"
    )

    assert rep_pub.status_code == 422
    assert rep_pub.json()["code"] == "VALIDATION_ERROR"
    assert rep_close.status_code == 422
    assert rep_close.json()["code"] == "VALIDATION_ERROR"
    assert _etat(brouillon.pk) == avant_brouillon
    assert _etat(offre_publiee.pk) == avant_publiee


def test_as_ent05_contraintes_sql_statut_et_dates_invalides(alice, brouillon):
    """AS-ENT05 : la contrainte SQL interdit tout statut inconnu et toute date incohérente."""
    with pytest.raises(IntegrityError), transaction.atomic():
        Offre.objects.create(
            company=alice.entreprise,
            title="Statut invalide",
            description="Description fictive d'une offre invalide.",
            location="Marrakech",
            start_date=date(2027, 2, 1),
            application_deadline=date(2027, 1, 15),
            status="STATUT_FORGE",
        )

    with pytest.raises(IntegrityError), transaction.atomic():
        Offre.objects.filter(pk=brouillon.pk).update(status="STATUT_FORGE")

    with pytest.raises(IntegrityError), transaction.atomic():
        Offre.objects.create(
            company=alice.entreprise,
            title="Dates inversées",
            description="Description fictive avec dates invalides.",
            location="Marrakech",
            start_date=date(2027, 1, 10),
            application_deadline=date(2027, 2, 1),
            status=StatutOffre.BROUILLON,
        )


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_as_ent05_concurrence_postgresql_deux_publications_simultanees():
    if connection.vendor != "postgresql":
        pytest.skip("Le verrouillage select_for_update est vérifié sur PostgreSQL.")

    alice = _responsable("alice-conc-pub")
    brouillon = _creer_brouillon(_client(alice))
    barriere = Barrier(2)

    def _tenter():
        api_client = APIClient()
        api_client.force_authenticate(user=alice)
        try:
            barriere.wait(timeout=5)
            return api_client.post(f"{URL}/{brouillon.pk}/publish", format="json").status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as executor:
        demandes = [executor.submit(_tenter) for _ in range(2)]
        assert sorted(demande.result(timeout=10) for demande in demandes) == [200, 409]

    brouillon.refresh_from_db()
    assert brouillon.status == StatutOffre.PUBLIEE
    assert brouillon.published_at is not None


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_as_ent05_concurrence_postgresql_deux_fermetures_simultanees():
    if connection.vendor != "postgresql":
        pytest.skip("Le verrouillage select_for_update est vérifié sur PostgreSQL.")

    alice = _responsable("alice-conc-close")
    brouillon = _creer_brouillon(_client(alice))
    assert _publier(_client(alice), brouillon.pk).status_code == 200
    barriere = Barrier(2)

    def _tenter():
        api_client = APIClient()
        api_client.force_authenticate(user=alice)
        try:
            barriere.wait(timeout=5)
            return api_client.post(f"{URL}/{brouillon.pk}/close", format="json").status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as executor:
        demandes = [executor.submit(_tenter) for _ in range(2)]
        assert sorted(demande.result(timeout=10) for demande in demandes) == [200, 409]

    brouillon.refresh_from_db()
    assert brouillon.status == StatutOffre.FERMEE
