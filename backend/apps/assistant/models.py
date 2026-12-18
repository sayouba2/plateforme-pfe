"""Modèles de la base documentaire RAG et du filtrage SQL par rôle (F04, F44, RAG-01, LLM09).

L'autorisation documentaire repose sur une table normalisée ``DroitFragmentRole`` :
- un document sans droits définis n'a aucune ligne dans ``DroitFragmentRole`` → refus par défaut ;
- chaque requête filtre ``FragmentReglementaire`` par ``droits_roles__role=request.user.role``
  et ``document__statut='indexe'`` dans la **même requête SQL**, avant toute évaluation de
  similarité ou génération ;
- le retrait ou la restriction de rôles supprime immédiatement les lignes ``DroitFragmentRole``
  et incrémente la version de cache partagée.
"""

from django.conf import settings
from django.db import models

from apps.accounts.models import Role


class FormatDocumentRag(models.TextChoices):
    TEXTE = "text", "Texte brut (.txt)"
    MARKDOWN = "markdown", "Markdown (.md)"


class StatutDocumentRag(models.TextChoices):
    EN_ATTENTE = "en_attente", "En attente"
    INDEXE = "indexe", "Indexé"
    ECHEC = "echec", "Échec"
    RETIRE = "retire", "Retiré"


class DocumentReglementaire(models.Model):
    """Source réglementaire administrée exclusivement par les administrateurs (F44, #52)."""

    titre = models.CharField(max_length=200)
    source_format = models.CharField(
        max_length=16,
        choices=FormatDocumentRag.choices,
        default=FormatDocumentRag.TEXTE,
    )
    statut = models.CharField(
        max_length=16,
        choices=StatutDocumentRag.choices,
        default=StatutDocumentRag.EN_ATTENTE,
        db_index=True,
    )
    roles_autorises = models.JSONField(default=list)
    version_modele_embedding = models.CharField(max_length=64, default="local-bow-v1")
    empreinte_sha256 = models.CharField(max_length=64)
    taille_octets = models.PositiveIntegerField()
    nombre_fragments = models.PositiveIntegerField(default=0)
    erreur_ingestion = models.CharField(max_length=300, blank=True, default="")
    cree_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="documents_reglementaires",
    )
    cree_le = models.DateTimeField(auto_now_add=True, db_index=True)
    mise_a_jour_le = models.DateTimeField(auto_now=True)
    retire_le = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-cree_le", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(source_format__in=FormatDocumentRag.values),
                name="assistant_document_format_valide",
            ),
            models.CheckConstraint(
                condition=models.Q(statut__in=StatutDocumentRag.values),
                name="assistant_document_statut_valide",
            ),
        ]

    def __str__(self):
        return f"Document RAG #{self.pk} — {self.titre} ({self.statut})"


class FragmentReglementaire(models.Model):
    """Fragment indexé d'un document réglementaire ; jamais exposé directement sans filtre rôle."""

    document = models.ForeignKey(
        DocumentReglementaire,
        on_delete=models.CASCADE,
        related_name="fragments",
    )
    position = models.PositiveIntegerField()
    contenu = models.TextField(max_length=1200)
    vecteur = models.JSONField(default=list)
    est_actif = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["document_id", "position"]
        constraints = [
            models.UniqueConstraint(
                fields=["document", "position"],
                name="assistant_unique_fragment_position",
            ),
        ]

    def __str__(self):
        return f"Fragment #{self.pk} (doc #{self.document_id}, pos {self.position})"


class DroitFragmentRole(models.Model):
    """Association SQL fragment ↔ rôle autorisé pour pré-filtrage déterministe (RAG-01)."""

    fragment = models.ForeignKey(
        FragmentReglementaire,
        on_delete=models.CASCADE,
        related_name="droits_roles",
    )
    role = models.CharField(max_length=32, choices=Role.choices, db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["fragment", "role"],
                name="assistant_unique_droit_fragment_role",
            ),
            models.CheckConstraint(
                condition=models.Q(role__in=Role.values),
                name="assistant_droit_role_valide",
            ),
        ]

    def __str__(self):
        return f"Droit fragment #{self.fragment_id} → {self.role}"
