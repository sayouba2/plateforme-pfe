"""Session JWT mobile : rotation et révocation contrôlées par session serveur."""

import logging
from uuid import UUID

from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import NotAuthenticated, PermissionDenied
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import datetime_from_epoch

from .models import Role, SessionMobile
from .permissions import EstEtudiant
from .serializers import ConnexionSerializer, MeSerializer, SerializerStrict
from .throttles import LimiteConnexion
from .views import VuePublique, identifier_utilisateur

logger = logging.getLogger("pfe.audit.authentication")
_SESSION_CLAIM = "sid"


class RafraichissementMobileSerializer(SerializerStrict):
    refresh = serializers.CharField(max_length=2048, trim_whitespace=False, write_only=True)


class PaireMobileSerializer(serializers.Serializer):
    access = serializers.CharField()
    refresh = serializers.CharField()


def _identifiant_session(jeton):
    identifiant = jeton.get(_SESSION_CLAIM)
    if not isinstance(identifiant, str):
        raise NotAuthenticated
    try:
        return UUID(identifiant)
    except ValueError:
        raise NotAuthenticated from None


def _emettre_paire(session):
    refresh = RefreshToken.for_user(session.utilisateur)
    refresh[_SESSION_CLAIM] = str(session.pk)
    session.jti_rafraichissement = refresh[api_settings.JTI_CLAIM]
    session.expire_le = datetime_from_epoch(refresh["exp"])
    return {"access": str(refresh.access_token), "refresh": str(refresh)}


def _session_a_verrouiller(jeton_brut):
    """Valide le jeton, puis contrôle son unicité sous le verrou de la transaction."""
    try:
        refresh = RefreshToken(jeton_brut)
    except TokenError:
        raise NotAuthenticated from None

    identifiant = _identifiant_session(refresh)
    session = SessionMobile.objects.select_for_update().filter(pk=identifiant).first()
    if (
        session is None
        or session.revoquee_le is not None
        or session.expire_le <= timezone.now()
        or session.jti_rafraichissement != refresh[api_settings.JTI_CLAIM]
        or str(session.utilisateur_id) != str(refresh.get(api_settings.USER_ID_CLAIM))
    ):
        raise NotAuthenticated
    return session


def _exiger_role_etudiant(utilisateur):
    if utilisateur.role != Role.ETUDIANT:
        logger.warning("Authentification mobile refusée : rôle non autorisé.")
        raise PermissionDenied


class AuthentificationMobile(JWTAuthentication):
    """Un jeton d'accès est utilisable tant que sa session n'a pas été révoquée."""

    def get_user(self, validated_token):
        utilisateur = super().get_user(validated_token)
        if not SessionMobile.objects.filter(
            pk=_identifiant_session(validated_token),
            utilisateur=utilisateur,
            expire_le__gt=timezone.now(),
            revoquee_le__isnull=True,
        ).exists():
            raise NotAuthenticated
        return utilisateur


class VueMobilePublique(VuePublique):
    """Reçoit des identifiants ou un jeton de renouvellement, sans cookie de session."""

    parser_classes = [JSONParser]

    def get_authenticate_header(self, request):
        return "Bearer"


class MobileLoginView(VueMobilePublique):
    throttle_classes = [LimiteConnexion]

    @extend_schema(
        summary="Ouvrir une session étudiante mobile",
        request=ConnexionSerializer,
        responses={200: PaireMobileSerializer},
    )
    def post(self, request):
        serializer = ConnexionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        utilisateur = identifier_utilisateur(
            serializer.validated_data["email"], serializer.validated_data["password"]
        )
        _exiger_role_etudiant(utilisateur)
        session = SessionMobile(utilisateur=utilisateur)
        paire = _emettre_paire(session)
        session.save(force_insert=True)
        logger.info("Connexion mobile réussie (utilisateur %s).", utilisateur.pk)
        return Response(paire, headers={"Cache-Control": "no-store"})


class MobileRefreshView(VueMobilePublique):
    @extend_schema(
        summary="Renouveler une session mobile et remplacer le jeton de rafraîchissement",
        request=RafraichissementMobileSerializer,
        responses={200: PaireMobileSerializer},
    )
    def post(self, request):
        serializer = RafraichissementMobileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            session = _session_a_verrouiller(serializer.validated_data["refresh"])
            if not session.utilisateur.is_active:
                raise NotAuthenticated
            _exiger_role_etudiant(session.utilisateur)
            paire = _emettre_paire(session)
            session.save(update_fields=["jti_rafraichissement", "expire_le"])
        return Response(paire, headers={"Cache-Control": "no-store"})


class MobileLogoutView(VueMobilePublique):
    @extend_schema(
        summary="Révoquer une session mobile",
        request=RafraichissementMobileSerializer,
        responses={204: None},
    )
    def post(self, request):
        serializer = RafraichissementMobileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            session = _session_a_verrouiller(serializer.validated_data["refresh"])
            session.revoquee_le = timezone.now()
            session.save(update_fields=["revoquee_le"])
        logger.info("Déconnexion mobile (utilisateur %s).", session.utilisateur_id)
        return Response(status=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": "no-store"})


class MobileMeView(APIView):
    authentication_classes = [AuthentificationMobile]
    permission_classes = [IsAuthenticated, EstEtudiant]

    @extend_schema(summary="Étudiant de la session mobile courante", responses={200: MeSerializer})
    def get(self, request):
        return Response(MeSerializer(request.user).data, headers={"Cache-Control": "no-store"})
