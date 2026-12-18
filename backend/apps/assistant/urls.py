"""Routes API de l'assistant réglementaire RAG (F04, F44)."""

from django.urls import path

from .views import (
    AdminDocumentRagRetraitView,
    AdminDocumentRagRolesView,
    AdminDocumentsRagView,
    AssistantQueryView,
    CalculScoreCandidatOpenAiView,
    SuggestionsOffresEtudiantOpenAiView,
)

urlpatterns = [
    path(
        "admin/assistant/documents",
        AdminDocumentsRagView.as_view(),
        name="admin-assistant-documents",
    ),
    path(
        "admin/assistant/documents/<int:pk>/roles",
        AdminDocumentRagRolesView.as_view(),
        name="admin-assistant-document-roles",
    ),
    path(
        "admin/assistant/documents/<int:pk>/withdraw",
        AdminDocumentRagRetraitView.as_view(),
        name="admin-assistant-document-withdraw",
    ),
    path(
        "assistant/query",
        AssistantQueryView.as_view(),
        name="assistant-query",
    ),
    path(
        "company/applications/<int:pk>/ai-score",
        CalculScoreCandidatOpenAiView.as_view(),
        name="company-application-ai-score",
    ),
    path(
        "student/offers/recommendations",
        SuggestionsOffresEtudiantOpenAiView.as_view(),
        name="student-offer-recommendations",
    ),
]
