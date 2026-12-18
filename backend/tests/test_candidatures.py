"""Tests fonctionnels et de sécurité — Lot 3 Sprint 2 : Candidatures & CV PDF (F11, F12).

Couvre :
- #96 [Story ETU-04] Postuler à une offre et téléverser son CV (mobile JWT + API)
- #158 [Abus AS-ETU04] CV malveillant / > 5 Mo / path traversal, R1, R2 (concurrence PostgreSQL)
- #97 [Story ETU-05] Suivre ses candidatures et retirer une candidature soumise
- #159 [Abus AS-ETU05] BOLA candidature/CV d'autrui, falsification de statut
"""

import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection
from django.test import Client, override_settings
from django.utils import timezone

from apps.accounts.models import Entreprise, Role
from apps.applications.exceptions import PlafondCandidaturesAtteint
from apps.applications.models import MAX_TAILLE_CV_OCTETS, Candidature, StatutCandidature
from apps.applications.services import soumettre_candidature
from apps.audit.models import ActionAudit, EvenementAudit, ResultatAudit
from apps.offers.models import Offre, StatutOffre

User = get_user_model()
API = "/api/v1"

PDF_VALIDE = (
    b"%PDF-1.4\n"
    b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"
    b"2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n"
    b"trailer\n<< /Root 1 0 R >>\n%%EOF\n"
)


def _secret_test() -> str:
    return f"PfeLot3!{secrets.token_urlsafe(12)}"


def _fichier_cv(nom: str = "cv_etudiant.pdf", contenu: bytes = PDF_VALIDE) -> SimpleUploadedFile:
    return SimpleUploadedFile(nom, contenu, content_type="application/pdf")


def _creer_utilisateur(*, email: str, role: str, actif: bool = True):
    mdp = _secret_test()
    compte = User.objects.create_user(
        username=email,
        email=email,
        first_name="Salma",
        last_name="Fictif",
        password=mdp,
        role=role,
        is_active=actif,
        email_verifie_le=timezone.now(),
    )
    return compte, mdp


def _connecter_mobile(email: str, mdp: str) -> str:
    rep = Client().post(
        f"{API}/auth/mobile/login",
        {"email": email, "password": mdp},
        content_type="application/json",
    )
    assert rep.status_code == 200
    return rep.json()["access"]


def _connecter_web(email: str, mdp: str) -> Client:
    client = Client()
    assert (
        client.post(
            f"{API}/auth/login",
            {"email": email, "password": mdp},
            content_type="application/json",
        ).status_code
        == 200
    )
    return client


def _creer_offre(
    *,
    entreprise: Entreprise,
    titre: str = "Stage PFE Sécurité",
    statut: str = StatutOffre.PUBLIEE,
) -> Offre:
    return Offre.objects.create(
        company=entreprise,
        title=titre,
        description="Conception et tests DevSecOps sur une API Python.",
        skills="Python, Django, React Native",
        location="Marrakech",
        start_date=timezone.localdate() + timedelta(days=30),
        application_deadline=timezone.localdate() + timedelta(days=15),
        status=statut,
        published_at=timezone.now() if statut != StatutOffre.BROUILLON else None,
    )


def _creer_entreprise_validee(admin, *, email: str = "rh.cand@atlas-fictif.ma"):
    resp, mdp_resp = _creer_utilisateur(email=email, role=Role.RESPONSABLE_ENTREPRISE)
    entreprise = Entreprise.objects.create(
        responsable=resp,
        nom="Atlas Tech (fictif)",
        secteur="Cybersécurité",
        ville="Marrakech",
        validee_le=timezone.now(),
        validee_par=admin,
    )
    return resp, mdp_resp, entreprise


