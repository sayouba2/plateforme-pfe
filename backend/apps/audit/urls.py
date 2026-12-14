from django.urls import path

from . import views

urlpatterns = [
    path("admin/audit-logs", views.JournalAuditListView.as_view(), name="admin-audit-logs"),
    path(
        "admin/audit-logs/<int:pk>",
        views.JournalAuditDetailView.as_view(),
        name="admin-audit-log-detail",
    ),
]
