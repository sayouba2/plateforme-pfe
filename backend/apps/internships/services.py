"""Services transactionnels sécurisés des conventions, stages et affectations.

Toute transition critique verrouille la ressource cible sous ``transaction.atomic()`` avec
``select_for_update()`` afin d'empêcher les décisions concurrentes, doublons de convention/stage
ou réaffectations incohérentes (ETAT-01, AS-ADM06, AS-ADM07, R5, R9).
"""

import logging
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.accounts.models import Entreprise, ProfilTuteur, Role
from apps.applications.models import (
    STATUTS_ACTIFS_CANDIDATURE,
    Candidature,
    HistoriqueCandidature,
    StatutCandidature,
)
from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement

from .exceptions import (
    CibleEncadrantInvalide,
    CibleTuteurInvalide,
    DejaEvalue,
    TransitionEtatInvalide,
)
from .models import (
    CommentaireRapport,
    Convention,
    EvaluationStage,
    HistoriqueAffectation,
    RapportStage,
    Stage,
    StatutConvention,
    StatutStage,
    TypeRapport,
)
from .storage import (
    enregistrer_rapport_prive,
    supprimer_rapport_prive,
    valider_pdf_rapport,
)

User = get_user_model()
logger = logging.getLogger("pfe.audit.recruitment")

_TRANSITIONS_AVANCEMENT: dict[str, set[str]] = {
    StatutCandidature.SOUMISE: {
        StatutCandidature.PRESELECTIONNEE,
        StatutCandidature.ENTRETIEN,
    },
    StatutCandidature.PRESELECTIONNEE: {
        StatutCandidature.ENTRETIEN,
    },
}

_LIBELLES_ETAPES_EMAIL: dict[str, tuple[str, str]] = {
    StatutCandidature.PRESELECTIONNEE: (
        "Votre candidature a été présélectionnée",
        "Bonne nouvelle : votre candidature a été présélectionnée par l'entreprise.",
    ),
    StatutCandidature.ENTRETIEN: (
        "Convocation à un entretien de stage",
        "Votre candidature passe à l'étape d'entretien avec l'entreprise.",
    ),
    StatutCandidature.ACCEPTEE: (
        "Félicitations — Votre candidature a été acceptée",
        "Votre candidature a été acceptée et une convention de stage vient d'être générée.",
    ),
    StatutCandidature.REFUSEE: (
        "Mise à jour concernant votre candidature",
        "Votre candidature n'a malheureusement pas été retenue pour cette offre.",
    ),
}


def _envoyer_email_transition_candidature(candidature: Candidature, *, note: str = "") -> None:
    """Envoie un e-mail texte brut au candidat lors d'une avancée ou décision entreprise."""
    destinataire = (candidature.etudiant.email or "").strip()
    if not destinataire:
        return
    sujet_base, intro = _LIBELLES_ETAPES_EMAIL.get(
        candidature.statut,
        (
            "Évolution de votre candidature",
            f"Votre candidature est passée à l'étape : {candidature.get_statut_display()}.",
        ),
    )
    prenom = (candidature.etudiant.first_name or "").strip()
    salutation = f"Bonjour {prenom}," if prenom else "Bonjour,"
    entreprise = candidature.offre.company.nom
    titre_offre = candidature.offre.title
    url_suivi = f"{settings.PUBLIC_WEB_URL}/espace-etudiant/candidatures"
    lignes = [
        salutation,
        "",
        intro,
        "",
        f"Offre : {titre_offre}",
        f"Entreprise : {entreprise}",
        f"Nouvelle étape : {candidature.get_statut_display()}",
    ]
    if note:
        lignes.extend(["", "Message de l'entreprise :", note])
    lignes.extend(
        [
            "",
            f"Consultez le suivi détaillé de votre candidature : {url_suivi}",
            "",
            "— Jôbizz · Gestion des stages et PFE",
        ]
    )
    try:
        send_mail(
            subject=f"[Jôbizz] {sujet_base} — {titre_offre}",
            message="\n".join(lignes),
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[destinataire],
            fail_silently=False,
        )
    except Exception:
        logger.warning(
            "Échec d'envoi de l'e-mail de transition (candidature %s, statut %s).",
            candidature.pk,
            candidature.statut,
        )


