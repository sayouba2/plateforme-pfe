"""Vues API des conventions, stages, affectations et suivi (#39, #40, #46, #47, #49, #60–#62)."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.http import HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.exceptions import MfaRequis
from apps.accounts.mobile import AuthentificationMobile
from apps.accounts.models import ProfilTuteur, Role
from apps.accounts.permissions import (
    EstAdministrateur,
    EstCompteActif,
    EstEncadrantAcademique,
    EstEtudiant,
    EstResponsableEntrepriseValidee,
    EstTuteurEntreprise,
)
from apps.accounts.serializers import TuteurEntrepriseSerializer
from apps.applications.models import Candidature
from apps.applications.storage import lire_cv_prive
from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement
from apps.core.authentication import AuthentificationSession
from apps.offers.models import Offre

from .exceptions import EvaluationNonFinalisee
from .models import Convention, RapportStage, Stage, StatutStage
from .serializers import (
    ActionVideSerializer,
    AffectationEncadrantSerializer,
    AffectationTuteurAdminSerializer,
    AffectationTuteurSerializer,
    AvancerCandidatureSerializer,
    CandidatureDossierSerializer,
    CommentaireRapportSerializer,
    ConfirmationAdminSerializer,
    ConventionEncadrantSerializer,
    ConventionSerializer,
    DecisionCandidatureNoteSerializer,
    DepotRapportSerializer,
    EvaluationEncadrantSerializer,
    EvaluationEtudiantSerializer,
    FiltreCandidaturesAdminSerializer,
    FiltreConventionsAdminSerializer,
    FiltreStagesAdminSerializer,
    NoteAcademiqueResultatSerializer,
    PaginationSimpleSerializer,
    RapportStageSerializer,
    RejetConventionSerializer,
    SaisieCommentaireRapportSerializer,
    SaisieNoteSerializer,
    StageAdminDetailSerializer,
    StageAdminSerializer,
    StageEncadrantDetailSerializer,
    StageEncadrantListeSerializer,
    StageEtudiantSerializer,
)
from .services import (
    accepter_candidature,
    affecter_encadrant,
    affecter_tuteur_entreprise,
    affecter_tuteur_par_admin,
    ajouter_commentaire_rapport,
    approuver_convention,
    avancer_candidature,
    deposer_rapport,
    noter_stage_academique,
    refuser_candidature,
    rejeter_convention,
    soumettre_fiche_tuteur,
    valider_convention,
)
from .storage import lire_rapport_prive

User = get_user_model()


class MixinNoStore:
    """Interdit toute mise en cache navigateur/proxy sur les dossiers sensibles."""

    parser_classes = [JSONParser]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


# ---------------------------------------------------------------------------
# Espace Entreprise : recrutement et approbation de convention (F21, F23, F24)
# ---------------------------------------------------------------------------


@extend_schema_view(
    get=extend_schema(
        summary="Lister les candidatures reçues sur une offre de mon entreprise (F21)",
        responses={200: CandidatureDossierSerializer(many=True)},
    )
)
class CandidaturesOffreEntrepriseView(MixinNoStore, generics.ListAPIView):
    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]
    serializer_class = CandidatureDossierSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Candidature.objects.none()
        offre = Offre.objects.filter(
            pk=self.kwargs["pk"],
            company__responsable=self.request.user,
            company__validee_le__isnull=False,
        ).first()
        if offre is None:
            raise NotFound
        return (
            Candidature.objects.filter(offre=offre)
            .select_related(
                "etudiant",
                "etudiant__profil_etudiant",
                "offre",
                "offre__company",
                "convention",
            )
            .prefetch_related("historique_etapes")
            .order_by("-soumise_le", "-id")
        )


class AvancerCandidatureEntrepriseView(MixinNoStore, APIView):
    """POST /api/v1/company/applications/{id}/advance — Étape suivante + e-mail automatique."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]

    @extend_schema(
        summary="Faire avancer une candidature (présélection ou entretien) avec e-mail automatique",
        request=AvancerCandidatureSerializer,
        responses={200: CandidatureDossierSerializer},
    )
    def post(self, request, pk: int):
        serializer = AvancerCandidatureSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        candidature = avancer_candidature(
            responsable=request.user,
            candidature_id=pk,
            target_status=serializer.validated_data["target_status"],
            note=serializer.validated_data.get("note", ""),
        )
        return Response(CandidatureDossierSerializer(candidature).data)


