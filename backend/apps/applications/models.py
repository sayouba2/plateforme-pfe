"""Modèle de candidature étudiante avec CV PDF privé (F11, F12, R1, R2, R7)."""

from django.conf import settings
from django.db import models

MAX_TAILLE_CV_OCTETS = 5 * 1024 * 1024


class StatutCandidature(models.TextChoices):
    SOUMISE = "soumise", "Soumise"
    ACCEPTEE = "acceptee", "Acceptée"
    REFUSEE = "refusee", "Refusée"
    RETIREE = "retiree", "Retirée"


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
        max_length=16,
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
        ]

    def __str__(self):
        return f"Candidature #{self.pk} (étudiant {self.etudiant_id} → offre {self.offre_id})"
