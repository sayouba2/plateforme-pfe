"""Vues API des conventions, stages, affectations et suivi (#39, #40, #46, #47, #49, #60–#62)."""

from django.contrib.auth import get_user_model
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics
from rest_framework.exceptions import NotFound
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Role
from apps.accounts.permissions import (
    EstAdministrateur,
    EstEncadrantAcademique,
    EstResponsableEntrepriseValidee,
)
from apps.applications.models import Candidature
from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement
from apps.offers.models import Offre

from .models import Convention, Stage
from .serializers import (
    ActionVideSerializer,
    AffectationEncadrantSerializer,
    CandidatureDossierSerializer,
    ConfirmationAdminSerializer,
    ConventionSerializer,
    FiltreCandidaturesAdminSerializer,
    FiltreConventionsAdminSerializer,
    FiltreStagesAdminSerializer,
    PaginationSimpleSerializer,
    PersonneResumeSerializer,
    RejetConventionSerializer,
    StageAdminDetailSerializer,
    StageAdminSerializer,
    StageEncadrantDetailSerializer,
    StageEncadrantListeSerializer,
)
from .services import (
    accepter_candidature,
    affecter_encadrant,
    approuver_convention,
    refuser_candidature,
    rejeter_convention,
    valider_convention,
)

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
            .select_related("etudiant", "offre", "offre__company", "convention")
            .order_by("-soumise_le", "-id")
        )


class AccepterCandidatureEntrepriseView(MixinNoStore, APIView):
    """POST /api/v1/company/applications/{id}/accept — F23 (soumise → acceptee + Convention)."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]

    @extend_schema(
        summary="Accepter une candidature et générer la convention (F23)",
        request=ActionVideSerializer,
        responses={200: CandidatureDossierSerializer},
    )
    def post(self, request, pk: int):
        serializer = ActionVideSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        candidature, _ = accepter_candidature(responsable=request.user, candidature_id=pk)
        return Response(CandidatureDossierSerializer(candidature).data)


class RefuserCandidatureEntrepriseView(MixinNoStore, APIView):
    """POST /api/v1/company/applications/{id}/reject — F23 (soumise → refusee)."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]

    @extend_schema(
        summary="Refuser une candidature reçue (F23)",
        request=ActionVideSerializer,
        responses={200: CandidatureDossierSerializer},
    )
    def post(self, request, pk: int):
        serializer = ActionVideSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        candidature = refuser_candidature(responsable=request.user, candidature_id=pk)
        return Response(CandidatureDossierSerializer(candidature).data)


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


@extend_schema_view(
    get=extend_schema(
        summary="Lister les encadrants académiques actifs éligibles à une affectation",
        responses={200: PersonneResumeSerializer(many=True)},
    )
)
class AdminEncadrantsActifsView(MixinNoStore, generics.ListAPIView):
    permission_classes = [IsAuthenticated, EstAdministrateur]
    serializer_class = PersonneResumeSerializer

    def get(self, request, *args, **kwargs):
        pagination = PaginationSimpleSerializer(data=request.query_params)
        pagination.is_valid(raise_exception=True)
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return User.objects.none()
        return User.objects.filter(
            role=Role.ENCADRANT_ACADEMIQUE,
            is_active=True,
        ).order_by("last_name", "first_name", "id")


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
