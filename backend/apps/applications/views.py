"""Vues candidatures étudiant (F11, F12) et téléchargement sécurisé des CV (R7, V5.4)."""

from django.conf import settings
from django.http import HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import generics, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.exceptions import MfaRequis
from apps.accounts.mobile import AuthentificationMobile
from apps.accounts.models import Role
from apps.accounts.permissions import EstCompteActif, EstEtudiant
from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement
from apps.core.authentication import AuthentificationSession

from .models import Candidature
from .serializers import (
    CandidatureEtudiantSerializer,
    RetraitCandidatureSerializer,
    SoumissionCandidatureSerializer,
)
from .services import retirer_candidature, soumettre_candidature
from .storage import lire_cv_prive


class MixinAuthentificationEtudiant:
    """Accepte le JWT mobile étudiant (canal principal) et la session web CSRF."""

    authentication_classes = [AuthentificationSession, AuthentificationMobile]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


class PostulerOffreView(MixinAuthentificationEtudiant, APIView):
    """POST /api/v1/offers/{id}/apply — Postuler avec un CV PDF <= 5 Mo (ETU-04, AS-ETU04)."""

    permission_classes = [IsAuthenticated, EstEtudiant]
    parser_classes = [MultiPartParser]

    @extend_schema(
        summary="Postuler à une offre publiée avec un CV PDF",
        request=SoumissionCandidatureSerializer,
        responses={201: CandidatureEtudiantSerializer},
    )
    def post(self, request, pk: int):
        serializer = SoumissionCandidatureSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        candidature = soumettre_candidature(
            etudiant=request.user,
            offre_id=pk,
            fichier_cv=serializer.validated_data["cv"],
            message_motivation=serializer.validated_data.get("message_motivation", ""),
        )
        return Response(
            CandidatureEtudiantSerializer(candidature).data,
            status=status.HTTP_201_CREATED,
        )


class MesCandidaturesView(MixinAuthentificationEtudiant, generics.ListAPIView):
    """GET /api/v1/applications — Liste paginée des candidatures de l'étudiant connecté (ETU-05)."""

    permission_classes = [IsAuthenticated, EstEtudiant]
    serializer_class = CandidatureEtudiantSerializer

    def get_queryset(self):
        return (
            Candidature.objects.filter(etudiant=self.request.user)
            .select_related("offre", "offre__company", "convention", "convention__stage")
            .prefetch_related("historique_etapes")
            .order_by("-soumise_le", "-id")
        )


class DetailCandidatureView(MixinAuthentificationEtudiant, APIView):
    """GET /api/v1/applications/{id} — Détail d'une candidature personnelle (404 BOLA)."""

    permission_classes = [IsAuthenticated, EstEtudiant]

    @extend_schema(
        summary="Consulter le détail d'une de mes candidatures",
        responses={200: CandidatureEtudiantSerializer},
    )
    def get(self, request, pk: int):
        candidature = (
            Candidature.objects.select_related(
                "offre", "offre__company", "convention", "convention__stage"
            )
            .prefetch_related("historique_etapes")
            .filter(pk=pk, etudiant=request.user)
            .first()
        )
        if candidature is None:
            raise NotFound
        return Response(CandidatureEtudiantSerializer(candidature).data)


class RetirerCandidatureView(MixinAuthentificationEtudiant, APIView):
    """POST /api/v1/applications/{id}/withdraw — Retire une candidature soumise (ETU-05, R1)."""

    permission_classes = [IsAuthenticated, EstEtudiant]
    parser_classes = [JSONParser]

    @extend_schema(
        summary="Retirer une candidature au statut soumise",
        request=RetraitCandidatureSerializer,
        responses={200: CandidatureEtudiantSerializer},
    )
    def post(self, request, pk: int):
        serializer = RetraitCandidatureSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        candidature = retirer_candidature(etudiant=request.user, candidature_id=pk)
        return Response(CandidatureEtudiantSerializer(candidature).data)


class TelechargerCvCandidatureView(MixinAuthentificationEtudiant, APIView):
    """GET /api/v1/applications/{id}/cv — Téléchargement contrôlé et audité du CV (ASVS V5.4)."""

    permission_classes = [IsAuthenticated, EstCompteActif]

    @extend_schema(
        summary="Télécharger le CV PDF d'une candidature autorisée",
        responses={200: OpenApiTypes.BINARY},
    )
    def get(self, request, pk: int):
        utilisateur = request.user
        qs = Candidature.objects.select_related("offre", "offre__company")

        if utilisateur.role == Role.ETUDIANT:
            candidature = qs.filter(pk=pk, etudiant=utilisateur).first()
            if candidature is None:
                raise NotFound
        elif utilisateur.role == Role.RESPONSABLE_ENTREPRISE:
            candidature = qs.filter(
                pk=pk,
                offre__company__responsable=utilisateur,
                offre__company__validee_le__isnull=False,
            ).first()
            if candidature is None:
                raise NotFound
        elif utilisateur.role == Role.ENCADRANT_ACADEMIQUE:
            from apps.internships.models import Stage

            stage_lie = Stage.objects.filter(convention__candidature_id=pk)
            if not stage_lie.exists():
                raise PermissionDenied
            candidature = qs.filter(
                pk=pk,
                convention__stage__encadrant_academique=utilisateur,
            ).first()
            if candidature is None:
                raise NotFound
        elif utilisateur.role == Role.ADMINISTRATEUR:
            if (
                utilisateur.mfa_actif or settings.ADMIN_MFA_REQUIRED
            ) and not getattr(request, "session", {}).get("mfa_verifie"):
                raise MfaRequis
            candidature = qs.filter(pk=pk).first()
            if candidature is None:
                raise NotFound
        else:
            raise PermissionDenied

        try:
            contenu = lire_cv_prive(candidature.cv_stockage_cle)
        except (OSError, ValueError):
            raise NotFound from None

        enregistrer_evenement(
            action=ActionAudit.TELECHARGEMENT_DOCUMENT,
            resultat=ResultatAudit.SUCCES,
            acteur=utilisateur,
            cible_type="cv_candidature",
            cible_id=candidature.pk,
            details={"offre_id": candidature.offre_id},
        )
        reponse = HttpResponse(contenu, content_type="application/pdf")
        reponse["Content-Disposition"] = f'attachment; filename="cv-{candidature.pk}.pdf"'
        reponse["X-Content-Type-Options"] = "nosniff"
        reponse["Cache-Control"] = "no-store"
        return reponse
