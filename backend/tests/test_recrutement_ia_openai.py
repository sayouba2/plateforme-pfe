"""Tests fonctionnels et sécurité : profil étudiant, pipeline, tuteurs et IA OpenAI."""

import datetime
import json
import secrets
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, override_settings
from django.utils import timezone

from apps.accounts.models import Entreprise, ProfilEtudiant, Role
from apps.applications.models import Candidature, StatutCandidature
from apps.applications.services import soumettre_candidature
from apps.assistant.openai_client import anonymiser_pour_openai, appeler_openai_json
from apps.audit.models import ActionAudit, EvenementAudit, ResultatAudit
from apps.internships.models import Convention, Stage
from apps.internships.services import accepter_candidature, approuver_convention, valider_convention
from apps.offers.models import Offre, StatutOffre

User = get_user_model()
API = "/api/v1"


def _secret() -> str:
    return f"PfeRecrut!{secrets.token_urlsafe(12)}"


def _creer_user(*, email: str, role: str, first_name: str = "Amina", last_name: str = "Test"):
    mdp = _secret()
    user = User.objects.create_user(
        username=email,
        email=email,
        first_name=first_name,
        last_name=last_name,
        password=mdp,
        role=role,
        is_active=True,
        email_verifie_le=timezone.now(),
    )
    return user, mdp


def _connecter(email: str, mdp: str) -> Client:
    client = Client()
    rep = client.post(
        f"{API}/auth/login",
        {"email": email, "password": mdp},
        content_type="application/json",
    )
    assert rep.status_code == 200
    return client


def _pdf_cv(texte: str = "Python Django React DevSecOps PostgreSQL") -> SimpleUploadedFile:
    stream = f"BT /F1 12 Tf 50 700 Td ({texte}) Tj ET".encode("latin-1")
    corps = (
        b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n"
        b"2 0 obj\n<< /Length "
        + str(len(stream)).encode("ascii")
        + b" >>\nstream\n"
        + stream
        + b"\nendstream\nendobj\n%%EOF\n"
    )
    return SimpleUploadedFile("cv_test.pdf", corps, content_type="application/pdf")


@pytest.fixture(autouse=True)
def _nettoyer():
    cache.clear()
    mail.outbox.clear()
    yield
    cache.clear()
    mail.outbox.clear()


def _preparer_entreprise_et_offre(suffixe: str = "1"):
    admin, mdp_admin = _creer_user(email=f"admin.{suffixe}@uca.ac.ma", role=Role.ADMINISTRATEUR)
    resp, mdp_resp = _creer_user(
        email=f"rh.{suffixe}@atlas-test.ma",
        role=Role.RESPONSABLE_ENTREPRISE,
        first_name="Youssef",
        last_name="Berrada",
    )
    ent = Entreprise.objects.create(
        responsable=resp,
        nom=f"Atlas Tech {suffixe}",
        secteur="Cybersécurité",
        ville="Marrakech",
        ice="001234567000084",
        validee_le=timezone.now(),
        validee_par=admin,
    )
    offre = Offre.objects.create(
        company=ent,
        title=f"Stage PFE DevSecOps {suffixe}",
        description="Automatisation SAST, DAST, Docker et Django DRF sécurisé.",
        skills="Python, Django, Docker, PostgreSQL, React",
        location="Marrakech",
        start_date=datetime.date(2027, 2, 1),
        application_deadline=datetime.date(2027, 1, 20),
        status=StatutOffre.PUBLIEE,
        published_at=timezone.now(),
    )
    etu, mdp_etu = _creer_user(
        email=f"amina.{suffixe}@uca.ac.ma",
        role=Role.ETUDIANT,
        first_name="Amina",
        last_name="Mansouri",
    )
    return {
        "admin": admin,
        "mdp_admin": mdp_admin,
        "resp": resp,
        "mdp_resp": mdp_resp,
        "ent": ent,
        "offre": offre,
        "etu": etu,
        "mdp_etu": mdp_etu,
    }