# ---------------------------------------------------------------------------
# ETU-04 (#96) & ETU-05 (#97) — Parcours mobile JWT (catalogue -> postuler -> suivre -> retirer)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_etu04_etu05_parcours_mobile_complet_catalogue_postuler_suivre_retirer_et_cv():
    """Parcours mobile étudiant : catalogue JWT -> apply PDF -> list/detail -> CV -> withdraw."""
    admin, mdp_admin = _creer_utilisateur(email="admin.cand@uca.ac.ma", role=Role.ADMINISTRATEUR)
    resp, mdp_resp, entreprise = _creer_entreprise_validee(admin)
    offre = _creer_offre(entreprise=entreprise)
    etudiant, mdp_etu = _creer_utilisateur(email="salma.etu@uca.ac.ma", role=Role.ETUDIANT)
    jeton = _connecter_mobile(etudiant.email, mdp_etu)
    auth = {"HTTP_AUTHORIZATION": f"Bearer {jeton}"}

    # 1. Catalogue accessible sur mobile avec JWT Bearer
    rep_cat = Client().get(f"{API}/offers", **auth)
    assert rep_cat.status_code == 200
    assert rep_cat.json()["count"] == 1
    assert Client().get(f"{API}/offers/{offre.id}", **auth).status_code == 200

    # 2. Soumission avec CV PDF valide et nom piégé (path traversal neutralisé)
    rep_apply = Client().post(
        f"{API}/offers/{offre.id}/apply",
        {
            "cv": _fichier_cv("../../etc/passwd.pdf"),
            "message_motivation": "Très motivée pour ce PFE.",
        },
        **auth,
    )
    assert rep_apply.status_code == 201
    assert rep_apply["Cache-Control"] == "no-store"
    corps = rep_apply.json()
    assert corps["offer_id"] == offre.id
    assert corps["statut"] == StatutCandidature.SOUMISE
    assert ".." not in corps["cv_nom_original"]
    assert "cv_stockage_cle" not in corps
    cand_id = corps["id"]

    # Vérifie que la clé de stockage sur disque est un UUID pur (jamais le nom utilisateur)
    cand = Candidature.objects.get(pk=cand_id)
    assert cand.cv_stockage_cle.startswith("cv/")
    assert "passwd" not in cand.cv_stockage_cle

    # 3. Liste et détail personnels (ETU-05)
    rep_liste = Client().get(f"{API}/applications", **auth)
    assert rep_liste.status_code == 200
    assert rep_liste.json()["count"] == 1
    assert rep_liste.json()["results"][0]["id"] == cand_id

    rep_detail = Client().get(f"{API}/applications/{cand_id}", **auth)
    assert rep_detail.status_code == 200
    assert rep_detail.json()["statut"] == StatutCandidature.SOUMISE

    # 4. Téléchargement sécurisé du CV (étudiant propriétaire, entreprise concernée, admin) + audit
    rep_cv_etu = Client().get(f"{API}/applications/{cand_id}/cv", **auth)
    assert rep_cv_etu.status_code == 200
    assert rep_cv_etu["Content-Type"] == "application/pdf"
    assert rep_cv_etu["X-Content-Type-Options"] == "nosniff"
    assert "attachment" in rep_cv_etu["Content-Disposition"]
    assert rep_cv_etu.content == PDF_VALIDE

    client_resp = _connecter_web(resp.email, mdp_resp)
    assert client_resp.get(f"{API}/applications/{cand_id}/cv").status_code == 200

    client_admin = _connecter_web(admin.email, mdp_admin)
    assert client_admin.get(f"{API}/applications/{cand_id}/cv").status_code == 200
    with override_settings(ADMIN_MFA_REQUIRED=True):
        assert client_admin.get(f"{API}/applications/{cand_id}/cv").status_code == 403

    traces_cv = EvenementAudit.objects.filter(
        action=ActionAudit.TELECHARGEMENT_DOCUMENT,
        resultat=ResultatAudit.SUCCES,
        cible_type="cv_candidature",
        cible_id=str(cand_id),
    )
    assert traces_cv.count() == 3
    for trace in traces_cv:
        assert "%PDF" not in str(trace.details)

    # 5. Retrait d'une candidature soumise -> retiree ; re-postuler sur la même offre -> 409 (R1)
    rep_retrait = Client().post(
        f"{API}/applications/{cand_id}/withdraw",
        {},
        content_type="application/json",
        **auth,
    )
    assert rep_retrait.status_code == 200
    assert rep_retrait.json()["statut"] == StatutCandidature.RETIREE

    # Re-retrait impossible (409 INVALID_STATE)
    assert (
        Client()
        .post(
            f"{API}/applications/{cand_id}/withdraw",
            {},
            content_type="application/json",
            **auth,
        )
        .status_code
        == 409
    )

    # R1 : re-candidature après retrait refusée en 409 APPLICATION_ALREADY_EXISTS
    rep_doublon = Client().post(
        f"{API}/offers/{offre.id}/apply",
        {"cv": _fichier_cv()},
        **auth,
    )
    assert rep_doublon.status_code == 409
    assert rep_doublon.json()["code"] == "APPLICATION_ALREADY_EXISTS"


