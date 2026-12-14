from rest_framework import serializers

from apps.accounts.serializers import SerializerStrict

from .models import Offre


class SaisieOffreSerializer(SerializerStrict):
    """Seuls champs que le client peut écrire ; tout autre champ donne une erreur 422."""

    title = serializers.CharField(min_length=3, max_length=150)
    description = serializers.CharField(min_length=10, max_length=5000)
    skills = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    location = serializers.CharField(min_length=2, max_length=150)
    start_date = serializers.DateField()
    application_deadline = serializers.DateField()

    def validate(self, attrs):
        # En modification partielle, la date absente vient de l'offre enregistrée.
        debut = attrs.get("start_date", getattr(self.instance, "start_date", None))
        limite = attrs.get(
            "application_deadline", getattr(self.instance, "application_deadline", None)
        )
        if debut and limite and limite > debut:
            raise serializers.ValidationError(
                {"application_deadline": ["La date limite doit précéder le début du stage."]}
            )
        return attrs

    def create(self, validated_data):
        # « company » est fourni par la vue ; l'état initial vient du modèle.
        return Offre.objects.create(**validated_data)

    def update(self, instance, validated_data):
        for champ, valeur in validated_data.items():
            setattr(instance, champ, valeur)
        instance.save(update_fields=[*validated_data, "updated_at"])
        return instance


class TransitionOffreSerializer(SerializerStrict):
    """Corps vide obligatoire pour les actions de transition ; rejette tout champ forgé (422)."""


class OffreSerializer(serializers.ModelSerializer):
    """Représentation en lecture."""

    company_id = serializers.IntegerField(read_only=True)
    company_name = serializers.CharField(source="company.nom", read_only=True)

    class Meta:
        model = Offre
        fields = [
            "id",
            "company_id",
            "company_name",
            "title",
            "description",
            "skills",
            "location",
            "start_date",
            "application_deadline",
            "status",
            "published_at",
            "updated_at",
        ]
        read_only_fields = fields
