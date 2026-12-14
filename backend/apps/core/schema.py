"""Extensions du schéma OpenAPI pour les classes propres au projet."""

from django.conf import settings
from drf_spectacular.extensions import OpenApiAuthenticationExtension


class SchemaSession(OpenApiAuthenticationExtension):
    """Décrit l'authentification par cookie de session (décision D10)."""

    target_class = "apps.core.authentication.AuthentificationSession"
    name = "sessionCookie"

    def get_security_definition(self, auto_schema):
        return {
            "type": "apiKey",
            "in": "cookie",
            "name": settings.SESSION_COOKIE_NAME,
        }


class SchemaSessionMobile(OpenApiAuthenticationExtension):
    """Décrit le jeton d'accès exclusivement vérifié sur les routes mobiles."""

    target_class = "apps.accounts.mobile.AuthentificationMobile"
    name = "bearerMobile"

    def get_security_definition(self, auto_schema):
        return {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}
