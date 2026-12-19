"""Format d'erreur commun à l'API et gestion des refus d'authentification.

Le contrat (`docs/conception/openapi-etudiant-web.yaml`) impose ``{"detail", "code"}``
et ``422`` pour une saisie invalide. Les vues métier lèvent des exceptions DRF
habituelles ; ce module les traduit une seule fois pour toutes les routes.
"""

from django.http import JsonResponse
from rest_framework import exceptions, status
from rest_framework.views import exception_handler

# Code stable consommé par les clients. Le texte de ``detail`` peut changer.
_CODES_PERSONNALISES = {
    "INVALID_CREDENTIALS": status.HTTP_401_UNAUTHORIZED,
    "ACCOUNT_NOT_ACTIVE": status.HTTP_403_FORBIDDEN,
    "STUDENT_REGISTRATION_MOBILE_ONLY": status.HTTP_403_FORBIDDEN,
    "CSRF_FAILED": status.HTTP_403_FORBIDDEN,
    "CONFIRMATION_LINK_INVALID": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "COMPANY_VALIDATION_NOT_ELIGIBLE": status.HTTP_409_CONFLICT,
    "EMAIL_NOT_VERIFIED": status.HTTP_409_CONFLICT,
    "ALREADY_VALIDATED": status.HTTP_409_CONFLICT,
    "INVALID_STATE": status.HTTP_409_CONFLICT,
    "MFA_REQUIRED": status.HTTP_403_FORBIDDEN,
    "MFA_CODE_INVALID": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "MFA_ALREADY_ACTIVE": status.HTTP_409_CONFLICT,
    "MFA_NOT_CONFIGURED": status.HTTP_409_CONFLICT,
    "INVALID_CURRENT_PASSWORD": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "RESET_LINK_INVALID": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "CANNOT_DEACTIVATE_SELF": status.HTTP_409_CONFLICT,
    "LAST_ADMIN_PROTECTED": status.HTTP_409_CONFLICT,
    "TECHNICAL_ACCOUNT_PROTECTED": status.HTTP_409_CONFLICT,
    "ACCOUNT_ALREADY_INACTIVE": status.HTTP_409_CONFLICT,
    "APPLICATION_ALREADY_EXISTS": status.HTTP_409_CONFLICT,
    "MAX_ACTIVE_APPLICATIONS": status.HTTP_409_CONFLICT,
    "INVALID_CV_FILE": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "INVALID_REPORT_FILE": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "INVALID_SUPERVISOR_TARGET": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "ALREADY_GRADED": status.HTTP_409_CONFLICT,
    "EVALUATION_NOT_FINALIZED": status.HTTP_409_CONFLICT,
    "RAG_DOCUMENT_INVALID": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "RAG_PII_DETECTED": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "ASSISTANT_BUSY": status.HTTP_503_SERVICE_UNAVAILABLE,
    "ASSISTANT_TIMEOUT": status.HTTP_504_GATEWAY_TIMEOUT,
    "ASSISTANT_UNAVAILABLE": status.HTTP_503_SERVICE_UNAVAILABLE,
    "OPENAI_NOT_CONFIGURED": status.HTTP_503_SERVICE_UNAVAILABLE,
    "PROFILE_INCOMPLETE": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "INVALID_TUTOR_TARGET": status.HTTP_422_UNPROCESSABLE_ENTITY,
    "TUTOR_EMAIL_ALREADY_USED": status.HTTP_409_CONFLICT,
    "SUPERVISOR_EMAIL_ALREADY_USED": status.HTTP_409_CONFLICT,
    "ACCOUNT_EMAIL_ALREADY_USED": status.HTTP_409_CONFLICT,
    "ACCOUNT_ALREADY_ACTIVE": status.HTTP_409_CONFLICT,
}

_CODES_PAR_TYPE = {
    exceptions.ParseError: ("MALFORMED_REQUEST", "Requête illisible."),
    exceptions.UnsupportedMediaType: (
        "UNSUPPORTED_MEDIA_TYPE",
        "Type de contenu non pris en charge.",
    ),
    exceptions.NotAcceptable: ("NOT_ACCEPTABLE", "Format de réponse non pris en charge."),
    exceptions.MethodNotAllowed: ("METHOD_NOT_ALLOWED", "Méthode non autorisée."),
    exceptions.NotFound: ("NOT_FOUND", "Ressource introuvable."),
}


def _aplatir(detail) -> dict | list:
    """Transforme les ``ErrorDetail`` imbriqués en chaînes JSON ordinaires."""
    if isinstance(detail, dict):
        return {str(cle): _aplatir(valeur) for cle, valeur in detail.items()}
    if isinstance(detail, (list, tuple)):
        messages = []
        for element in detail:
            valeur = _aplatir(element)
            if isinstance(valeur, list):
                messages.extend(valeur)
            else:
                messages.append(valeur)
        return messages
    return [str(detail)]


def gestionnaire_exceptions(exc, context):
    reponse = exception_handler(exc, context)
    if reponse is None:
        # Erreur inattendue : Django renvoie une 500 générique, jamais une trace.
        return None

    code_personnalise = getattr(exc, "default_code", None)
    if code_personnalise in _CODES_PERSONNALISES:
        reponse.status_code = _CODES_PERSONNALISES[code_personnalise]
        reponse.data = {"detail": str(exc.detail), "code": code_personnalise}
        if code_personnalise == "INVALID_CREDENTIALS":
            reponse.headers.setdefault("WWW-Authenticate", "Session")
        return reponse

    if isinstance(exc, exceptions.ValidationError):
        reponse.status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
        reponse.data = {
            "detail": "Certains champs sont invalides.",
            "code": "VALIDATION_ERROR",
            "errors": _aplatir(exc.detail),
        }
        return reponse

    if isinstance(exc, (exceptions.NotAuthenticated, exceptions.AuthenticationFailed)):
        reponse.status_code = status.HTTP_401_UNAUTHORIZED
        reponse.data = {"detail": "Authentification requise.", "code": "NOT_AUTHENTICATED"}
        reponse.headers.setdefault("WWW-Authenticate", "Session")
        return reponse

    if isinstance(exc, exceptions.PermissionDenied):
        # Refus de rôle : ne jamais révéler le rôle attendu.
        reponse.status_code = status.HTTP_403_FORBIDDEN
        reponse.data = {"detail": "Action non autorisée.", "code": "ROLE_FORBIDDEN"}
        return reponse

    if isinstance(exc, exceptions.Throttled):
        reponse.status_code = status.HTTP_429_TOO_MANY_REQUESTS
        reponse.data = {"detail": "Trop de requêtes. Réessayez plus tard.", "code": "THROTTLED"}
        return reponse

    for type_exception, (code, detail) in _CODES_PAR_TYPE.items():
        if isinstance(exc, type_exception):
            reponse.status_code = exc.status_code
            reponse.data = {"detail": detail, "code": code}
            return reponse

    return reponse


def csrf_failure(request, reason=""):
    """Réponse JSON lorsque ``CsrfViewMiddleware`` refuse une requête.

    Branchée par ``CSRF_FAILURE_VIEW``. Ne jamais renvoyer ``reason`` au client :
    cela indiquerait comment contourner la vérification.
    """
    return JsonResponse(
        {"detail": "Vérification CSRF échouée.", "code": "CSRF_FAILED"},
        status=status.HTTP_403_FORBIDDEN,
    )
