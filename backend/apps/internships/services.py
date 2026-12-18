"""Services transactionnels sécurisés des conventions, stages et affectations.

Toute transition critique verrouille la ressource cible sous ``transaction.atomic()`` avec
``select_for_update()`` afin d'empêcher les décisions concurrentes, doublons de convention/stage
ou réaffectations incohérentes (ETAT-01, AS-ADM06, AS-ADM07, R5, R9).
"""

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.accounts.models import Role
from apps.applications.models import Candidature, StatutCandidature
from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement

from .exceptions import CibleEncadrantInvalide, TransitionEtatInvalide
from .models import (
    Convention,
    HistoriqueAffectation,
    Stage,
    StatutConvention,
    StatutStage,
)

User = get_user_model()


def accepter_candidature(*, responsable, candidature_id: int) -> tuple[Candidature, Convention]:
    """F23 : accepte une candidature soumise et génère atomiquement sa convention."""
    with transaction.atomic():
        candidature = (
            Candidature.objects.select_for_update(of=("self",))
            .select_related("offre", "offre__company", "etudiant")
            .filter(
                pk=candidature_id,
                offre__company__responsable=responsable,
                offre__company__validee_le__isnull=False,
            )
            .first()
        )
        if candidature is None:
            raise NotFound
        if candidature.statut != StatutCandidature.SOUMISE:
            raise TransitionEtatInvalide(
                "Seule une candidature au statut soumise peut être acceptée."
            )

        candidature.statut = StatutCandidature.ACCEPTEE
        candidature.save(update_fields=["statut", "mise_a_jour_le"])

        convention = Convention.objects.create(
            candidature=candidature,
            statut=StatutConvention.GENEREE,
            mission=candidature.offre.description,
            date_debut=candidature.offre.start_date,
        )
        return candidature, convention


def refuser_candidature(*, responsable, candidature_id: int) -> Candidature:
    """F23 : refuse une candidature soumise de son entreprise."""
    with transaction.atomic():
        candidature = (
            Candidature.objects.select_for_update(of=("self",))
            .select_related("offre", "offre__company", "etudiant")
            .filter(
                pk=candidature_id,
                offre__company__responsable=responsable,
                offre__company__validee_le__isnull=False,
            )
            .first()
        )
        if candidature is None:
            raise NotFound
        if candidature.statut != StatutCandidature.SOUMISE:
            raise TransitionEtatInvalide(
                "Seule une candidature au statut soumise peut être refusée."
            )
        candidature.statut = StatutCandidature.REFUSEE
        candidature.save(update_fields=["statut", "mise_a_jour_le"])
        return candidature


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
