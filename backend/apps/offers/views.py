"""Espace entreprise : brouillons (F20, #130) et transitions publication/fermeture (#131).

Toutes les requêtes partent de l'entreprise du compte connecté (API1 – BOLA) :
l'offre d'une autre entreprise répond 404, comme une offre inexistante.
"""

import logging

from django.db import transaction
from django.http import Http404
from django.utils import timezone
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import generics, status
from rest_framework.exceptions import NotFound
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import EstResponsableEntrepriseValidee

from .exceptions import OffreNonModifiable, TransitionInvalide
from .models import Offre, StatutOffre
from .serializers import OffreSerializer, SaisieOffreSerializer

logger = logging.getLogger("pfe.audit.offers")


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


class PublierOffreView(APIView):
    """POST /company/offers/{id}/publish — Transition DRAFT → PUBLISHED (#131)."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]
    parser_classes = [JSONParser]

    def get_queryset(self):
        return Offre.objects.filter(company__responsable_id=self.request.user.pk).select_related(
            "company"
        )

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response

    @extend_schema(
        summary="Publier un brouillon d'offre (DRAFT → PUBLISHED)",
        request=None,
        responses={200: OffreSerializer},
    )
    def post(self, request, pk):
        with transaction.atomic():
            try:
                offre = self.get_queryset().select_for_update(of=("self",)).get(pk=pk)
            except Offre.DoesNotExist:
                logger.warning(
                    "Publication offre %s refusée : hors périmètre (utilisateur %s).",
                    pk,
                    request.user.pk,
                )
                raise NotFound from None

            if offre.status != StatutOffre.BROUILLON:
                raise TransitionInvalide

            offre.status = StatutOffre.PUBLIEE
            offre.published_at = timezone.now()
            offre.save(update_fields=["status", "published_at", "updated_at"])

        logger.info("Offre %s publiée (utilisateur %s).", offre.pk, request.user.pk)
        return Response(OffreSerializer(offre).data)


class FermerOffreView(APIView):
    """POST /company/offers/{id}/close — Transition PUBLISHED → CLOSED (#131)."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]
    parser_classes = [JSONParser]

    def get_queryset(self):
        return Offre.objects.filter(company__responsable_id=self.request.user.pk).select_related(
            "company"
        )

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response

    @extend_schema(
        summary="Fermer une offre publiée (PUBLISHED → CLOSED)",
        request=None,
        responses={200: OffreSerializer},
    )
    def post(self, request, pk):
        with transaction.atomic():
            try:
                offre = self.get_queryset().select_for_update(of=("self",)).get(pk=pk)
            except Offre.DoesNotExist:
                logger.warning(
                    "Fermeture offre %s refusée : introuvable ou hors périmètre (utilisateur %s).",
                    pk,
                    request.user.pk,
                )
                raise NotFound from None

            if offre.status != StatutOffre.PUBLIEE:
                raise TransitionInvalide

            offre.status = StatutOffre.FERMEE
            offre.save(update_fields=["status", "updated_at"])

        logger.info("Offre %s fermée (utilisateur %s).", offre.pk, request.user.pk)
        return Response(OffreSerializer(offre).data)
