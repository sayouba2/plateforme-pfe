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