class AccepterCandidatureEntrepriseView(MixinNoStore, APIView):
    """POST /api/v1/company/applications/{id}/accept — Acceptation + Convention + e-mail."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]

    @extend_schema(
        summary="Accepter une candidature, générer la convention et notifier le candidat",
        request=DecisionCandidatureNoteSerializer,
        responses={200: CandidatureDossierSerializer},
    )
    def post(self, request, pk: int):
        serializer = DecisionCandidatureNoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        candidature, _ = accepter_candidature(
            responsable=request.user,
            candidature_id=pk,
            note=serializer.validated_data.get("note", ""),
        )
        return Response(CandidatureDossierSerializer(candidature).data)


class RefuserCandidatureEntrepriseView(MixinNoStore, APIView):
    """POST /api/v1/company/applications/{id}/reject — Refus + e-mail automatique au candidat."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]

    @extend_schema(
        summary="Refuser une candidature reçue et notifier le candidat par e-mail",
        request=DecisionCandidatureNoteSerializer,
        responses={200: CandidatureDossierSerializer},
    )
    def post(self, request, pk: int):
        serializer = DecisionCandidatureNoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        candidature = refuser_candidature(
            responsable=request.user,
            candidature_id=pk,
            note=serializer.validated_data.get("note", ""),
        )
        return Response(CandidatureDossierSerializer(candidature).data)


@extend_schema_view(
    get=extend_schema(
        summary="Lister les conventions de mon entreprise (F24)",
        responses={200: ConventionSerializer(many=True)},
    )
)
class ConventionsEntrepriseListeView(MixinNoStore, generics.ListAPIView):
    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]
    serializer_class = ConventionSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Convention.objects.none()
        return (
            Convention.objects.filter(
                candidature__offre__company__responsable=self.request.user,
                candidature__offre__company__validee_le__isnull=False,
            )
            .select_related(
                "candidature",
                "candidature__etudiant",
                "candidature__offre",
                "candidature__offre__company",
                "stage",
            )
            .order_by("-creee_le", "-id")
        )


@extend_schema_view(
    get=extend_schema(
        summary="Lister les stages de mon entreprise pour affectation tuteur (F25)",
        responses={200: StageAdminSerializer(many=True)},
    )
)
class StagesEntrepriseListeView(MixinNoStore, generics.ListAPIView):
    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]
    serializer_class = StageAdminSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Stage.objects.none()
        return (
            Stage.objects.filter(
                entreprise__responsable=self.request.user,
                entreprise__validee_le__isnull=False,
            )
            .select_related(
                "convention",
                "etudiant",
                "entreprise",
                "offre",
                "encadrant_academique",
                "tuteur_entreprise",
            )
            .order_by("-cree_le", "-id")
        )


class AffecterTuteurEntrepriseView(MixinNoStore, APIView):
    """POST /api/v1/company/stages/{id}/assign-tutor — Affecter un tuteur entreprise (F25, R4)."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]

    @extend_schema(
        summary="Affecter un tuteur de mon entreprise à un stage",
        request=AffectationTuteurSerializer,
        responses={200: StageAdminSerializer},
    )
    def post(self, request, pk: int):
        serializer = AffectationTuteurSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stage = affecter_tuteur_entreprise(
            responsable=request.user,
            stage_id=pk,
            tuteur_id=serializer.validated_data["tuteur_id"],
        )
        return Response(StageAdminSerializer(stage).data)


class ApprouverConventionEntrepriseView(MixinNoStore, APIView):
    """POST /api/v1/company/conventions/{id}/approve — F24 (generee → approuvee)."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]

    @extend_schema(
        summary="Approuver une convention générée côté entreprise (F24)",
        request=ActionVideSerializer,
        responses={200: ConventionSerializer},
    )
    def post(self, request, pk: int):
        serializer = ActionVideSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        convention = approuver_convention(responsable=request.user, convention_id=pk)
        return Response(ConventionSerializer(convention).data)


# ---------------------------------------------------------------------------
# Espace Administrateur : conventions (F41 #46/#60), affectations (F42 #47/#61)
# et consultations administratives tracées (#49/#62)
# ---------------------------------------------------------------------------


@extend_schema_view(
    get=extend_schema(
        summary="Lister les conventions pour suivi et validation administrative (F41, ADM-05)",
        parameters=[
            OpenApiParameter("statut", str, required=False),
        ],
        responses={200: ConventionSerializer(many=True)},
    )
)
class AdminConventionsListeView(MixinNoStore, generics.ListAPIView):
    permission_classes = [IsAuthenticated, EstAdministrateur]
    serializer_class = ConventionSerializer

    def get(self, request, *args, **kwargs):
        filtre = FiltreConventionsAdminSerializer(data=request.query_params)
        filtre.is_valid(raise_exception=True)
        self._criteres = filtre.validated_data
        reponse = super().get(request, *args, **kwargs)
        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_DOSSIERS,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="conventions",
            details={"statut": self._criteres.get("statut", "")},
        )
        return reponse

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Convention.objects.none()
        qs = Convention.objects.select_related(
            "candidature",
            "candidature__etudiant",
            "candidature__offre",
            "candidature__offre__company",
            "stage",
        ).order_by("-creee_le", "-id")
        statut = getattr(self, "_criteres", {}).get("statut")
        if statut:
            qs = qs.filter(statut=statut)
        return qs


