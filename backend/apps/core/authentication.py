"""Authentification par session avec un refus CSRF au format de l'API."""

from rest_framework import exceptions
from rest_framework.authentication import SessionAuthentication


class CsrfEchoue(exceptions.PermissionDenied):
    """Le jeton CSRF est absent, invalide ou expiré."""

    default_detail = "Vérification CSRF échouée."
    default_code = "CSRF_FAILED"


class AuthentificationSession(SessionAuthentication):
    """Session Django (cookie ``HttpOnly``) + jeton CSRF obligatoire.

    DRF vérifie le CSRF pour les requêtes authentifiées ; on traduit son refus
    pour que le client reçoive le même ``code`` que sur les routes publiques.
    """

    def enforce_csrf(self, request):
        try:
            super().enforce_csrf(request)
        except exceptions.PermissionDenied as exc:  # pragma: no cover - chemin nominal
            raise CsrfEchoue from exc
