"""Espace entreprise : brouillons (F20, #130) et transitions publication/fermeture (#131).

Toutes les requêtes partent de l'entreprise du compte connecté (API1 – BOLA) :
l'offre d'une autre entreprise répond 404, comme une offre inexistante.
"""

import logging

from django.db import transaction
from django.db.models import Q
from django.http import Http404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics, status
from rest_framework.exceptions import NotFound
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.mobile import AuthentificationMobile
from apps.accounts.models import Role
from apps.accounts.permissions import EstAccesCatalogueAutorise, EstResponsableEntrepriseValidee
from apps.core.authentication import AuthentificationSession

from .exceptions import OffreNonModifiable, TransitionInvalide
from .models import Offre, StatutOffre
from .serializers import (
    FiltreCatalogueOffresSerializer,
    OffreCatalogueSerializer,
    OffreSerializer,
    SaisieOffreSerializer,
    TransitionOffreSerializer,
)

logger = logging.getLogger("pfe.audit.offers")
MAX_TERMES_RECHERCHE = 8


class VueEspaceEntreprise(generics.GenericAPIView):
    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]
    parser_classes = [JSONParser]
    serializer_class = OffreSerializer

    def get_queryset(self):
        return Offre.objects.filter(company__responsable_id=self.request.user.pk).select_related(
            "company"
        )

    def permission_denied(self, request, message=None, code=None):
        logger.warning("Accès aux offres refusé (utilisateur %s).", request.user.pk)
        super().permission_denied(request, message=message, code=code)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


@extend_schema_view(get=extend_schema(summary="Lister les offres de mon entreprise"))
class OffresEntrepriseView(generics.ListAPIView, VueEspaceEntreprise):
    @extend_schema(
        summary="Créer un brouillon d'offre",
        request=SaisieOffreSerializer,
        responses={201: OffreSerializer},
    )
    def post(self, request):
        saisie = SaisieOffreSerializer(data=request.data)
        saisie.is_valid(raise_exception=True)
        offre = saisie.save(company=request.user.entreprise)
        logger.info("Brouillon %s créé (utilisateur %s).", offre.pk, request.user.pk)
        return Response(OffreSerializer(offre).data, status=status.HTTP_201_CREATED)


@extend_schema_view(get=extend_schema(summary="Consulter une offre de mon entreprise"))
class OffreEntrepriseView(generics.RetrieveAPIView, VueEspaceEntreprise):
    def get_object(self):
        try:
            return super().get_object()
        except Http404:
            logger.warning(
                "Offre %s introuvable ou hors périmètre (utilisateur %s).",
                self.kwargs["pk"],
                self.request.user.pk,
            )
            # Même format d'erreur que le reste de l'API, sans détail sur la requête.
            raise NotFound from None

    @extend_schema(
        summary="Modifier un brouillon (champs envoyés uniquement)",
        request=SaisieOffreSerializer,
        responses={200: OffreSerializer},
    )
    def patch(self, request, pk):
        return self._modifier(request, partiel=True)

    @extend_schema(
        summary="Remplacer les champs d'un brouillon",
        request=SaisieOffreSerializer,
        responses={200: OffreSerializer},
    )
    def put(self, request, pk):
        return self._modifier(request, partiel=False)

    def _modifier(self, request, *, partiel):
        with transaction.atomic():
            offre = self.get_object()
            # Verrou : une publication concurrente (#131) ne peut pas s'intercaler.
            offre = self.get_queryset().select_for_update(of=("self",)).get(pk=offre.pk)
            if offre.status != StatutOffre.BROUILLON:
                raise OffreNonModifiable
            saisie = SaisieOffreSerializer(offre, data=request.data, partial=partiel)
            saisie.is_valid(raise_exception=True)
            offre = saisie.save()
        logger.info("Brouillon %s modifié (utilisateur %s).", offre.pk, request.user.pk)
        return Response(OffreSerializer(offre).data)


class VueTransitionOffre(VueEspaceEntreprise):
    """Base des actions dédiées de transition d'état (#131, AS-ENT04, AS-ENT05)."""

    def _executer_transition(
        self,
        request,
        pk: int,
        *,
        statut_attendu: str,
        nouveau_statut: str,
        action_log: str,
        resultat_log: str,
        fixer_published_at: bool = False,
    ):
        validation = TransitionOffreSerializer(data=request.data)
        validation.is_valid(raise_exception=True)

        with transaction.atomic():
            try:
                offre = self.get_queryset().select_for_update(of=("self",)).get(pk=pk)
            except Offre.DoesNotExist:
                logger.warning(
                    "%s offre %s refusée : introuvable ou hors périmètre (utilisateur %s).",
                    action_log,
                    pk,
                    request.user.pk,
                )
                raise NotFound from None

            if offre.status != statut_attendu:
                raise TransitionInvalide

            offre.status = nouveau_statut
            champs = ["status", "updated_at"]
            if fixer_published_at:
                offre.published_at = timezone.now()
                champs.append("published_at")
            offre.save(update_fields=champs)

        logger.info("Offre %s %s (utilisateur %s).", offre.pk, resultat_log, request.user.pk)
        return Response(OffreSerializer(offre).data)