class AdminConventionDetailView(MixinNoStore, APIView):
    """GET /api/v1/admin/conventions/{id} — Détail administratif en lecture seule (#46, #49)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Consulter le détail administratif d'une convention",
        responses={200: ConventionSerializer},
    )
    def get(self, request, pk: int):
        convention = (
            Convention.objects.select_related(
                "candidature",
                "candidature__etudiant",
                "candidature__offre",
                "candidature__offre__company",
                "stage",
            )
            .filter(pk=pk)
            .first()
        )
        if convention is None:
            raise NotFound
        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_DOSSIERS,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="convention",
            cible_id=convention.pk,
        )
        return Response(ConventionSerializer(convention).data)


class AdminValiderConventionView(MixinNoStore, APIView):
    """POST /api/v1/admin/conventions/{id}/validate — F41 (#46, #60)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Valider une convention approuvée et créer le stage en cours (F41)",
        request=ConfirmationAdminSerializer,
        responses={200: ConventionSerializer},
    )
    def post(self, request, pk: int):
        serializer = ConfirmationAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        convention, _ = valider_convention(administrateur=request.user, convention_id=pk)
        convention = Convention.objects.select_related(
            "candidature",
            "candidature__etudiant",
            "candidature__offre",
            "candidature__offre__company",
            "stage",
        ).get(pk=convention.pk)
        return Response(ConventionSerializer(convention).data)


class AdminRejeterConventionView(MixinNoStore, APIView):
    """POST /api/v1/admin/conventions/{id}/reject — F41 (#46, #60)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Rejeter une convention approuvée (F41)",
        request=RejetConventionSerializer,
        responses={200: ConventionSerializer},
    )
    def post(self, request, pk: int):
        serializer = RejetConventionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        convention = rejeter_convention(
            administrateur=request.user,
            convention_id=pk,
            motif=serializer.validated_data.get("motif", ""),
        )
        convention = Convention.objects.select_related(
            "candidature",
            "candidature__etudiant",
            "candidature__offre",
            "candidature__offre__company",
            "stage",
        ).get(pk=convention.pk)
        return Response(ConventionSerializer(convention).data)


@extend_schema_view(
    get=extend_schema(
        summary="Lister les candidatures pour le suivi administratif (ADM-07, #49, #62)",
        parameters=[
            OpenApiParameter("statut", str, required=False),
        ],
        responses={200: CandidatureDossierSerializer(many=True)},
    )
)
class AdminCandidaturesListeView(MixinNoStore, generics.ListAPIView):
    permission_classes = [IsAuthenticated, EstAdministrateur]
    serializer_class = CandidatureDossierSerializer

    def get(self, request, *args, **kwargs):
        filtre = FiltreCandidaturesAdminSerializer(data=request.query_params)
        filtre.is_valid(raise_exception=True)
        self._criteres = filtre.validated_data
        reponse = super().get(request, *args, **kwargs)
        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_DOSSIERS,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="candidatures",
            details={"statut": self._criteres.get("statut", "")},
        )
        return reponse

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Candidature.objects.none()
        qs = Candidature.objects.select_related(
            "etudiant",
            "offre",
            "offre__company",
            "convention",
        ).order_by("-soumise_le", "-id")
        statut = getattr(self, "_criteres", {}).get("statut")
        if statut:
            qs = qs.filter(statut=statut)
        return qs


class AdminCandidatureDetailView(MixinNoStore, APIView):
    """GET /api/v1/admin/applications/{id} — Détail administratif en lecture seule (#49, #62)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Consulter le détail administratif d'une candidature",
        responses={200: CandidatureDossierSerializer},
    )
    def get(self, request, pk: int):
        candidature = (
            Candidature.objects.select_related("etudiant", "offre", "offre__company", "convention")
            .filter(pk=pk)
            .first()
        )
        if candidature is None:
            raise NotFound
        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_DOSSIERS,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="candidature",
            cible_id=candidature.pk,
        )
        return Response(CandidatureDossierSerializer(candidature).data)


@extend_schema_view(
    get=extend_schema(
        summary="Lister les stages pour le suivi et l'affectation d'encadrants (ADM-06, ADM-07)",
        parameters=[
            OpenApiParameter("statut", str, required=False),
            OpenApiParameter("encadrant_id", int, required=False),
        ],
        responses={200: StageAdminSerializer(many=True)},
    )
)
class AdminStagesListeView(MixinNoStore, generics.ListAPIView):
    permission_classes = [IsAuthenticated, EstAdministrateur]
    serializer_class = StageAdminSerializer

    def get(self, request, *args, **kwargs):
        filtre = FiltreStagesAdminSerializer(data=request.query_params)
        filtre.is_valid(raise_exception=True)
        self._criteres = filtre.validated_data
        reponse = super().get(request, *args, **kwargs)
        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_DOSSIERS,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="stages",
            details={"statut": self._criteres.get("statut", "")},
        )
        return reponse

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Stage.objects.none()
        qs = Stage.objects.select_related(
            "convention",
            "etudiant",
            "entreprise",
            "offre",
            "encadrant_academique",
            "tuteur_entreprise",
        ).order_by("-cree_le", "-id")
        criteres = getattr(self, "_criteres", {})
        if criteres.get("statut"):
            qs = qs.filter(statut=criteres["statut"])
        if criteres.get("encadrant_id"):
            qs = qs.filter(encadrant_academique_id=criteres["encadrant_id"])
        return qs


