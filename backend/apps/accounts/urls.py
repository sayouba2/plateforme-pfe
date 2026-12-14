"""Routes de session web et d’authentification étudiante mobile."""

from django.urls import path

from . import mobile, views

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
    path("student/me", views.MonCompteEtudiantView.as_view(), name="mon-compte-etudiant"),
    path("auth/mobile/login", mobile.MobileLoginView.as_view(), name="auth-mobile-login"),
    path("auth/mobile/refresh", mobile.MobileRefreshView.as_view(), name="auth-mobile-refresh"),
    path("auth/mobile/logout", mobile.MobileLogoutView.as_view(), name="auth-mobile-logout"),
    path("auth/mobile/me", mobile.MobileMeView.as_view(), name="auth-mobile-me"),
]