# ---------------------------------------------------------------------------
# Profil étudiant enrichi (GET/PATCH /api/v1/student/profile)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_profil_etudiant_enrichi_edition_et_securite():
    ctx = _preparer_entreprise_et_offre("prof")
    cl_etu = _connecter(ctx["etu"].email, ctx["mdp_etu"])
    cl_rh = _connecter(ctx["resp"].email, ctx["mdp_resp"])

    # Anonyme -> 401 ; entreprise -> 403
    assert Client().get(f"{API}/student/profile").status_code == 401
    assert cl_rh.get(f"{API}/student/profile").status_code == 403

    # Lecture initiale vide (complétude 0)
    rep_init = cl_etu.get(f"{API}/student/profile")
    assert rep_init.status_code == 200
    assert rep_init.json()["completude"] == 0

    # URL non HTTPS rejetée (422) et champ forgé rejeté (422)
    rep_bad_url = cl_etu.patch(
        f"{API}/student/profile",
        {"url_portfolio": "javascript:alert(1)"},
        content_type="application/json",
    )
    assert rep_bad_url.status_code == 422

    rep_forged = cl_etu.patch(
        f"{API}/student/profile",
        {"filiere": "IRISI", "role": Role.ADMINISTRATEUR},
        content_type="application/json",
    )
    assert rep_forged.status_code == 422

    # Mise à jour valide -> complétude 100 % et audit
    rep_ok = cl_etu.patch(
        f"{API}/student/profile",
        {
            "filiere": "IRISI 3",
            "niveau": "Bac+5 Cycle Ingénieur",
            "telephone": "+212 6 12 34 56 78",
            "ville": "Marrakech",
            "competences": "Python, Django, Docker, React, OWASP ASVS",
            "bio": "Étudiante passionnée par la sécurité applicative et le DevSecOps.",
            "disponibilite": "Février 2027 (6 mois)",
            "url_portfolio": "https://portfolio.example.com/amina",
        },
        content_type="application/json",
    )
    assert rep_ok.status_code == 200
    corps = rep_ok.json()
    assert corps["completude"] == 100
    assert corps["filiere"] == "IRISI 3"
    assert EvenementAudit.objects.filter(
        action=ActionAudit.MODIFICATION_PROFIL,
        cible_type="profil_etudiant",
        acteur=ctx["etu"],
    ).exists()


# ---------------------------------------------------------------------------
# Pipeline multi-étapes + e-mails automatiques + suivi étudiant + infos candidat
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_pipeline_recrutement_multi_etapes_emails_automatiques_et_suivi():
    ctx = _preparer_entreprise_et_offre("pipe")
    ProfilEtudiant.objects.create(
        utilisateur=ctx["etu"],
        filiere="IRISI 3",
        niveau="Bac+5",
        ville="Marrakech",
        telephone="0612345678",
        competences="Python, Django, Docker",
        bio="Projet PFE sécurité applicative.",
        disponibilite="Février 2027",
    )
    cand = soumettre_candidature(
        etudiant=ctx["etu"],
        offre_id=ctx["offre"].id,
        fichier_cv=_pdf_cv(),
        message_motivation="Très motivée pour rejoindre l'équipe DevSecOps.",
    )

    cl_rh = _connecter(ctx["resp"].email, ctx["mdp_resp"])
    cl_etu = _connecter(ctx["etu"].email, ctx["mdp_etu"])

    # L'entreprise voit toutes les infos candidat + profil + historique initial
    rep_liste = cl_rh.get(f"{API}/company/offers/{ctx['offre'].id}/applications")
    assert rep_liste.status_code == 200
    ligne = rep_liste.json()["results"][0]
    assert ligne["student"]["email"] == ctx["etu"].email
    assert ligne["student_profile"]["filiere"] == "IRISI 3"
    assert ligne["student_profile"]["competences"] == "Python, Django, Docker"
    assert len(ligne["historique_etapes"]) == 1

    # 1. soumise -> preselectionnee + e-mail automatique
    rep_pre = cl_rh.post(
        f"{API}/company/applications/{cand.id}/advance",
        {"target_status": StatutCandidature.PRESELECTIONNEE, "note": "Profil retenu pour suite."},
        content_type="application/json",
    )
    assert rep_pre.status_code == 200
    assert rep_pre.json()["statut"] == StatutCandidature.PRESELECTIONNEE
    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == [ctx["etu"].email]
    assert "présélectionnée" in mail.outbox[0].body.lower()
    assert "Profil retenu pour suite." in mail.outbox[0].body

    # 2. preselectionnee -> entretien + e-mail automatique avec date d'entretien
    rep_ent = cl_rh.post(
        f"{API}/company/applications/{cand.id}/advance",
        {
            "target_status": StatutCandidature.ENTRETIEN,
            "note": "Entretien technique prévu mardi à 14h en visio.",
        },
        content_type="application/json",
    )
    assert rep_ent.status_code == 200
    assert rep_ent.json()["statut"] == StatutCandidature.ENTRETIEN
    assert len(mail.outbox) == 2
    assert "mardi à 14h" in mail.outbox[1].body

    # Retour arrière interdit (409)
    rep_back = cl_rh.post(
        f"{API}/company/applications/{cand.id}/advance",
        {"target_status": StatutCandidature.PRESELECTIONNEE},
        content_type="application/json",
    )
    assert rep_back.status_code == 409

    # 3. entretien -> acceptee + création convention + e-mail automatique
    rep_acc = cl_rh.post(
        f"{API}/company/applications/{cand.id}/accept",
        {"note": "Bienvenue dans l'équipe Atlas Tech !"},
        content_type="application/json",
    )
    assert rep_acc.status_code == 200
    assert rep_acc.json()["statut"] == StatutCandidature.ACCEPTEE
    assert rep_acc.json()["convention_id"] is not None
    assert Convention.objects.filter(candidature=cand).exists()
    assert len(mail.outbox) == 3
    assert "Bienvenue dans l'équipe Atlas Tech !" in mail.outbox[2].body

    # L'étudiant voit l'historique complet et la convention générée
    rep_suivi = cl_etu.get(f"{API}/applications")
    assert rep_suivi.status_code == 200
    suivi = rep_suivi.json()["results"][0]
    assert suivi["statut"] == StatutCandidature.ACCEPTEE
    assert [e["nouveau_statut"] for e in suivi["historique_etapes"]] == [
        "soumise",
        "preselectionnee",
        "entretien",
        "acceptee",
    ]
    assert suivi["convention_statut"] == "generee"

    # État final verrouillé : ni advance ni reject ni accept possible
    assert (
        cl_rh.post(
            f"{API}/company/applications/{cand.id}/reject",
            {},
            content_type="application/json",
        ).status_code
        == 409
    )