class AdminStageDetailView(MixinNoStore, APIView):
    """GET /api/v1/admin/stages/{id} — Détail administratif d'un stage (#47, #49)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Consulter le détail administratif d'un stage et ses affectations",
        responses={200: StageAdminDetailSerializer},
    )
    def get(self, request, pk: int):
        stage = (
            Stage.objects.select_related(
                "convention",
                "etudiant",
                "entreprise",
                "offre",
                "encadrant_academique",
                "tuteur_entreprise",
            )
            .prefetch_related(
                "historique_affectations__ancien_encadrant",
                "historique_affectations__nouvel_encadrant",
            )
            .filter(pk=pk)
            .first()
        )
        if stage is None:
            raise NotFound
        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_DOSSIERS,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="stage",
            cible_id=stage.pk,
        )
        return Response(StageAdminDetailSerializer(stage).data)


class AdminStageTuteursActifsView(MixinNoStore, APIView):
    """GET /api/v1/admin/stages/<pk>/tutors — Tuteurs actifs de l'entreprise du stage (R4)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Lister les tuteurs entreprise actifs de la même entreprise que le stage (R4)",
        responses={200: TuteurEntrepriseSerializer(many=True)},
    )
    def get(self, request, pk: int):
        stage = Stage.objects.filter(pk=pk).only("id", "entreprise_id").first()
        if stage is None:
            raise NotFound
        tuteurs = (
            ProfilTuteur.objects.select_related("utilisateur")
            .filter(
                entreprise_id=stage.entreprise_id,
                utilisateur__is_active=True,
                utilisateur__role=Role.TUTEUR_ENTREPRISE,
            )
            .order_by("utilisateur__last_name", "utilisateur__first_name", "id")
        )
        return Response({"results": TuteurEntrepriseSerializer(tuteurs, many=True).data})


class AdminAffecterTuteurView(MixinNoStore, APIView):
    """POST /api/v1/admin/stages/<pk>/assign-tutor — Affecte un tuteur de la même entreprise."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Affecter ou réaffecter un tuteur entreprise actif sur un stage (R4)",
        request=AffectationTuteurAdminSerializer,
        responses={200: StageAdminDetailSerializer},
    )
    def post(self, request, pk: int):
        serializer = AffectationTuteurAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stage = affecter_tuteur_par_admin(
            administrateur=request.user,
            stage_id=pk,
            tuteur_id=serializer.validated_data["tuteur_id"],
        )
        stage = (
            Stage.objects.select_related(
                "convention",
                "etudiant",
                "entreprise",
                "offre",
                "encadrant_academique",
                "tuteur_entreprise",
            )
            .prefetch_related(
                "historique_affectations__ancien_encadrant",
                "historique_affectations__nouvel_encadrant",
            )
            .get(pk=stage.pk)
        )
        return Response(StageAdminDetailSerializer(stage).data)


class AdminAffecterEncadrantView(MixinNoStore, APIView):
    """POST /api/v1/admin/stages/{id}/assign-supervisor — F42 (#47, #61)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Affecter ou réaffecter un encadrant académique actif à un stage (F42)",
        request=AffectationEncadrantSerializer,
        responses={200: StageAdminDetailSerializer},
    )
    def post(self, request, pk: int):
        serializer = AffectationEncadrantSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stage = affecter_encadrant(
            administrateur=request.user,
            stage_id=pk,
            encadrant_id=serializer.validated_data["encadrant_id"],
        )
        stage = (
            Stage.objects.select_related(
                "convention",
                "etudiant",
                "entreprise",
                "offre",
                "encadrant_academique",
                "tuteur_entreprise",
            )
            .prefetch_related(
                "historique_affectations__ancien_encadrant",
                "historique_affectations__nouvel_encadrant",
            )
            .get(pk=stage.pk)
        )
        return Response(StageAdminDetailSerializer(stage).data)


# ---------------------------------------------------------------------------
# Espace Encadrant académique : liste et détail des stages affectés (#39, #40)
# ---------------------------------------------------------------------------


