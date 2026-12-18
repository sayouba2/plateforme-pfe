import re

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import FormeJuridique

User = get_user_model()

# Domaine exact du PRD (F01) : les sous-domaines ne sont pas acceptés.
DOMAINE_INSTITUTIONNEL = re.compile(r"^[^@\s]+@uca\.ac\.ma$")
ICE_FORMAT = re.compile(r"^\d{15}$")
IDENTIFIANT_FISCAL_FORMAT = re.compile(r"^\d{7,10}$")
REGISTRE_COMMERCE_FORMAT = re.compile(r"^[A-Za-z0-9À-ÖØ-öø-ÿ \-/.,]{2,64}$")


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


def _valider_texte_sans_controle(valeur: str, *, label: str) -> str:
    """Rejette les caractères de contrôle ASCII dans un champ d'inscription."""
    if any(ord(caractere) < 32 or ord(caractere) == 127 for caractere in valeur):
        raise serializers.ValidationError(f"Caractères de contrôle interdits dans {label}.")
    return valeur.strip()


class InscriptionEntrepriseSerializer(SerializerStrict):
    """Champs minimaux pour l'inscription responsable entreprise (F01, #129, AS-ENT00).

    Tout champ privilégié ou inconnu (``role``, ``is_active``, ``is_staff``,
    ``est_validee``, ``status``, ``company_id``…) est rejeté en 422.
    """

    email = serializers.EmailField(max_length=150)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    password = serializers.CharField(
        max_length=128,
        min_length=12,
        write_only=True,
        trim_whitespace=False,
    )
    company_name = serializers.CharField(min_length=2, max_length=150)
    company_sector = serializers.CharField(
        max_length=150, required=False, allow_blank=True, default=""
    )
    company_city = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )
    company_legal_form = serializers.ChoiceField(choices=FormeJuridique.choices)
    company_ice = serializers.CharField(min_length=15, max_length=15)
    company_if = serializers.CharField(min_length=7, max_length=10)
    company_rc = serializers.CharField(min_length=2, max_length=64)
    company_address = serializers.CharField(min_length=5, max_length=255)

    def validate_email(self, valeur: str) -> str:
        return valeur.strip().lower()

    def validate_first_name(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le prénom")

    def validate_last_name(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le nom")

    def validate_company_name(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le nom de l'entreprise")
        if len(nettoye) < 2:
            raise serializers.ValidationError(
                "Le nom de l'entreprise doit contenir au moins 2 caractères."
            )
        return nettoye

    def validate_company_sector(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le secteur")

    def validate_company_city(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="la ville")

    def validate_company_ice(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="l'ICE")
        if not ICE_FORMAT.fullmatch(nettoye):
            raise serializers.ValidationError("L'ICE doit contenir exactement 15 chiffres.")
        return nettoye

    def validate_company_if(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="l'identifiant fiscal")
        if not IDENTIFIANT_FISCAL_FORMAT.fullmatch(nettoye):
            raise serializers.ValidationError(
                "L'identifiant fiscal (IF / IFU) doit contenir entre 7 et 10 chiffres."
            )
        return nettoye

    def validate_company_rc(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le registre de commerce")
        if not REGISTRE_COMMERCE_FORMAT.fullmatch(nettoye):
            raise serializers.ValidationError(
                "Le registre de commerce (RC / RCE) contient des caractères non autorisés."
            )
        return nettoye

    def validate_company_address(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="l'adresse du siège")
        if len(nettoye) < 5:
            raise serializers.ValidationError(
                "L'adresse du siège doit contenir au moins 5 caractères."
            )
        return nettoye

    def validate(self, attrs):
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
