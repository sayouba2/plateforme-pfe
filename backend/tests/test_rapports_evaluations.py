"""Tests fonctionnels, sécurité et concurrence — Lot A (ENC-05..10, ETU-06, ETU-07, EVAL-01).

Couvre les 8 tickets :
- #41 [Story ENC-05] Consulter la convention d'un stagiaire affecté
- #48 [Story ENC-06] Télécharger le CV d'un stagiaire affecté
- #98 [Story ETU-06] Déposer un rapport d'avancement ou final (mobile JWT + API)
- #68 [Story ENC-07] Consulter les rapports d'un stagiaire affecté
- #69 [Story ENC-08] Commenter un rapport
- #70 [Story ENC-09] Noter le rapport final (et transition atomique EVAL-01)
- #71 [Story ENC-10] Consulter l'évaluation finalisée d'un stagiaire affecté
- #99 [Story ETU-07] Consulter son évaluation (mobile JWT + API)
"""

import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from threading import Barrier

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection
from django.test import Client
from django.utils import timezone

from apps.accounts.models import Entreprise, Role
from apps.applications.models import MAX_TAILLE_CV_OCTETS
from apps.applications.services import soumettre_candidature
from apps.audit.models import ActionAudit, EvenementAudit
from apps.internships.exceptions import DejaEvalue
from apps.internships.models import RapportStage, StatutStage, TypeRapport
from apps.internships.services import (
    accepter_candidature,
    affecter_encadrant,
    approuver_convention,
    deposer_rapport,
    noter_stage_academique,
    soumettre_fiche_tuteur,
    valider_convention,
)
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
    return f"PfeLotA!{secrets.token_urlsafe(12)}"


def _fichier_pdf(
    nom: str = "document_fictif.pdf", contenu: bytes = PDF_VALIDE
) -> SimpleUploadedFile:
    return SimpleUploadedFile(nom, contenu, content_type="application/pdf")


def _creer_utilisateur(*, email: str, role: str, prenom: str = "Salma"):
    mdp = _secret_test()
    compte = User.objects.create_user(
        username=email,
        email=email,
        first_name=prenom,
        last_name="Fictif",
        password=mdp,
        role=role,
        is_active=True,
        email_verifie_le=timezone.now(),
    )
    return compte, mdp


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


def _connecter_mobile(email: str, mdp: str) -> dict[str, str]:
    rep = Client().post(
        f"{API}/auth/mobile/login",
        {"email": email, "password": mdp},
        content_type="application/json",
    )
    assert rep.status_code == 200
    return {"HTTP_AUTHORIZATION": f"Bearer {rep.json()['access']}"}