@extend_schema_view(
    get=extend_schema(
        summary="Lister les étudiants et stages affectés à l'encadrant connecté (ENC-03, #39)",
        responses={200: StageEncadrantListeSerializer(many=True)},
    )
)
class EncadrantStagesListeView(MixinNoStore, generics.ListAPIView):
    """GET /api/v1/supervisor/stages — Filtre strict sur encadrant_academique = request.user."""

    permission_classes = [IsAuthenticated, EstEncadrantAcademique]
    serializer_class = StageEncadrantListeSerializer

    def get(self, request, *args, **kwargs):
        pagination = PaginationSimpleSerializer(data=request.query_params)
        pagination.is_valid(raise_exception=True)
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Stage.objects.none()
        return (
            Stage.objects.filter(encadrant_academique=self.request.user)
            .select_related("etudiant", "entreprise", "offre", "convention")
            .order_by("-cree_le", "-id")
        )


class EncadrantStageDetailView(MixinNoStore, APIView):
    """GET /api/v1/supervisor/stages/{id} — Détail d'un stage affecté uniquement (404 BOLA)."""

    permission_classes = [IsAuthenticated, EstEncadrantAcademique]

    @extend_schema(
        summary="Consulter le détail d'un stage affecté à l'encadrant connecté (ENC-04, #40)",
        responses={200: StageEncadrantDetailSerializer},
    )
    def get(self, request, pk: int):
        stage = (
            Stage.objects.filter(pk=pk, encadrant_academique=request.user)
            .select_related(
                "etudiant",
                "entreprise",
                "offre",
                "tuteur_entreprise",
                "convention",
            )
            .first()
        )
        if stage is None:
            raise NotFound
        return Response(StageEncadrantDetailSerializer(stage).data)


class EncadrantStageConventionView(MixinNoStore, APIView):
    """GET /api/v1/supervisor/stages/{id}/convention — Lecture seule (#41 ENC-05)."""

    permission_classes = [IsAuthenticated, EstEncadrantAcademique]

    @extend_schema(
        summary="Consulter la convention d'un stagiaire affecté (ENC-05, #41)",
        responses={200: ConventionEncadrantSerializer},
    )
    def get(self, request, pk: int):
        stage = (
            Stage.objects.filter(pk=pk, encadrant_academique=request.user)
            .select_related(
                "convention",
                "convention__candidature",
                "convention__candidature__etudiant",
                "convention__candidature__offre",
                "convention__candidature__offre__company",
            )
            .first()
        )
        if stage is None:
            raise NotFound
        return Response(ConventionEncadrantSerializer(stage.convention).data)


class EncadrantStageCvView(MixinNoStore, APIView):
    """GET /api/v1/supervisor/stages/{id}/cv — Téléchargement audité du CV (#48 ENC-06)."""

    permission_classes = [IsAuthenticated, EstEncadrantAcademique]

    @extend_schema(
        summary="Télécharger le CV PDF d'un stagiaire affecté (ENC-06, #48)",
        responses={200: OpenApiTypes.BINARY},
    )
    def get(self, request, pk: int):
        stage = (
            Stage.objects.filter(pk=pk, encadrant_academique=request.user)
            .select_related("convention__candidature")
            .first()
        )
        if stage is None:
            raise NotFound
        candidature = stage.convention.candidature
        try:
            contenu = lire_cv_prive(candidature.cv_stockage_cle)
        except (OSError, ValueError):
            raise NotFound from None

        enregistrer_evenement(
            action=ActionAudit.TELECHARGEMENT_DOCUMENT,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="cv_candidature",
            cible_id=candidature.pk,
            details={"stage_id": stage.pk},
        )
        reponse = HttpResponse(contenu, content_type="application/pdf")
        reponse["Content-Disposition"] = f'attachment; filename="cv-{candidature.pk}.pdf"'
        reponse["X-Content-Type-Options"] = "nosniff"
        reponse["Cache-Control"] = "no-store"
        return reponse


@extend_schema_view(
    get=extend_schema(
        summary="Lister les rapports d'un stagiaire affecté (ENC-07, #68)",
        responses={200: RapportStageSerializer(many=True)},
    )
)
class EncadrantStageRapportsView(MixinNoStore, generics.ListAPIView):
    permission_classes = [IsAuthenticated, EstEncadrantAcademique]
    serializer_class = RapportStageSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return RapportStage.objects.none()
        stage = Stage.objects.filter(
            pk=self.kwargs["pk"],
            encadrant_academique=self.request.user,
        ).first()
        if stage is None:
            raise NotFound
        return (
            RapportStage.objects.filter(stage=stage)
            .prefetch_related("commentaires__auteur")
            .order_by("-depose_le", "-id")
        )


class EncadrantCommenterRapportView(MixinNoStore, APIView):
    """POST /api/v1/supervisor/reports/{id}/comments — Commenter un rapport (#69 ENC-08)."""

    permission_classes = [IsAuthenticated, EstEncadrantAcademique]

    @extend_schema(
        summary="Ajouter un commentaire académique sur un rapport (ENC-08, #69)",
        request=SaisieCommentaireRapportSerializer,
        responses={201: CommentaireRapportSerializer},
    )
    def post(self, request, pk: int):
        serializer = SaisieCommentaireRapportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        commentaire = ajouter_commentaire_rapport(
            auteur=request.user,
            rapport_id=pk,
            contenu=serializer.validated_data["contenu"],
        )
        return Response(
            CommentaireRapportSerializer(commentaire).data,
            status=status.HTTP_201_CREATED,
        )


