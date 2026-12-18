"""Modèles du cycle convention → stage → affectation d'encadrant (F23, F24, F41, F42, R5).

Les invariants critiques sont aussi verrouillés au niveau SQL :
- ``Convention.candidature`` en ``OneToOneField`` : une candidature ne génère jamais deux
  conventions ;
- ``Stage.convention`` en ``OneToOneField`` : une convention validée ne crée jamais deux stages ;
- contraintes ``CheckConstraint`` sur les statuts autorisés ;
- ``HistoriqueAffectation`` conserve la trace de chaque affectation et réaffectation.
"""

from django.conf import settings
from django.db import models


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
