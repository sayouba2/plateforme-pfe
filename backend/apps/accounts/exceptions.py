"""Exceptions métier des comptes, traduites par ``apps.core.exceptions``."""

from rest_framework import exceptions, status


class IdentifiantsInvalides(exceptions.AuthenticationFailed):
    """Adresse inconnue ou mot de passe erroné : réponse identique (anti-énumération)."""

    default_detail = "Adresse ou mot de passe incorrect."
    default_code = "INVALID_CREDENTIALS"


class CompteInactif(exceptions.PermissionDenied):
    """Mot de passe correct, mais compte en attente de confirmation ou désactivé."""

    default_detail = "Ce compte n'est pas actif."
    default_code = "ACCOUNT_NOT_ACTIVE"


class InscriptionEtudiantMobileRequise(exceptions.PermissionDenied):
    """Le formulaire d'inscription étudiante est réservé à l'application mobile."""

    default_detail = "Inscrivez-vous depuis l'application mobile."
    default_code = "STUDENT_REGISTRATION_MOBILE_ONLY"


class ConfirmationInvalide(exceptions.ValidationError):
    """Lien de confirmation inconnu, expiré, déjà utilisé ou compte désactivé."""

    default_detail = "Ce lien est invalide, expiré ou déjà utilisé."
    default_code = "CONFIRMATION_LINK_INVALID"


class EntrepriseNonEligible(exceptions.APIException):
    """Le compte cible n'est pas un compte responsable entreprise éligible à la validation."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Ce compte n'est pas éligible à la validation administrative d'entreprise."
    default_code = "COMPANY_VALIDATION_NOT_ELIGIBLE"


class EmailNonVerifie(exceptions.APIException):
    """La validation administrative ne remplace pas la vérification préalable de l'e-mail."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "L'adresse e-mail de ce compte doit être confirmée avant validation."
    default_code = "EMAIL_NOT_VERIFIED"


class EntrepriseDejaValidee(exceptions.APIException):
    """Le compte ou l'entreprise a déjà été validé."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Ce compte entreprise est déjà validé."
    default_code = "ALREADY_VALIDATED"


class MfaRequis(exceptions.PermissionDenied):
    """L'accès administrateur exige la validation du second facteur (MFA TOTP)."""

    default_detail = "La validation du second facteur (MFA) est requise pour cette action."
    default_code = "MFA_REQUIRED"


class CodeMfaInvalide(exceptions.ValidationError):
    """Code TOTP ou code de secours invalide, expiré ou déjà utilisé."""

    default_detail = "Code de vérification invalide ou déjà utilisé."
    default_code = "MFA_CODE_INVALID"


class MfaDejaActif(exceptions.APIException):
    """Le second facteur est déjà activé sur ce compte."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "La double authentification est déjà activée sur ce compte."
    default_code = "MFA_ALREADY_ACTIVE"


class MfaNonConfigure(exceptions.APIException):
    """Aucune configuration MFA n'est active ou en cours sur cette session."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "La double authentification n'est pas configurée."
    default_code = "MFA_NOT_CONFIGURED"


class MotDePasseActuelInvalide(exceptions.ValidationError):
    """Le mot de passe actuel saisi lors d'un changement est incorrect."""

    default_detail = "Le mot de passe actuel est incorrect."
    default_code = "INVALID_CURRENT_PASSWORD"


class LienReinitialisationInvalide(exceptions.ValidationError):
    """Lien de réinitialisation de mot de passe inconnu, expiré ou déjà utilisé."""

    default_detail = "Ce lien de réinitialisation est invalide, expiré ou déjà utilisé."
    default_code = "RESET_LINK_INVALID"


class AutoDesactivationInterdite(exceptions.APIException):
    """Un administrateur ne peut pas désactiver son propre compte (F43, AS-ADM09)."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Vous ne pouvez pas désactiver votre propre compte administrateur."
    default_code = "CANNOT_DEACTIVATE_SELF"


class DernierAdministrateurProtege(exceptions.APIException):
    """Impossible de désactiver le dernier administrateur actif (F43, AS-ADM09)."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Impossible de désactiver le dernier administrateur actif de la plateforme."
    default_code = "LAST_ADMIN_PROTECTED"


class CompteTechniqueProtege(exceptions.APIException):
    """Les comptes techniques Django (is_staff/is_superuser) sont hors périmètre métier."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Ce compte technique ne peut pas être modifié depuis l'interface métier."
    default_code = "TECHNICAL_ACCOUNT_PROTECTED"


class CompteDejaInactif(exceptions.APIException):
    """Le compte cible est déjà inactif."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Ce compte est déjà inactif."
    default_code = "ACCOUNT_ALREADY_INACTIVE"


class EmailTuteurDejaUtilise(exceptions.APIException):
    """Un compte existe déjà avec cette adresse e-mail."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Cette adresse e-mail est déjà associée à un compte existant."
    default_code = "TUTOR_EMAIL_ALREADY_USED"


class EmailEncadrantDejaUtilise(exceptions.APIException):
    """Un compte existe déjà avec cette adresse e-mail institutionnelle."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Cette adresse e-mail est déjà associée à un compte existant."
    default_code = "SUPERVISOR_EMAIL_ALREADY_USED"


class EmailCompteDejaUtilise(exceptions.APIException):
    """Un compte existe déjà avec cette adresse e-mail."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Cette adresse e-mail est déjà associée à un compte existant."
    default_code = "ACCOUNT_EMAIL_ALREADY_USED"


class CompteDejaActif(exceptions.APIException):
    """Le compte cible est déjà actif."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Ce compte est déjà actif."
    default_code = "ACCOUNT_ALREADY_ACTIVE"
