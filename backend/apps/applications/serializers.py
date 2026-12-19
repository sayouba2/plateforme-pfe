"""Sérialiseurs stricts des candidatures (API3 – BOPLA, ETU-04, ETU-05)."""

from rest_framework import serializers

from apps.accounts.serializers import SerializerStrict

from .models import Candidature, HistoriqueCandidature


class HistoriqueCandidatureSerializer(serializers.ModelSerializer):
    """Étape chronologique du parcours de candidature (sans identifiants internes sensibles)."""

    class Meta:
        model = HistoriqueCandidature
        fields = ["id", "ancien_statut", "nouveau_statut", "note", "cree_le"]
        read_only_fields = fields


class SoumissionCandidatureSerializer(SerializerStrict):
    """Champs autorisés à la soumission ; ``statut``, ``etudiant`` et ``offre`` interdits (422)."""

    cv = serializers.FileField(required=True, allow_empty_file=True)
    message_motivation = serializers.CharField(
        required=False,
        allow_blank=True,
        default="",
        max_length=2000,
    )

    def validate_message_motivation(self, valeur: str) -> str:
        # Autorise retours à la ligne normaux, rejette les octets de contrôle binaires.
        if any(
            (ord(c) < 32 and c not in ("\n", "\r", "\t")) or ord(c) == 127
            for c in valeur
        ):
            raise serializers.ValidationError("Caractères de contrôle interdits dans le message.")
        return valeur.strip()


class RetraitCandidatureSerializer(SerializerStrict):
    """Corps vide obligatoire pour retirer une candidature ; rejette tout statut forgé (422)."""


class CandidatureEtudiantSerializer(serializers.ModelSerializer):
    """Représentation en lecture pour l'étudiant ; jamais la clé interne de stockage CV."""

    offer_id = serializers.IntegerField(source="offre_id", read_only=True)
    offer_title = serializers.CharField(source="offre.title", read_only=True)
    offer_location = serializers.CharField(source="offre.location", read_only=True)
    company_name = serializers.CharField(source="offre.company.nom", read_only=True)
    historique_etapes = HistoriqueCandidatureSerializer(many=True, read_only=True)
    convention_id = serializers.SerializerMethodField()
    convention_statut = serializers.SerializerMethodField()
    stage_id = serializers.SerializerMethodField()

    class Meta:
        model = Candidature
        fields = [
            "id",
            "offer_id",
            "offer_title",
            "offer_location",
            "company_name",
            "statut",
            "message_motivation",
            "cv_nom_original",
            "cv_taille",
            "soumise_le",
            "mise_a_jour_le",
            "historique_etapes",
            "convention_id",
            "convention_statut",
            "stage_id",
        ]
        read_only_fields = fields

    def get_convention_id(self, obj: Candidature) -> int | None:
        convention = getattr(obj, "convention", None)
        return convention.pk if convention is not None else None

    def get_convention_statut(self, obj: Candidature) -> str | None:
        convention = getattr(obj, "convention", None)
        return convention.statut if convention is not None else None

    def get_stage_id(self, obj: Candidature) -> int | None:
        convention = getattr(obj, "convention", None)
        stage = getattr(convention, "stage", None) if convention is not None else None
        return stage.pk if stage is not None else None