class EncadrantNoterStageView(MixinNoStore, APIView):
    """POST /api/v1/supervisor/stages/{id}/grade — Noter le rapport final (#70 ENC-09)."""

    permission_classes = [IsAuthenticated, EstEncadrantAcademique]

    @extend_schema(
        summary="Attribuer la note académique unique sur un stage terminé (ENC-09, #70)",
        request=SaisieNoteSerializer,
        responses={200: NoteAcademiqueResultatSerializer},
    )
    def post(self, request, pk: int):
        serializer = SaisieNoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stage, evaluation = noter_stage_academique(
            encadrant=request.user,
            stage_id=pk,
            note=serializer.validated_data["note"],
            appreciation=serializer.validated_data.get("appreciation", ""),
        )
        return Response(
            NoteAcademiqueResultatSerializer(
                {
                    "stage_id": stage.pk,
                    "stage_statut": stage.statut,
                    "note_academique": evaluation.note_academique,
                    "appreciation_academique": evaluation.appreciation_academique,
                    "notee_le": evaluation.notee_le,
                    "finalisee": stage.statut == StatutStage.EVALUE,
                }
            ).data
        )


class EncadrantEvaluationStageView(MixinNoStore, APIView):
    """GET /api/v1/supervisor/stages/{id}/evaluation — Évaluation partielle/finalisée (#71)."""

    permission_classes = [IsAuthenticated, EstEncadrantAcademique]

    @extend_schema(
        summary="Consulter l'évaluation d'un stagiaire affecté (ENC-10, #71)",
        responses={200: EvaluationEncadrantSerializer},
    )
    def get(self, request, pk: int):
        stage = (
            Stage.objects.filter(pk=pk, encadrant_academique=request.user)
            .select_related("evaluation")
            .first()
        )
        if stage is None:
            raise NotFound
        evaluation = getattr(stage, "evaluation", None)
        finalisee = stage.statut == StatutStage.EVALUE and evaluation is not None
        return Response(
            EvaluationEncadrantSerializer(
                {
                    "stage_id": stage.pk,
                    "stage_statut": stage.statut,
                    "finalisee": finalisee,
                    "note_academique": evaluation.note_academique if evaluation else None,
                    "appreciation_academique": (
                        evaluation.appreciation_academique if evaluation else ""
                    ),
                    "notee_le": evaluation.notee_le if evaluation else None,
                    "note_entreprise": evaluation.note_entreprise if finalisee else None,
                    "appreciation_entreprise": (
                        evaluation.appreciation_entreprise if finalisee else ""
                    ),
                    "fiche_remplie_le": evaluation.fiche_remplie_le if finalisee else None,
                    "finalisee_le": evaluation.finalisee_le if finalisee else None,
                }
            ).data
        )


# ---------------------------------------------------------------------------
# Espace Tuteur entreprise : fiche d'évaluation (F32, EVAL-01)
# ---------------------------------------------------------------------------


class TuteurEvaluationStageView(MixinNoStore, APIView):
    """GET/POST /api/v1/tutor/stages/{id}/evaluation — Fiche entreprise (F32, EVAL-01)."""

    permission_classes = [IsAuthenticated, EstTuteurEntreprise]

    @extend_schema(
        summary="Consulter l'état d'évaluation d'un stagiaire affecté au tuteur",
        responses={200: EvaluationEncadrantSerializer},
    )
    def get(self, request, pk: int):
        stage = (
            Stage.objects.filter(pk=pk, tuteur_entreprise=request.user)
            .select_related("evaluation")
            .first()
        )
        if stage is None:
            raise NotFound
        evaluation = getattr(stage, "evaluation", None)
        finalisee = stage.statut == StatutStage.EVALUE
        if evaluation is None:
            return Response(
                EvaluationEncadrantSerializer(
                    {
                        "stage_id": stage.pk,
                        "stage_statut": stage.statut,
                        "finalisee": False,
                        "note_academique": None,
                        "appreciation_academique": "",
                        "notee_le": None,
                        "note_entreprise": None,
                        "appreciation_entreprise": "",
                        "fiche_remplie_le": None,
                        "finalisee_le": None,
                    }
                ).data
            )
        return Response(
            EvaluationEncadrantSerializer(
                {
                    "stage_id": stage.pk,
                    "stage_statut": stage.statut,
                    "finalisee": finalisee,
                    "note_academique": evaluation.note_academique if finalisee else None,
                    "appreciation_academique": (
                        evaluation.appreciation_academique if finalisee else ""
                    ),
                    "notee_le": evaluation.notee_le if finalisee else None,
                    "note_entreprise": evaluation.note_entreprise,
                    "appreciation_entreprise": evaluation.appreciation_entreprise,
                    "fiche_remplie_le": evaluation.fiche_remplie_le,
                    "finalisee_le": evaluation.finalisee_le if finalisee else None,
                }
            ).data
        )

    @extend_schema(
        summary="Soumettre la fiche d'évaluation entreprise (F32)",
        request=SaisieNoteSerializer,
        responses={200: EvaluationEncadrantSerializer},
    )
    def post(self, request, pk: int):
        serializer = SaisieNoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        stage, evaluation = soumettre_fiche_tuteur(
            tuteur=request.user,
            stage_id=pk,
            note=serializer.validated_data["note"],
            appreciation=serializer.validated_data.get("appreciation", ""),
        )
        finalisee = stage.statut == StatutStage.EVALUE
        return Response(
            EvaluationEncadrantSerializer(
                {
                    "stage_id": stage.pk,
                    "stage_statut": stage.statut,
                    "finalisee": finalisee,
                    "note_academique": evaluation.note_academique if finalisee else None,
                    "appreciation_academique": (
                        evaluation.appreciation_academique if finalisee else ""
                    ),
                    "notee_le": evaluation.notee_le if finalisee else None,
                    "note_entreprise": evaluation.note_entreprise,
                    "appreciation_entreprise": evaluation.appreciation_entreprise,
                    "fiche_remplie_le": evaluation.fiche_remplie_le,
                    "finalisee_le": evaluation.finalisee_le if finalisee else None,
                }
            ).data
        )


