"""Exceptions métier et garde-fous de l'assistant réglementaire (F04, F44, AS-ADM10..12)."""

from rest_framework import status
from rest_framework.exceptions import APIException


class DocumentRagInvalide(APIException):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_detail = "Le document réglementaire fourni ne respecte pas la politique d'ingestion."
    default_code = "RAG_DOCUMENT_INVALID"


class DonneesPersonnellesDetectees(APIException):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_detail = (
        "Ingestion refusée : le document semble contenir des données personnelles ou un CV/rapport."
    )
    default_code = "RAG_PII_DETECTED"


class AssistantSature(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = (
        "L'assistant réglementaire est temporairement saturé. Réessayez dans un instant."
    )
    default_code = "ASSISTANT_BUSY"


class AssistantDelaiDepasse(APIException):
    status_code = status.HTTP_504_GATEWAY_TIMEOUT
    default_detail = "Le délai de réponse de l'assistant réglementaire a été dépassé."
    default_code = "ASSISTANT_TIMEOUT"


class AssistantIndisponible(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "L'assistant IA est temporairement indisponible."
    default_code = "ASSISTANT_UNAVAILABLE"


class OpenAiNonConfigure(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = (
        "L'assistant IA OpenAI n'est pas configuré sur cet environnement "
        "(variable serveur OPENAI_API_KEY manquante)."
    )
    default_code = "OPENAI_NOT_CONFIGURED"


class ProfilIncompletPourSuggestions(APIException):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_detail = (
        "Complétez votre profil étudiant (filière ou compétences) avant de demander "
        "des suggestions d'offres personnalisées."
    )
    default_code = "PROFILE_INCOMPLETE"
