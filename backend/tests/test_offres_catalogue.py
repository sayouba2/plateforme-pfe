"""Tests fonctionnels et de sécurité du catalogue d'offres (#95, #132, #142, #143).

Couvre :
- #95 [Story ETU-03] Rechercher des offres de stage
- #132 [Story F10] Rechercher et consulter les offres sur le web
- #142 [Abus AS-E13] Consulter une offre en brouillon, fermée ou d'une entreprise non validée
- #143 [Abus AS-OFF-SEARCH] Contourner l'authentification, injecter du SQL ou saturer la recherche
"""

import secrets
from datetime import date, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import Client
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework.throttling import UserRateThrottle

from apps.accounts.models import Entreprise, Role
from apps.offers.models import Offre, StatutOffre

User = get_user_model()
API = "/api/v1"
URL_CATALOGUE = f"{API}/offers"
CHAMPS_PUBLICS_CATALOGUE = {
    "id",
    "title",
    "description",
    "skills",
    "location",
    "start_date",
    "application_deadline",
    "published_at",
    "company_name",
    "company_sector",
    "company_city",
}


def _url_detail(offre_id: int) -> str:
    return f"{URL_CATALOGUE}/{offre_id}"


def _secret_test() -> str:
    return f"PfeCat!{secrets.token_urlsafe(12)}"


def _creer_utilisateur(
    *,
    email: str,
    role: str = Role.ETUDIANT,
    actif: bool = True,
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
        email_verifie_le=timezone.now(),
    )
    return utilisateur, mot_de_passe


def _creer_entreprise(
    *,
    email: str,
    nom: str = "Atlas Logiciel (fictif)",
    secteur: str = "Informatique",
    ville: str = "Marrakech",
    validee: bool = True,
    responsable_actif: bool = True,
):
    responsable, mot_de_passe = _creer_utilisateur(
        email=email,
        role=Role.RESPONSABLE_ENTREPRISE,
        actif=responsable_actif,
    )
    entreprise = Entreprise.objects.create(
        responsable=responsable,
        nom=nom,
        secteur=secteur,
        ville=ville,
        validee_le=timezone.now() if validee else None,
    )
    return responsable, entreprise, mot_de_passe


def _creer_offre(
    entreprise: Entreprise,
    *,
    title: str = "Stage développeur Django",
    description: str = "Conception d'API REST sécurisées sur un projet fictif.",
    skills: str = "Python, Django, PostgreSQL",
    location: str = "Marrakech",
    status: str = StatutOffre.PUBLIEE,
    published_at=None,
) -> Offre:
    if status == StatutOffre.PUBLIEE and published_at is None:
        published_at = timezone.now()
    return Offre.objects.create(
        company=entreprise,
        title=title,
        description=description,
        skills=skills,
        location=location,
        start_date=date(2027, 2, 1),
        application_deadline=date(2027, 1, 15),
        status=status,
        published_at=published_at,
    )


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


# ---------------------------------------------------------------------------
# Fonctionnel : liste, recherche, filtrage, pagination, détail (#95, #132)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize(
    "role",
    [
        Role.ETUDIANT,
        Role.TUTEUR_ENTREPRISE,
        Role.ENCADRANT_ACADEMIQUE,
        Role.ADMINISTRATEUR,
    ],
)
def test_catalogue_publie_interentreprises_accessible_aux_roles_autorises(role):
    _, entreprise, _ = _creer_entreprise(email=f"ent.matrice.{role}@fictif.ma")
    offre = _creer_offre(entreprise, title="Stage cybersécurité applicative")
    _, autre_entreprise, _ = _creer_entreprise(email=f"autre.matrice.{role}@fictif.ma")
    autre_offre = _creer_offre(autre_entreprise)
    _creer_offre(autre_entreprise, status=StatutOffre.BROUILLON)

    acteur, mot_de_passe = _creer_utilisateur(email=f"lecteur.{role}@uca.ac.ma", role=role)
    client = _client_connecte(acteur.email, mot_de_passe)

    rep_liste = client.get(URL_CATALOGUE)
    assert rep_liste.status_code == 200
    assert rep_liste["Cache-Control"] == "no-store"
    corps = rep_liste.json()
    assert corps["count"] == 2
    assert {item["id"] for item in corps["results"]} == {offre.id, autre_offre.id}

    rep_detail = client.get(_url_detail(offre.id))
    assert rep_detail.status_code == 200
    assert rep_detail["Cache-Control"] == "no-store"
    assert rep_detail.json()["title"] == "Stage cybersécurité applicative"