# ---------------------------------------------------------------------------
# Espace Étudiant (Mobile JWT + Web Session) : Mes stages, Rapports (#98) & Évaluation (#99)
# ---------------------------------------------------------------------------


class MixinAuthentificationEtudiantStage(MixinNoStore):
    authentication_classes = [AuthentificationSession, AuthentificationMobile]


@extend_schema_view(
    get=extend_schema(
        summary="Lister mes stages (étudiant mobile et web)",
        responses={200: StageEtudiantSerializer(many=True)},
    )
)
class MesStagesEtudiantView(MixinAuthentificationEtudiantStage, generics.ListAPIView):
    permission_classes = [IsAuthenticated, EstEtudiant]
    serializer_class = StageEtudiantSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Stage.objects.none()
        return (
            Stage.objects.filter(etudiant=self.request.user)
            .select_related("entreprise", "offre", "convention", "encadrant_academique")
            .order_by("-cree_le", "-id")
        )


class EtudiantStageRapportsView(MixinAuthentificationEtudiantStage, APIView):
    """GET/POST /api/v1/stages/{id}/reports — Lister et déposer ses rapports (F13, #98)."""

    permission_classes = [IsAuthenticated, EstEtudiant]
    parser_classes = [MultiPartParser, JSONParser]

    @extend_schema(
        summary="Lister les rapports déposés sur mon stage et leurs commentaires (ETU-06, #98)",
        responses={200: RapportStageSerializer(many=True)},
    )
    def get(self, request, pk: int):
        stage = Stage.objects.filter(pk=pk, etudiant=request.user).first()
        if stage is None:
            raise NotFound
        rapports = (
            RapportStage.objects.filter(stage=stage)
            .prefetch_related("commentaires__auteur")
            .order_by("-depose_le", "-id")
        )
        return Response(RapportStageSerializer(rapports, many=True).data)

    @extend_schema(
        summary="Déposer un rapport d'avancement ou final PDF <= 5 Mo (ETU-06, #98)",
        request=DepotRapportSerializer,
        responses={201: RapportStageSerializer},
    )
    def post(self, request, pk: int):
        serializer = DepotRapportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        rapport = deposer_rapport(
            etudiant=request.user,
            stage_id=pk,
            type_rapport=serializer.validated_data["type_rapport"],
            fichier=serializer.validated_data["fichier"],
            titre=serializer.validated_data.get("titre", ""),
        )
        return Response(
            RapportStageSerializer(rapport).data,
            status=status.HTTP_201_CREATED,
        )


class EtudiantStageEvaluationView(MixinAuthentificationEtudiantStage, APIView):
    """GET /api/v1/stages/{id}/evaluation — Consulter son évaluation finalisée (F14, #99)."""

    permission_classes = [IsAuthenticated, EstEtudiant]

    @extend_schema(
        summary="Consulter son évaluation finalisée en lecture seule (ETU-07, #99)",
        responses={200: EvaluationEtudiantSerializer},
    )
    def get(self, request, pk: int):
        stage = (
            Stage.objects.filter(pk=pk, etudiant=request.user)
            .select_related("evaluation")
            .first()
        )
        if stage is None:
            raise NotFound
        evaluation = getattr(stage, "evaluation", None)
        if stage.statut != StatutStage.EVALUE or evaluation is None:
            raise EvaluationNonFinalisee
        return Response(
            EvaluationEtudiantSerializer(
                {
                    "stage_id": stage.pk,
                    "stage_statut": stage.statut,
                    "note_academique": evaluation.note_academique,
                    "appreciation_academique": evaluation.appreciation_academique,
                    "note_entreprise": evaluation.note_entreprise,
                    "appreciation_entreprise": evaluation.appreciation_entreprise,
                    "finalisee_le": evaluation.finalisee_le,
                }
            ).data
        )


