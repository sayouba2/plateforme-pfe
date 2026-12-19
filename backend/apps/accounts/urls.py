"""Routes de session web et d’authentification étudiante mobile."""

from django.urls import path

from . import admin_views, mobile, views

urlpatterns = [
    path("auth/csrf", views.CsrfView.as_view(), name="auth-csrf"),
    path(
        "auth/register/student/confirm",
        views.ConfirmationEtudiantView.as_view(),
        name="auth-confirmation-etudiant",
    ),
    path(
        "auth/register/company",
        views.InscriptionEntrepriseView.as_view(),
        name="auth-inscription-entreprise",
    ),
    path(
        "auth/register/company/confirm",
        views.ConfirmationEntrepriseView.as_view(),
        name="auth-confirmation-entreprise",
    ),
    path("auth/login", views.ConnexionView.as_view(), name="auth-connexion"),
    path("auth/logout", views.DeconnexionView.as_view(), name="auth-deconnexion"),
    path(
        "auth/password-reset/request",
        views.DemandeReinitialisationView.as_view(),
        name="auth-password-reset-request",
    ),
    path(
        "auth/password-reset/confirm",
        views.ConfirmationReinitialisationView.as_view(),
        name="auth-password-reset-confirm",
    ),
    path("auth/mfa/status", views.MfaStatutView.as_view(), name="auth-mfa-status"),
    path("auth/mfa/setup", views.MfaSetupView.as_view(), name="auth-mfa-setup"),
    path("auth/mfa/confirm", views.MfaConfirmView.as_view(), name="auth-mfa-confirm"),
    path("auth/mfa/verify", views.MfaVerifyView.as_view(), name="auth-mfa-verify"),
    path("me", views.MonCompteView.as_view(), name="mon-compte"),
    path("me/profile", views.MonProfilView.as_view(), name="mon-profil"),
    path("me/password", views.ChangerMotDePasseView.as_view(), name="mon-mot-de-passe"),
    path("student/me", views.MonCompteEtudiantView.as_view(), name="mon-compte-etudiant"),
    path("student/profile", mobile.MonProfilEtudiantView.as_view(), name="mon-profil-etudiant"),
    path(
        "supervisor/me",
        views.MonCompteEncadrantView.as_view(),
        name="mon-compte-encadrant",
    ),
    path("tutor/me", views.MonCompteTuteurView.as_view(), name="mon-compte-tuteur"),
    path("company/tutors", views.TuteursEntrepriseView.as_view(), name="company-tutors"),
    path(
        "admin/company-accounts/pending",
        admin_views.ComptesEntrepriseEnAttenteView.as_view(),
        name="admin-company-accounts-pending",
    ),
    path(
        "admin/company-accounts/<int:pk>/validate",
        admin_views.ValiderCompteEntrepriseView.as_view(),
        name="admin-company-account-validate",
    ),
    path(
        "admin/users",
        admin_views.ListeUtilisateursAdminView.as_view(),
        name="admin-users-list",
    ),
    path(
        "admin/supervisors",
        admin_views.AdminEncadrantsView.as_view(),
        name="admin-supervisors-list",
    ),
    path(
        "admin/students",
        admin_views.CreerEtudiantAdminView.as_view(),
        name="admin-students-create",
    ),
    path(
        "admin/companies",
        admin_views.CreerEntrepriseAdminView.as_view(),
        name="admin-companies-create",
    ),
    path(
        "admin/users/<int:pk>/deactivate",
        admin_views.DesactiverUtilisateurAdminView.as_view(),
        name="admin-user-deactivate",
    ),
    path(
        "admin/users/<int:pk>/reactivate",
        admin_views.ReactiverUtilisateurAdminView.as_view(),
        name="admin-user-reactivate",
    ),
    path(
        "admin/users/<int:pk>/password-reset",
        admin_views.ReinitialiserMotDePasseAdminView.as_view(),
        name="admin-user-password-reset",
    ),
    path(
        "auth/mobile/register/student",
        mobile.MobileInscriptionEtudiantView.as_view(),
        name="auth-mobile-inscription-etudiant",
    ),
    path("auth/mobile/login", mobile.MobileLoginView.as_view(), name="auth-mobile-login"),
    path("auth/mobile/refresh", mobile.MobileRefreshView.as_view(), name="auth-mobile-refresh"),
    path("auth/mobile/logout", mobile.MobileLogoutView.as_view(), name="auth-mobile-logout"),
    path("auth/mobile/me", mobile.MobileMeView.as_view(), name="auth-mobile-me"),
    path("auth/mobile/profile", mobile.MobileProfilView.as_view(), name="auth-mobile-profile"),
    path(
        "auth/mobile/password",
        mobile.MobileChangerMotDePasseView.as_view(),
        name="auth-mobile-password",
    ),
]
