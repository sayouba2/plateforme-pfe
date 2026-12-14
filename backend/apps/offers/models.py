"""Modèle d'offre partagé par le brouillon (#130), la publication (#131) et le catalogue (#132)."""

from django.db import models


class StatutOffre(models.TextChoices):
    BROUILLON = "DRAFT", "Brouillon"
    PUBLIEE = "PUBLISHED", "Publiée"
    FERMEE = "CLOSED", "Fermée"


class Offre(models.Model):
    """Offre de stage. Les noms de champs suivent le contrat d'API (anglais)."""

    company = models.ForeignKey(
        "accounts.Entreprise", on_delete=models.PROTECT, related_name="offres"
    )
    title = models.CharField(max_length=150)
    description = models.TextField(max_length=5000)
    skills = models.TextField(max_length=1000, blank=True, default="")
    location = models.CharField(max_length=150)
    start_date = models.DateField()
    application_deadline = models.DateField()
    # Jamais modifié par un serializer : seules les actions de transition (#131) le changent.
    status = models.CharField(
        max_length=16, choices=StatutOffre.choices, default=StatutOffre.BROUILLON
    )
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(status__in=StatutOffre.values),
                name="offers_offre_statut_valide",
            ),
            models.CheckConstraint(
                condition=models.Q(application_deadline__lte=models.F("start_date")),
                name="offers_offre_limite_avant_debut",
            ),
        ]

    def __str__(self):
        return self.title
