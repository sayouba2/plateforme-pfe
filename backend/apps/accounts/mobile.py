"""Session JWT mobile : rotation et révocation contrôlées par session serveur."""

import logging
from uuid import UUID

from django.db import transaction
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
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

from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement
from apps.core.authentication import AuthentificationSession

from .exceptions import InscriptionEtudiantMobileRequise
from .models import ProfilEtudiant, Role, SessionMobile
from .permissions import EstEtudiant
from .serializers import (
    ChangementMotDePasseSerializer,
    ConnexionSerializer,
    InscriptionEtudiantSerializer,
    MeSerializer,
    ProfilEditionSerializer,
    ProfilEtudiantEditionSerializer,
    ProfilEtudiantLectureSerializer,
    SerializerStrict,
)
from .services import (
    MESSAGE_INSCRIPTION,
    changer_mot_de_passe,
    inscrire_etudiant,
    mettre_a_jour_profil,
)
from .throttles import LimiteConnexion, LimiteInscription
from .views import VuePublique, identifier_utilisateur

logger = logging.getLogger("pfe.audit.authentication")
_SESSION_CLAIM = "sid"
_EPOCH_CLAIM = "epoch"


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
    refresh[_EPOCH_CLAIM] = session.utilisateur.session_epoch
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
    session = (
        SessionMobile.objects.select_for_update()
        .select_related("utilisateur")
        .filter(pk=identifiant)
        .first()
    )
    epoch = refresh.get(_EPOCH_CLAIM)
    if (
        session is None
        or session.revoquee_le is not None
        or session.expire_le <= timezone.now()
        or session.jti_rafraichissement != refresh[api_settings.JTI_CLAIM]
        or str(session.utilisateur_id) != str(refresh.get(api_settings.USER_ID_CLAIM))
        or (epoch is not None and epoch != session.utilisateur.session_epoch)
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
        epoch = validated_token.get(_EPOCH_CLAIM)
        if epoch is not None and epoch != utilisateur.session_epoch:
            raise NotAuthenticated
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


class MobileInscriptionEtudiantView(VueMobilePublique):
    throttle_classes = [LimiteInscription]

    @extend_schema(
        summary="Créer un compte étudiant depuis l'application mobile",
        request=InscriptionEtudiantSerializer,
        responses={201: OpenApiTypes.OBJECT, 403: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        # Les navigateurs ajoutent ces en-têtes ; leur absence n'atteste pas un appareil.
        if "Origin" in request.headers or "Sec-Fetch-Site" in request.headers:
            logger.warning("Inscription étudiante refusée depuis le navigateur.")
            raise InscriptionEtudiantMobileRequise

        serializer = InscriptionEtudiantSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        inscrire_etudiant(serializer.validated_data)
        return Response(
            {"detail": MESSAGE_INSCRIPTION},
            status=status.HTTP_201_CREATED,
            headers={"Cache-Control": "no-store"},
        )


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


class MobileProfilView(APIView):
    """Consultation et édition du profil étudiant sur mobile (ETU-02 #94, AS-ETU02 #157)."""

    authentication_classes = [AuthentificationMobile]
    permission_classes = [IsAuthenticated, EstEtudiant]
    parser_classes = [JSONParser]

    @extend_schema(summary="Consulter son profil étudiant mobile", responses={200: MeSerializer})
    def get(self, request):
        return Response(MeSerializer(request.user).data, headers={"Cache-Control": "no-store"})

    @extend_schema(
        summary="Modifier les champs autorisés du profil étudiant mobile",
        request=ProfilEditionSerializer,
        responses={200: MeSerializer},
    )
    def patch(self, request):
        serializer = ProfilEditionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        utilisateur = mettre_a_jour_profil(
            request.user,
            first_name=serializer.validated_data["first_name"],
            last_name=serializer.validated_data["last_name"],
        )
        return Response(MeSerializer(utilisateur).data, headers={"Cache-Control": "no-store"})


class MobileChangerMotDePasseView(APIView):
    """Changement de mot de passe étudiant mobile avec révocation des autres sessions (#94)."""

    authentication_classes = [AuthentificationMobile]
    permission_classes = [IsAuthenticated, EstEtudiant]
    parser_classes = [JSONParser]

    @extend_schema(
        summary="Changer le mot de passe étudiant et renouveler uniquement la session courante",
        request=ChangementMotDePasseSerializer,
        responses={200: PaireMobileSerializer},
    )
    def post(self, request):
        serializer = ChangementMotDePasseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        session_id = _identifiant_session(request.auth)
        utilisateur = changer_mot_de_passe(
            request.user,
            mot_de_passe_actuel=serializer.validated_data["current_password"],
            nouveau_mot_de_passe=serializer.validated_data["new_password"],
            exclure_session_mobile_id=session_id,
        )
        with transaction.atomic():
            session = (
                SessionMobile.objects.select_for_update()
                .filter(pk=session_id, utilisateur=utilisateur, revoquee_le__isnull=True)
                .first()
            )
            if session is None:
                raise NotAuthenticated
            session.utilisateur = utilisateur
            paire = _emettre_paire(session)
            session.save(update_fields=["jti_rafraichissement", "expire_le"])
        return Response(paire, headers={"Cache-Control": "no-store"})


class MonProfilEtudiantView(APIView):
    """Consultation et édition du profil académique étudiant (Web session + Mobile JWT, F03)."""

    authentication_classes = [AuthentificationSession, AuthentificationMobile]
    permission_classes = [IsAuthenticated, EstEtudiant]
    parser_classes = [JSONParser]

    @extend_schema(
        summary="Consulter le profil académique et compétences de l'étudiant",
        responses={200: ProfilEtudiantLectureSerializer},
    )
    def get(self, request):
        donnees = ProfilEtudiantLectureSerializer.depuis_utilisateur(request.user)
        return Response(donnees, headers={"Cache-Control": "no-store"})

    @extend_schema(
        summary="Mettre à jour le profil académique et compétences de l'étudiant",
        request=ProfilEtudiantEditionSerializer,
        responses={200: ProfilEtudiantLectureSerializer},
    )
    def patch(self, request):
        serializer = ProfilEtudiantEditionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profil, _ = ProfilEtudiant.objects.get_or_create(utilisateur=request.user)
        champs_modifies = []
        for champ, valeur in serializer.validated_data.items():
            setattr(profil, champ, valeur)
            champs_modifies.append(champ)
        if champs_modifies:
            profil.save(update_fields=[*champs_modifies, "mise_a_jour_le"])
            enregistrer_evenement(
                action=ActionAudit.MODIFICATION_PROFIL,
                resultat=ResultatAudit.SUCCES,
                acteur=request.user,
                cible_type="profil_etudiant",
                cible_id=request.user.pk,
                details={"champs": sorted(champs_modifies)},
            )
        donnees = ProfilEtudiantLectureSerializer.depuis_utilisateur(request.user)
        return Response(donnees, headers={"Cache-Control": "no-store"})