@pytest.mark.django_db
def test_pipeline_isolation_bola_et_refus_avec_email():
    ctx1 = _preparer_entreprise_et_offre("iso1")
    ctx2 = _preparer_entreprise_et_offre("iso2")
    cand = soumettre_candidature(
        etudiant=ctx1["etu"],
        offre_id=ctx1["offre"].id,
        fichier_cv=_pdf_cv(),
    )
    cl_rh1 = _connecter(ctx1["resp"].email, ctx1["mdp_resp"])
    cl_rh2 = _connecter(ctx2["resp"].email, ctx2["mdp_resp"])
    cl_etu = _connecter(ctx1["etu"].email, ctx1["mdp_etu"])

    # Entreprise tierce -> 404 (BOLA) ; étudiant -> 403 (BFLA)
    assert (
        cl_rh2.post(
            f"{API}/company/applications/{cand.id}/advance",
            {"target_status": StatutCandidature.PRESELECTIONNEE},
            content_type="application/json",
        ).status_code
        == 404
    )
    assert (
        cl_etu.post(
            f"{API}/company/applications/{cand.id}/advance",
            {"target_status": StatutCandidature.PRESELECTIONNEE},
            content_type="application/json",
        ).status_code
        == 403
    )

    # Refus envoie un e-mail au candidat
    rep_refus = cl_rh1.post(
        f"{API}/company/applications/{cand.id}/reject",
        {"note": "Nous retenons un profil plus avancé sur Kubernetes."},
        content_type="application/json",
    )
    assert rep_refus.status_code == 200
    assert len(mail.outbox) == 1
    assert "Kubernetes" in mail.outbox[0].body


