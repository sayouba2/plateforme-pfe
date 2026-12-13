import re

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

User = get_user_model()

# Domaine exact du PRD (F01) : les sous-domaines ne sont pas acceptés.
DOMAINE_INSTITUTIONNEL = re.compile(r"^[^@\s]+@uca\.ac\.ma$")


class SerializerStrict(serializers.Serializer):
    """Refuse tout champ non déclaré (``additionalProperties: false`` du contrat)."""

    def to_internal_value(self, data):
        if hasattr(data, "keys"):
            inconnus = set(data.keys()) - set(self.fields)
            if inconnus:
                raise serializers.ValidationError(
                    {str(champ): ["Champ non autorisé."] for champ in sorted(inconnus)}
                )
        return super().to_internal_value(data)


class InscriptionEtudiantSerializer(SerializerStrict):
    email = serializers.EmailField(max_length=150)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    password = serializers.CharField(
        max_length=128,
        min_length=12,
        write_only=True,
        trim_whitespace=False,
    )

    def validate_email(self, valeur):
        email = valeur.strip().lower()
        if not DOMAINE_INSTITUTIONNEL.fullmatch(email):
            raise serializers.ValidationError("Utilisez votre adresse institutionnelle.")
        return email

    def validate(self, attrs):
        # Similitude vérifiée contre les informations du futur compte.
        utilisateur = User(
            username=attrs["email"],
            email=attrs["email"],
            first_name=attrs["first_name"],
            last_name=attrs["last_name"],
        )
        try:
            validate_password(attrs["password"], user=utilisateur)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc
        return attrs


class ConfirmationSerializer(SerializerStrict):
    token = serializers.CharField(max_length=512, min_length=1, trim_whitespace=False)


class ConnexionSerializer(SerializerStrict):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(
        max_length=128,
        min_length=1,
        write_only=True,
        trim_whitespace=False,
    )

    def validate_email(self, valeur):
        return valeur.strip().lower()


class MeSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "role"]
        read_only_fields = fields