# ---------------------------------------------------------------------------
# AS-ETU04 (#158) — Validation stricte PDF (R7), offres fermées, R2 & concurrence
# ---------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize(
    "contenu_invalide",
    [
        b"",
        b"<html><script>alert(1)</script></html>",
        b"%PDF-1.4\nsans structure ni marqueur final",
        PDF_VALIDE.replace(b"<< /Type /Catalog", b"<< /Type /Catalog /JavaScript (alert(1))"),
        PDF_VALIDE.replace(b"<< /Type /Catalog", b"<< /Type /Catalog /Launch /Win"),
        b"%PDF-1.4\n" + (b"0" * (MAX_TAILLE_CV_OCTETS + 16)) + b"\n%%EOF\n",
    ],
)
def test_as_etu04_cv_invalide_ou_malveillant_refuse_en_422(contenu_invalide):
    admin, _ = _creer_utilisateur(email="admin.pdf@uca.ac.ma", role=Role.ADMINISTRATEUR)
    _, _, entreprise = _creer_entreprise_validee(admin, email="rh.pdf@atlas-fictif.ma")
    offre = _creer_offre(entreprise=entreprise)
    etudiant, mdp_etu = _creer_utilisateur(email="etu.pdf@uca.ac.ma", role=Role.ETUDIANT)
    jeton = _connecter_mobile(etudiant.email, mdp_etu)

    rep = Client().post(
        f"{API}/offers/{offre.id}/apply",
        {"cv": _fichier_cv("faux.pdf", contenu_invalide)},
        HTTP_AUTHORIZATION=f"Bearer {jeton}",
    )
    assert rep.status_code == 422
    assert rep.json()["code"] == "INVALID_CV_FILE"
    assert Candidature.objects.count() == 0


@pytest.mark.django_db
def test_as_etu04_plafond_r2_10_candidatures_et_offres_fermees_refusees():
    admin, _ = _creer_utilisateur(email="admin.r2@uca.ac.ma", role=Role.ADMINISTRATEUR)
    _, _, entreprise = _creer_entreprise_validee(admin, email="rh.r2@atlas-fictif.ma")
    etudiant, mdp_etu = _creer_utilisateur(email="etu.r2@uca.ac.ma", role=Role.ETUDIANT)
    jeton = _connecter_mobile(etudiant.email, mdp_etu)
    auth = {"HTTP_AUTHORIZATION": f"Bearer {jeton}"}

    # Brouillon et offre fermée refusés en 404 uniforme
    brouillon = _creer_offre(entreprise=entreprise, titre="Brouillon", statut=StatutOffre.BROUILLON)
    fermee = _creer_offre(entreprise=entreprise, titre="Fermée", statut=StatutOffre.FERMEE)
    assert (
        Client().post(f"{API}/offers/{brouillon.id}/apply", {"cv": _fichier_cv()}, **auth)
        .status_code
        == 404
    )
    assert (
        Client().post(f"{API}/offers/{fermee.id}/apply", {"cv": _fichier_cv()}, **auth).status_code
        == 404
    )

    # 10 candidatures actives réussissent
    offres = [_creer_offre(entreprise=entreprise, titre=f"Offre {i}") for i in range(11)]
    for i in range(10):
        rep = Client().post(
            f"{API}/offers/{offres[i].id}/apply", {"cv": _fichier_cv()}, **auth
        )
        assert rep.status_code == 201

    # 11e refusée en 409 MAX_ACTIVE_APPLICATIONS (R2)
    rep_11 = Client().post(f"{API}/offers/{offres[10].id}/apply", {"cv": _fichier_cv()}, **auth)
    assert rep_11.status_code == 409
    assert rep_11.json()["code"] == "MAX_ACTIVE_APPLICATIONS"

    # Retirer une candidature libère un créneau pour une autre offre
    premiere = Candidature.objects.filter(etudiant=etudiant).first()
    assert (
        Client()
        .post(
            f"{API}/applications/{premiere.id}/withdraw",
            {},
            content_type="application/json",
            **auth,
        )
        .status_code
        == 200
    )
    rep_apres_retrait = Client().post(
        f"{API}/offers/{offres[10].id}/apply", {"cv": _fichier_cv()}, **auth
    )
    assert rep_apres_retrait.status_code == 201


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_as_etu04_concurrence_postgresql_plafond_r2_strict():
    """Deux soumissions simultanées à partir de 9 candidatures -> exactement 1 succès et 1 refus."""
    if connection.vendor != "postgresql":
        pytest.skip("Test de verrouillage select_for_update exécuté sur PostgreSQL.")

    admin, _ = _creer_utilisateur(email="admin.r2conc@uca.ac.ma", role=Role.ADMINISTRATEUR)
    _, _, entreprise = _creer_entreprise_validee(admin, email="rh.r2conc@atlas-fictif.ma")
    etudiant, _ = _creer_utilisateur(email="etu.r2conc@uca.ac.ma", role=Role.ETUDIANT)
    offres = [_creer_offre(entreprise=entreprise, titre=f"Conc {i}") for i in range(11)]
    for i in range(9):
        soumettre_candidature(etudiant=etudiant, offre_id=offres[i].id, fichier_cv=_fichier_cv())

    barriere = Barrier(2)

    def _tenter(offre_id: int):
        close_old_connections()
        try:
            barriere.wait(timeout=5)
            soumettre_candidature(etudiant=etudiant, offre_id=offre_id, fichier_cv=_fichier_cv())
            return "succes"
        except PlafondCandidaturesAtteint:
            return "plafond"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultats = sorted(pool.map(_tenter, [offres[9].id, offres[10].id]))

    assert resultats == ["plafond", "succes"]
    assert (
        Candidature.objects.filter(etudiant=etudiant, statut=StatutCandidature.SOUMISE).count()
        == 10
    )


