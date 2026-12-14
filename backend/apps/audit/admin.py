from django.contrib import admin

from .models import EvenementAudit


@admin.register(EvenementAudit)
class EvenementAuditAdmin(admin.ModelAdmin):
    """Interface Django strictement en lecture seule (AS-ADM13)."""

    list_display = (
        "horodate",
        "action",
        "resultat",
        "acteur",
        "acteur_role",
        "cible_type",
        "cible_id",
    )
    list_filter = ("action", "resultat", "acteur_role")
    readonly_fields = (
        "horodate",
        "acteur",
        "acteur_role",
        "action",
        "resultat",
        "cible_type",
        "cible_id",
        "details",
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
