"""Parcours d'authentification web (F01, F02).

Session Django par cookie ``HttpOnly`` ; aucun jeton dans ``localStorage``.
Les routes publiques vérifient explicitement le CSRF, car DRF ne le fait que
pour une requête déjà authentifiée.
"""

import logging
import secrets

from django.contrib.auth import get_user_model, login, logout
from django.contrib.auth.hashers import check_password, make_password
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .exceptions import CompteInactif, IdentifiantsInvalides
from .models import Role
from .permissions import EstCompteActif, EstEtudiant
from .serializers import (
    ConfirmationSerializer,
    ConnexionSerializer,
    InscriptionEntrepriseSerializer,
    InscriptionEtudiantSerializer,
    MeSerializer,
)
from .services import (
    MESSAGE_INSCRIPTION,
    confirmer_adresse,
    inscrire_etudiant,
    inscrire_responsable_entreprise,
)
from .throttles import LimiteConfirmation, LimiteConnexion, LimiteInscription

User = get_user_model()
logger = logging.getLogger("pfe.audit.authentication")

# Empreinte factice : une adresse inconnue coûte le même temps qu'un mot de passe erroné.
_HACHAGE_FACTICE = make_password(secrets.token_urlsafe(32))


def identifier_utilisateur(email: str, mot_de_passe: str):
    """Identifie un compte actif avec les mêmes refus sur le web et le mobile."""
    utilisateur = User.objects.select_related("entreprise").filter(email__iexact=email).first()
    if utilisateur is None:
        check_password(mot_de_passe, _HACHAGE_FACTICE)
        logger.warning("Connexion échouée.")
        raise IdentifiantsInvalides

    if not utilisateur.check_password(mot_de_passe):
        logger.warning("Connexion échouée.")
        raise IdentifiantsInvalides

    if not utilisateur.is_active:
        # Le mot de passe est correct : le compte existe, mais il n'est pas actif.
        logger.warning("Connexion refusée : compte inactif.")
        raise CompteInactif

    entreprise = getattr(utilisateur, "entreprise", None)
    if (
        utilisateur.role == Role.RESPONSABLE_ENTREPRISE
        and entreprise is not None
        and not entreprise.est_validee
    ):
        # Défense en profondeur (R3 / AS-ADM05) : aucune session pour une entreprise non validée.
        logger.warning("Connexion refusée : entreprise non validée.")
        raise CompteInactif
    return utilisateur


class VuePublique(APIView):
    """Base des routes accessibles sans session (inscription, connexion, CSRF).

    Le choix ``AllowAny`` est justifié par nature : ces opérations servent
    précisément à obtenir une session. Aucun objet métier n'est exposé.
    """

    authentication_classes = []
    permission_classes = [AllowAny]  # nosemgrep: drf-allowany-a-justifier


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(VuePublique):
    """Pose le cookie ``csrftoken`` avant toute écriture."""

    @extend_schema(summary="Obtenir le cookie CSRF", responses={204: None})
    def get(self, request):
        return Response(status=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": "no-store"})


@method_decorator(csrf_protect, name="dispatch")
class InscriptionEtudiantView(VuePublique):
    parser_classes = [JSONParser]
    throttle_classes = [LimiteInscription]

    @extend_schema(
        summary="Créer un compte étudiant en attente de confirmation",
        request=InscriptionEtudiantSerializer,
        responses={201: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        serializer = InscriptionEtudiantSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        inscrire_etudiant(serializer.validated_data)
        # Réponse identique que l'adresse soit nouvelle ou déjà enregistrée.
        return Response(
            {"detail": MESSAGE_INSCRIPTION},
            status=status.HTTP_201_CREATED,
            headers={"Cache-Control": "no-store"},
        )


@method_decorator(csrf_protect, name="dispatch")
class ConfirmationEtudiantView(VuePublique):
    parser_classes = [JSONParser]
    throttle_classes = [LimiteConfirmation]

    @extend_schema(
        summary="Confirmer l'adresse et activer le compte étudiant",
        request=ConfirmationSerializer,
        responses={204: None},
    )
    def post(self, request):
        serializer = ConfirmationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        confirmer_adresse(serializer.validated_data["token"], role_attendu=Role.ETUDIANT)
        return Response(status=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": "no-store"})


@method_decorator(csrf_protect, name="dispatch")
class InscriptionEntrepriseView(VuePublique):
    parser_classes = [JSONParser]
    throttle_classes = [LimiteInscription]

    @extend_schema(
        summary="Créer un compte responsable entreprise en attente de confirmation puis validation",
        request=InscriptionEntrepriseSerializer,
        responses={201: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        serializer = InscriptionEntrepriseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        inscrire_responsable_entreprise(serializer.validated_data)
        # Réponse identique que l'adresse soit nouvelle ou déjà enregistrée (AS-ENT00).
        return Response(
            {"detail": MESSAGE_INSCRIPTION},
            status=status.HTTP_201_CREATED,
            headers={"Cache-Control": "no-store"},
        )


@method_decorator(csrf_protect, name="dispatch")
class ConfirmationEntrepriseView(VuePublique):
    parser_classes = [JSONParser]
    throttle_classes = [LimiteConfirmation]

    @extend_schema(
        summary="Confirmer l'adresse e-mail d'un responsable entreprise (reste en attente R3)",
        request=ConfirmationSerializer,
        responses={204: None},
    )
    def post(self, request):
        serializer = ConfirmationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        confirmer_adresse(
            serializer.validated_data["token"],
            role_attendu=Role.RESPONSABLE_ENTREPRISE,
        )
        return Response(status=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": "no-store"})


@method_decorator(csrf_protect, name="dispatch")
class ConnexionView(VuePublique):
    parser_classes = [JSONParser]
    throttle_classes = [LimiteConnexion]

    @extend_schema(
        summary="Ouvrir une session Django",
        request=ConnexionSerializer,
        responses={200: MeSerializer},
    )
    def post(self, request):
        serializer = ConnexionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        mot_de_passe = serializer.validated_data["password"]

        utilisateur = identifier_utilisateur(email, mot_de_passe)
        login(
            request,
            utilisateur,
            backend="django.contrib.auth.backends.ModelBackend",
        )
        logger.info("Connexion réussie (utilisateur %s).", utilisateur.pk)
        return Response(MeSerializer(utilisateur).data, headers={"Cache-Control": "no-store"})


class MonCompteView(APIView):
    permission_classes = [IsAuthenticated, EstCompteActif]

    @extend_schema(summary="Utilisateur de la session courante", responses={200: MeSerializer})
    def get(self, request):
        reponse = Response(MeSerializer(request.user).data)
        reponse["Cache-Control"] = "no-store"
        return reponse


class MonCompteEtudiantView(MonCompteView):
    permission_classes = [IsAuthenticated, EstEtudiant]


class DeconnexionView(APIView):
    permission_classes = [IsAuthenticated, EstCompteActif]

    @extend_schema(
        summary="Détruire la session côté serveur",
        request=None,
        responses={204: None},
    )
    def post(self, request):
        utilisateur_id = request.user.pk
        logout(request)
        logger.info("Déconnexion web (utilisateur %s).", utilisateur_id)
        return Response(status=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": "no-store"})