class PublierOffreView(VueTransitionOffre):
    """POST /company/offers/{id}/publish — Transition DRAFT → PUBLISHED (#131)."""

    @extend_schema(
        summary="Publier un brouillon d'offre (DRAFT → PUBLISHED)",
        request=None,
        responses={200: OffreSerializer},
    )
    def post(self, request, pk):
        return self._executer_transition(
            request,
            pk,
            statut_attendu=StatutOffre.BROUILLON,
            nouveau_statut=StatutOffre.PUBLIEE,
            action_log="Publication",
            resultat_log="publiée",
            fixer_published_at=True,
        )


class FermerOffreView(VueTransitionOffre):
    """POST /company/offers/{id}/close — Transition PUBLISHED → CLOSED (#131)."""

    @extend_schema(
        summary="Fermer une offre publiée (PUBLISHED → CLOSED)",
        request=None,
        responses={200: OffreSerializer},
    )
    def post(self, request, pk):
        return self._executer_transition(
            request,
            pk,
            statut_attendu=StatutOffre.PUBLIEE,
            nouveau_statut=StatutOffre.FERMEE,
            action_log="Fermeture",
            resultat_log="fermée",
        )


class VueCatalogueOffres(generics.GenericAPIView):
    """Base du catalogue en lecture seule (#95, #132, #142 AS-E13, #143 AS-OFF-SEARCH).

    Ne renvoie exclusivement que les offres publiées rattachées à une entreprise validée
    (règle R3) et active ; tout accès anonyme est refusé (401, règle R8).
    Accepte la session web et le JWT mobile étudiant.
    Un responsable entreprise est limité aux offres de sa propre entreprise.
    """

    authentication_classes = [AuthentificationSession, AuthentificationMobile]
    permission_classes = [IsAuthenticated, EstAccesCatalogueAutorise]
    serializer_class = OffreCatalogueSerializer

    def get_queryset(self):
        offres = (
            Offre.objects.select_related("company")
            .filter(
                status=StatutOffre.PUBLIEE,
                company__validee_le__isnull=False,
                company__responsable__is_active=True,
            )
            .order_by("-published_at", "-id")
        )
        utilisateur = self.request.user
        if getattr(utilisateur, "role", None) == Role.RESPONSABLE_ENTREPRISE:
            offres = offres.filter(company__responsable_id=utilisateur.pk)
        return offres

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


@extend_schema_view(
    get=extend_schema(
        summary="Rechercher et lister les offres publiées (catalogue paginé)",
        description="Un responsable entreprise consulte les offres de sa propre entreprise.",
        parameters=[
            OpenApiParameter(
                "q",
                str,
                required=False,
                description=(
                    "Mots-clés (titre, description, compétences, lieu, entreprise ; 100 car. max)."
                ),
            ),
            OpenApiParameter(
                "location",
                str,
                required=False,
                description="Filtre facultatif sur le lieu (100 car. max).",
            ),
        ],
        responses={200: OffreCatalogueSerializer(many=True)},
    )
)
class CatalogueOffresView(generics.ListAPIView, VueCatalogueOffres):
    """GET /api/v1/offers — Liste paginée et filtrée des offres ouvertes."""

    def get(self, request, *args, **kwargs):
        filtre = FiltreCatalogueOffresSerializer(data=request.query_params)
        filtre.is_valid(raise_exception=True)
        self._criteres = filtre.validated_data
        return super().get(request, *args, **kwargs)

    def filter_queryset(self, queryset):
        criteres = getattr(self, "_criteres", {})
        requete_texte = criteres.get("q", "")
        if requete_texte:
            mots = requete_texte.split()[:MAX_TERMES_RECHERCHE]
            for mot in mots:
                queryset = queryset.filter(
                    Q(title__icontains=mot)
                    | Q(description__icontains=mot)
                    | Q(skills__icontains=mot)
                    | Q(location__icontains=mot)
                    | Q(company__nom__icontains=mot)
                    | Q(company__secteur__icontains=mot)
                )
        lieu = criteres.get("location", "")
        if lieu:
            queryset = queryset.filter(location__icontains=lieu)
        return queryset


@extend_schema_view(
    get=extend_schema(
        summary="Consulter le détail d'une offre publiée",
        description="Une offre hors du périmètre du compte répond 404.",
        responses={200: OffreCatalogueSerializer},
    )
)
class DetailOffreCatalogueView(generics.RetrieveAPIView, VueCatalogueOffres):
    """GET /api/v1/offers/{id} — Détail d'une offre publiée ; 404 uniforme hors périmètre."""

    def get_object(self):
        try:
            return super().get_object()
        except Http404:
            logger.warning(
                "Offre catalogue %s introuvable ou non visible (utilisateur %s).",
                self.kwargs["pk"],
                self.request.user.pk,
            )
            raise NotFound from None
