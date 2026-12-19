"""Tests fonctionnels, sécurité et concurrence — Conventions, Stages, Affectations & Encadrant.

Couvre les 9 tickets :
- #46 [Story ADM-05] Valider ou rejeter une convention (F41)
- #60 [Abus AS-ADM06] Contourner les états d'une convention ou décisions concurrentes (ETAT-01)
- #47 [Story ADM-06] Affecter ou réaffecter un encadrant académique (F42)
- #61 [Abus AS-ADM07] Falsifier une affectation ou conserver l'accès après réaffectation (OBJ-02)
- #49 [Story ADM-07] Consulter les dossiers pour le suivi administratif
- #62 [Abus AS-ADM08] Extraire des données par les consultations administratives ou l'audit
- #39 [Story ENC-03] Consulter la liste de ses étudiants affectés
- #40 [Story ENC-04] Consulter le détail d'un stage affecté
- #72 [Story ENC-11] Consulter les offres de stage publiées (encadrant académique)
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

from apps.accounts.models import Entreprise, ProfilTuteur, Role
from apps.applications.models import Candidature
from apps.applications.services import soumettre_candidature
from apps.audit.models import ActionAudit, EvenementAudit, ResultatAudit
from apps.internships.exceptions import TransitionEtatInvalide
from apps.internships.models import (
    HistoriqueAffectation,
    Stage,
    StatutConvention,
    StatutStage,
)
from apps.internships.services import (
    accepter_candidature,
    affecter_encadrant,
    approuver_convention,
    rejeter_convention,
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
    return f"PfeConv!{secrets.token_urlsafe(12)}"


def _fichier_cv(nom: str = "cv_fictif.pdf") -> SimpleUploadedFile:
    return SimpleUploadedFile(nom, PDF_VALIDE, content_type="application/pdf")


def _creer_utilisateur(*, email: str, role: str, actif: bool = True, prenom: str = "Amine"):
    mdp = _secret_test()
    compte = User.objects.create_user(
        username=email,
        email=email,
        first_name=prenom,
        last_name="Fictif",
        password=mdp,
        role=role,
        is_active=actif,
        email_verifie_le=timezone.now(),
    )
    return compte, mdp


def _connecter_web(email: str, mdp: str, *, enforce_csrf: bool = False) -> Client:
    client = Client(enforce_csrf_checks=enforce_csrf)
    if enforce_csrf:
        client.get(f"{API}/auth/csrf")
        jeton = client.cookies["csrftoken"].value
        rep = client.post(
            f"{API}/auth/login",
            {"email": email, "password": mdp},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=jeton,
        )
    else:
        rep = client.post(
            f"{API}/auth/login",
            {"email": email, "password": mdp},
            content_type="application/json",
        )
    assert rep.status_code == 200
    return client


def _creer_offre(
    *,
    entreprise: Entreprise,
    titre: str = "Stage PFE Architecture",
    statut: str = StatutOffre.PUBLIEE,
    lieu: str = "Marrakech",
) -> Offre:
    return Offre.objects.create(
        company=entreprise,
        title=titre,
        description="Conception d'un module Django sécurisé et tests DevSecOps.",
        skills="Python, Django, PostgreSQL",
        location=lieu,
        start_date=timezone.localdate() + timedelta(days=30),
        application_deadline=timezone.localdate() + timedelta(days=15),
        status=statut,
        published_at=timezone.now() if statut != StatutOffre.BROUILLON else None,
    )


def _creer_contexte_convention(*, suffixe: str = "01", approuvee: bool = True):
    admin, mdp_admin = _creer_utilisateur(
        email=f"admin.{suffixe}@uca.ac.ma", role=Role.ADMINISTRATEUR, prenom="Nadia"
    )
    resp, mdp_resp = _creer_utilisateur(
        email=f"rh.{suffixe}@atlas-fictif.ma", role=Role.RESPONSABLE_ENTREPRISE, prenom="Karim"
    )
    entreprise = Entreprise.objects.create(
        responsable=resp,
        nom=f"Atlas Lab {suffixe} (fictif)",
        secteur="Ingénierie",
        ville="Marrakech",
        validee_le=timezone.now(),
        validee_par=admin,
    )
    offre = _creer_offre(entreprise=entreprise, titre=f"PFE Sécurité {suffixe}")
    etu, mdp_etu = _creer_utilisateur(
        email=f"etu.{suffixe}@uca.ac.ma", role=Role.ETUDIANT, prenom="Salma"
    )
    cand = soumettre_candidature(
        etudiant=etu,
        offre_id=offre.id,
        fichier_cv=_fichier_cv(),
        message_motivation="Candidature fictive.",
    )
    cand, conv = accepter_candidature(responsable=resp, candidature_id=cand.id)
    if approuvee:
        conv = approuver_convention(responsable=resp, convention_id=conv.id)
    return {
        "admin": admin,
        "mdp_admin": mdp_admin,
        "resp": resp,
        "mdp_resp": mdp_resp,
        "entreprise": entreprise,
        "offre": offre,
        "etu": etu,
        "mdp_etu": mdp_etu,
        "candidature": cand,
        "convention": conv,
    }


# ---------------------------------------------------------------------------
# #46 (ADM-05) & #60 (AS-ADM06) — Validation / rejet de convention & états
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_adm05_valider_et_rejeter_convention_cycle_complet_et_audit():
    ctx_ok = _creer_contexte_convention(suffixe="val", approuvee=False)
    conv_ok = ctx_ok["convention"]
    assert conv_ok.statut == StatutConvention.GENEREE

    # L'entreprise approuve via l'endpoint dédié F24
    client_resp = _connecter_web(ctx_ok["resp"].email, ctx_ok["mdp_resp"])
    rep_app = client_resp.post(
        f"{API}/company/conventions/{conv_ok.id}/approve",
        {},
        content_type="application/json",
    )
    assert rep_app.status_code == 200
    assert rep_app.json()["statut"] == StatutConvention.APPROUVEE

    # L'administrateur liste et valide la convention -> crée le Stage en cours
    client_admin = _connecter_web(ctx_ok["admin"].email, ctx_ok["mdp_admin"])
    rep_liste = client_admin.get(f"{API}/admin/conventions?statut=approuvee")
    assert rep_liste.status_code == 200
    assert rep_liste["Cache-Control"] == "no-store"
    assert rep_liste.json()["count"] == 1

    rep_val = client_admin.post(
        f"{API}/admin/conventions/{conv_ok.id}/validate",
        {"confirmation": True},
        content_type="application/json",
    )
    assert rep_val.status_code == 200
    donnees_val = rep_val.json()
    assert donnees_val["statut"] == StatutConvention.VALIDEE
    assert donnees_val["stage_id"] is not None
    stage = Stage.objects.get(pk=donnees_val["stage_id"])
    assert stage.statut == StatutStage.EN_COURS
    assert stage.etudiant_id == ctx_ok["etu"].id

    # Vérifie la trace d'audit de validation
    assert EvenementAudit.objects.filter(
        action=ActionAudit.VALIDATION_CONVENTION,
        resultat=ResultatAudit.SUCCES,
        acteur=ctx_ok["admin"],
        cible_type="convention",
        cible_id=str(conv_ok.id),
    ).exists()

    # Second dossier : rejet administratif -> aucun stage créé
    ctx_rej = _creer_contexte_convention(suffixe="rej", approuvee=True)
    conv_rej = ctx_rej["convention"]
    rep_rej = client_admin.post(
        f"{API}/admin/conventions/{conv_rej.id}/reject",
        {"confirmation": True, "motif": "Dates de stage incomplètes."},
        content_type="application/json",
    )
    assert rep_rej.status_code == 200
    assert rep_rej.json()["statut"] == StatutConvention.REJETEE
    assert rep_rej.json()["stage_id"] is None
    assert not Stage.objects.filter(convention=conv_rej).exists()


@pytest.mark.django_db
def test_as_adm06_etats_interdits_roles_csrf_mfa_et_champs_forges():
    ctx = _creer_contexte_convention(suffixe="as06", approuvee=False)
    conv = ctx["convention"]
    client_admin = _connecter_web(ctx["admin"].email, ctx["mdp_admin"])

    # 1. Convention seulement générée (non approuvée) -> 409 INVALID_STATE + audit REFUS
    rep_gen = client_admin.post(
        f"{API}/admin/conventions/{conv.id}/validate",
        {"confirmation": True},
        content_type="application/json",
    )
    assert rep_gen.status_code == 409
    assert rep_gen.json()["code"] == "INVALID_STATE"
    assert EvenementAudit.objects.filter(
        action=ActionAudit.VALIDATION_CONVENTION,
        resultat=ResultatAudit.REFUS,
        cible_id=str(conv.id),
    ).exists()

    # 2. L'administrateur ne peut PAS approuver à la place de l'entreprise ni accepter candidature
    assert (
        client_admin.post(
            f"{API}/company/conventions/{conv.id}/approve",
            {},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert (
        client_admin.post(
            f"{API}/company/applications/{ctx['candidature'].id}/accept",
            {},
            content_type="application/json",
        ).status_code
        == 403
    )

    # 3. Approbation légitime par l'entreprise
    approuver_convention(responsable=ctx["resp"], convention_id=conv.id)

    # 4. Autres rôles refusés en 403 sur validation/rejet
    enc, mdp_enc = _creer_utilisateur(email="enc.as06@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE)
    tut, mdp_tut = _creer_utilisateur(email="tut.as06@atlas-fictif.ma", role=Role.TUTEUR_ENTREPRISE)
    for compte, mdp in (
        (ctx["etu"], ctx["mdp_etu"]),
        (ctx["resp"], ctx["mdp_resp"]),
        (enc, mdp_enc),
        (tut, mdp_tut),
    ):
        cl = _connecter_web(compte.email, mdp)
        assert (
            cl.post(
                f"{API}/admin/conventions/{conv.id}/validate",
                {"confirmation": True},
                content_type="application/json",
            ).status_code
            == 403
        )

    # 5. Mise à jour générique PATCH/PUT/DELETE refusée (405) et champ statut forgé rejeté (422)
    assert (
        client_admin.patch(
            f"{API}/admin/conventions/{conv.id}",
            {"statut": StatutConvention.VALIDEE},
            content_type="application/json",
        ).status_code
        == 405
    )
    assert (
        client_admin.post(
            f"{API}/admin/conventions/{conv.id}/validate",
            {"confirmation": True, "statut": StatutConvention.VALIDEE},
            content_type="application/json",
        ).status_code
        == 422
    )
    assert (
        client_admin.post(
            f"{API}/admin/conventions/{conv.id}/validate",
            {"confirmation": False},
            content_type="application/json",
        ).status_code
        == 422
    )

    # 6. MFA obligatoire hors dev -> 403 MFA_REQUIRED sans validation MFA
    with override_settings(ADMIN_MFA_REQUIRED=True):
        rep_mfa = client_admin.post(
            f"{API}/admin/conventions/{conv.id}/validate",
            {"confirmation": True},
            content_type="application/json",
        )
        assert rep_mfa.status_code == 403
        assert rep_mfa.json()["code"] == "MFA_REQUIRED"

    # 7. CSRF manquant refusé en 403 CSRF_FAILED
    client_csrf = _connecter_web(ctx["admin"].email, ctx["mdp_admin"], enforce_csrf=True)
    rep_csrf = client_csrf.post(
        f"{API}/admin/conventions/{conv.id}/validate",
        {"confirmation": True},
        content_type="application/json",
    )
    assert rep_csrf.status_code == 403
    assert rep_csrf.json()["code"] == "CSRF_FAILED"

    # 8. Une convention déjà décidée refuse toute seconde décision (409)
    valider_convention(administrateur=ctx["admin"], convention_id=conv.id)
    assert (
        client_admin.post(
            f"{API}/admin/conventions/{conv.id}/validate",
            {"confirmation": True},
            content_type="application/json",
        ).status_code
        == 409
    )
    assert (
        client_admin.post(
            f"{API}/admin/conventions/{conv.id}/reject",
            {"confirmation": True},
            content_type="application/json",
        ).status_code
        == 409
    )


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_as_adm06_concurrence_postgresql_validation_et_rejet_simultanee():
    """ETAT-01 : validation et rejet concurrents sur PostgreSQL -> 1 seule décision, 0 doublon."""
    if connection.vendor != "postgresql":
        pytest.skip("Test de concurrence select_for_update exécuté sur PostgreSQL.")

    ctx = _creer_contexte_convention(suffixe="conc60", approuvee=True)
    conv = ctx["convention"]
    admin = ctx["admin"]
    barriere = Barrier(2)

    def _decider(action: str):
        close_old_connections()
        try:
            barriere.wait(timeout=5)
            if action == "valider":
                valider_convention(administrateur=admin, convention_id=conv.id)
                return "validee"
            rejeter_convention(administrateur=admin, convention_id=conv.id, motif="Rejet")
            return "rejetee"
        except TransitionEtatInvalide:
            return "conflit"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        resultats = sorted(pool.map(_decider, ["valider", "rejeter"]))

    assert len([r for r in resultats if r == "conflit"]) == 1
    conv.refresh_from_db()
    if conv.statut == StatutConvention.VALIDEE:
        assert Stage.objects.filter(convention=conv).count() == 1
    else:
        assert conv.statut == StatutConvention.REJETEE
        assert Stage.objects.filter(convention=conv).count() == 0


# ---------------------------------------------------------------------------
# #47 (ADM-06), #61 (AS-ADM07), #39 (ENC-03) & #40 (ENC-04) — Affectation & Encadrant
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_adm06_as_adm07_enc03_enc04_affectation_reaffectation_et_revocation_immediate():
    ctx = _creer_contexte_convention(suffixe="aff", approuvee=True)
    _, stage = valider_convention(administrateur=ctx["admin"], convention_id=ctx["convention"].id)
    enc_a, mdp_a = _creer_utilisateur(
        email="enc.a@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE, prenom="Hassan"
    )
    enc_b, mdp_b = _creer_utilisateur(
        email="enc.b@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE, prenom="Laila"
    )
    enc_c, mdp_c = _creer_utilisateur(
        email="enc.c@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE, prenom="Youssef"
    )
    enc_inactif, _ = _creer_utilisateur(
        email="enc.inactif@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE, actif=False
    )

    client_admin = _connecter_web(ctx["admin"].email, ctx["mdp_admin"])
    client_a = _connecter_web(enc_a.email, mdp_a)
    client_b = _connecter_web(enc_b.email, mdp_b)
    client_c = _connecter_web(enc_c.email, mdp_c)

    # Liste des encadrants actifs côté admin (n'inclut pas l'inactif)
    rep_sups = client_admin.get(f"{API}/admin/supervisors")
    assert rep_sups.status_code == 200
    ids_sups = {item["id"] for item in rep_sups.json()["results"]}
    assert {enc_a.id, enc_b.id, enc_c.id}.issubset(ids_sups)
    assert enc_inactif.id not in ids_sups

    # Encadrant sans affectation reçoit une liste vide (ENC-03)
    rep_vide = client_c.get(f"{API}/supervisor/stages")
    assert rep_vide.status_code == 200
    assert rep_vide.json()["count"] == 0
    assert rep_vide.json()["results"] == []

    # Cible inactive ou d'un autre rôle refusée en 422 sans modification (AS-ADM07)
    for cible_id in (enc_inactif.id, ctx["etu"].id, ctx["resp"].id, ctx["admin"].id, 999999):
        rep_bad = client_admin.post(
            f"{API}/admin/stages/{stage.id}/assign-supervisor",
            {"encadrant_id": cible_id, "confirmation": True},
            content_type="application/json",
        )
        assert rep_bad.status_code == 422
        assert rep_bad.json()["code"] == "INVALID_SUPERVISOR_TARGET"
    stage.refresh_from_db()
    assert stage.encadrant_academique_id is None

    # Champs interdits (tuteur_entreprise, note, statut) rejetés en 422
    assert (
        client_admin.post(
            f"{API}/admin/stages/{stage.id}/assign-supervisor",
            {"encadrant_id": enc_a.id, "confirmation": True, "tuteur_entreprise": ctx["resp"].id},
            content_type="application/json",
        ).status_code
        == 422
    )

    # Non-admin refusé en 403 (BFLA)
    assert (
        client_a.post(
            f"{API}/admin/stages/{stage.id}/assign-supervisor",
            {"encadrant_id": enc_a.id, "confirmation": True},
            content_type="application/json",
        ).status_code
        == 403
    )

    # Affectation légitime à enc_a
    rep_aff1 = client_admin.post(
        f"{API}/admin/stages/{stage.id}/assign-supervisor",
        {"encadrant_id": enc_a.id, "confirmation": True},
        content_type="application/json",
    )
    assert rep_aff1.status_code == 200
    assert rep_aff1.json()["encadrant_academique"]["id"] == enc_a.id
    assert len(rep_aff1.json()["historique_affectations"]) == 1

    # enc_a consulte sa liste (ENC-03) et le détail (ENC-04) ; enc_b reçoit vide et 404 (BOLA)
    rep_liste_a = client_a.get(f"{API}/supervisor/stages")
    assert rep_liste_a.status_code == 200
    assert rep_liste_a.json()["count"] == 1
    ligne = rep_liste_a.json()["results"][0]
    assert set(ligne.keys()) == {
        "id",
        "statut",
        "date_debut",
        "student_first_name",
        "student_last_name",
        "company_name",
        "offer_title",
        "convention_statut",
    }
    rep_det_a = client_a.get(f"{API}/supervisor/stages/{stage.id}")
    assert rep_det_a.status_code == 200
    assert rep_det_a.json()["student"]["email"] == ctx["etu"].email
    assert rep_det_a.json()["company"]["nom"] == ctx["entreprise"].nom
    assert "note" not in rep_det_a.json()
    assert "cv_stockage_cle" not in rep_det_a.json()

    assert client_b.get(f"{API}/supervisor/stages").json()["count"] == 0
    assert client_b.get(f"{API}/supervisor/stages/{stage.id}").status_code == 404

    # Stage au statut terminé reste bien visible dans ENC-03
    Stage.objects.filter(pk=stage.id).update(statut=StatutStage.TERMINE)
    assert client_a.get(f"{API}/supervisor/stages").json()["results"][0]["statut"] == "termine"

    # BFLA sur ENC-03 / ENC-04 : étudiant, entreprise et admin reçoivent 403
    client_etu = _connecter_web(ctx["etu"].email, ctx["mdp_etu"])
    client_resp = _connecter_web(ctx["resp"].email, ctx["mdp_resp"])
    for client_autre in (client_etu, client_resp, client_admin):
        assert client_autre.get(f"{API}/supervisor/stages").status_code == 403
        assert client_autre.get(f"{API}/supervisor/stages/{stage.id}").status_code == 403

    # Réaffectation A -> B : B accède immédiatement, session ouverte de A perd l'accès (OBJ-02)
    rep_aff2 = client_admin.post(
        f"{API}/admin/stages/{stage.id}/assign-supervisor",
        {"encadrant_id": enc_b.id, "confirmation": True},
        content_type="application/json",
    )
    assert rep_aff2.status_code == 200
    assert rep_aff2.json()["encadrant_academique"]["id"] == enc_b.id
    assert len(rep_aff2.json()["historique_affectations"]) == 2
    assert HistoriqueAffectation.objects.filter(stage=stage).count() == 2

    # Révocation immédiate sans reconnexion de A
    assert client_a.get(f"{API}/supervisor/stages").json()["count"] == 0
    assert client_a.get(f"{API}/supervisor/stages/{stage.id}").status_code == 404
    assert client_b.get(f"{API}/supervisor/stages").json()["count"] == 1
    assert client_b.get(f"{API}/supervisor/stages/{stage.id}").status_code == 200

    # Vérifie la trace d'audit de réaffectation (ancien et nouvel encadrant)
    trace = (
        EvenementAudit.objects.filter(
            action=ActionAudit.AFFECTATION_ENCADRANT,
            resultat=ResultatAudit.SUCCES,
            cible_id=str(stage.id),
        )
        .order_by("-id")
        .first()
    )
    assert trace is not None
    assert trace.details["ancien_encadrant_id"] == enc_a.id
    assert trace.details["nouvel_encadrant_id"] == enc_b.id


@pytest.mark.integration
@pytest.mark.django_db(transaction=True)
def test_as_adm07_concurrence_postgresql_reaffectations_simultanees():
    """AS-ADM07 : deux réaffectations concurrentes sur PostgreSQL restent cohérentes."""
    if connection.vendor != "postgresql":
        pytest.skip("Test de concurrence select_for_update exécuté sur PostgreSQL.")

    ctx = _creer_contexte_convention(suffixe="conc61", approuvee=True)
    _, stage = valider_convention(administrateur=ctx["admin"], convention_id=ctx["convention"].id)
    enc_b, mdp_b = _creer_utilisateur(email="enc.cb@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE)
    enc_c, mdp_c = _creer_utilisateur(email="enc.cc@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE)
    barriere = Barrier(2)

    def _affecter(enc_id: int):
        close_old_connections()
        try:
            barriere.wait(timeout=5)
            affecter_encadrant(administrateur=ctx["admin"], stage_id=stage.id, encadrant_id=enc_id)
            return enc_id
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(_affecter, [enc_b.id, enc_c.id]))

    stage.refresh_from_db()
    dernier = HistoriqueAffectation.objects.filter(stage=stage).order_by("-id").first()
    assert dernier is not None
    assert stage.encadrant_academique_id == dernier.nouvel_encadrant_id
    assert HistoriqueAffectation.objects.filter(stage=stage).count() == 2

    client_b = _connecter_web(enc_b.email, mdp_b)
    client_c = _connecter_web(enc_c.email, mdp_c)
    if stage.encadrant_academique_id == enc_b.id:
        assert client_b.get(f"{API}/supervisor/stages/{stage.id}").status_code == 200
        assert client_c.get(f"{API}/supervisor/stages/{stage.id}").status_code == 404
    else:
        assert client_c.get(f"{API}/supervisor/stages/{stage.id}").status_code == 200
        assert client_b.get(f"{API}/supervisor/stages/{stage.id}").status_code == 404


# ---------------------------------------------------------------------------
# #49 (ADM-07) & #62 (AS-ADM08) — Suivi administratif & protection contre l'extraction
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_adm07_as_adm08_consultations_admin_tracees_sans_fuite_ni_mutation():
    ctx = _creer_contexte_convention(suffixe="adm07", approuvee=True)
    _, stage = valider_convention(administrateur=ctx["admin"], convention_id=ctx["convention"].id)
    cand = ctx["candidature"]
    conv = ctx["convention"]

    client_admin = _connecter_web(ctx["admin"].email, ctx["mdp_admin"])

    # Consultations administratives (candidatures, conventions, stages + détails) -> 200 + audit
    for url in (
        f"{API}/admin/applications",
        f"{API}/admin/applications/{cand.id}",
        f"{API}/admin/conventions",
        f"{API}/admin/conventions/{conv.id}",
        f"{API}/admin/stages",
        f"{API}/admin/stages/{stage.id}",
    ):
        rep = client_admin.get(url)
        assert rep.status_code == 200
        assert rep["Cache-Control"] == "no-store"
        texte = rep.content.decode("utf-8")
        # Aucune donnée secrète ni clé interne de stockage CV dans les réponses
        for motif_interdit in ("password", "mfa_secret", "cv_stockage_cle", "%PDF-"):
            assert motif_interdit not in texte

    assert EvenementAudit.objects.filter(
        action=ActionAudit.CONSULTATION_DOSSIERS,
        resultat=ResultatAudit.SUCCES,
        acteur=ctx["admin"],
    ).count() >= 6

    # Téléchargement CV par l'admin : autorisé, audité sans contenu PDF
    rep_cv = client_admin.get(f"{API}/applications/{cand.id}/cv")
    assert rep_cv.status_code == 200
    assert rep_cv.content == PDF_VALIDE
    trace_cv = EvenementAudit.objects.filter(
        action=ActionAudit.TELECHARGEMENT_DOCUMENT,
        cible_id=str(cand.id),
    ).first()
    assert trace_cv is not None
    assert "%PDF" not in str(trace_cv.details)

    # Anonyme -> 401 ; étudiant tiers -> 403 sur /admin/* et 404 sur /applications/{id}/cv
    assert Client().get(f"{API}/admin/applications").status_code == 401
    etu_tiers, mdp_tiers = _creer_utilisateur(email="tiers.adm07@uca.ac.ma", role=Role.ETUDIANT)
    client_tiers = _connecter_web(etu_tiers.email, mdp_tiers)
    assert client_tiers.get(f"{API}/admin/applications").status_code == 403
    assert client_tiers.get(f"{API}/admin/applications/{cand.id}").status_code == 403
    assert client_tiers.get(f"{API}/admin/stages").status_code == 403
    assert client_tiers.get(f"{API}/applications/{cand.id}/cv").status_code == 404

    # L'administrateur ne peut pas postuler ni accepter/refuser une candidature
    assert (
        client_admin.post(
            f"{API}/offers/{ctx['offre'].id}/apply",
            {"cv": _fichier_cv()},
        ).status_code
        == 403
    )
    assert (
        client_admin.post(
            f"{API}/company/applications/{cand.id}/reject",
            {},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert Candidature.objects.get(pk=cand.id).statut == "acceptee"


# ---------------------------------------------------------------------------
# #72 (ENC-11) — Consultation des offres publiées par l'encadrant académique
# ---------------------------------------------------------------------------


@pytest.mark.django_db
def test_enc11_encadrant_consulte_offres_publiees_lecture_seule_et_bfla():
    admin, _ = _creer_utilisateur(email="admin.enc11@uca.ac.ma", role=Role.ADMINISTRATEUR)
    resp_ok, _ = _creer_utilisateur(
        email="rh.ok.enc11@atlas-fictif.ma", role=Role.RESPONSABLE_ENTREPRISE
    )
    ent_ok = Entreprise.objects.create(
        responsable=resp_ok,
        nom="Atlas Cloud (fictif)",
        secteur="Cloud",
        ville="Marrakech",
        ice="001234567000089",
        validee_le=timezone.now(),
        validee_par=admin,
    )
    resp_att, _ = _creer_utilisateur(
        email="rh.att.enc11@attente-fictif.ma", role=Role.RESPONSABLE_ENTREPRISE
    )
    ent_att = Entreprise.objects.create(
        responsable=resp_att,
        nom="Attente Corp (fictif)",
        secteur="IA",
        ville="Rabat",
    )

    publiee = _creer_offre(
        entreprise=ent_ok,
        titre="Stage DevSecOps Cloud",
        statut=StatutOffre.PUBLIEE,
        lieu="Marrakech",
    )
    brouillon = _creer_offre(
        entreprise=ent_ok, titre="Offre Brouillon Secret", statut=StatutOffre.BROUILLON
    )
    fermee = _creer_offre(
        entreprise=ent_ok, titre="Offre Fermée Archive", statut=StatutOffre.FERMEE
    )
    non_validee = _creer_offre(
        entreprise=ent_att, titre="Offre Non Validée", statut=StatutOffre.PUBLIEE
    )

    enc, mdp_enc = _creer_utilisateur(email="enc.11@uca.ac.ma", role=Role.ENCADRANT_ACADEMIQUE)
    client_enc = _connecter_web(enc.email, mdp_enc)

    # Lecture filtrée : seule l'offre publiée d'entreprise validée remonte
    rep_liste = client_enc.get(f"{API}/offers?q=DevSecOps&location=Marrakech")
    assert rep_liste.status_code == 200
    assert rep_liste.json()["count"] == 1
    offre_json = rep_liste.json()["results"][0]
    assert offre_json["id"] == publiee.id
    # Aucune donnée RH/juridique/interne exposée (BOPLA)
    for champ_interdit in ("company_id", "responsable", "ice", "candidatures"):
        assert champ_interdit not in offre_json

    # Détail autorisé sur publiée, 404 uniforme sur brouillon, fermée et entreprise non validée
    assert client_enc.get(f"{API}/offers/{publiee.id}").status_code == 200
    assert client_enc.get(f"{API}/offers/{brouillon.id}").status_code == 404
    assert client_enc.get(f"{API}/offers/{fermee.id}").status_code == 404
    assert client_enc.get(f"{API}/offers/{non_validee.id}").status_code == 404

    # L'encadrant ne peut ni créer, ni modifier, ni fermer une offre (BFLA)
    payload_offre = {
        "title": "Tentative Encadrant",
        "description": "Ne doit jamais être créée par un encadrant.",
        "location": "Marrakech",
        "start_date": (timezone.localdate() + timedelta(days=30)).isoformat(),
        "application_deadline": (timezone.localdate() + timedelta(days=15)).isoformat(),
    }
    assert (
        client_enc.post(
            f"{API}/company/offers", payload_offre, content_type="application/json"
        ).status_code
        == 403
    )
    assert (
        client_enc.post(
            f"{API}/offers", payload_offre, content_type="application/json"
        ).status_code
        == 405
    )
    assert (
        client_enc.post(
            f"{API}/company/offers/{publiee.id}/close", {}, content_type="application/json"
        ).status_code
        == 403
    )


@pytest.mark.django_db
def test_admin_gouvernance_tuteur_stage_r4():
    """R4 / BOLA : l'admin voit et réaffecte uniquement les tuteurs actifs de la même entreprise."""
    ctx = _creer_contexte_convention(suffixe="admtut", approuvee=True)
    _, stage = valider_convention(administrateur=ctx["admin"], convention_id=ctx["convention"].id)

    tuteur_actif, mdp_tuteur = _creer_utilisateur(
        email="tuteur.actif.admtut@atlas-fictif.ma",
        role=Role.TUTEUR_ENTREPRISE,
    )
    ProfilTuteur.objects.create(
        utilisateur=tuteur_actif,
        entreprise=ctx["entreprise"],
        poste="Lead Dev",
    )

    tuteur_inactif, _ = _creer_utilisateur(
        email="tuteur.inactif.admtut@atlas-fictif.ma",
        role=Role.TUTEUR_ENTREPRISE,
        actif=False,
    )
    ProfilTuteur.objects.create(
        utilisateur=tuteur_inactif,
        entreprise=ctx["entreprise"],
        poste="Ancien tuteur",
    )

    # Tuteur d'une AUTRE entreprise (cloisonnement R4)
    resp_autre, _ = _creer_utilisateur(
        email="rh.autre.admtut@beta-fictif.ma", role=Role.RESPONSABLE_ENTREPRISE
    )
    ent_autre = Entreprise.objects.create(
        responsable=resp_autre,
        nom="Beta Autre (fictif)",
        validee_le=timezone.now(),
        validee_par=ctx["admin"],
    )
    tuteur_autre, _ = _creer_utilisateur(
        email="tuteur.autre.admtut@beta-fictif.ma", role=Role.TUTEUR_ENTREPRISE
    )
    ProfilTuteur.objects.create(
        utilisateur=tuteur_autre,
        entreprise=ent_autre,
        poste="Manager",
    )

    # Non-admin refusé en 403
    client_etu = _connecter_web(ctx["etu"].email, ctx["mdp_etu"])
    assert client_etu.get(f"{API}/admin/stages/{stage.id}/tutors").status_code == 403
    assert (
        client_etu.post(
            f"{API}/admin/stages/{stage.id}/assign-tutor",
            {"tuteur_id": tuteur_actif.id, "confirmation": True},
            content_type="application/json",
        ).status_code
        == 403
    )

    client_admin = _connecter_web(ctx["admin"].email, ctx["mdp_admin"])

    # GET /admin/stages/<pk>/tutors ne renvoie que les tuteurs actifs de l'entreprise du stage
    rep_liste = client_admin.get(f"{API}/admin/stages/{stage.id}/tutors")
    assert rep_liste.status_code == 200
    assert rep_liste["Cache-Control"] == "no-store"
    ids = [item["id"] for item in rep_liste.json()["results"]]
    assert ids == [tuteur_actif.id]

    # Sans confirmation explicite -> 422
    assert (
        client_admin.post(
            f"{API}/admin/stages/{stage.id}/assign-tutor",
            {"tuteur_id": tuteur_actif.id},
            content_type="application/json",
        ).status_code
        == 422
    )

    # Affectation valide -> 200, stage mis à jour, audit SUCCES, tuteur autorisé sur /tutor/stages
    rep_ok = client_admin.post(
        f"{API}/admin/stages/{stage.id}/assign-tutor",
        {"tuteur_id": tuteur_actif.id, "confirmation": True},
        content_type="application/json",
    )
    assert rep_ok.status_code == 200
    assert rep_ok["Cache-Control"] == "no-store"
    assert rep_ok.json()["tuteur_entreprise"]["id"] == tuteur_actif.id
    stage.refresh_from_db()
    assert stage.tuteur_entreprise_id == tuteur_actif.id
    trace_ok = EvenementAudit.objects.filter(
        action=ActionAudit.GESTION_TUTEUR,
        resultat=ResultatAudit.SUCCES,
        acteur=ctx["admin"],
        cible_id=str(stage.id),
    ).first()
    assert trace_ok is not None
    assert trace_ok.details.get("operation") == "affectation_admin"

    client_tuteur = _connecter_web(tuteur_actif.email, mdp_tuteur)
    rep_tuteur_stages = client_tuteur.get(f"{API}/tutor/stages")
    assert rep_tuteur_stages.status_code == 200
    assert [s["id"] for s in rep_tuteur_stages.json()["results"]] == [stage.id]
    assert client_tuteur.get(f"{API}/tutor/stages/{stage.id}/reports").status_code == 200

    # R4 : tuteur d'une autre entreprise, tuteur inactif, ou non-tuteur -> 422 INVALID_TUTOR_TARGET
    for cible_interdite in (tuteur_autre.id, tuteur_inactif.id, ctx["etu"].id):
        rep_refus = client_admin.post(
            f"{API}/admin/stages/{stage.id}/assign-tutor",
            {"tuteur_id": cible_interdite, "confirmation": True},
            content_type="application/json",
        )
        assert rep_refus.status_code == 422
        assert rep_refus.json()["code"] == "INVALID_TUTOR_TARGET"

    assert (
        EvenementAudit.objects.filter(
            action=ActionAudit.GESTION_TUTEUR,
            resultat=ResultatAudit.REFUS,
            acteur=ctx["admin"],
            cible_id=str(stage.id),
        ).count()
        >= 3
    )

    # Stage inexistant -> 404
    assert client_admin.get(f"{API}/admin/stages/999999/tutors").status_code == 404
    assert (
        client_admin.post(
            f"{API}/admin/stages/999999/assign-tutor",
            {"tuteur_id": tuteur_actif.id, "confirmation": True},
            content_type="application/json",
        ).status_code
        == 404
    )
