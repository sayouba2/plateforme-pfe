"""Modèle immuable du journal d'audit des actions sensibles (F45, R9, AS-ADM13).

Les événements sont créés exclusivement par le serveur. Toute modification ou
suppression est bloquée côté modèle/queryset Django **et** par un déclencheur
PostgreSQL (``BEFORE UPDATE OR DELETE``).
"""

from django.conf import settings
from django.db import models


class ActionAudit(models.TextChoices):
    VALIDATION_ENTREPRISE = "validation_entreprise", "Validation d'un compte entreprise"
    CONSULTATION_ENTREPRISES_ATTENTE = (
        "consultation_entreprises_attente",
        "Consultation des entreprises en attente",
    )
    CONSULTATION_JOURNAL_AUDIT = "consultation_journal_audit", "Consultation du journal d'audit"
    AUTH_CONNEXION = "auth_connexion", "Connexion"
    AUTH_ECHEC = "auth_echec", "Échec de connexion"
    AUTH_DECONNEXION = "auth_deconnexion", "Déconnexion"
    MODIFICATION_PROFIL = "modification_profil", "Modification du profil"
    CHANGEMENT_MOT_DE_PASSE = "changement_mot_de_passe", "Changement de mot de passe"
    MFA_ACTIVATION = "mfa_activation", "Activation du second facteur (MFA)"
    MFA_VERIFICATION = "mfa_verification", "Vérification du second facteur (MFA)"
    CONSULTATION_UTILISATEURS = "consultation_utilisateurs", "Consultation des utilisateurs"
    CONSULTATION_DOSSIERS = "consultation_dossiers", "Consultation administrative des dossiers"
    VALIDATION_CONVENTION = "validation_convention", "Décision sur une convention"
    AFFECTATION_ENCADRANT = "affectation_encadrant", "Affectation d'un encadrant"
    DESACTIVATION_COMPTE = "desactivation_compte", "Désactivation d'un compte"
    REINITIALISATION_MOT_DE_PASSE = (
        "reinitialisation_mot_de_passe",
        "Réinitialisation de mot de passe",
    )
    TELECHARGEMENT_DOCUMENT = "telechargement_document", "Téléchargement d'un document"
    EVALUATION_STAGE = "evaluation_stage", "Évaluation d'un stage"
    GESTION_BASE_RAG = "gestion_base_rag", "Gestion de la base documentaire RAG"
    DECISION_CANDIDATURE = "decision_candidature", "Transition d'une candidature"
    SCORING_IA = "scoring_ia", "Analyse IA de compatibilité"
    GESTION_TUTEUR = "gestion_tuteur", "Création ou affectation d'un tuteur"
    CREATION_ENCADRANT = "creation_encadrant", "Création d'un encadrant académique"
    CREATION_ETUDIANT = "creation_etudiant", "Création d'un étudiant par administrateur"
    CREATION_ENTREPRISE = "creation_entreprise", "Création d'une entreprise par administrateur"
    REACTIVATION_COMPTE = "reactivation_compte", "Réactivation d'un compte utilisateur"


class ResultatAudit(models.TextChoices):
    SUCCES = "succes", "Succès"
    REFUS = "refus", "Refus"
    ECHEC = "echec", "Échec"


class EvenementAuditQuerySet(models.QuerySet):
    """Empêche toute modification ou suppression en masse via l'ORM."""

    def update(self, **kwargs):
        raise PermissionError("Les événements d'audit sont immuables.")

    def delete(self):
        raise PermissionError("Les événements d'audit ne peuvent pas être supprimés.")


class EvenementAudit(models.Model):
    """Trace immuable d'une action sensible ou d'une consultation administrative."""

    horodate = models.DateTimeField(auto_now_add=True, db_index=True)
    acteur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="evenements_audit",
    )
    acteur_role = models.CharField(max_length=32, blank=True, default="")
    action = models.CharField(max_length=64, choices=ActionAudit.choices, db_index=True)
    resultat = models.CharField(max_length=16, choices=ResultatAudit.choices, db_index=True)
    cible_type = models.CharField(max_length=64, blank=True, default="", db_index=True)
    cible_id = models.CharField(max_length=64, blank=True, default="")
    details = models.JSONField(default=dict, blank=True)

    objects = EvenementAuditQuerySet.as_manager()

    class Meta:
        ordering = ["-horodate", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(action__in=ActionAudit.values),
                name="audit_evenement_action_valide",
            ),
            models.CheckConstraint(
                condition=models.Q(resultat__in=ResultatAudit.values),
                name="audit_evenement_resultat_valide",
            ),
        ]

    def __str__(self):
        return f"[{self.action}:{self.resultat}] #{self.pk}"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError("Un événement d'audit est immuable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("Un événement d'audit ne peut pas être supprimé.")