def avancer_candidature(
    *,
    responsable,
    candidature_id: int,
    target_status: str,
    note: str = "",
) -> Candidature:
    """Fait avancer une candidature vers une étape de recrutement (présélection, entretien)."""
    with transaction.atomic():
        candidature = (
            Candidature.objects.select_for_update(of=("self",))
            .select_related(
                "offre", "offre__company", "etudiant", "etudiant__profil_etudiant", "convention"
            )
            .filter(
                pk=candidature_id,
                offre__company__responsable=responsable,
                offre__company__validee_le__isnull=False,
            )
            .first()
        )
        if candidature is None:
            raise NotFound

        cibles_autorisees = _TRANSITIONS_AVANCEMENT.get(candidature.statut, set())
        if target_status not in cibles_autorisees:
            raise TransitionEtatInvalide(
                "Cette transition d'étape n'est pas autorisée depuis le statut actuel."
            )

        ancien = candidature.statut
        candidature.statut = target_status
        candidature.save(update_fields=["statut", "mise_a_jour_le"])
        HistoriqueCandidature.objects.create(
            candidature=candidature,
            ancien_statut=ancien,
            nouveau_statut=target_status,
            auteur=responsable,
            note=note,
        )
        enregistrer_evenement(
            action=ActionAudit.DECISION_CANDIDATURE,
            resultat=ResultatAudit.SUCCES,
            acteur=responsable,
            cible_type="candidature",
            cible_id=candidature.pk,
            details={"ancien_statut": ancien, "nouveau_statut": target_status},
        )
    _envoyer_email_transition_candidature(candidature, note=note)
    return candidature


def accepter_candidature(
    *,
    responsable,
    candidature_id: int,
    note: str = "",
) -> tuple[Candidature, Convention]:
    """F23 : accepte une candidature active, génère atomiquement sa convention et notifie."""
    with transaction.atomic():
        candidature = (
            Candidature.objects.select_for_update(of=("self",))
            .select_related(
                "offre", "offre__company", "etudiant", "etudiant__profil_etudiant", "convention"
            )
            .filter(
                pk=candidature_id,
                offre__company__responsable=responsable,
                offre__company__validee_le__isnull=False,
            )
            .first()
        )
        if candidature is None:
            raise NotFound
        if candidature.statut not in STATUTS_ACTIFS_CANDIDATURE:
            raise TransitionEtatInvalide(
                "Seule une candidature en cours de traitement peut être acceptée."
            )

        ancien = candidature.statut
        candidature.statut = StatutCandidature.ACCEPTEE
        candidature.save(update_fields=["statut", "mise_a_jour_le"])

        convention = Convention.objects.create(
            candidature=candidature,
            statut=StatutConvention.GENEREE,
            mission=candidature.offre.description,
            date_debut=candidature.offre.start_date,
        )
        HistoriqueCandidature.objects.create(
            candidature=candidature,
            ancien_statut=ancien,
            nouveau_statut=StatutCandidature.ACCEPTEE,
            auteur=responsable,
            note=note or "Candidature acceptée et convention de stage générée.",
        )
        enregistrer_evenement(
            action=ActionAudit.DECISION_CANDIDATURE,
            resultat=ResultatAudit.SUCCES,
            acteur=responsable,
            cible_type="candidature",
            cible_id=candidature.pk,
            details={
                "ancien_statut": ancien,
                "nouveau_statut": StatutCandidature.ACCEPTEE,
                "convention_id": convention.pk,
            },
        )
    _envoyer_email_transition_candidature(candidature, note=note)
    return candidature, convention


def refuser_candidature(
    *,
    responsable,
    candidature_id: int,
    note: str = "",
) -> Candidature:
    """F23 : refuse une candidature active de son entreprise et envoie un e-mail au candidat."""
    with transaction.atomic():
        candidature = (
            Candidature.objects.select_for_update(of=("self",))
            .select_related(
                "offre", "offre__company", "etudiant", "etudiant__profil_etudiant", "convention"
            )
            .filter(
                pk=candidature_id,
                offre__company__responsable=responsable,
                offre__company__validee_le__isnull=False,
            )
            .first()
        )
        if candidature is None:
            raise NotFound
        if candidature.statut not in STATUTS_ACTIFS_CANDIDATURE:
            raise TransitionEtatInvalide(
                "Seule une candidature en cours de traitement peut être refusée."
            )
        ancien = candidature.statut
        candidature.statut = StatutCandidature.REFUSEE
        candidature.save(update_fields=["statut", "mise_a_jour_le"])
        HistoriqueCandidature.objects.create(
            candidature=candidature,
            ancien_statut=ancien,
            nouveau_statut=StatutCandidature.REFUSEE,
            auteur=responsable,
            note=note,
        )
        enregistrer_evenement(
            action=ActionAudit.DECISION_CANDIDATURE,
            resultat=ResultatAudit.SUCCES,
            acteur=responsable,
            cible_type="candidature",
            cible_id=candidature.pk,
            details={"ancien_statut": ancien, "nouveau_statut": StatutCandidature.REFUSEE},
        )
    _envoyer_email_transition_candidature(candidature, note=note)
    return candidature


