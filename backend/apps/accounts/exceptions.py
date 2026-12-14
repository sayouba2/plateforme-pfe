"""Exceptions métier des comptes, traduites par ``apps.core.exceptions``."""

from rest_framework import exceptions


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
