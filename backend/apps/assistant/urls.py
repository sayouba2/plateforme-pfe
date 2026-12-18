"""Routes API de l'assistant réglementaire RAG (F04, F44)."""

from django.urls import path

from .views import (
    AdminDocumentRagRetraitView,
    AdminDocumentRagRolesView,
    AdminDocumentsRagView,
    AssistantQueryView,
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
]
