"""Sérialiseurs stricts pour conventions, stages, affectations et suivi (API3 – BOPLA)."""

from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.models import Entreprise
from apps.accounts.serializers import SerializerStrict
from apps.applications.models import Candidature, StatutCandidature
from apps.offers.models import Offre

from .models import (
    Convention,
    HistoriqueAffectation,
    Stage,
    StatutConvention,
    StatutStage,
)

User = get_user_model()


def _valider_texte_sans_controles(valeur: str) -> str:
    if any((ord(c) < 32 and c not in ("\n", "\r", "\t")) or ord(c) == 127 for c in valeur):
        raise serializers.ValidationError("Caractères de contrôle interdits.")
    return valeur.strip()


# ---------------------------------------------------------------------------
# Entrées strictes (aucun champ inconnu ni champ protégé toléré)
# ---------------------------------------------------------------------------


class ActionVideSerializer(SerializerStrict):
    """Corps vide obligatoire pour les transitions entreprise (accept/reject/approve)."""


class ConfirmationAdminSerializer(SerializerStrict):
    """Exige ``{"confirmation": true}`` et refuse tout champ forgé (ex. ``statut``)."""

    confirmation = serializers.BooleanField(required=True)

    def validate_confirmation(self, valeur: bool) -> bool:
        if valeur is not True:
            raise serializers.ValidationError("Une confirmation explicite est obligatoire.")
        return valeur


class RejetConventionSerializer(ConfirmationAdminSerializer):
    """Confirmation + motif facultatif borné pour rejeter une convention."""

    motif = serializers.CharField(
        required=False,
        allow_blank=True,
        default="",
        max_length=500,
    )

    def validate_motif(self, valeur: str) -> str:
        return _valider_texte_sans_controles(valeur)


class AffectationEncadrantSerializer(ConfirmationAdminSerializer):
    """Affectation ou réaffectation d'un encadrant académique (jamais tuteur ni note)."""

    encadrant_id = serializers.IntegerField(min_value=1, required=True)


class FiltreConventionsAdminSerializer(SerializerStrict):
    statut = serializers.ChoiceField(choices=StatutConvention.values, required=False)
    page = serializers.IntegerField(min_value=1, required=False)
    page_size = serializers.IntegerField(min_value=1, max_value=100, required=False)


class FiltreStagesAdminSerializer(SerializerStrict):
    statut = serializers.ChoiceField(choices=StatutStage.values, required=False)
    encadrant_id = serializers.IntegerField(min_value=1, required=False)
    page = serializers.IntegerField(min_value=1, required=False)
    page_size = serializers.IntegerField(min_value=1, max_value=100, required=False)


class FiltreCandidaturesAdminSerializer(SerializerStrict):
    statut = serializers.ChoiceField(choices=StatutCandidature.values, required=False)
    page = serializers.IntegerField(min_value=1, required=False)
    page_size = serializers.IntegerField(min_value=1, max_value=100, required=False)


class PaginationSimpleSerializer(SerializerStrict):
    page = serializers.IntegerField(min_value=1, required=False)
    page_size = serializers.IntegerField(min_value=1, max_value=100, required=False)


# ---------------------------------------------------------------------------
# Représentations minimales en lecture seule (API3 – BOPLA)
# ---------------------------------------------------------------------------


class PersonneResumeSerializer(serializers.ModelSerializer):
    """Identité minimale d'un utilisateur : jamais de hash, MFA ni session."""

    class Meta:
        model = User
        fields = ["id", "first_name", "last_name", "email"]
        read_only_fields = fields


class EntrepriseStageResumeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Entreprise
        fields = ["id", "nom", "secteur", "ville"]
        read_only_fields = fields


class OffreStageResumeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Offre
        fields = ["id", "title", "location", "start_date"]
        read_only_fields = fields


class CandidatureDossierSerializer(serializers.ModelSerializer):
    """Candidature pour suivi administratif (#49, #62) ou recrutement entreprise (F21)."""

    offer_id = serializers.IntegerField(source="offre_id", read_only=True)
    offer_title = serializers.CharField(source="offre.title", read_only=True)
    company_id = serializers.IntegerField(source="offre.company_id", read_only=True)
    company_name = serializers.CharField(source="offre.company.nom", read_only=True)
    student = PersonneResumeSerializer(source="etudiant", read_only=True)
    convention_id = serializers.SerializerMethodField()

    class Meta:
        model = Candidature
        fields = [
            "id",
            "statut",
            "offer_id",
            "offer_title",
            "company_id",
            "company_name",
            "student",
            "cv_nom_original",
            "cv_taille",
            "message_motivation",
            "convention_id",
            "soumise_le",
            "mise_a_jour_le",
        ]
        read_only_fields = fields

    def get_convention_id(self, obj: Candidature) -> int | None:
        convention = getattr(obj, "convention", None)
        return convention.pk if convention is not None else None