@pytest.mark.django_db
def test_catalogue_responsable_limite_a_entreprise_connectee():
    responsable, entreprise, mot_de_passe = _creer_entreprise(email="rh.catalogue@fictif.ma")
    _, autre_entreprise, _ = _creer_entreprise(email="rh.autre.catalogue@fictif.ma")
    offre = _creer_offre(entreprise)
    brouillon = _creer_offre(entreprise, status=StatutOffre.BROUILLON)
    offre_externe = _creer_offre(autre_entreprise, title="Stage Robotique", location="Agadir")
    client = _client_connecte(responsable.email, mot_de_passe)

    reponse = client.get(URL_CATALOGUE)
    assert reponse.status_code == 200
    assert reponse.json()["count"] == 1
    assert [item["id"] for item in reponse.json()["results"]] == [offre.id]

    recherche = client.get(URL_CATALOGUE, {"q": "Robotique", "location": "Agadir"})
    assert recherche.status_code == 200
    assert recherche.json()["count"] == 0
    assert recherche.json()["results"] == []

    assert client.get(_url_detail(offre.id)).status_code == 200
    inexistante = client.get(_url_detail(offre_externe.id + 1))
    assert inexistante.status_code == 404
    for inaccessible in [offre_externe, brouillon]:
        detail = client.get(_url_detail(inaccessible.id))
        assert detail.status_code == 404
        assert detail.json() == inexistante.json()
        assert detail["Cache-Control"] == "no-store"

    gestion = client.get(f"{API}/company/offers")
    assert gestion.status_code == 200
    assert {item["id"] for item in gestion.json()["results"]} == {offre.id, brouillon.id}


@pytest.mark.django_db
def test_catalogue_tri_recherche_mots_cles_et_lieu():
    maintenant = timezone.now()
    _, ent_atlas, _ = _creer_entreprise(
        email="rh.atlas@fictif.ma",
        nom="Atlas Cloud (fictif)",
        secteur="Cloud",
        ville="Marrakech",
    )
    _, ent_souss, _ = _creer_entreprise(
        email="rh.souss@fictif.ma",
        nom="Souss Data (fictif)",
        secteur="Data",
        ville="Agadir",
    )

    offre_ancienne = _creer_offre(
        ent_atlas,
        title="Stage Backend Python",
        description="Développement d'API Django sécurisées.",
        skills="Python, Django, Redis",
        location="Marrakech",
        published_at=maintenant - timedelta(days=2),
    )
    offre_recente = _creer_offre(
        ent_souss,
        title="Stage Ingénieur Données",
        description="Conception de pipelines analytiques PostgreSQL.",
        skills="SQL, Python, dbt",
        location="Agadir",
        published_at=maintenant - timedelta(hours=1),
    )

    etudiant, mot_de_passe = _creer_utilisateur(email="etu.recherche@uca.ac.ma")
    client = _client_connecte(etudiant.email, mot_de_passe)

    # Tri par date de publication décroissante
    rep_tous = client.get(URL_CATALOGUE)
    assert rep_tous.status_code == 200
    assert [item["id"] for item in rep_tous.json()["results"]] == [
        offre_recente.id,
        offre_ancienne.id,
    ]

    # Recherche par mot-clé sur titre/compétences (insensible à la casse)
    rep_django = client.get(URL_CATALOGUE, {"q": "django"})
    assert rep_django.status_code == 200
    assert [item["id"] for item in rep_django.json()["results"]] == [offre_ancienne.id]

    # Recherche par nom d'entreprise et secteur
    rep_entreprise = client.get(URL_CATALOGUE, {"q": "souss data"})
    assert rep_entreprise.status_code == 200
    assert [item["id"] for item in rep_entreprise.json()["results"]] == [offre_recente.id]

    # Recherche combinée mots-clés + lieu
    rep_combine = client.get(URL_CATALOGUE, {"q": "python", "location": "agadir"})
    assert rep_combine.status_code == 200
    assert [item["id"] for item in rep_combine.json()["results"]] == [offre_recente.id]

    # Aucun résultat correspondant
    rep_vide = client.get(URL_CATALOGUE, {"q": "introuvable-xyz"})
    assert rep_vide.status_code == 200
    assert rep_vide.json()["count"] == 0
    assert rep_vide.json()["results"] == []


