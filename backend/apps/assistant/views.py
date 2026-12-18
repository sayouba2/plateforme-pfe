"""Vues API de la base documentaire (F44) et de l'assistant réglementaire RAG (F04)."""

from django.conf import settings
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, status
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.settings import api_settings
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.exceptions import MfaRequis
from apps.accounts.mobile import AuthentificationMobile
from apps.accounts.models import Role
from apps.accounts.permissions import (
    EstAdministrateur,
    EstCompteActif,
    EstEtudiant,
    EstResponsableEntrepriseValidee,
)
from apps.core.authentication import AuthentificationSession

from .matching import evaluer_candidature_openai, recommander_offres_etudiant_openai
from .models import DocumentReglementaire
from .serializers import (
    AjoutDocumentRagSerializer,
    DocumentReglementaireSerializer,
    ModificationRolesDocumentRagSerializer,
    QuestionAssistantSerializer,
    ReponseAssistantSerializer,
    RequeteScoreCandidatSerializer,
    RequeteSuggestionsOffresSerializer,
    ResultatScoreCandidatSerializer,
    ResultatSuggestionsOffresSerializer,
    RetraitDocumentRagSerializer,
)
from .services import (
    ingerer_document_reglementaire,
    interroger_assistant_reglementaire,
    mettre_a_jour_roles_document,
    retirer_document_reglementaire,
)


class EstAccesAssistantAutorise(EstCompteActif):
    """Compte actif d'un rôle valide ; impose aussi le MFA pour un administrateur (#53)."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        user = request.user
        if user.role not in Role.values:
            return False
        if user.role == Role.ADMINISTRATEUR and (user.mfa_actif or settings.ADMIN_MFA_REQUIRED):
            session = getattr(request, "session", None)
            if session is None or session.get("mfa_verifie") is not True:
                raise MfaRequis
        return True


class ThrottleAssistant(ScopedRateThrottle):
    """Lit dynamiquement DEFAULT_THROTTLE_RATES pour respecter les surcharges de config."""

    def get_rate(self):
        return api_settings.DEFAULT_THROTTLE_RATES.get(self.scope)


class MixinAssistantNoStore:
    parser_classes = [JSONParser]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


@extend_schema_view(
    get=extend_schema(
        summary="Lister les documents réglementaires de la base RAG et leur statut (F44, #52)",
        responses={200: DocumentReglementaireSerializer(many=True)},
    )
)
class AdminDocumentsRagView(MixinAssistantNoStore, generics.ListAPIView):
    """GET/POST /api/v1/admin/assistant/documents — Base RAG (Admin + MFA + CSRF)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]
    serializer_class = DocumentReglementaireSerializer
    throttle_classes = [ThrottleAssistant]
    throttle_scope = "rag_ingest"

    def get_throttles(self):
        # La limitation d'ingestion ne s'applique qu'aux écritures POST.
        if self.request.method == "POST":
            return super().get_throttles()
        return []

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return DocumentReglementaire.objects.none()
        return DocumentReglementaire.objects.all().order_by("-cree_le", "-id")

    @extend_schema(
        summary="Ajouter et indexer un document réglementaire étiqueté par rôles (F44, #52)",
        request=AjoutDocumentRagSerializer,
        responses={201: DocumentReglementaireSerializer},
    )
    def post(self, request):
        serializer = AjoutDocumentRagSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        doc = ingerer_document_reglementaire(
            administrateur=request.user,
            titre=serializer.validated_data["titre"],
            contenu=serializer.validated_data["contenu"],
            source_format=serializer.validated_data["source_format"],
            roles_autorises=serializer.validated_data["roles_autorises"],
        )
        return Response(
            DocumentReglementaireSerializer(doc).data,
            status=status.HTTP_201_CREATED,
        )


class AdminDocumentRagRolesView(MixinAssistantNoStore, APIView):
    """PATCH /api/v1/admin/assistant/documents/{id}/roles — Modifier les rôles autorisés (#52)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Modifier les rôles autorisés d'un document RAG et invalider le cache",
        request=ModificationRolesDocumentRagSerializer,
        responses={200: DocumentReglementaireSerializer},
    )
    def patch(self, request, pk: int):
        serializer = ModificationRolesDocumentRagSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        doc = mettre_a_jour_roles_document(
            administrateur=request.user,
            document_id=pk,
            roles_autorises=serializer.validated_data["roles_autorises"],
        )
        return Response(DocumentReglementaireSerializer(doc).data)


class AdminDocumentRagRetraitView(MixinAssistantNoStore, APIView):
    """POST /api/v1/admin/assistant/documents/{id}/withdraw — Retirer un document RAG (#52)."""

    permission_classes = [IsAuthenticated, EstAdministrateur]

    @extend_schema(
        summary="Retirer un document de la base RAG et purger ses fragments/caches",
        request=RetraitDocumentRagSerializer,
        responses={200: DocumentReglementaireSerializer},
    )
    def post(self, request, pk: int):
        serializer = RetraitDocumentRagSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        doc = retirer_document_reglementaire(administrateur=request.user, document_id=pk)
        return Response(DocumentReglementaireSerializer(doc).data)


class AssistantQueryView(MixinAssistantNoStore, APIView):
    """POST /api/v1/assistant/query — Interroger l'assistant RAG (#53, #73, #100, #64–#66)."""

    authentication_classes = [AuthentificationSession, AuthentificationMobile]
    permission_classes = [IsAuthenticated, EstAccesAssistantAutorise]
    throttle_classes = [ThrottleAssistant]
    throttle_scope = "rag_query"

    @extend_schema(
        summary="Poser une question à l'assistant réglementaire filtré par rôle (F04)",
        request=QuestionAssistantSerializer,
        responses={200: ReponseAssistantSerializer},
    )
    def post(self, request):
        serializer = QuestionAssistantSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reponse = interroger_assistant_reglementaire(
            utilisateur=request.user,
            question=serializer.validated_data["question"],
        )
        return Response(ReponseAssistantSerializer(reponse).data)


class CalculScoreCandidatOpenAiView(MixinAssistantNoStore, APIView):
    """POST /api/v1/company/applications/{id}/ai-score — Score consultatif OpenAI (F22, R6)."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]
    throttle_classes = [ThrottleAssistant]
    throttle_scope = "ia_matching"

    @extend_schema(
        summary="Analyser la compatibilité d'une candidature avec OpenAI (données anonymisées)",
        request=RequeteScoreCandidatSerializer,
        responses={200: ResultatScoreCandidatSerializer},
    )
    def post(self, request, pk: int):
        serializer = RequeteScoreCandidatSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resultat = evaluer_candidature_openai(responsable=request.user, candidature_id=pk)
        return Response(ResultatScoreCandidatSerializer(resultat).data)


class SuggestionsOffresEtudiantOpenAiView(MixinAssistantNoStore, APIView):
    """POST /api/v1/student/offers/recommendations — Suggestions d'offres OpenAI par profil."""

    authentication_classes = [AuthentificationSession, AuthentificationMobile]
    permission_classes = [IsAuthenticated, EstEtudiant]
    throttle_classes = [ThrottleAssistant]
    throttle_scope = "ia_suggestions"

    @extend_schema(
        summary="Obtenir des suggestions d'offres de stage OpenAI basées sur le profil étudiant",
        request=RequeteSuggestionsOffresSerializer,
        responses={200: ResultatSuggestionsOffresSerializer},
    )
    def post(self, request):
        serializer = RequeteSuggestionsOffresSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resultat = recommander_offres_etudiant_openai(etudiant=request.user)
        return Response(ResultatSuggestionsOffresSerializer(resultat).data)