def _creer_stage_affecte(*, suffixe: str = "01"):
    admin, mdp_admin = _creer_utilisateur(
        email=f"adm.{suffixe}@uca.ac.ma", role=Role.ADMINISTRATEUR
    )
    resp, mdp_resp = _creer_utilisateur(
        email=f"rh.{suffixe}@atlas-fictif.ma", role=Role.RESPONSABLE_ENTREPRISE
    )
    tuteur, mdp_tuteur = _creer_utilisateur(
        email=f"tut.{suffixe}@atlas-fictif.ma", role=Role.TUTEUR_ENTREPRISE, prenom="Rachid"
    )
    enc_a, mdp_enc_a = _creer_utilisateur(
        email=f"enca.{suffixe}@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE, prenom="Hassan"
    )
    enc_b, mdp_enc_b = _creer_utilisateur(
        email=f"encb.{suffixe}@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE, prenom="Laila"
    )
    etu, mdp_etu = _creer_utilisateur(
        email=f"etu.{suffixe}@uca.ac.ma", role=Role.ETUDIANT, prenom="Salma"
    )
    etu_autre, mdp_etu_autre = _creer_utilisateur(
        email=f"etu2.{suffixe}@uca.ac.ma", role=Role.ETUDIANT, prenom="Omar"
    )

    entreprise = Entreprise.objects.create(
        responsable=resp,
        nom=f"Atlas Lab {suffixe} (fictif)",
        secteur="Sécurité",
        ville="Marrakech",
        validee_le=timezone.now(),
        validee_par=admin,
    )
    offre = Offre.objects.create(
        company=entreprise,
        title=f"PFE DevSecOps {suffixe}",
        description="Conception et tests automatisés sur une plateforme Django.",
        skills="Python, Django",
        location="Marrakech",
        start_date=timezone.localdate() + timedelta(days=30),
        application_deadline=timezone.localdate() + timedelta(days=15),
        status=StatutOffre.PUBLIEE,
        published_at=timezone.now(),
    )
    cand = soumettre_candidature(etudiant=etu, offre_id=offre.id, fichier_cv=_fichier_pdf("cv.pdf"))
    cand, conv = accepter_candidature(responsable=resp, candidature_id=cand.id)
    conv = approuver_convention(responsable=resp, convention_id=conv.id)
    conv, stage = valider_convention(administrateur=admin, convention_id=conv.id)
    stage.tuteur_entreprise = tuteur
    stage.save(update_fields=["tuteur_entreprise"])
    stage = affecter_encadrant(administrateur=admin, stage_id=stage.id, encadrant_id=enc_a.id)

    return {
        "admin": admin,
        "mdp_admin": mdp_admin,
        "resp": resp,
        "mdp_resp": mdp_resp,
        "tuteur": tuteur,
        "mdp_tuteur": mdp_tuteur,
        "enc_a": enc_a,
        "mdp_enc_a": mdp_enc_a,
        "enc_b": enc_b,
        "mdp_enc_b": mdp_enc_b,
        "etu": etu,
        "mdp_etu": mdp_etu,
        "etu_autre": etu_autre,
        "mdp_etu_autre": mdp_etu_autre,
        "candidature": cand,
        "convention": conv,
        "stage": stage,
    }


# ---------------------------------------------------------------------------
# #41 (ENC-05) & #48 (ENC-06) — Convention et téléchargement CV par encadrant
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_enc05_enc06_convention_et_cv_stagiaire_affecte_et_revocation():
    ctx = _creer_stage_affecte(suffixe="c0506")
    stage = ctx["stage"]
    cand = ctx["candidature"]
    client_a = _connecter_web(ctx["enc_a"].email, ctx["mdp_enc_a"])
    client_b = _connecter_web(ctx["enc_b"].email, ctx["mdp_enc_b"])
    client_etu = _connecter_web(ctx["etu"].email, ctx["mdp_etu"])
    client_resp = _connecter_web(ctx["resp"].email, ctx["mdp_resp"])

    # ENC-05 : enc_a lit la convention (200, lecture seule) ; enc_b -> 404 ; autres rôles -> 403
    rep_conv = client_a.get(f"{API}/supervisor/stages/{stage.id}/convention")
    assert rep_conv.status_code == 200
    assert rep_conv["Cache-Control"] == "no-store"
    assert rep_conv.json()["statut"] == "validee"
    assert rep_conv.json()["student"]["email"] == ctx["etu"].email
    assert client_a.patch(
        f"{API}/supervisor/stages/{stage.id}/convention",
        {"mission": "modif"},
        content_type="application/json",
    ).status_code == 405
    assert client_b.get(f"{API}/supervisor/stages/{stage.id}/convention").status_code == 404
    assert client_etu.get(f"{API}/supervisor/stages/{stage.id}/convention").status_code == 403
    assert client_resp.get(f"{API}/supervisor/stages/{stage.id}/convention").status_code == 403

    # ENC-06 : enc_a télécharge le CV via /supervisor/stages/{id}/cv et /applications/{id}/cv
    rep_cv = client_a.get(f"{API}/supervisor/stages/{stage.id}/cv")
    assert rep_cv.status_code == 200
    assert rep_cv["Content-Type"] == "application/pdf"
    assert rep_cv["X-Content-Type-Options"] == "nosniff"
    assert "attachment" in rep_cv["Content-Disposition"]
    assert rep_cv.content == PDF_VALIDE
    assert client_a.get(f"{API}/applications/{cand.id}/cv").status_code == 200

    # Journalisation sans contenu PDF
    traces = EvenementAudit.objects.filter(
        action=ActionAudit.TELECHARGEMENT_DOCUMENT,
        acteur=ctx["enc_a"],
        cible_type="cv_candidature",
        cible_id=str(cand.id),
    )
    assert traces.count() == 2
    assert all("%PDF" not in str(t.details) for t in traces)

    # BOLA & BFLA sur ENC-06
    assert client_b.get(f"{API}/supervisor/stages/{stage.id}/cv").status_code == 404
    assert client_b.get(f"{API}/applications/{cand.id}/cv").status_code == 404
    assert client_etu.get(f"{API}/supervisor/stages/{stage.id}/cv").status_code == 403

    # Réaffectation A -> B : A perd immédiatement l'accès à la convention et au CV (OBJ-02)
    affecter_encadrant(administrateur=ctx["admin"], stage_id=stage.id, encadrant_id=ctx["enc_b"].id)
    assert client_a.get(f"{API}/supervisor/stages/{stage.id}/convention").status_code == 404
    assert client_a.get(f"{API}/supervisor/stages/{stage.id}/cv").status_code == 404
    assert client_b.get(f"{API}/supervisor/stages/{stage.id}/convention").status_code == 200
    assert client_b.get(f"{API}/supervisor/stages/{stage.id}/cv").status_code == 200