# ---------------------------------------------------------------------------
# Tuteurs entreprise (F25, R4) + conventions entreprise + espace tuteur (F30-F32)
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_tuteurs_entreprise_r4_conventions_et_espace_tuteur():
    ctx1 = _preparer_entreprise_et_offre("tut1")
    ctx2 = _preparer_entreprise_et_offre("tut2")

    cand = soumettre_candidature(
        etudiant=ctx1["etu"],
        offre_id=ctx1["offre"].id,
        fichier_cv=_pdf_cv(),
    )
    _, conv = accepter_candidature(responsable=ctx1["resp"], candidature_id=cand.id)
    cl_rh1 = _connecter(ctx1["resp"].email, ctx1["mdp_resp"])
    cl_rh2 = _connecter(ctx2["resp"].email, ctx2["mdp_resp"])

    # L'entreprise 1 voit sa convention ; l'entreprise 2 ne la voit pas
    assert cl_rh1.get(f"{API}/company/conventions").json()["count"] == 1
    assert cl_rh2.get(f"{API}/company/conventions").json()["count"] == 0

    approuver_convention(responsable=ctx1["resp"], convention_id=conv.id)
    _, stage = valider_convention(administrateur=ctx1["admin"], convention_id=conv.id)

    # Création d'un tuteur dans l'entreprise 1 et dans l'entreprise 2
    mdp_tut1 = _secret()
    rep_t1 = cl_rh1.post(
        f"{API}/company/tutors",
        {
            "email": "tuteur1@atlas-test.ma",
            "first_name": "Mehdi",
            "last_name": "Tazi",
            "poste": "Lead DevSecOps",
            "password": mdp_tut1,
        },
        content_type="application/json",
    )
    assert rep_t1.status_code == 201
    tut1_id = rep_t1.json()["id"]

    rep_t2 = cl_rh2.post(
        f"{API}/company/tutors",
        {
            "email": "tuteur2@autre-test.ma",
            "first_name": "Samir",
            "last_name": "Autre",
            "password": _secret(),
        },
        content_type="application/json",
    )
    assert rep_t2.status_code == 201
    tut2_id = rep_t2.json()["id"]

    # R4 : impossible d'affecter le tuteur d'une autre entreprise (422)
    rep_cross = cl_rh1.post(
        f"{API}/company/stages/{stage.id}/assign-tutor",
        {"tuteur_id": tut2_id},
        content_type="application/json",
    )
    assert rep_cross.status_code == 422
    assert rep_cross.json()["code"] == "INVALID_TUTOR_TARGET"

    # Affectation légitime
    rep_ok = cl_rh1.post(
        f"{API}/company/stages/{stage.id}/assign-tutor",
        {"tuteur_id": tut1_id},
        content_type="application/json",
    )
    assert rep_ok.status_code == 200
    assert Stage.objects.get(pk=stage.id).tuteur_entreprise_id == tut1_id

    # Le tuteur accède à son stage dans /tutor/stages et /tutor/stages/{id}/evaluation
    cl_tut = _connecter("tuteur1@atlas-test.ma", mdp_tut1)
    assert cl_tut.get(f"{API}/tutor/me").status_code == 200
    assert cl_tut.get(f"{API}/tutor/stages").json()["count"] == 1
    assert cl_tut.get(f"{API}/tutor/stages/{stage.id}/reports").status_code == 200
    assert cl_tut.get(f"{API}/tutor/stages/{stage.id}/evaluation").status_code == 200


# ---------------------------------------------------------------------------
# IA OpenAI : anonymisation PII, anti-SSRF, score candidat F22 et suggestions
# ---------------------------------------------------------------------------


def test_anonymisation_pii_pour_openai():
    brut = (
        "CV de Amina Mansouri (amina.mansouri@uca.ac.ma), Tél : +212 6 12 34 56 78, "
        "CIN: EE123456, Apogée: 20194512, portfolio https://github.com/amina-m. "
        "Compétences : Python, Django, Docker, PostgreSQL."
    )
    anonyme = anonymiser_pour_openai(
        brut,
        identifiants_connus=["Amina", "Mansouri", "amina.mansouri@uca.ac.ma", "+212 6 12 34 56 78"],
    )
    assert "Amina" not in anonyme
    assert "Mansouri" not in anonyme
    assert "amina.mansouri@uca.ac.ma" not in anonyme
    assert "06" not in anonyme and "12 34 56 78" not in anonyme
    assert "EE123456" not in anonyme
    assert "github.com" not in anonyme
    assert "Python" in anonyme and "Django" in anonyme and "Docker" in anonyme


@override_settings(OPENAI_API_KEY="sk-test-factice", OPENAI_BASE_URL="https://evil.example.com")
def test_openai_ssrf_hote_non_autorise_bloque():
    from apps.assistant.exceptions import AssistantIndisponible

    with pytest.raises(AssistantIndisponible):
        appeler_openai_json(prompt_systeme="test", contenu_utilisateur="test")


@pytest.mark.django_db
@override_settings(OPENAI_API_KEY="")
def test_f22_score_openai_fail_closed_si_cle_absente():
    ctx = _preparer_entreprise_et_offre("nokey")
    cand = soumettre_candidature(
        etudiant=ctx["etu"],
        offre_id=ctx["offre"].id,
        fichier_cv=_pdf_cv(),
    )
    cl_rh = _connecter(ctx["resp"].email, ctx["mdp_resp"])
    rep = cl_rh.post(
        f"{API}/company/applications/{cand.id}/ai-score",
        {},
        content_type="application/json",
    )
    assert rep.status_code == 503
    assert rep.json()["code"] == "OPENAI_NOT_CONFIGURED"
    assert Candidature.objects.get(pk=cand.id).score_ia is None


