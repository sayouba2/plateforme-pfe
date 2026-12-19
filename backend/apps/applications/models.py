"""Modèle de candidature étudiante avec CV PDF privé (F11, F12, R1, R2, R7)."""

from django.conf import settings
from django.db import models

MAX_TAILLE_CV_OCTETS = 5 * 1024 * 1024


class StatutCandidature(models.TextChoices):
    SOUMISE = "soumise", "Soumise"
    PRESELECTIONNEE = "preselectionnee", "Présélectionnée"
    ENTRETIEN = "entretien", "Entretien planifié"
    ACCEPTEE = "acceptee", "Acceptée"
    REFUSEE = "refusee", "Refusée"
    RETIREE = "retiree", "Retirée"


STATUTS_ACTIFS_CANDIDATURE = (
    StatutCandidature.SOUMISE,
    StatutCandidature.PRESELECTIONNEE,
    StatutCandidature.ENTRETIEN,
)


class Candidature(models.Model):
    """Candidature d'un étudiant sur une offre publiée (une seule par couple étudiant/offre, R1)."""

    etudiant = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="candidatures",
    )
    offre = models.ForeignKey(
        "offers.Offre",
        on_delete=models.PROTECT,
        related_name="candidatures",
    )
    statut = models.CharField(
        max_length=20,
        choices=StatutCandidature.choices,
        default=StatutCandidature.SOUMISE,
        db_index=True,
    )
    message_motivation = models.TextField(blank=True, default="", max_length=2000)
    # Clé opaque régénérée en UUID par le serveur (jamais exposée publiquement, R7).
    cv_stockage_cle = models.CharField(max_length=128)
    cv_nom_original = models.CharField(max_length=150)
    cv_taille = models.PositiveIntegerField()
    cv_sha256 = models.CharField(max_length=64)
    # Score consultatif IA (F22, R6) : validé strictement par schéma, jamais décisionnaire seul.
    score_ia = models.PositiveSmallIntegerField(null=True, blank=True)
    points_forts_ia = models.JSONField(default=list, blank=True)
    lacunes_ia = models.JSONField(default=list, blank=True)
    justification_ia = models.TextField(blank=True, default="", max_length=1000)
    modele_ia_version = models.CharField(max_length=64, blank=True, default="")
    prompt_ia_version = models.CharField(max_length=32, blank=True, default="")
    score_ia_calcule_le = models.DateTimeField(null=True, blank=True)
    soumise_le = models.DateTimeField(auto_now_add=True, db_index=True)
    mise_a_jour_le = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-soumise_le", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["etudiant", "offre"],
                name="applications_unique_etudiant_offre",
            ),
            models.CheckConstraint(
                condition=models.Q(statut__in=StatutCandidature.values),
                name="applications_statut_valide",
            ),
            models.CheckConstraint(
                condition=models.Q(cv_taille__gt=0) & models.Q(cv_taille__lte=MAX_TAILLE_CV_OCTETS),
                name="applications_cv_taille_valide",
            ),
            models.CheckConstraint(
                condition=models.Q(score_ia__isnull=True)
                | (models.Q(score_ia__gte=0) & models.Q(score_ia__lte=100)),
                name="applications_score_ia_bornes",
            ),
        ]

    def __str__(self):
        return f"Candidature #{self.pk} (étudiant {self.etudiant_id} → offre {self.offre_id})"


class HistoriqueCandidature(models.Model):
    """Journal chronologique des étapes de recrutement visibles par le candidat et l'entreprise."""

    candidature = models.ForeignKey(
        Candidature,
        on_delete=models.CASCADE,
        related_name="historique_etapes",
    )
    ancien_statut = models.CharField(max_length=20, blank=True, default="")
    nouveau_statut = models.CharField(max_length=20, choices=StatutCandidature.choices)
    auteur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="transitions_candidatures",
    )
    note = models.CharField(max_length=1000, blank=True, default="")
    cree_le = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["cree_le", "id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(nouveau_statut__in=StatutCandidature.values),
                name="applications_historique_statut_valide",
            ),
        ]

    def __str__(self):
        return f"Historique candidature #{self.candidature_id} → {self.nouveau_statut}"
