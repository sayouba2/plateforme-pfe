"""Modèles du cycle convention → stage → affectation d'encadrant (F23, F24, F41, F42, R5).

Les invariants critiques sont aussi verrouillés au niveau SQL :
- ``Convention.candidature`` en ``OneToOneField`` : une candidature ne génère jamais deux
  conventions ;
- ``Stage.convention`` en ``OneToOneField`` : une convention validée ne crée jamais deux stages ;
- contraintes ``CheckConstraint`` sur les statuts autorisés ;
- ``HistoriqueAffectation`` conserve la trace de chaque affectation et réaffectation.
"""

from decimal import Decimal

from django.conf import settings
from django.db import models

from apps.applications.models import MAX_TAILLE_CV_OCTETS


class StatutConvention(models.TextChoices):
    GENEREE = "generee", "Générée"
    APPROUVEE = "approuvee", "Approuvée par l'entreprise"
    VALIDEE = "validee", "Validée par l'administration"
    REJETEE = "rejetee", "Rejetée par l'administration"


class StatutStage(models.TextChoices):
    EN_COURS = "en_cours", "En cours"
    TERMINE = "termine", "Terminé"
    EVALUE = "evalue", "Évalué"


class Convention(models.Model):
    """Convention de stage générée à l'acceptation d'une candidature (PRD §5, F24, F41)."""

    candidature = models.OneToOneField(
        "applications.Candidature",
        on_delete=models.PROTECT,
        related_name="convention",
    )
    statut = models.CharField(
        max_length=16,
        choices=StatutConvention.choices,
        default=StatutConvention.GENEREE,
        db_index=True,
    )
    mission = models.TextField(blank=True, default="", max_length=5000)
    date_debut = models.DateField()
    approuvee_le = models.DateTimeField(null=True, blank=True)
    approuvee_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="conventions_approuvees",
    )
    decidee_le = models.DateTimeField(null=True, blank=True)
    decidee_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="conventions_decidees",
    )
    motif_rejet = models.CharField(max_length=500, blank=True, default="")
    creee_le = models.DateTimeField(auto_now_add=True, db_index=True)
    mise_a_jour_le = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-creee_le", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(statut__in=StatutConvention.values),
                name="internships_convention_statut_valide",
            ),
        ]

    def __str__(self):
        return f"Convention #{self.pk} ({self.statut})"


class Stage(models.Model):
    """Stage créé atomiquement lors de la validation administrative d'une convention (F41, F42)."""

    convention = models.OneToOneField(
        Convention,
        on_delete=models.PROTECT,
        related_name="stage",
    )
    etudiant = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="stages_etudiant",
    )
    entreprise = models.ForeignKey(
        "accounts.Entreprise",
        on_delete=models.PROTECT,
        related_name="stages",
    )
    offre = models.ForeignKey(
        "offers.Offre",
        on_delete=models.PROTECT,
        related_name="stages",
    )
    encadrant_academique = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="stages_encadres",
        db_index=True,
    )
    tuteur_entreprise = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="stages_tutores",
    )
    statut = models.CharField(
        max_length=16,
        choices=StatutStage.choices,
        default=StatutStage.EN_COURS,
        db_index=True,
    )
    date_debut = models.DateField()
    cree_le = models.DateTimeField(auto_now_add=True, db_index=True)
    mise_a_jour_le = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-cree_le", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(statut__in=StatutStage.values),
                name="internships_stage_statut_valide",
            ),
        ]

    def __str__(self):
        return f"Stage #{self.pk} ({self.statut})"


class HistoriqueAffectation(models.Model):
    """Trace métier de chaque affectation ou réaffectation d'encadrant académique (#47, #61)."""

    stage = models.ForeignKey(
        Stage,
        on_delete=models.PROTECT,
        related_name="historique_affectations",
    )
    ancien_encadrant = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="affectations_retirees",
    )
    nouvel_encadrant = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="affectations_recues",
    )
    affecte_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="affectations_effectuees",
    )
    affecte_le = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-affecte_le", "-id"]

    def __str__(self):
        return f"Affectation stage #{self.stage_id} → encadrant #{self.nouvel_encadrant_id}"


