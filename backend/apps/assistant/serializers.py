"""Sérialiseurs stricts pour la gestion documentaire et les questions RAG (F04, F44)."""

from django.conf import settings
from rest_framework import serializers

from apps.accounts.models import Role
from apps.accounts.serializers import SerializerStrict

from .models import DocumentReglementaire, FormatDocumentRag


def _rejeter_caracteres_controle(valeur: str) -> str:
    if any((ord(c) < 32 and c not in ("\n", "\r", "\t")) or ord(c) == 127 for c in valeur):
        raise serializers.ValidationError("Caractères de contrôle interdits.")
    return valeur.strip()


class AjoutDocumentRagSerializer(SerializerStrict):
    """Ingestion JSON d'un document réglementaire par un administrateur (F44, #52, #64)."""

    titre = serializers.CharField(required=True, min_length=3, max_length=200)
    contenu = serializers.CharField(required=True, min_length=10)
    source_format = serializers.ChoiceField(
        choices=FormatDocumentRag.values,
        required=False,
        default=FormatDocumentRag.TEXTE,
    )
    roles_autorises = serializers.ListField(
        child=serializers.ChoiceField(choices=Role.values),
        allow_empty=True,
        required=True,
        max_length=len(Role.values),
    )
    attestation_sans_donnees_personnelles = serializers.BooleanField(required=True)

    def validate_titre(self, valeur: str) -> str:
        propre = _rejeter_caracteres_controle(valeur)
        if len(propre) < 3:
            raise serializers.ValidationError("Le titre doit contenir au moins 3 caractères.")
        return propre

    def validate_attestation_sans_donnees_personnelles(self, valeur: bool) -> bool:
        if valeur is not True:
            raise serializers.ValidationError(
                "Vous devez attester que la source ne contient aucune donnée personnelle."
            )
        return valeur


class ModificationRolesDocumentRagSerializer(SerializerStrict):
    """Restriction ou mise à jour des rôles autorisés d'un document RAG (#52, #64)."""

    roles_autorises = serializers.ListField(
        child=serializers.ChoiceField(choices=Role.values),
        allow_empty=True,
        required=True,
        max_length=len(Role.values),
    )
    confirmation = serializers.BooleanField(required=True)

    def validate_confirmation(self, valeur: bool) -> bool:
        if valeur is not True:
            raise serializers.ValidationError("Une confirmation explicite est obligatoire.")
        return valeur


class RetraitDocumentRagSerializer(SerializerStrict):
    """Confirmation explicite requise pour retirer un document de la base RAG."""

    confirmation = serializers.BooleanField(required=True)

    def validate_confirmation(self, valeur: bool) -> bool:
        if valeur is not True:
            raise serializers.ValidationError("Une confirmation explicite est obligatoire.")
        return valeur


class QuestionAssistantSerializer(SerializerStrict):
    """Question utilisateur bornée ; rejette tout champ forgé (`role`, `roles_autorises`, etc.)."""

    question = serializers.CharField(required=True, min_length=3)

    def validate_question(self, valeur: str) -> str:
        propre = _rejeter_caracteres_controle(valeur)
        max_chars = int(getattr(settings, "RAG_MAX_QUESTION_CHARS", 500))
        if len(propre) < 3:
            raise serializers.ValidationError("La question doit contenir au moins 3 caractères.")
        if len(propre) > max_chars:
            raise serializers.ValidationError(
                f"La question dépasse la longueur maximale autorisée ({max_chars} caractères)."
            )
        return propre


class DocumentReglementaireSerializer(serializers.ModelSerializer):
    """Métadonnées d'un document réglementaire ; jamais le contenu brut complet dans la liste."""

    class Meta:
        model = DocumentReglementaire
        fields = [
            "id",
            "titre",
            "source_format",
            "statut",
            "roles_autorises",
            "version_modele_embedding",
            "taille_octets",
            "nombre_fragments",
            "erreur_ingestion",
            "cree_le",
            "mise_a_jour_le",
            "retire_le",
        ]
        read_only_fields = fields


class SourceCiteSerializer(serializers.Serializer):
    fragment_id = serializers.IntegerField(read_only=True)
    document_id = serializers.IntegerField(read_only=True)
    document_titre = serializers.CharField(read_only=True)
    extrait = serializers.CharField(read_only=True)


class ReponseAssistantSerializer(serializers.Serializer):
    reponse = serializers.CharField(read_only=True)
    sans_source = serializers.BooleanField(read_only=True)
    sources = SourceCiteSerializer(many=True, read_only=True)
    avertissement = serializers.CharField(read_only=True)
    indicatif = serializers.BooleanField(read_only=True)
    modele_version = serializers.CharField(read_only=True)
    prompt_version = serializers.CharField(read_only=True)


class RequeteScoreCandidatSerializer(SerializerStrict):
    """Corps vide obligatoire pour déclencher l'analyse OpenAI (aucun champ forgé)."""


class ResultatScoreCandidatSerializer(serializers.Serializer):
    candidature_id = serializers.IntegerField(read_only=True)
    score = serializers.IntegerField(read_only=True)
    points_forts = serializers.ListField(child=serializers.CharField(), read_only=True)
    competences_manquantes = serializers.ListField(child=serializers.CharField(), read_only=True)
    justification = serializers.CharField(read_only=True)
    modele_version = serializers.CharField(read_only=True)
    prompt_version = serializers.CharField(read_only=True)
    calcule_le = serializers.DateTimeField(read_only=True)
    indicatif = serializers.BooleanField(read_only=True)
    avertissement = serializers.CharField(read_only=True)


class RequeteSuggestionsOffresSerializer(SerializerStrict):
    """Corps vide obligatoire pour générer les suggestions personnalisées OpenAI."""


class SuggestionOffreItemSerializer(serializers.Serializer):
    offer_id = serializers.IntegerField(read_only=True)
    offer_title = serializers.CharField(read_only=True)
    company_name = serializers.CharField(read_only=True)
    location = serializers.CharField(read_only=True)
    start_date = serializers.CharField(read_only=True)
    score = serializers.IntegerField(read_only=True)
    raison = serializers.CharField(read_only=True)
    competences_cles = serializers.ListField(child=serializers.CharField(), read_only=True)


class ResultatSuggestionsOffresSerializer(serializers.Serializer):
    recommandations = SuggestionOffreItemSerializer(many=True, read_only=True)
    modele_version = serializers.CharField(read_only=True)
    prompt_version = serializers.CharField(read_only=True)
    indicatif = serializers.BooleanField(read_only=True)
    avertissement = serializers.CharField(read_only=True)