# ---------------------------------------------------------------------------
# #98 (ETU-06), #68 (ENC-07) & #69 (ENC-08) — Rapports PDF et commentaires
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_etu06_enc07_enc08_depot_rapports_commentaires_et_securite():
    ctx = _creer_stage_affecte(suffixe="rap")
    stage = ctx["stage"]
    auth_etu = _connecter_mobile(ctx["etu"].email, ctx["mdp_etu"])
    auth_etu2 = _connecter_mobile(ctx["etu_autre"].email, ctx["mdp_etu_autre"])
    client_a = _connecter_web(ctx["enc_a"].email, ctx["mdp_enc_a"])
    client_b = _connecter_web(ctx["enc_b"].email, ctx["mdp_enc_b"])
    client_resp = _connecter_web(ctx["resp"].email, ctx["mdp_resp"])

    # L'étudiant liste son stage depuis le mobile
    rep_stages = Client().get(f"{API}/my-stages", **auth_etu)
    assert rep_stages.status_code == 200
    assert rep_stages.json()["count"] == 1
    assert rep_stages.json()["results"][0]["id"] == stage.id

    # Fichier non PDF, vide ou > 5 Mo refusé en 422 INVALID_REPORT_FILE
    for contenu_ko in (
        b"",
        b"<html>pas un pdf</html>",
        b"%PDF-1.4\n" + (b"0" * (MAX_TAILLE_CV_OCTETS + 8)) + b"\n%%EOF\n",
    ):
        rep_ko = Client().post(
            f"{API}/stages/{stage.id}/reports",
            {"type_rapport": TypeRapport.AVANCEMENT, "fichier": _fichier_pdf("ko.pdf", contenu_ko)},
            **auth_etu,
        )
        assert rep_ko.status_code == 422
        assert rep_ko.json()["code"] == "INVALID_REPORT_FILE"

    # Dépôt rapport d'avancement (stage reste en_cours)
    rep_av = Client().post(
        f"{API}/stages/{stage.id}/reports",
        {
            "type_rapport": TypeRapport.AVANCEMENT,
            "titre": "Point d'avancement S4",
            "fichier": _fichier_pdf("../../malin.pdf"),
        },
        **auth_etu,
    )
    assert rep_av.status_code == 201
    rap_av_id = rep_av.json()["id"]
    assert "fichier_stockage_cle" not in rep_av.json()
    rap_obj = RapportStage.objects.get(pk=rap_av_id)
    assert rap_obj.fichier_stockage_cle.startswith("reports/")
    assert "malin" not in rap_obj.fichier_stockage_cle
    stage.refresh_from_db()
    assert stage.statut == StatutStage.EN_COURS

    # BOLA étudiant tiers sur liste/dépôt/téléchargement -> 404
    assert Client().get(f"{API}/stages/{stage.id}/reports", **auth_etu2).status_code == 404
    assert (
        Client()
        .post(
            f"{API}/stages/{stage.id}/reports",
            {"type_rapport": TypeRapport.AVANCEMENT, "fichier": _fichier_pdf()},
            **auth_etu2,
        )
        .status_code
        == 404
    )
    assert Client().get(f"{API}/reports/{rap_av_id}/download", **auth_etu2).status_code == 404
    # Responsable entreprise non autorisé sur les rapports (matrice) -> 403
    assert client_resp.get(f"{API}/reports/{rap_av_id}/download").status_code == 403

    # ENC-07 : enc_a consulte et télécharge (audité) ; enc_b -> 404
    rep_list_enc = client_a.get(f"{API}/supervisor/stages/{stage.id}/reports")
    assert rep_list_enc.status_code == 200
    assert rep_list_enc.json()["count"] == 1
    assert client_b.get(f"{API}/supervisor/stages/{stage.id}/reports").status_code == 404

    rep_dl = client_a.get(f"{API}/reports/{rap_av_id}/download")
    assert rep_dl.status_code == 200
    assert rep_dl.content == PDF_VALIDE
    assert client_b.get(f"{API}/reports/{rap_av_id}/download").status_code == 404
    assert EvenementAudit.objects.filter(
        action=ActionAudit.TELECHARGEMENT_DOCUMENT,
        acteur=ctx["enc_a"],
        cible_type="rapport_stage",
        cible_id=str(rap_av_id),
    ).exists()

    # ENC-08 : commentaires multiples, refus vide/trop long/auteur forgé, BOLA/BFLA
    rep_com1 = client_a.post(
        f"{API}/supervisor/reports/{rap_av_id}/comments",
        {"contenu": "Bonne progression sur les tests de sécurité."},
        content_type="application/json",
    )
    assert rep_com1.status_code == 201
    assert rep_com1.json()["auteur_id"] == ctx["enc_a"].id

    assert (
        client_a.post(
            f"{API}/supervisor/reports/{rap_av_id}/comments",
            {"contenu": "Pensez à documenter les schémas."},
            content_type="application/json",
        ).status_code
        == 201
    )
    assert (
        client_a.post(
            f"{API}/supervisor/reports/{rap_av_id}/comments",
            {"contenu": "   "},
            content_type="application/json",
        ).status_code
        == 422
    )
    assert (
        client_a.post(
            f"{API}/supervisor/reports/{rap_av_id}/comments",
            {"contenu": "x" * 2001},
            content_type="application/json",
        ).status_code
        == 422
    )
    # Champ auteur forgé rejeté strictement en 422
    assert (
        client_a.post(
            f"{API}/supervisor/reports/{rap_av_id}/comments",
            {"contenu": "Test spoof", "auteur": ctx["enc_b"].id},
            content_type="application/json",
        ).status_code
        == 422
    )
    # Encadrant non affecté -> 404 ; étudiant (session web -> 403, JWT mobile -> 401)
    client_etu = _connecter_web(ctx["etu"].email, ctx["mdp_etu"])
    assert (
        client_b.post(
            f"{API}/supervisor/reports/{rap_av_id}/comments",
            {"contenu": "Hors périmètre"},
            content_type="application/json",
        ).status_code
        == 404
    )
    assert (
        client_etu.post(
            f"{API}/supervisor/reports/{rap_av_id}/comments",
            {"contenu": "Étudiant interdit"},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert (
        Client()
        .post(
            f"{API}/supervisor/reports/{rap_av_id}/comments",
            {"contenu": "JWT mobile refusé sur route web"},
            content_type="application/json",
            **auth_etu,
        )
        .status_code
        == 401
    )

    # L'étudiant voit les 2 commentaires de son encadrant en lecture seule
    rep_etu_raps = Client().get(f"{API}/stages/{stage.id}/reports", **auth_etu)
    assert rep_etu_raps.status_code == 200
    assert len(rep_etu_raps.json()[0]["commentaires"]) == 2

    # Dépôt du rapport final -> transition atomique en_cours -> termine
    rep_fin = Client().post(
        f"{API}/stages/{stage.id}/reports",
        {
            "type_rapport": TypeRapport.FINAL,
            "titre": "Mémoire PFE final",
            "fichier": _fichier_pdf("memoire_final.pdf"),
        },
        **auth_etu,
    )
    assert rep_fin.status_code == 201
    stage.refresh_from_db()
    assert stage.statut == StatutStage.TERMINE

    # Nouveau dépôt refusé en 409 lorsque le stage est terminé
    rep_apres = Client().post(
        f"{API}/stages/{stage.id}/reports",
        {"type_rapport": TypeRapport.AVANCEMENT, "fichier": _fichier_pdf()},
        **auth_etu,
    )
    assert rep_apres.status_code == 409
    assert rep_apres.json()["code"] == "INVALID_STATE"


# ---------------------------------------------------------------------------
# #70 (ENC-09), #71 (ENC-10), #99 (ETU-07) & EVAL-01 — Notation & Évaluation
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_enc09_enc10_etu07_notation_unique_finalisation_eval01_et_consultation():
    ctx = _creer_stage_affecte(suffixe="eval")
    stage = ctx["stage"]
    auth_etu = _connecter_mobile(ctx["etu"].email, ctx["mdp_etu"])
    auth_etu2 = _connecter_mobile(ctx["etu_autre"].email, ctx["mdp_etu_autre"])
    client_a = _connecter_web(ctx["enc_a"].email, ctx["mdp_enc_a"])
    client_b = _connecter_web(ctx["enc_b"].email, ctx["mdp_enc_b"])
    client_tut = _connecter_web(ctx["tuteur"].email, ctx["mdp_tuteur"])

    # Tant que le stage est en_cours : notation refusée (409) et évaluation étudiant non dispo (409)
    assert (
        client_a.post(
            f"{API}/supervisor/stages/{stage.id}/grade",
            {"note": "16.50", "appreciation": "Trop tôt"},
            content_type="application/json",
        ).status_code
        == 409
    )
    rep_etu_early = Client().get(f"{API}/stages/{stage.id}/evaluation", **auth_etu)
    assert rep_etu_early.status_code == 409
    assert rep_etu_early.json()["code"] == "EVALUATION_NOT_FINALIZED"

    # Dépôt rapport final -> stage passe à termine
    deposer_rapport(
        etudiant=ctx["etu"],
        stage_id=stage.id,
        type_rapport=TypeRapport.FINAL,
        fichier=_fichier_pdf("final.pdf"),
    )

    # Bornes invalides et champs forgés -> 422 ; BOLA enc_b -> 404 ; BFLA tuteur/étudiant -> 403
    for payload_ko in (
        {"note": "-1.00"},
        {"note": "20.50"},
        {"note": "15.00", "statut": StatutStage.EVALUE},
    ):
        assert (
            client_a.post(
                f"{API}/supervisor/stages/{stage.id}/grade",
                payload_ko,
                content_type="application/json",
            ).status_code
            == 422
        )
    assert (
        client_b.post(
            f"{API}/supervisor/stages/{stage.id}/grade",
            {"note": "15.00"},
            content_type="application/json",
        ).status_code
        == 404
    )
    assert (
        client_tut.post(
            f"{API}/supervisor/stages/{stage.id}/grade",
            {"note": "15.00"},
            content_type="application/json",
        ).status_code
        == 403
    )
    client_etu = _connecter_web(ctx["etu"].email, ctx["mdp_etu"])
    assert (
        client_etu.post(
            f"{API}/supervisor/stages/{stage.id}/grade",
            {"note": "15.00"},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert (
        Client()
        .post(
            f"{API}/supervisor/stages/{stage.id}/grade",
            {"note": "15.00"},
            content_type="application/json",
            **auth_etu,
        )
        .status_code
        == 401
    )

    # Note académique seule -> stage reste termine ; double notation -> 409 ALREADY_GRADED
    rep_note = client_a.post(
        f"{API}/supervisor/stages/{stage.id}/grade",
        {"note": "17.50", "appreciation": "Excellent travail d'ingénierie."},
        content_type="application/json",
    )
    assert rep_note.status_code == 200
    assert rep_note.json()["stage_statut"] == StatutStage.TERMINE
    assert rep_note.json()["finalisee"] is False
    assert "note_entreprise" not in rep_note.json()

    rep_dup = client_a.post(
        f"{API}/supervisor/stages/{stage.id}/grade",
        {"note": "19.00"},
        content_type="application/json",
    )
    assert rep_dup.status_code == 409
    assert rep_dup.json()["code"] == "ALREADY_GRADED"

    # ENC-10 avant finalisation : enc_a voit sa propre note mais pas la fiche entreprise
    rep_part = client_a.get(f"{API}/supervisor/stages/{stage.id}/evaluation")
    assert rep_part.status_code == 200
    assert rep_part.json()["finalisee"] is False
    assert rep_part.json()["note_academique"] == "17.50"
    assert rep_part.json()["note_entreprise"] is None

    # ETU-07 toujours indisponible tant que la fiche tuteur manque (409)
    assert Client().get(f"{API}/stages/{stage.id}/evaluation", **auth_etu).status_code == 409

    # Fiche entreprise (F32) -> transition atomique termine -> evalue (EVAL-01)
    rep_fiche = client_tut.post(
        f"{API}/tutor/stages/{stage.id}/evaluation",
        {"note": "18.00", "appreciation": "Très autonome en équipe."},
        content_type="application/json",
    )
    assert rep_fiche.status_code == 200
    assert rep_fiche.json()["stage_statut"] == StatutStage.EVALUE
    assert rep_fiche.json()["finalisee"] is True

    # Double fiche tuteur refusée en 409
    assert (
        client_tut.post(
            f"{API}/tutor/stages/{stage.id}/evaluation",
            {"note": "12.00"},
            content_type="application/json",
        ).status_code
        == 409
    )

    # ENC-10 après finalisation : enc_a voit l'évaluation complète ; enc_b -> 404 ; étudiant -> 403
    rep_eval_enc = client_a.get(f"{API}/supervisor/stages/{stage.id}/evaluation")
    assert rep_eval_enc.status_code == 200
    assert rep_eval_enc.json()["finalisee"] is True
    assert rep_eval_enc.json()["note_academique"] == "17.50"
    assert rep_eval_enc.json()["note_entreprise"] == "18.00"
    assert client_b.get(f"{API}/supervisor/stages/{stage.id}/evaluation").status_code == 404
    assert client_etu.get(f"{API}/supervisor/stages/{stage.id}/evaluation").status_code == 403
    assert (
        Client().get(f"{API}/supervisor/stages/{stage.id}/evaluation", **auth_etu).status_code
        == 401
    )

    # ETU-07 : l'étudiant consulte son évaluation finalisée en lecture seule ; autre étudiant -> 404
    rep_eval_etu = Client().get(f"{API}/stages/{stage.id}/evaluation", **auth_etu)
    assert rep_eval_etu.status_code == 200
    assert rep_eval_etu.json()["note_academique"] == "17.50"
    assert rep_eval_etu.json()["note_entreprise"] == "18.00"
    assert Client().get(f"{API}/stages/{stage.id}/evaluation", **auth_etu2).status_code == 404
    assert (
        Client()
        .patch(
            f"{API}/stages/{stage.id}/evaluation",
            {"note_academique": "20.00"},
            content_type="application/json",
            **auth_etu,
        )
        .status_code
        == 405
    )


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_eval01_concurrence_postgresql_double_notation_et_finalisation():
    """EVAL-01 PostgreSQL : double notation concurrente -> 1 succès + 1 refus ; finalisation."""
    if connection.vendor != "postgresql":
        pytest.skip("Test de concurrence select_for_update exécuté sur PostgreSQL.")

    ctx = _creer_stage_affecte(suffixe="conc_ev")
    stage = ctx["stage"]
    deposer_rapport(
        etudiant=ctx["etu"],
        stage_id=stage.id,
        type_rapport=TypeRapport.FINAL,
        fichier=_fichier_pdf("final_conc.pdf"),
    )

    barriere = Barrier(2)

    def _noter(valeur: Decimal):
        close_old_connections()
        try:
            barriere.wait(timeout=5)
            noter_stage_academique(
                encadrant=ctx["enc_a"],
                stage_id=stage.id,
                note=valeur,
                appreciation="Concurrent",
            )
            return "succes"
        except DejaEvalue:
            return "deja_note"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        res = sorted(pool.map(_noter, [Decimal("15.00"), Decimal("18.00")]))

    assert res == ["deja_note", "succes"]
    soumettre_fiche_tuteur(
        tuteur=ctx["tuteur"],
        stage_id=stage.id,
        note=Decimal("17.00"),
        appreciation="Validé",
    )
    stage.refresh_from_db()
    assert stage.statut == StatutStage.EVALUE