@pytest.mark.django_db
@override_settings(OPENAI_API_KEY="sk-test-factice", OPENAI_MODEL="gpt-4o-mini")
def test_f22_score_openai_anonymise_pii_et_enregistre_score():
    ctx = _preparer_entreprise_et_offre("aiok")
    ProfilEtudiant.objects.create(
        utilisateur=ctx["etu"],
        filiere="IRISI 3",
        niveau="Bac+5",
        telephone="+212 6 99 88 77 66",
        competences="Python, Django, Docker, PostgreSQL",
        bio="Passionnée par la cybersécurité.",
    )
    cand = soumettre_candidature(
        etudiant=ctx["etu"],
        offre_id=ctx["offre"].id,
        fichier_cv=_pdf_cv("Amina Mansouri CIN EE998877 Python Django Docker"),
        message_motivation="Contactez-moi sur amina.aiok@uca.ac.ma",
    )
    cl_rh = _connecter(ctx["resp"].email, ctx["mdp_resp"])
    cl_etu = _connecter(ctx["etu"].email, ctx["mdp_etu"])

    # BFLA : étudiant interdit (403)
    assert (
        cl_etu.post(
            f"{API}/company/applications/{cand.id}/ai-score",
            {},
            content_type="application/json",
        ).status_code
        == 403
    )

    prompts_envoyes: list[str] = []

    def _faux_openai(*, prompt_systeme: str, contenu_utilisateur: str, max_tokens: int = 700):
        prompts_envoyes.append(contenu_utilisateur)
        return (
            json.dumps(
                {
                    "score": 88,
                    "points_forts": ["Solide maîtrise Python/Django", "Expérience Docker"],
                    "competences_manquantes": ["Expérience production Kubernetes"],
                    "justification": "Profil très aligné avec l'offre DevSecOps.",
                }
            ),
            "gpt-4o-mini",
        )

    with patch("apps.assistant.matching.appeler_openai_json", side_effect=_faux_openai):
        rep = cl_rh.post(
            f"{API}/company/applications/{cand.id}/ai-score",
            {},
            content_type="application/json",
        )

    assert rep.status_code == 200
    corps = rep.json()
    assert corps["score"] == 88
    assert corps["indicatif"] is True
    assert corps["modele_version"] == "gpt-4o-mini"
    assert len(prompts_envoyes) == 1
    # Aucune PII transmise à OpenAI
    payload = prompts_envoyes[0]
    assert "Amina" not in payload
    assert "Mansouri" not in payload
    assert "amina.aiok@uca.ac.ma" not in payload
    assert "99 88 77 66" not in payload
    assert "EE998877" not in payload
    assert "Python" in payload and "Docker" in payload

    # Persisté sur la candidature et tracé en audit
    cand.refresh_from_db()
    assert cand.score_ia == 88
    assert EvenementAudit.objects.filter(
        action=ActionAudit.SCORING_IA,
        resultat=ResultatAudit.SUCCES,
        cible_id=str(cand.id),
    ).exists()

    # Sortie hors schéma OpenAI (score > 100) -> fail-closed 503
    with patch(
        "apps.assistant.matching.appeler_openai_json",
        return_value=(json.dumps({"score": 150, "justification": "Invalide"}), "gpt-4o-mini"),
    ):
        rep_bad = cl_rh.post(
            f"{API}/company/applications/{cand.id}/ai-score",
            {},
            content_type="application/json",
        )
    assert rep_bad.status_code == 503

    # Liste de plus de 6 compétences manquantes (ex. offre riche à 8 compétences) ou null
    # -> bornée proprement à 6 éléments sans erreur 503.
    with patch(
        "apps.assistant.matching.appeler_openai_json",
        return_value=(
            json.dumps(
                {
                    "score": 64,
                    "points_forts": None,
                    "competences_manquantes": [
                        "OpenAI API",
                        "RAG",
                        "NLP",
                        "Anonymisation PII",
                        "OWASP LLM",
                        "LangChain",
                        "Évaluation LLM",
                        "Embeddings",
                    ],
                    "justification": "Bases solides en Python, plusieurs briques IA à approfondir.",
                }
            ),
            "gpt-4o-mini",
        ),
    ):
        rep_bornee = cl_rh.post(
            f"{API}/company/applications/{cand.id}/ai-score",
            {},
            content_type="application/json",
        )
    assert rep_bornee.status_code == 200
    corps_borne = rep_bornee.json()
    assert corps_borne["points_forts"] == []
    assert len(corps_borne["competences_manquantes"]) == 6

    # Liste hors type (chaîne au lieu de liste) ou abusive (> 20 éléments) -> fail-closed 503.
    for payload_invalide in (
        {"score": 70, "competences_manquantes": "RAG", "justification": "Invalide"},
        {
            "score": 70,
            "competences_manquantes": [f"item-{i}" for i in range(25)],
            "justification": "Liste abusive",
        },
    ):
        with patch(
            "apps.assistant.matching.appeler_openai_json",
            return_value=(json.dumps(payload_invalide), "gpt-4o-mini"),
        ):
            rep_invalide = cl_rh.post(
                f"{API}/company/applications/{cand.id}/ai-score",
                {},
                content_type="application/json",
            )
        assert rep_invalide.status_code == 503