class TypeRapport(models.TextChoices):
    AVANCEMENT = "avancement", "Rapport d'avancement"
    FINAL = "final", "Rapport final"


class RapportStage(models.Model):
    """Rapport d'avancement ou final déposé par l'étudiant en PDF privé <= 5 Mo (F13, R7)."""

    stage = models.ForeignKey(
        Stage,
        on_delete=models.PROTECT,
        related_name="rapports",
    )
    type_rapport = models.CharField(
        max_length=16,
        choices=TypeRapport.choices,
        db_index=True,
    )
    titre = models.CharField(max_length=150, blank=True, default="")
    fichier_stockage_cle = models.CharField(max_length=128)
    fichier_nom_original = models.CharField(max_length=150)
    fichier_taille = models.PositiveIntegerField()
    fichier_sha256 = models.CharField(max_length=64)
    depose_le = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-depose_le", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(type_rapport__in=TypeRapport.values),
                name="internships_rapport_type_valide",
            ),
            models.CheckConstraint(
                condition=models.Q(fichier_taille__gt=0)
                & models.Q(fichier_taille__lte=MAX_TAILLE_CV_OCTETS),
                name="internships_rapport_taille_valide",
            ),
            models.UniqueConstraint(
                fields=["stage"],
                condition=models.Q(type_rapport="final"),
                name="internships_unique_rapport_final_par_stage",
            ),
        ]

    def __str__(self):
        return f"Rapport {self.type_rapport} #{self.pk} (stage #{self.stage_id})"


class CommentaireRapport(models.Model):
    """Commentaire académique ou tuteur rattaché à un rapport (F31, #69)."""

    rapport = models.ForeignKey(
        RapportStage,
        on_delete=models.CASCADE,
        related_name="commentaires",
    )
    auteur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="commentaires_rapports",
    )
    contenu = models.TextField(max_length=2000)
    cree_le = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["cree_le", "id"]

    def __str__(self):
        return f"Commentaire #{self.pk} sur rapport #{self.rapport_id}"


class EvaluationStage(models.Model):
    """Évaluation finale d'un stage : note académique (F33) + fiche entreprise (F32, EVAL-01)."""

    stage = models.OneToOneField(
        Stage,
        on_delete=models.PROTECT,
        related_name="evaluation",
    )
    note_academique = models.DecimalField(
        max_digits=4,
        decimal_places=2,
        null=True,
        blank=True,
    )
    appreciation_academique = models.TextField(blank=True, default="", max_length=2000)
    notee_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="evaluations_academiques",
    )
    notee_le = models.DateTimeField(null=True, blank=True)

    note_entreprise = models.DecimalField(
        max_digits=4,
        decimal_places=2,
        null=True,
        blank=True,
    )
    appreciation_entreprise = models.TextField(blank=True, default="", max_length=2000)
    fiche_remplie_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="evaluations_entreprise",
    )
    fiche_remplie_le = models.DateTimeField(null=True, blank=True)
    finalisee_le = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(note_academique__isnull=True)
                | (
                    models.Q(note_academique__gte=Decimal("0.00"))
                    & models.Q(note_academique__lte=Decimal("20.00"))
                ),
                name="internships_note_academique_bornes",
            ),
            models.CheckConstraint(
                condition=models.Q(note_entreprise__isnull=True)
                | (
                    models.Q(note_entreprise__gte=Decimal("0.00"))
                    & models.Q(note_entreprise__lte=Decimal("20.00"))
                ),
                name="internships_note_entreprise_bornes",
            ),
        ]

    def __str__(self):
        return f"Évaluation stage #{self.stage_id}"