# ---------------------------------------------------------------------------
# AS-ETU05 (#159) — BOLA, BFLA et falsification de statut
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_as_etu05_bola_falsification_statut_et_bfla():
    """Autre étudiant -> 404 (détail, retrait, CV) ; statut forgé -> 422 ; autres rôles -> 403."""
    admin, _ = _creer_utilisateur(email="admin.bola@uca.ac.ma", role=Role.ADMINISTRATEUR)
    resp1, _, ent1 = _creer_entreprise_validee(admin, email="rh1.bola@atlas-fictif.ma")
    resp2, mdp_resp2, _ = _creer_entreprise_validee(admin, email="rh2.bola@atlas-fictif.ma")
    offre = _creer_offre(entreprise=ent1)

    etu1, mdp_etu1 = _creer_utilisateur(email="etu1.bola@uca.ac.ma", role=Role.ETUDIANT)
    etu2, mdp_etu2 = _creer_utilisateur(email="etu2.bola@uca.ac.ma", role=Role.ETUDIANT)
    enc, mdp_enc = _creer_utilisateur(email="enc.bola@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE)

    jeton1 = _connecter_mobile(etu1.email, mdp_etu1)
    jeton2 = _connecter_mobile(etu2.email, mdp_etu2)
    auth1 = {"HTTP_AUTHORIZATION": f"Bearer {jeton1}"}
    auth2 = {"HTTP_AUTHORIZATION": f"Bearer {jeton2}"}

    # Injection statut=acceptee à la soumission -> 422
    rep_forged_apply = Client().post(
        f"{API}/offers/{offre.id}/apply",
        {"cv": _fichier_cv(), "statut": StatutCandidature.ACCEPTEE},
        **auth1,
    )
    assert rep_forged_apply.status_code == 422

    # Candidature légitime de etu1
    rep_ok = Client().post(f"{API}/offers/{offre.id}/apply", {"cv": _fichier_cv()}, **auth1)
    assert rep_ok.status_code == 201
    cand_id = rep_ok.json()["id"]

    # BOLA : etu2 ne voit pas, ne retire pas et ne télécharge pas le CV de etu1 (404)
    assert Client().get(f"{API}/applications", **auth2).json()["count"] == 0
    assert Client().get(f"{API}/applications/{cand_id}", **auth2).status_code == 404
    assert (
        Client()
        .post(
            f"{API}/applications/{cand_id}/withdraw",
            {},
            content_type="application/json",
            **auth2,
        )
        .status_code
        == 404
    )
    assert Client().get(f"{API}/applications/{cand_id}/cv", **auth2).status_code == 404

    # Une autre entreprise (resp2) reçoit 404 sur le CV ; un encadrant non affecté reçoit 403
    client_resp2 = _connecter_web(resp2.email, mdp_resp2)
    assert client_resp2.get(f"{API}/applications/{cand_id}/cv").status_code == 404
    client_enc = _connecter_web(enc.email, mdp_enc)
    assert client_enc.get(f"{API}/applications/{cand_id}/cv").status_code == 403
    rep_enc_apply = client_enc.post(f"{API}/offers/{offre.id}/apply", {"cv": _fichier_cv()})
    assert rep_enc_apply.status_code == 403

    # Injection statut=acceptee ou refusee sur withdraw -> 422
    for statut_forge in (StatutCandidature.ACCEPTEE, StatutCandidature.REFUSEE):
        rep_w = Client().post(
            f"{API}/applications/{cand_id}/withdraw",
            {"statut": statut_forge},
            content_type="application/json",
            **auth1,
        )
        assert rep_w.status_code == 422

    # Une candidature déjà acceptée ne peut plus être retirée (409)
    Candidature.objects.filter(pk=cand_id).update(statut=StatutCandidature.ACCEPTEE)
    assert (
        Client()
        .post(
            f"{API}/applications/{cand_id}/withdraw",
            {},
            content_type="application/json",
            **auth1,
        )
        .status_code
        == 409
    )
