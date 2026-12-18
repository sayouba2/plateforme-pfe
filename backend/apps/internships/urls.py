"""Routes conventions, stages, affectations et espace encadrant (/api/v1)."""

from django.urls import path

from .views import (
    AccepterCandidatureEntrepriseView,
    AdminAffecterEncadrantView,
    AdminCandidatureDetailView,
    AdminCandidaturesListeView,
    AdminConventionDetailView,
    AdminConventionsListeView,
    AdminEncadrantsActifsView,
    AdminRejeterConventionView,
    AdminStageDetailView,
    AdminStagesListeView,
    AdminValiderConventionView,
    ApprouverConventionEntrepriseView,
    CandidaturesOffreEntrepriseView,
    EncadrantStageDetailView,
    EncadrantStagesListeView,
    RefuserCandidatureEntrepriseView,
)

urlpatterns = [
    # Entreprise (F21, F23, F24)
    path(
        "company/offers/<int:pk>/applications",
        CandidaturesOffreEntrepriseView.as_view(),
        name="company-offer-applications",
    ),
    path(
        "company/applications/<int:pk>/accept",
        AccepterCandidatureEntrepriseView.as_view(),
        name="company-application-accept",
    ),
    path(
        "company/applications/<int:pk>/reject",
        RefuserCandidatureEntrepriseView.as_view(),
        name="company-application-reject",
    ),
    path(
        "company/conventions/<int:pk>/approve",
        ApprouverConventionEntrepriseView.as_view(),
        name="company-convention-approve",
    ),
    # Administrateur : conventions (F41), affectations (F42) et consultations (ADM-07)
    path(
        "admin/conventions",
        AdminConventionsListeView.as_view(),
        name="admin-conventions-list",
    ),
    path(
        "admin/conventions/<int:pk>",
        AdminConventionDetailView.as_view(),
        name="admin-convention-detail",
    ),
    path(
        "admin/conventions/<int:pk>/validate",
        AdminValiderConventionView.as_view(),
        name="admin-convention-validate",
    ),
    path(
        "admin/conventions/<int:pk>/reject",
        AdminRejeterConventionView.as_view(),
        name="admin-convention-reject",
    ),
    path(
        "admin/applications",
        AdminCandidaturesListeView.as_view(),
        name="admin-applications-list",
    ),
    path(
        "admin/applications/<int:pk>",
        AdminCandidatureDetailView.as_view(),
        name="admin-application-detail",
    ),
    path(
        "admin/stages",
        AdminStagesListeView.as_view(),
        name="admin-stages-list",
    ),
    path(
        "admin/stages/<int:pk>",
        AdminStageDetailView.as_view(),
        name="admin-stage-detail",
    ),
    path(
        "admin/stages/<int:pk>/assign-supervisor",
        AdminAffecterEncadrantView.as_view(),
        name="admin-stage-assign-supervisor",
    ),
    path(
        "admin/supervisors",
        AdminEncadrantsActifsView.as_view(),
        name="admin-supervisors-list",
    ),
    # Encadrant académique (ENC-03 #39, ENC-04 #40)
    path(
        "supervisor/stages",
        EncadrantStagesListeView.as_view(),
        name="supervisor-stages-list",
    ),
    path(
        "supervisor/stages/<int:pk>",
        EncadrantStageDetailView.as_view(),
        name="supervisor-stage-detail",
    ),
]