def affecter_tuteur_entreprise(*, responsable, stage_id: int, tuteur_id: int) -> Stage:
    """F25 (règle R4) : affecte un tuteur rattaché à la même entreprise à un de ses stages."""
    with transaction.atomic():
        entreprise = Entreprise.objects.filter(
            responsable=responsable, validee_le__isnull=False
        ).first()
        if entreprise is None:
            raise NotFound
        stage = (
            Stage.objects.select_for_update(of=("self",))
            .select_related("etudiant", "entreprise", "offre", "convention", "tuteur_entreprise")
            .filter(pk=stage_id, entreprise=entreprise)
            .first()
        )
        if stage is None:
            raise NotFound

        profil_tuteur = (
            ProfilTuteur.objects.select_related("utilisateur")
            .filter(
                utilisateur_id=tuteur_id,
                entreprise=entreprise,
                utilisateur__is_active=True,
                utilisateur__role=Role.TUTEUR_ENTREPRISE,
            )
            .first()
        )
        if profil_tuteur is None:
            raise CibleTuteurInvalide

        ancien_id = stage.tuteur_entreprise_id
        stage.tuteur_entreprise = profil_tuteur.utilisateur
        stage.save(update_fields=["tuteur_entreprise", "mise_a_jour_le"])
        enregistrer_evenement(
            action=ActionAudit.GESTION_TUTEUR,
            resultat=ResultatAudit.SUCCES,
            acteur=responsable,
            cible_type="stage",
            cible_id=stage.pk,
            details={
                "operation": "affectation",
                "ancien_tuteur_id": ancien_id,
                "nouveau_tuteur_id": profil_tuteur.utilisateur_id,
            },
        )
        return stage


def affecter_tuteur_par_admin(*, administrateur, stage_id: int, tuteur_id: int) -> Stage:
    """R4 + R9 : réaffecte le tuteur entreprise d'un stage uniquement dans la même entreprise."""
    refus = False
    stage_maj = None

    with transaction.atomic():
        stage = (
            Stage.objects.select_for_update(of=("self",))
            .select_related("etudiant", "entreprise", "offre", "convention", "tuteur_entreprise")
            .filter(pk=stage_id)
            .first()
        )
        if stage is None:
            raise NotFound

        profil_tuteur = (
            ProfilTuteur.objects.select_related("utilisateur")
            .filter(
                utilisateur_id=tuteur_id,
                entreprise_id=stage.entreprise_id,
                utilisateur__is_active=True,
                utilisateur__role=Role.TUTEUR_ENTREPRISE,
            )
            .first()
        )
        if profil_tuteur is None:
            refus = True
        else:
            ancien_id = stage.tuteur_entreprise_id
            stage.tuteur_entreprise = profil_tuteur.utilisateur
            stage.save(update_fields=["tuteur_entreprise", "mise_a_jour_le"])
            enregistrer_evenement(
                action=ActionAudit.GESTION_TUTEUR,
                resultat=ResultatAudit.SUCCES,
                acteur=administrateur,
                cible_type="stage",
                cible_id=stage.pk,
                details={
                    "operation": "affectation_admin",
                    "entreprise_id": stage.entreprise_id,
                    "ancien_tuteur_id": ancien_id,
                    "nouveau_tuteur_id": profil_tuteur.utilisateur_id,
                },
            )
            stage_maj = stage

    if refus or stage_maj is None:
        enregistrer_evenement(
            action=ActionAudit.GESTION_TUTEUR,
            resultat=ResultatAudit.REFUS,
            acteur=administrateur,
            cible_type="stage",
            cible_id=stage_id,
            details={
                "operation": "affectation_admin",
                "motif": "tuteur_invalide_ou_autre_entreprise",
                "tuteur_id": tuteur_id,
            },
        )
        raise CibleTuteurInvalide

    return stage_maj


