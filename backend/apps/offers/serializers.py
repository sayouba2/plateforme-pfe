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
    """Représentation en lecture (espace entreprise)."""

    company_id = serializers.IntegerField(read_only=True)
    company_name = serializers.CharField(source="company.nom", read_only=True)
    applications_count = serializers.SerializerMethodField()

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
            "applications_count",
        ]
        read_only_fields = fields

    def get_applications_count(self, obj: Offre) -> int:
        return obj.candidatures.count()


def _valider_texte_recherche(valeur: str) -> str:
    """Rejette les caractères de contrôle dans un paramètre de recherche (AS-OFF-SEARCH)."""
    if any(ord(caractere) < 32 or ord(caractere) == 127 for caractere in valeur):
        raise serializers.ValidationError("Caractères de contrôle interdits dans la recherche.")
    return valeur.strip()


class FiltreCatalogueOffresSerializer(SerializerStrict):
    """Valide strictement les paramètres de ``GET /api/v1/offers`` (#95, #132, #143)."""

    q = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=100,
        trim_whitespace=False,
    )
    location = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=100,
        trim_whitespace=False,
    )
    page = serializers.IntegerField(min_value=1, required=False)
    page_size = serializers.IntegerField(min_value=1, required=False)

    def validate_q(self, valeur: str) -> str:
        return _valider_texte_recherche(valeur)

    def validate_location(self, valeur: str) -> str:
        return _valider_texte_recherche(valeur)


class OffreCatalogueSerializer(serializers.ModelSerializer):
    """Champs publics d'affichage du catalogue uniquement (API3 – BOPLA, #95, #143)."""

    company_name = serializers.CharField(source="company.nom", read_only=True)
    company_sector = serializers.CharField(source="company.secteur", read_only=True)
    company_city = serializers.CharField(source="company.ville", read_only=True)

    class Meta:
        model = Offre
        fields = [
            "id",
            "title",
            "description",
            "skills",
            "location",
            "start_date",
            "application_deadline",
            "published_at",
            "company_name",
            "company_sector",
            "company_city",
        ]
        read_only_fields = fields
