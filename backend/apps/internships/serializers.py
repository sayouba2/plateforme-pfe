"""Sérialiseurs stricts pour conventions, stages, affectations et suivi (API3 – BOPLA)."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.models import Entreprise
from apps.accounts.serializers import ProfilEtudiantLectureSerializer, SerializerStrict
from apps.applications.models import Candidature, StatutCandidature
from apps.applications.serializers import HistoriqueCandidatureSerializer
from apps.offers.models import Offre

from .models import (
    CommentaireRapport,
    Convention,
    HistoriqueAffectation,
    RapportStage,
    Stage,
    StatutConvention,
    StatutStage,
    TypeRapport,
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
    """Corps vide obligatoire pour les transitions entreprise sans commentaire (approve)."""


class DecisionCandidatureNoteSerializer(SerializerStrict):
    """Accepte un corps vide {} ou une note facultative envoyée par e-mail au candidat."""

    note = serializers.CharField(
        required=False,
        allow_blank=True,
        default="",
        max_length=1000,
    )

    def validate_note(self, valeur: str) -> str:
        return _valider_texte_sans_controles(valeur)


class AvancerCandidatureSerializer(DecisionCandidatureNoteSerializer):
    """Transition vers une étape intermédiaire de recrutement (présélection ou entretien)."""

    target_status = serializers.ChoiceField(
        choices=[
            StatutCandidature.PRESELECTIONNEE,
            StatutCandidature.ENTRETIEN,
        ],
        required=True,
    )


class AffectationTuteurSerializer(SerializerStrict):
    """Affecte un tuteur rattaché à l'entreprise sur un stage (F25, R4)."""

    tuteur_id = serializers.IntegerField(min_value=1, required=True)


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


class AffectationTuteurAdminSerializer(ConfirmationAdminSerializer):
    """Affectation ou réaffectation d'un tuteur entreprise actif par un administrateur (R4)."""

    tuteur_id = serializers.IntegerField(min_value=1, required=True)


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
    """Candidature pour suivi administratif ou recrutement entreprise avec profil & score IA."""

    offer_id = serializers.IntegerField(source="offre_id", read_only=True)
    offer_title = serializers.CharField(source="offre.title", read_only=True)
    company_id = serializers.IntegerField(source="offre.company_id", read_only=True)
    company_name = serializers.CharField(source="offre.company.nom", read_only=True)
    student = PersonneResumeSerializer(source="etudiant", read_only=True)
    student_profile = serializers.SerializerMethodField()
    convention_id = serializers.SerializerMethodField()
    convention_statut = serializers.SerializerMethodField()
    historique_etapes = HistoriqueCandidatureSerializer(many=True, read_only=True)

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
            "student_profile",
            "cv_nom_original",
            "cv_taille",
            "message_motivation",
            "score_ia",
            "points_forts_ia",
            "lacunes_ia",
            "justification_ia",
            "modele_ia_version",
            "prompt_ia_version",
            "score_ia_calcule_le",
            "convention_id",
            "convention_statut",
            "historique_etapes",
            "soumise_le",
            "mise_a_jour_le",
        ]
        read_only_fields = fields

    def get_student_profile(self, obj: Candidature) -> dict:
        return ProfilEtudiantLectureSerializer.depuis_utilisateur(obj.etudiant)

    def get_convention_id(self, obj: Candidature) -> int | None:
        convention = getattr(obj, "convention", None)
        return convention.pk if convention is not None else None

    def get_convention_statut(self, obj: Candidature) -> str | None:
        convention = getattr(obj, "convention", None)
        return convention.statut if convention is not None else None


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


# ---------------------------------------------------------------------------
# Lot A : Convention encadrant (#41), Rapports (#98, #68), Commentaires (#69),
#         Notation (#70) et Évaluations (#71, #99)
# ---------------------------------------------------------------------------


class ConventionEncadrantSerializer(serializers.ModelSerializer):
    """Convention en lecture seule pour l'encadrant affecté (#41 ENC-05)."""

    offer_title = serializers.CharField(source="candidature.offre.title", read_only=True)
    offer_location = serializers.CharField(source="candidature.offre.location", read_only=True)
    company_name = serializers.CharField(source="candidature.offre.company.nom", read_only=True)
    student = PersonneResumeSerializer(source="candidature.etudiant", read_only=True)

    class Meta:
        model = Convention
        fields = [
            "id",
            "statut",
            "mission",
            "date_debut",
            "offer_title",
            "offer_location",
            "company_name",
            "student",
            "approuvee_le",
            "decidee_le",
        ]
        read_only_fields = fields


class DepotRapportSerializer(SerializerStrict):
    """Dépôt strict d'un rapport PDF (F13, #98)."""

    fichier = serializers.FileField(required=True, allow_empty_file=True)
    type_rapport = serializers.ChoiceField(choices=TypeRapport.values, required=True)
    titre = serializers.CharField(required=False, allow_blank=True, default="", max_length=150)

    def validate_titre(self, valeur: str) -> str:
        return _valider_texte_sans_controles(valeur)