class TuteurStagesListeView(MixinNoStore, generics.ListAPIView):
    """GET /api/v1/tutor/stages — Liste des stages affectés au tuteur entreprise (F30, R4)."""

    permission_classes = [IsAuthenticated, EstTuteurEntreprise]
    serializer_class = StageEncadrantDetailSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Stage.objects.none()
        return (
            Stage.objects.filter(tuteur_entreprise=self.request.user)
            .select_related("etudiant", "entreprise", "offre", "convention", "tuteur_entreprise")
            .order_by("-cree_le", "-id")
        )


class TuteurStageRapportsView(MixinNoStore, APIView):
    """GET /api/v1/tutor/stages/{id}/reports — Rapports d'un stagiaire affecté au tuteur (F30)."""

    permission_classes = [IsAuthenticated, EstTuteurEntreprise]

    @extend_schema(
        summary="Lister les rapports d'un stagiaire affecté au tuteur entreprise",
        responses={200: RapportStageSerializer(many=True)},
    )
    def get(self, request, pk: int):
        stage = Stage.objects.filter(pk=pk, tuteur_entreprise=request.user).first()
        if stage is None:
            raise NotFound
        rapports = (
            RapportStage.objects.filter(stage=stage)
            .prefetch_related("commentaires__auteur")
            .order_by("-depose_le", "-id")
        )
        return Response(RapportStageSerializer(rapports, many=True).data)


class TuteurCommenterRapportView(MixinNoStore, APIView):
    """POST /api/v1/tutor/reports/{id}/comments — Commenter un rapport en tant que tuteur (F31)."""

    permission_classes = [IsAuthenticated, EstTuteurEntreprise]

    @extend_schema(
        summary="Ajouter un commentaire de tuteur entreprise sur un rapport",
        request=SaisieCommentaireRapportSerializer,
        responses={201: CommentaireRapportSerializer},
    )
    def post(self, request, pk: int):
        serializer = SaisieCommentaireRapportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        commentaire = ajouter_commentaire_rapport(
            auteur=request.user,
            rapport_id=pk,
            contenu=serializer.validated_data["contenu"],
        )
        return Response(
            CommentaireRapportSerializer(commentaire).data,
            status=status.HTTP_201_CREATED,
        )


class TelechargerRapportView(MixinAuthentificationEtudiantStage, APIView):
    """GET /api/v1/reports/{id}/download — Téléchargement contrôlé et audité (R7, #68, #98)."""

    permission_classes = [IsAuthenticated, EstCompteActif]

    @extend_schema(
        summary="Télécharger le PDF d'un rapport autorisé (étudiant, encadrant, tuteur, admin)",
        responses={200: OpenApiTypes.BINARY},
    )
    def get(self, request, pk: int):
        utilisateur = request.user
        qs = RapportStage.objects.select_related("stage")
        if utilisateur.role == Role.ETUDIANT:
            rapport = qs.filter(pk=pk, stage__etudiant=utilisateur).first()
            if rapport is None:
                raise NotFound
        elif utilisateur.role == Role.ENCADRANT_ACADEMIQUE:
            rapport = qs.filter(pk=pk, stage__encadrant_academique=utilisateur).first()
            if rapport is None:
                raise NotFound
        elif utilisateur.role == Role.TUTEUR_ENTREPRISE:
            rapport = qs.filter(pk=pk, stage__tuteur_entreprise=utilisateur).first()
            if rapport is None:
                raise NotFound
        elif utilisateur.role == Role.ADMINISTRATEUR:
            if (
                utilisateur.mfa_actif or settings.ADMIN_MFA_REQUIRED
            ) and not getattr(request, "session", {}).get("mfa_verifie"):
                raise MfaRequis
            rapport = qs.filter(pk=pk).first()
            if rapport is None:
                raise NotFound
        else:
            raise PermissionDenied

        try:
            contenu = lire_rapport_prive(rapport.fichier_stockage_cle)
        except (OSError, ValueError):
            raise NotFound from None

        enregistrer_evenement(
            action=ActionAudit.TELECHARGEMENT_DOCUMENT,
            resultat=ResultatAudit.SUCCES,
            acteur=utilisateur,
            cible_type="rapport_stage",
            cible_id=rapport.pk,
            details={"stage_id": rapport.stage_id, "type_rapport": rapport.type_rapport},
        )
        reponse = HttpResponse(contenu, content_type="application/pdf")
        reponse["Content-Disposition"] = f'attachment; filename="rapport-{rapport.pk}.pdf"'
        reponse["X-Content-Type-Options"] = "nosniff"
        reponse["Cache-Control"] = "no-store"
        return reponse
