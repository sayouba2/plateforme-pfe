"""Serializers de lecture et de filtrage strict du journal d'audit (F45, AS-ADM13)."""

from rest_framework import serializers

from apps.accounts.serializers import SerializerStrict

from .models import ActionAudit, EvenementAudit, ResultatAudit


class EvenementAuditSerializer(serializers.ModelSerializer):
    """Champs en lecture seule uniquement ; aucun secret ni donnée personnelle superflue."""

    class Meta:
        model = EvenementAudit
        fields = [
            "id",
            "horodate",
            "acteur_id",
            "acteur_role",
            "action",
            "resultat",
            "cible_type",
            "cible_id",
            "details",
        ]
        read_only_fields = fields


class FiltreAuditSerializer(SerializerStrict):
    """Valide strictement les filtres de requête sur ``GET /api/v1/admin/audit-logs``."""

    action = serializers.ChoiceField(choices=ActionAudit.choices, required=False)
    resultat = serializers.ChoiceField(choices=ResultatAudit.choices, required=False)
    acteur_id = serializers.IntegerField(min_value=1, required=False)
    date_debut = serializers.DateTimeField(required=False)
    date_fin = serializers.DateTimeField(required=False)
    page = serializers.IntegerField(min_value=1, required=False)
    page_size = serializers.IntegerField(min_value=1, required=False)

    def validate(self, attrs):
        debut = attrs.get("date_debut")
        fin = attrs.get("date_fin")
        if debut is not None and fin is not None and debut > fin:
            raise serializers.ValidationError(
                {"date_debut": ["La date de début doit précéder ou égaler la date de fin."]}
            )
        return attrs