class SaisieCommentaireRapportSerializer(SerializerStrict):
    """Saisie stricte d'un commentaire (#69) ; rejette tout champ forgé tel que ``auteur``."""

    contenu = serializers.CharField(required=True, allow_blank=False, min_length=1, max_length=2000)

    def validate_contenu(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controles(valeur)
        if not nettoye:
            raise serializers.ValidationError("Le commentaire ne peut pas être vide.")
        return nettoye


class SaisieNoteSerializer(SerializerStrict):
    """Notation académique ou fiche entreprise (0 à 20) ; rejette tout autre champ (#70)."""

    note = serializers.DecimalField(
        max_digits=4,
        decimal_places=2,
        min_value=Decimal("0.00"),
        max_value=Decimal("20.00"),
        required=True,
    )
    appreciation = serializers.CharField(
        required=False,
        allow_blank=True,
        default="",
        max_length=2000,
    )

    def validate_appreciation(self, valeur: str) -> str:
        return _valider_texte_sans_controles(valeur)


class CommentaireRapportSerializer(serializers.ModelSerializer):
    auteur_id = serializers.IntegerField(read_only=True)
    auteur_nom = serializers.SerializerMethodField()
    auteur_role = serializers.CharField(source="auteur.role", read_only=True)

    class Meta:
        model = CommentaireRapport
        fields = [
            "id",
            "rapport_id",
            "auteur_id",
            "auteur_nom",
            "auteur_role",
            "contenu",
            "cree_le",
        ]
        read_only_fields = fields

    def get_auteur_nom(self, obj: CommentaireRapport) -> str:
        nom = f"{obj.auteur.first_name} {obj.auteur.last_name}".strip()
        return nom or obj.auteur.email


class RapportStageSerializer(serializers.ModelSerializer):
    """Rapport en lecture ; jamais la clé interne de stockage ni un chemin MinIO."""

    stage_id = serializers.IntegerField(read_only=True)
    commentaires = CommentaireRapportSerializer(many=True, read_only=True)

    class Meta:
        model = RapportStage
        fields = [
            "id",
            "stage_id",
            "type_rapport",
            "titre",
            "fichier_nom_original",
            "fichier_taille",
            "depose_le",
            "commentaires",
        ]
        read_only_fields = fields


class StageEtudiantSerializer(serializers.ModelSerializer):
    """Stage personnel de l'étudiant connecté (mobile + web, #98, #99)."""

    company_name = serializers.CharField(source="entreprise.nom", read_only=True)
    offer_title = serializers.CharField(source="offre.title", read_only=True)
    offer_location = serializers.CharField(source="offre.location", read_only=True)
    convention_statut = serializers.CharField(source="convention.statut", read_only=True)
    encadrant_nom = serializers.SerializerMethodField()

    class Meta:
        model = Stage
        fields = [
            "id",
            "statut",
            "date_debut",
            "company_name",
            "offer_title",
            "offer_location",
            "convention_statut",
            "encadrant_nom",
            "cree_le",
        ]
        read_only_fields = fields

    def get_encadrant_nom(self, obj: Stage) -> str | None:
        if obj.encadrant_academique is None:
            return None
        nom = f"{obj.encadrant_academique.first_name} {obj.encadrant_academique.last_name}".strip()
        return nom or obj.encadrant_academique.email


class NoteAcademiqueResultatSerializer(serializers.Serializer):
    """Réponse limitée après notation académique (#70) : jamais la fiche du tuteur."""

    stage_id = serializers.IntegerField(read_only=True)
    stage_statut = serializers.CharField(read_only=True)
    note_academique = serializers.DecimalField(max_digits=4, decimal_places=2, read_only=True)
    appreciation_academique = serializers.CharField(read_only=True)
    notee_le = serializers.DateTimeField(read_only=True)
    finalisee = serializers.BooleanField(read_only=True)


class EvaluationEncadrantSerializer(serializers.Serializer):
    """Évaluation vue par l'encadrant (#71) : fiche entreprise masquée tant que non finalisée."""

    stage_id = serializers.IntegerField(read_only=True)
    stage_statut = serializers.CharField(read_only=True)
    finalisee = serializers.BooleanField(read_only=True)
    note_academique = serializers.DecimalField(
        max_digits=4, decimal_places=2, allow_null=True, read_only=True
    )
    appreciation_academique = serializers.CharField(read_only=True)
    notee_le = serializers.DateTimeField(allow_null=True, read_only=True)
    note_entreprise = serializers.DecimalField(
        max_digits=4, decimal_places=2, allow_null=True, read_only=True
    )
    appreciation_entreprise = serializers.CharField(read_only=True)
    fiche_remplie_le = serializers.DateTimeField(allow_null=True, read_only=True)
    finalisee_le = serializers.DateTimeField(allow_null=True, read_only=True)


class EvaluationEtudiantSerializer(serializers.Serializer):
    """Évaluation finalisée publiée à l'étudiant en lecture seule (#99)."""

    stage_id = serializers.IntegerField(read_only=True)
    stage_statut = serializers.CharField(read_only=True)
    note_academique = serializers.DecimalField(max_digits=4, decimal_places=2, read_only=True)
    appreciation_academique = serializers.CharField(read_only=True)
    note_entreprise = serializers.DecimalField(max_digits=4, decimal_places=2, read_only=True)
    appreciation_entreprise = serializers.CharField(read_only=True)
    finalisee_le = serializers.DateTimeField(read_only=True)