def approuver_convention(*, responsable, convention_id: int) -> Convention:
    """F24 : le responsable entreprise approuve une convention générée (generee → approuvee)."""
    with transaction.atomic():
        convention = (
            Convention.objects.select_for_update(of=("self",))
            .select_related("candidature", "candidature__offre", "candidature__offre__company")
            .filter(
                pk=convention_id,
                candidature__offre__company__responsable=responsable,
                candidature__offre__company__validee_le__isnull=False,
            )
            .first()
        )
        if convention is None:
            raise NotFound
        if convention.statut != StatutConvention.GENEREE:
            raise TransitionEtatInvalide(
                "Seule une convention générée peut être approuvée par l'entreprise."
            )
        convention.statut = StatutConvention.APPROUVEE
        convention.approuvee_le = timezone.now()
        convention.approuvee_par = responsable
        convention.save(
            update_fields=["statut", "approuvee_le", "approuvee_par", "mise_a_jour_le"]
        )
        return convention


def valider_convention(*, administrateur, convention_id: int) -> tuple[Convention, Stage]:
    """F41 (#46, #60) : approuvee → validee et création atomique du stage en cours."""
    refus_details = None
    with transaction.atomic():
        convention = (
            Convention.objects.select_for_update(of=("self",))
            .select_related(
                "candidature",
                "candidature__etudiant",
                "candidature__offre",
                "candidature__offre__company",
            )
            .filter(pk=convention_id)
            .first()
        )
        if convention is None:
            raise NotFound

        if convention.statut != StatutConvention.APPROUVEE:
            refus_details = (
                convention.pk,
                {"decision": "validee", "statut_courant": convention.statut},
            )
        else:
            maintenant = timezone.now()
            convention.statut = StatutConvention.VALIDEE
            convention.decidee_le = maintenant
            convention.decidee_par = administrateur
            convention.motif_rejet = ""
            convention.save(
                update_fields=[
                    "statut",
                    "decidee_le",
                    "decidee_par",
                    "motif_rejet",
                    "mise_a_jour_le",
                ]
            )

            stage = Stage.objects.create(
                convention=convention,
                etudiant=convention.candidature.etudiant,
                entreprise=convention.candidature.offre.company,
                offre=convention.candidature.offre,
                statut=StatutStage.EN_COURS,
                date_debut=convention.date_debut,
            )

            enregistrer_evenement(
                action=ActionAudit.VALIDATION_CONVENTION,
                resultat=ResultatAudit.SUCCES,
                acteur=administrateur,
                cible_type="convention",
                cible_id=convention.pk,
                details={
                    "decision": "validee",
                    "stage_id": stage.pk,
                    "etudiant_id": stage.etudiant_id,
                },
            )
            return convention, stage

    enregistrer_evenement(
        action=ActionAudit.VALIDATION_CONVENTION,
        resultat=ResultatAudit.REFUS,
        acteur=administrateur,
        cible_type="convention",
        cible_id=refus_details[0],
        details=refus_details[1],
    )
    raise TransitionEtatInvalide(
        "Seule une convention approuvée par l'entreprise peut être validée."
    )


def rejeter_convention(*, administrateur, convention_id: int, motif: str = "") -> Convention:
    """F41 (#46, #60) : approuvee → rejetee (aucun stage créé)."""
    refus_details = None
    with transaction.atomic():
        convention = (
            Convention.objects.select_for_update(of=("self",))
            .select_related("candidature", "candidature__etudiant")
            .filter(pk=convention_id)
            .first()
        )
        if convention is None:
            raise NotFound

        if convention.statut != StatutConvention.APPROUVEE:
            refus_details = (
                convention.pk,
                {"decision": "rejetee", "statut_courant": convention.statut},
            )
        else:
            convention.statut = StatutConvention.REJETEE
            convention.decidee_le = timezone.now()
            convention.decidee_par = administrateur
            convention.motif_rejet = motif
            convention.save(
                update_fields=[
                    "statut",
                    "decidee_le",
                    "decidee_par",
                    "motif_rejet",
                    "mise_a_jour_le",
                ]
            )

            enregistrer_evenement(
                action=ActionAudit.VALIDATION_CONVENTION,
                resultat=ResultatAudit.SUCCES,
                acteur=administrateur,
                cible_type="convention",
                cible_id=convention.pk,
                details={
                    "decision": "rejetee",
                    "etudiant_id": convention.candidature.etudiant_id,
                },
            )
            return convention

    enregistrer_evenement(
        action=ActionAudit.VALIDATION_CONVENTION,
        resultat=ResultatAudit.REFUS,
        acteur=administrateur,
        cible_type="convention",
        cible_id=refus_details[0],
        details=refus_details[1],
    )
    raise TransitionEtatInvalide(
        "Seule une convention approuvée par l'entreprise peut être rejetée."
    )


