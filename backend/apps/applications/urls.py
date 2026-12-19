"""Routes de candidature étudiante et téléchargement sécurisé des CV (F11, F12)."""

from django.urls import path

from . import views

urlpatterns = [
    path("offers/<int:pk>/apply", views.PostulerOffreView.as_view(), name="offer-apply"),
    path("applications", views.MesCandidaturesView.as_view(), name="applications-list"),
    path(
        "applications/<int:pk>",
        views.DetailCandidatureView.as_view(),
        name="application-detail",
    ),
    path(
        "applications/<int:pk>/withdraw",
        views.RetirerCandidatureView.as_view(),
        name="application-withdraw",
    ),
    path(
        "applications/<int:pk>/cv",
        views.TelechargerCvCandidatureView.as_view(),
        name="application-cv-download",
    ),
]
