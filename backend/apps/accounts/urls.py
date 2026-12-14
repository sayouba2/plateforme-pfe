"""Routes d'authentification du parcours web (contrat ``openapi-etudiant-web.yaml``)."""

from django.urls import path

from . import views

urlpatterns = [
    path("auth/csrf", views.CsrfView.as_view(), name="auth-csrf"),
    path(
        "auth/register/student",
        views.InscriptionEtudiantView.as_view(),
        name="auth-inscription-etudiant",
    ),
    path(
        "auth/register/student/confirm",
        views.ConfirmationEtudiantView.as_view(),
        name="auth-confirmation-etudiant",
    ),
    path("auth/login", views.ConnexionView.as_view(), name="auth-connexion"),
    path("auth/logout", views.DeconnexionView.as_view(), name="auth-deconnexion"),
    path("me", views.MonCompteView.as_view(), name="mon-compte"),
]