class ConventionSerializer(serializers.ModelSerializer):
    """Représentation d'une convention pour l'entreprise et l'administrateur (#46, #49)."""

    candidature_id = serializers.IntegerField(read_only=True)
    offer_id = serializers.IntegerField(source="candidature.offre_id", read_only=True)
    offer_title = serializers.CharField(source="candidature.offre.title", read_only=True)
    company_id = serializers.IntegerField(source="candidature.offre.company_id", read_only=True)
    company_name = serializers.CharField(source="candidature.offre.company.nom", read_only=True)
    student = PersonneResumeSerializer(source="candidature.etudiant", read_only=True)
    stage_id = serializers.SerializerMethodField()

    class Meta:
        model = Convention
        fields = [
            "id",
            "candidature_id",
            "statut",
            "mission",
            "date_debut",
            "offer_id",
            "offer_title",
            "company_id",
            "company_name",
            "student",
            "approuvee_le",
            "decidee_le",
            "motif_rejet",
            "stage_id",
            "creee_le",
            "mise_a_jour_le",
        ]
        read_only_fields = fields

    def get_stage_id(self, obj: Convention) -> int | None:
        stage = getattr(obj, "stage", None)
        return stage.pk if stage is not None else None


class HistoriqueAffectationSerializer(serializers.ModelSerializer):
    ancien_encadrant = PersonneResumeSerializer(read_only=True)
    nouvel_encadrant = PersonneResumeSerializer(read_only=True)

    class Meta:
        model = HistoriqueAffectation
        fields = ["id", "ancien_encadrant", "nouvel_encadrant", "affecte_le"]
        read_only_fields = fields


class StageAdminSerializer(serializers.ModelSerializer):
    """Dossier stage pour suivi administratif (#47, #49, #62)."""

    convention_id = serializers.IntegerField(read_only=True)
    convention_statut = serializers.CharField(source="convention.statut", read_only=True)
    candidature_id = serializers.IntegerField(source="convention.candidature_id", read_only=True)
    offer_id = serializers.IntegerField(source="offre_id", read_only=True)
    offer_title = serializers.CharField(source="offre.title", read_only=True)
    company_id = serializers.IntegerField(source="entreprise_id", read_only=True)
    company_name = serializers.CharField(source="entreprise.nom", read_only=True)
    student = PersonneResumeSerializer(source="etudiant", read_only=True)
    encadrant_academique = PersonneResumeSerializer(read_only=True)
    tuteur_entreprise = PersonneResumeSerializer(read_only=True)

    class Meta:
        model = Stage
        fields = [
            "id",
            "statut",
            "date_debut",
            "convention_id",
            "convention_statut",
            "candidature_id",
            "offer_id",
            "offer_title",
            "company_id",
            "company_name",
            "student",
            "encadrant_academique",
            "tuteur_entreprise",
            "cree_le",
            "mise_a_jour_le",
        ]
        read_only_fields = fields


class StageAdminDetailSerializer(StageAdminSerializer):
    """Détail administratif d'un stage incluant l'historique des affectations."""

    historique_affectations = HistoriqueAffectationSerializer(many=True, read_only=True)

    class Meta(StageAdminSerializer.Meta):
        fields = [*StageAdminSerializer.Meta.fields, "historique_affectations"]
        read_only_fields = fields


class StageEncadrantListeSerializer(serializers.ModelSerializer):
    """Liste des étudiants affectés (#39 ENC-03) : champs minimaux, sans note ni CV."""

    student_first_name = serializers.CharField(source="etudiant.first_name", read_only=True)
    student_last_name = serializers.CharField(source="etudiant.last_name", read_only=True)
    company_name = serializers.CharField(source="entreprise.nom", read_only=True)
    offer_title = serializers.CharField(source="offre.title", read_only=True)
    convention_statut = serializers.CharField(source="convention.statut", read_only=True)

    class Meta:
        model = Stage
        fields = [
            "id",
            "statut",
            "date_debut",
            "student_first_name",
            "student_last_name",
            "company_name",
            "offer_title",
            "convention_statut",
        ]
        read_only_fields = fields


class StageEncadrantDetailSerializer(serializers.ModelSerializer):
    """Détail d'un stage affecté (#40 ENC-04) : contexte recrutement et affectation uniquement."""

    student = PersonneResumeSerializer(source="etudiant", read_only=True)
    company = EntrepriseStageResumeSerializer(source="entreprise", read_only=True)
    offer = OffreStageResumeSerializer(source="offre", read_only=True)
    tuteur_entreprise = PersonneResumeSerializer(read_only=True)
    convention_id = serializers.IntegerField(read_only=True)
    convention_statut = serializers.CharField(source="convention.statut", read_only=True)

    class Meta:
        model = Stage
        fields = [
            "id",
            "statut",
            "date_debut",
            "cree_le",
            "student",
            "company",
            "offer",
            "tuteur_entreprise",
            "convention_id",
            "convention_statut",
        ]
        read_only_fields = fields