@pytest.mark.django_db
def test_catalogue_pagination_par_defaut_et_personnalisee():
    _, entreprise, _ = _creer_entreprise(email="rh.pagination@fictif.ma")
    maintenant = timezone.now()
    for index in range(25):
        _creer_offre(
            entreprise,
            title=f"Stage numéro {index:02d}",
            published_at=maintenant - timedelta(minutes=index),
        )

    etudiant, mot_de_passe = _creer_utilisateur(email="etu.pagination@uca.ac.ma")
    client = _client_connecte(etudiant.email, mot_de_passe)

    rep_p1 = client.get(URL_CATALOGUE)
    assert rep_p1.status_code == 200
    corps_p1 = rep_p1.json()
    assert corps_p1["count"] == 25
    assert len(corps_p1["results"]) == 20
    assert corps_p1["next"] is not None
    assert corps_p1["previous"] is None

    rep_p2 = client.get(URL_CATALOGUE, {"page": 2})
    assert rep_p2.status_code == 200
    corps_p2 = rep_p2.json()
    assert corps_p2["count"] == 25
    assert len(corps_p2["results"]) == 5
    assert corps_p2["next"] is None
    assert corps_p2["previous"] is not None

    rep_taille = client.get(URL_CATALOGUE, {"page_size": 7})
    assert rep_taille.status_code == 200
    assert len(rep_taille.json()["results"]) == 7


@pytest.mark.django_db
def test_offre_fermee_disparait_immediatement_du_catalogue():
    """#132 / #142 : une offre fermée disparaît aussitôt de la liste, recherche et détail."""
    responsable, entreprise, mdp_entreprise = _creer_entreprise(email="rh.fermeture@fictif.ma")
    offre = _creer_offre(entreprise, title="Stage DevSecOps éphémère")
    etudiant, mdp_etudiant = _creer_utilisateur(email="etu.fermeture@uca.ac.ma")

    client_etudiant = _client_connecte(etudiant.email, mdp_etudiant)
    assert client_etudiant.get(_url_detail(offre.id)).status_code == 200
    assert client_etudiant.get(URL_CATALOGUE, {"q": "DevSecOps"}).json()["count"] == 1

    # L'entreprise ferme son offre
    client_entreprise = _client_connecte(responsable.email, mdp_entreprise, enforce_csrf=True)
    client_entreprise.get(f"{API}/auth/csrf")
    rep_close = client_entreprise.post(
        f"{API}/company/offers/{offre.id}/close",
        {},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=client_entreprise.cookies["csrftoken"].value,
    )
    assert rep_close.status_code == 200

    # Disparition immédiate côté étudiant
    assert client_etudiant.get(URL_CATALOGUE).json()["count"] == 0
    assert client_etudiant.get(URL_CATALOGUE, {"q": "DevSecOps"}).json()["count"] == 0
    rep_detail = client_etudiant.get(_url_detail(offre.id))
    assert rep_detail.status_code == 404
    assert rep_detail.json()["code"] == "NOT_FOUND"