def affecter_encadrant(*, administrateur, stage_id: int, encadrant_id: int) -> Stage:
    """F42 (#47, #61) : affecte ou réaffecte atomiquement un encadrant académique actif."""
    refus_stage_id = None
    with transaction.atomic():
        stage = (
            Stage.objects.select_for_update(of=("self",))
            .select_related("etudiant", "entreprise", "offre", "convention", "encadrant_academique")
            .filter(pk=stage_id)
            .first()
        )
        if stage is None:
            raise NotFound

        encadrant = User.objects.select_for_update().filter(pk=encadrant_id).first()
        if (
            encadrant is None
            or not encadrant.is_active
            or encadrant.role != Role.ENCADRANT_ACADEMIQUE
        ):
            refus_stage_id = stage.pk
        else:
            ancien_id = stage.encadrant_academique_id
            stage.encadrant_academique = encadrant
            stage.save(update_fields=["encadrant_academique", "mise_a_jour_le"])

            HistoriqueAffectation.objects.create(
                stage=stage,
                ancien_encadrant_id=ancien_id,
                nouvel_encadrant=encadrant,
                affecte_par=administrateur,
            )

            enregistrer_evenement(
                action=ActionAudit.AFFECTATION_ENCADRANT,
                resultat=ResultatAudit.SUCCES,
                acteur=administrateur,
                cible_type="stage",
                cible_id=stage.pk,
                details={
                    "ancien_encadrant_id": ancien_id,
                    "nouvel_encadrant_id": encadrant.pk,
                },
            )
            return stage

    enregistrer_evenement(
        action=ActionAudit.AFFECTATION_ENCADRANT,
        resultat=ResultatAudit.REFUS,
        acteur=administrateur,
        cible_type="stage",
        cible_id=refus_stage_id,
        details={"encadrant_cible_id": encadrant_id, "raison": "cible_invalide"},
    )
    raise CibleEncadrantInvalide


def deposer_rapport(
    *,
    etudiant,
    stage_id: int,
    type_rapport: str,
    fichier,
    titre: str = "",
) -> RapportStage:
    """F13 (#98) : dépose un rapport PDF <= 5 Mo ; le rapport final termine le stage (atomique)."""
    contenu, nom_affichage, empreinte = valider_pdf_rapport(fichier)

    cle_stockage: str | None = None
    try:
        with transaction.atomic():
            stage = (
                Stage.objects.select_for_update(of=("self",))
                .filter(pk=stage_id, etudiant=etudiant)
                .first()
            )
            if stage is None:
                raise NotFound
            if stage.statut != StatutStage.EN_COURS:
                raise TransitionEtatInvalide(
                    "Le dépôt de rapport n'est autorisé que lorsque le stage est en cours."
                )

            cle_stockage = enregistrer_rapport_prive(contenu)
            try:
                rapport = RapportStage.objects.create(
                    stage=stage,
                    type_rapport=type_rapport,
                    titre=titre,
                    fichier_stockage_cle=cle_stockage,
                    fichier_nom_original=nom_affichage,
                    fichier_taille=len(contenu),
                    fichier_sha256=empreinte,
                )
            except IntegrityError:
                raise TransitionEtatInvalide("Un rapport final a déjà été déposé.") from None

            if type_rapport == TypeRapport.FINAL:
                stage.statut = StatutStage.TERMINE
                stage.save(update_fields=["statut", "mise_a_jour_le"])

            return rapport
    except Exception:
        if cle_stockage is not None:
            supprimer_rapport_prive(cle_stockage)
        raise


def ajouter_commentaire_rapport(*, auteur, rapport_id: int, contenu: str) -> CommentaireRapport:
    """F31 (#69) : ajoute un commentaire sur un rapport d'un stagiaire affecté (auteur serveur)."""
    qs = RapportStage.objects.select_related("stage")
    if auteur.role == Role.ENCADRANT_ACADEMIQUE:
        rapport = qs.filter(pk=rapport_id, stage__encadrant_academique=auteur).first()
    elif auteur.role == Role.TUTEUR_ENTREPRISE:
        rapport = qs.filter(pk=rapport_id, stage__tuteur_entreprise=auteur).first()
    else:
        rapport = None
    if rapport is None:
        raise NotFound
    return CommentaireRapport.objects.create(
        rapport=rapport,
        auteur=auteur,
        contenu=contenu,
    )