@pytest.mark.django_db
@override_settings(OPENAI_API_KEY="sk-test-factice", OPENAI_MODEL="gpt-4o-mini")
def test_suggestions_offres_etudiant_openai_et_validation_ids():
    ctx = _preparer_entreprise_et_offre("sugg")
    offre2 = Offre.objects.create(
        company=ctx["ent"],
        title="Stage PFE React & TypeScript",
        description="Développement front-end React 19 accessible et sécurisé.",
        skills="React, TypeScript, CSS, Tests",
        location="Marrakech",
        start_date=datetime.date(2027, 2, 15),
        application_deadline=datetime.date(2027, 1, 25),
        status=StatutOffre.PUBLIEE,
        published_at=timezone.now(),
    )
    cl_etu = _connecter(ctx["etu"].email, ctx["mdp_etu"])
    cl_rh = _connecter(ctx["resp"].email, ctx["mdp_resp"])

    # BFLA : responsable entreprise refusé (403)
    assert (
        cl_rh.post(
            f"{API}/student/offers/recommendations", {}, content_type="application/json"
        ).status_code
        == 403
    )

    # Profil non complété -> 422 PROFILE_INCOMPLETE
    rep_inc = cl_etu.post(
        f"{API}/student/offers/recommendations", {}, content_type="application/json"
    )
    assert rep_inc.status_code == 422
    assert rep_inc.json()["code"] == "PROFILE_INCOMPLETE"

    # Compléter le profil et postuler à offre 1 (ne doit pas être re-suggérée)
    ProfilEtudiant.objects.create(
        utilisateur=ctx["etu"],
        filiere="IRISI 3",
        competences="React, TypeScript, Django",
        bio="Je recherche un stage PFE orienté développement web sécurisé.",
    )
    soumettre_candidature(
        etudiant=ctx["etu"],
        offre_id=ctx["offre"].id,
        fichier_cv=_pdf_cv(),
    )

    # Si OpenAI hallucine un offer_id déjà postulé ou inexistant -> fail-closed 503
    with patch(
        "apps.assistant.matching.appeler_openai_json",
        return_value=(
            json.dumps(
                {
                    "recommandations": [
                        {
                            "offer_id": ctx["offre"].id,
                            "score": 90,
                            "raison": "Déjà postulée",
                            "competences_cles": ["Django"],
                        }
                    ]
                }
            ),
            "gpt-4o-mini",
        ),
    ):
        rep_halluc = cl_etu.post(
            f"{API}/student/offers/recommendations", {}, content_type="application/json"
        )
    assert rep_halluc.status_code == 503

    # Sortie valide pour offre2
    with patch(
        "apps.assistant.matching.appeler_openai_json",
        return_value=(
            json.dumps(
                {
                    "recommandations": [
                        {
                            "offer_id": offre2.id,
                            "score": 92,
                            "raison": "Excellente correspondance React et TypeScript.",
                            "competences_cles": ["React", "TypeScript"],
                        }
                    ]
                }
            ),
            "gpt-4o-mini",
        ),
    ):
        rep_ok = cl_etu.post(
            f"{API}/student/offers/recommendations", {}, content_type="application/json"
        )

    assert rep_ok.status_code == 200
    corps = rep_ok.json()
    assert corps["indicatif"] is True
    assert len(corps["recommandations"]) == 1
    assert corps["recommandations"][0]["offer_id"] == offre2.id
    assert corps["recommandations"][0]["score"] == 92