# ---------------------------------------------------------------------------
# AS-E13 (#142) — BOLA et visibilité stricte (brouillon, fermée, non validée)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_as_e13_offres_brouillon_fermees_et_entreprise_non_validee_invisibles():
    _, ent_validee, _ = _creer_entreprise(
        email="rh.validee.e13@fictif.ma",
        nom="Entreprise Validée (fictif)",
        validee=True,
    )
    _, ent_non_validee, _ = _creer_entreprise(
        email="rh.nonvalidee.e13@fictif.ma",
        nom="Entreprise Non Validée (fictif)",
        validee=False,
        responsable_actif=False,
    )
    _, ent_desactivee, _ = _creer_entreprise(
        email="rh.desactivee.e13@fictif.ma",
        nom="Entreprise Désactivée (fictif)",
        validee=True,
        responsable_actif=False,
    )

    offre_visible = _creer_offre(
        ent_validee, title="Stage visible public", status=StatutOffre.PUBLIEE
    )
    offre_brouillon = _creer_offre(
        ent_validee, title="Stage brouillon secret", status=StatutOffre.BROUILLON
    )
    offre_fermee = _creer_offre(
        ent_validee, title="Stage fermé archive", status=StatutOffre.FERMEE
    )
    offre_non_validee = _creer_offre(
        ent_non_validee, title="Stage entreprise non validée", status=StatutOffre.PUBLIEE
    )
    offre_desactivee = _creer_offre(
        ent_desactivee, title="Stage entreprise désactivée", status=StatutOffre.PUBLIEE
    )

    etudiant, mot_de_passe = _creer_utilisateur(email="etu.e13@uca.ac.ma")
    client = _client_connecte(etudiant.email, mot_de_passe)

    # Liste globale : seule l'offre publiée d'une entreprise validée et active apparaît
    rep_liste = client.get(URL_CATALOGUE)
    assert rep_liste.status_code == 200
    assert [item["id"] for item in rep_liste.json()["results"]] == [offre_visible.id]

    # Recherche ciblée sur les titres cachés -> 0 résultat
    for terme in ("brouillon", "archive", "non validée", "désactivée"):
        rep = client.get(URL_CATALOGUE, {"q": terme})
        assert rep.status_code == 200
        assert rep.json()["count"] == 0

    # Accès direct : 404 uniforme et indiscernable d'une offre inexistante (anti-énumération)
    rep_inexistante = client.get(_url_detail(999999))
    assert rep_inexistante.status_code == 404
    corps_reference = rep_inexistante.json()
    assert corps_reference["code"] == "NOT_FOUND"

    for offre_cachee in (offre_brouillon, offre_fermee, offre_non_validee, offre_desactivee):
        rep_detail = client.get(_url_detail(offre_cachee.id))
        assert rep_detail.status_code == 404
        assert rep_detail.json() == corps_reference


# ---------------------------------------------------------------------------
# AS-OFF-SEARCH (#143) — Auth R8, injections, API3 BOPLA, API4 DoS/débit
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_as_off_search_acces_anonyme_et_comptes_non_autorises_refuses():
    _, entreprise, _ = _creer_entreprise(email="rh.r8@fictif.ma")
    offre = _creer_offre(entreprise)

    # Visiteur anonyme -> 401 NOT_AUTHENTICATED (R8)
    client_anonyme = Client()
    for url in (URL_CATALOGUE, f"{URL_CATALOGUE}?q=stage", _url_detail(offre.id)):
        rep = client_anonyme.get(url)
        assert rep.status_code == 401
        assert rep.json()["code"] == "NOT_AUTHENTICATED"

    # Compte étudiant désactivé -> 403
    etudiant_inactif, _ = _creer_utilisateur(email="etu.inactif@uca.ac.ma", actif=False)
    api_client = APIClient()
    api_client.force_authenticate(user=etudiant_inactif)
    assert api_client.get(URL_CATALOGUE).status_code == 403
    assert api_client.get(_url_detail(offre.id)).status_code == 403

    # Responsable d'entreprise non validée (même si forcé actif en mémoire) -> 403 (R3)
    resp_non_valide, _, _ = _creer_entreprise(
        email="rh.nonvalide.lecture@fictif.ma",
        validee=False,
        responsable_actif=True,
    )
    api_client.force_authenticate(user=resp_non_valide)
    assert api_client.get(URL_CATALOGUE).status_code == 403
    assert api_client.get(_url_detail(offre.id)).status_code == 403


@pytest.mark.django_db
@pytest.mark.parametrize(
    "charge",
    [
        "' OR 1=1 --",
        "'; DROP TABLE offers_offre; --",
        "%' UNION SELECT password FROM accounts_user --",
        '" OR ""="',
        "<script>alert(1)</script>",
        "<img src=x onerror=alert(1)>",
    ],
)
def test_as_off_search_charges_sqli_et_xss_sans_fuite_ni_erreur_500(charge):
    _, entreprise, _ = _creer_entreprise(email="rh.sqli@fictif.ma")
    _creer_offre(entreprise, title="Stage sécurité normal", status=StatutOffre.PUBLIEE)
    _creer_offre(entreprise, title="Stage brouillon caché", status=StatutOffre.BROUILLON)

    etudiant, mot_de_passe = _creer_utilisateur(email="etu.sqli@uca.ac.ma")
    client = _client_connecte(etudiant.email, mot_de_passe)

    rep_q = client.get(URL_CATALOGUE, {"q": charge})
    assert rep_q.status_code == 200
    assert rep_q.json()["count"] == 0
    assert rep_q.json()["results"] == []

    rep_loc = client.get(URL_CATALOGUE, {"location": charge})
    assert rep_loc.status_code == 200
    assert rep_loc.json()["count"] == 0
    assert rep_loc.json()["results"] == []

    # La table et les données restent intactes
    assert Offre.objects.count() == 2


