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
    Vérifie également ``session_epoch`` pour révoquer immédiatement toute session
    antérieure après changement/réinitialisation de mot de passe ou désactivation.
    """

    def authenticate(self, request):
        resultat = super().authenticate(request)
        if resultat is None:
            return None
        utilisateur, auth = resultat
        epoch_session = request.session.get("session_epoch")
        if epoch_session is not None and epoch_session != utilisateur.session_epoch:
            request.session.flush()
            return None
        return (utilisateur, auth)

    def enforce_csrf(self, request):
        try:
            super().enforce_csrf(request)
        except exceptions.PermissionDenied as exc:  # pragma: no cover - chemin nominal
            raise CsrfEchoue from exc