def noter_stage_academique(
    *,
    encadrant,
    stage_id: int,
    note: Decimal,
    appreciation: str = "",
) -> tuple[Stage, EvaluationStage]:
    """F33 (#70, EVAL-01) : note unique sur stage terminé ; passe à évalué si fiche présente."""
    with transaction.atomic():
        stage = (
            Stage.objects.select_for_update(of=("self",))
            .filter(pk=stage_id, encadrant_academique=encadrant)
            .first()
        )
        if stage is None:
            raise NotFound

        evaluation = (
            EvaluationStage.objects.select_for_update(of=("self",))
            .filter(stage=stage)
            .first()
        )
        if evaluation is not None and evaluation.note_academique is not None:
            raise DejaEvalue("La note académique a déjà été enregistrée pour ce stage.")

        if stage.statut != StatutStage.TERMINE:
            raise TransitionEtatInvalide(
                "La notation n'est autorisée que lorsque le stage est au statut terminé."
            )

        maintenant = timezone.now()
        if evaluation is None:
            evaluation = EvaluationStage.objects.create(
                stage=stage,
                note_academique=note,
                appreciation_academique=appreciation,
                notee_par=encadrant,
                notee_le=maintenant,
            )
        else:
            evaluation.note_academique = note
            evaluation.appreciation_academique = appreciation
            evaluation.notee_par = encadrant
            evaluation.notee_le = maintenant
            champs = [
                "note_academique",
                "appreciation_academique",
                "notee_par",
                "notee_le",
            ]
            if evaluation.fiche_remplie_le is not None:
                evaluation.finalisee_le = maintenant
                champs.append("finalisee_le")
                stage.statut = StatutStage.EVALUE
                stage.save(update_fields=["statut", "mise_a_jour_le"])
            evaluation.save(update_fields=champs)

        enregistrer_evenement(
            action=ActionAudit.EVALUATION_STAGE,
            resultat=ResultatAudit.SUCCES,
            acteur=encadrant,
            cible_type="stage",
            cible_id=stage.pk,
            details={"volet": "academique", "finalisee": stage.statut == StatutStage.EVALUE},
        )
        return stage, evaluation


def soumettre_fiche_tuteur(
    *,
    tuteur,
    stage_id: int,
    note: Decimal,
    appreciation: str = "",
) -> tuple[Stage, EvaluationStage]:
    """F32 (EVAL-01) : fiche entreprise unique sur stage terminé ; finalise si note présente."""
    with transaction.atomic():
        stage = (
            Stage.objects.select_for_update(of=("self",))
            .filter(pk=stage_id, tuteur_entreprise=tuteur)
            .first()
        )
        if stage is None:
            raise NotFound

        evaluation = (
            EvaluationStage.objects.select_for_update(of=("self",))
            .filter(stage=stage)
            .first()
        )
        if evaluation is not None and evaluation.fiche_remplie_le is not None:
            raise DejaEvalue("La fiche entreprise a déjà été enregistrée pour ce stage.")

        if stage.statut != StatutStage.TERMINE:
            raise TransitionEtatInvalide(
                "La fiche entreprise n'est autorisée que lorsque le stage est au statut terminé."
            )

        maintenant = timezone.now()
        if evaluation is None:
            evaluation = EvaluationStage.objects.create(
                stage=stage,
                note_entreprise=note,
                appreciation_entreprise=appreciation,
                fiche_remplie_par=tuteur,
                fiche_remplie_le=maintenant,
            )
        else:
            evaluation.note_entreprise = note
            evaluation.appreciation_entreprise = appreciation
            evaluation.fiche_remplie_par = tuteur
            evaluation.fiche_remplie_le = maintenant
            champs = [
                "note_entreprise",
                "appreciation_entreprise",
                "fiche_remplie_par",
                "fiche_remplie_le",
            ]
            if evaluation.notee_le is not None:
                evaluation.finalisee_le = maintenant
                champs.append("finalisee_le")
                stage.statut = StatutStage.EVALUE
                stage.save(update_fields=["statut", "mise_a_jour_le"])
            evaluation.save(update_fields=champs)

        enregistrer_evenement(
            action=ActionAudit.EVALUATION_STAGE,
            resultat=ResultatAudit.SUCCES,
            acteur=tuteur,
            cible_type="stage",
            cible_id=stage.pk,
            details={"volet": "entreprise", "finalisee": stage.statut == StatutStage.EVALUE},
        )
        return stage, evaluation