@pytest.mark.django_db
@pytest.mark.parametrize(
    "parametres",
    [
        {"q": "a" * 101},
        {"location": "b" * 101},
        {"q": "django\x00admin"},
        {"q": "django\r\nX-Injected: 1"},
        {"location": "marrakech\n"},
        {"status": "DRAFT"},
        {"company_id": "1"},
        {"company__responsable__email": "rh@fictif.ma"},
        {"page": "0"},
        {"page": "abc"},
        {"page_size": "0"},
        {"page_size": "-10"},
        {"page_size": "non-entier"},
    ],
)
def test_as_off_search_parametres_excessifs_controles_ou_forges_rejetes_422(parametres):
    etudiant, mot_de_passe = _creer_utilisateur(email="etu.params@uca.ac.ma")
    client = _client_connecte(etudiant.email, mot_de_passe)

    reponse = client.get(URL_CATALOGUE, parametres)
    assert reponse.status_code == 422
    assert reponse.json()["code"] == "VALIDATION_ERROR"


@pytest.mark.django_db
def test_as_off_search_plafond_pagination_100_et_minimisation_bopla():
    _, entreprise, _ = _creer_entreprise(
        email="rh.bopla@fictif.ma",
        nom="Bopla Corp (fictif)",
        secteur="Cybersécurité",
        ville="Marrakech",
    )
    maintenant = timezone.now()
    offres = [
        Offre(
            company=entreprise,
            title=f"Stage sécurité #{index:03d}",
            description="Mission fictive de test de pagination bornée.",
            skills="Python, OWASP",
            location="Marrakech",
            start_date=date(2027, 2, 1),
            application_deadline=date(2027, 1, 15),
            status=StatutOffre.PUBLIEE,
            published_at=maintenant - timedelta(seconds=index),
        )
        for index in range(105)
    ]
    Offre.objects.bulk_create(offres)

    etudiant, mot_de_passe = _creer_utilisateur(email="etu.bopla@uca.ac.ma")
    client = _client_connecte(etudiant.email, mot_de_passe)

    # page_size=100000 plafonné strictement à 100
    rep = client.get(URL_CATALOGUE, {"page_size": 100000})
    assert rep.status_code == 200
    corps = rep.json()
    assert corps["count"] == 105
    assert len(corps["results"]) == 100

    # Minimisation stricte des champs exposés (API3 – BOPLA)
    premier = corps["results"][0]
    assert set(premier.keys()) == CHAMPS_PUBLICS_CATALOGUE
    for champ_interne in (
        "company_id",
        "responsable",
        "responsable_id",
        "email",
        "validee_le",
        "status",
        "created_at",
        "updated_at",
    ):
        assert champ_interne not in premier

    rep_detail = client.get(_url_detail(premier["id"]))
    assert rep_detail.status_code == 200
    assert set(rep_detail.json().keys()) == CHAMPS_PUBLICS_CATALOGUE


@pytest.mark.django_db
def test_as_off_search_catalogue_en_lecture_seule_et_limitation_debit(monkeypatch):
    _, entreprise, _ = _creer_entreprise(email="rh.ro@fictif.ma")
    offre = _creer_offre(entreprise)
    etudiant, mot_de_passe = _creer_utilisateur(email="etu.ro@uca.ac.ma")
    client = _client_connecte(etudiant.email, mot_de_passe, enforce_csrf=True)
    client.get(f"{API}/auth/csrf")
    headers = {"HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value}

    # Lecture seule : aucune mutation exposée
    assert (
        client.post(URL_CATALOGUE, {"title": "Test"}, content_type="application/json", **headers)
        .status_code
        == 405
    )
    assert (
        client.patch(
            _url_detail(offre.id),
            {"title": "Modif"},
            content_type="application/json",
            **headers,
        ).status_code
        == 405
    )
    assert client.delete(_url_detail(offre.id), **headers).status_code == 405

    # Limitation de débit active (API4)
    cache.clear()
    monkeypatch.setattr(UserRateThrottle, "THROTTLE_RATES", {"user": "2/min"})
    assert client.get(URL_CATALOGUE).status_code == 200
    assert client.get(URL_CATALOGUE).status_code == 200
    rep_limite = client.get(URL_CATALOGUE)
    assert rep_limite.status_code == 429
    assert rep_limite.json()["code"] == "THROTTLED"
    cache.clear()
