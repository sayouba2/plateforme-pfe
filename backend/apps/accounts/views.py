"""Parcours d'authentification web (F01, F02).

Session Django par cookie ``HttpOnly`` ; aucun jeton dans ``localStorage``.
Les routes publiques vérifient explicitement le CSRF, car DRF ne le fait que
pour une requête déjà authentifiée.
"""

import logging
import secrets

from django.conf import settings
from django.contrib.auth import get_user_model, login, logout, update_session_auth_hash
from django.contrib.auth.hashers import check_password, make_password
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement

from .exceptions import (
    CompteInactif,
    EmailTuteurDejaUtilise,
    IdentifiantsInvalides,
    MfaDejaActif,
    MfaRequis,
)
from .mfa import construire_uri_otpauth, generer_secret_totp
from .models import Entreprise, ProfilTuteur, Role
from .permissions import (
    EstAdministrateurSansMfa,
    EstCompteActif,
    EstEncadrantAcademique,
    EstEtudiant,
    EstResponsableEntrepriseValidee,
    EstTuteurEntreprise,
)
from .serializers import (
    ChangementMotDePasseSerializer,
    CodeMfaSerializer,
    ConfirmationReinitialisationSerializer,
    ConfirmationSerializer,
    ConnexionSerializer,
    CreationTuteurEntrepriseSerializer,
    DemandeReinitialisationSerializer,
    InscriptionEntrepriseSerializer,
    InscriptionEtudiantSerializer,
    MeSerializer,
    MfaConfirmReponseSerializer,
    MfaSetupReponseSerializer,
    MfaSetupRequeteSerializer,
    MfaStatutSerializer,
    MfaVerifyReponseSerializer,
    ProfilEditionSerializer,
    ProfilLectureSerializer,
    TuteurEntrepriseSerializer,
)
from .services import (
    MESSAGE_INSCRIPTION,
    MESSAGE_REINITIALISATION,
    activer_mfa_totp,
    changer_mot_de_passe,
    confirmer_adresse,
    confirmer_reinitialisation_mot_de_passe,
    demander_reinitialisation_mot_de_passe,
    inscrire_etudiant,
    inscrire_responsable_entreprise,
    mettre_a_jour_profil,
    verifier_mfa_session,
)
from .throttles import (
    LimiteConfirmation,
    LimiteConnexion,
    LimiteInscription,
    LimiteMfa,
    LimiteReinitialisation,
)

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
        request.session["session_epoch"] = utilisateur.session_epoch
        request.session["mfa_verifie"] = False
        logger.info("Connexion réussie (utilisateur %s).", utilisateur.pk)
        return Response(MeSerializer(utilisateur).data, headers={"Cache-Control": "no-store"})


def _exiger_mfa_si_administrateur(request) -> None:
    """Impose le MFA vérifié aux administrateurs sur les mutations de profil / mot de passe."""
    utilisateur = request.user
    if utilisateur.role != Role.ADMINISTRATEUR:
        return
    if (utilisateur.mfa_actif or settings.ADMIN_MFA_REQUIRED) and not request.session.get(
        "mfa_verifie"
    ):
        raise MfaRequis


class MonCompteView(APIView):
    permission_classes = [IsAuthenticated, EstCompteActif]

    @extend_schema(summary="Utilisateur de la session courante", responses={200: MeSerializer})
    def get(self, request):
        reponse = Response(MeSerializer(request.user).data)
        reponse["Cache-Control"] = "no-store"
        return reponse


class MonCompteEtudiantView(MonCompteView):
    permission_classes = [IsAuthenticated, EstEtudiant]


class MonCompteEncadrantView(MonCompteView):
    """Vérification serveur d'accès à l'espace encadrant académique (ENC-01, AS-ENC01)."""

    permission_classes = [IsAuthenticated, EstEncadrantAcademique]


class MonCompteTuteurView(MonCompteView):
    """Vérification serveur d'accès à l'espace tuteur entreprise."""

    permission_classes = [IsAuthenticated, EstTuteurEntreprise]


class TuteursEntrepriseView(APIView):
    """GET/POST /api/v1/company/tutors — Gestion des tuteurs de l'entreprise (F25, R4)."""

    permission_classes = [IsAuthenticated, EstResponsableEntrepriseValidee]
    parser_classes = [JSONParser]

    @extend_schema(
        summary="Lister les tuteurs rattachés à mon entreprise",
        responses={200: TuteurEntrepriseSerializer(many=True)},
    )
    def get(self, request):
        entreprise = Entreprise.objects.get(responsable=request.user)
        tuteurs = (
            ProfilTuteur.objects.select_related("utilisateur")
            .filter(entreprise=entreprise)
            .order_by("-cree_le", "-id")
        )
        return Response(
            {"results": TuteurEntrepriseSerializer(tuteurs, many=True).data},
            headers={"Cache-Control": "no-store"},
        )

    @extend_schema(
        summary="Créer un compte tuteur rattaché à mon entreprise",
        request=CreationTuteurEntrepriseSerializer,
        responses={201: TuteurEntrepriseSerializer},
    )
    def post(self, request):
        serializer = CreationTuteurEntrepriseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        donnees = serializer.validated_data
        entreprise = Entreprise.objects.get(responsable=request.user)
        try:
            with transaction.atomic():
                if User.objects.filter(email__iexact=donnees["email"]).exists():
                    raise EmailTuteurDejaUtilise
                tuteur = User.objects.create_user(
                    username=donnees["email"],
                    email=donnees["email"],
                    password=donnees["password"],
                    first_name=donnees["first_name"],
                    last_name=donnees["last_name"],
                    role=Role.TUTEUR_ENTREPRISE,
                    is_active=True,
                    en_attente_confirmation=False,
                    email_verifie_le=timezone.now(),
                )
                profil_tuteur = ProfilTuteur.objects.create(
                    utilisateur=tuteur,
                    entreprise=entreprise,
                    poste=donnees.get("poste", ""),
                )
                enregistrer_evenement(
                    action=ActionAudit.GESTION_TUTEUR,
                    resultat=ResultatAudit.SUCCES,
                    acteur=request.user,
                    cible_type="tuteur_entreprise",
                    cible_id=tuteur.pk,
                    details={"operation": "creation", "entreprise_id": entreprise.pk},
                )
        except IntegrityError as exc:
            raise EmailTuteurDejaUtilise from exc
        return Response(
            TuteurEntrepriseSerializer(profil_tuteur).data,
            status=status.HTTP_201_CREATED,
            headers={"Cache-Control": "no-store"},
        )


class MonProfilView(APIView):
    """Consultation et édition du profil personnel (F03, ADM-02, ENC-02, AS-ADM03)."""

    permission_classes = [IsAuthenticated, EstCompteActif]
    parser_classes = [JSONParser]

    @extend_schema(
        summary="Consulter son profil personnel",
        responses={200: ProfilLectureSerializer},
    )
    def get(self, request):
        serializer = ProfilLectureSerializer(request.user, context={"request": request})
        return Response(serializer.data, headers={"Cache-Control": "no-store"})

    @extend_schema(
        summary="Mettre à jour les champs autorisés de son profil personnel",
        request=ProfilEditionSerializer,
        responses={200: ProfilLectureSerializer},
    )
    def patch(self, request):
        _exiger_mfa_si_administrateur(request)
        serializer = ProfilEditionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        utilisateur = mettre_a_jour_profil(
            request.user,
            first_name=serializer.validated_data["first_name"],
            last_name=serializer.validated_data["last_name"],
        )
        lecture = ProfilLectureSerializer(utilisateur, context={"request": request})
        return Response(lecture.data, headers={"Cache-Control": "no-store"})


class ChangerMotDePasseView(APIView):
    """Changement de mot de passe authentifié avec révocation des autres sessions (F03)."""

    permission_classes = [IsAuthenticated, EstCompteActif]
    parser_classes = [JSONParser]

    @extend_schema(
        summary="Changer son mot de passe et révoquer les autres sessions",
        request=ChangementMotDePasseSerializer,
        responses={204: None},
    )
    def post(self, request):
        _exiger_mfa_si_administrateur(request)
        serializer = ChangementMotDePasseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        mfa_verifie = bool(request.session.get("mfa_verifie", False))
        utilisateur = changer_mot_de_passe(
            request.user,
            mot_de_passe_actuel=serializer.validated_data["current_password"],
            nouveau_mot_de_passe=serializer.validated_data["new_password"],
        )
        # Maintient uniquement la session courante ; toutes les autres sont révoquées.
        update_session_auth_hash(request, utilisateur)
        request.session["session_epoch"] = utilisateur.session_epoch
        request.session["mfa_verifie"] = mfa_verifie
        return Response(status=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": "no-store"})


@method_decorator(csrf_protect, name="dispatch")
class DemandeReinitialisationView(VuePublique):
    """Initie une récupération de mot de passe (F05, ADM-03, AS-ADM04) sans énumération."""

    parser_classes = [JSONParser]
    throttle_classes = [LimiteReinitialisation]

    @extend_schema(
        summary="Demander un lien de réinitialisation de mot de passe",
        request=DemandeReinitialisationSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        serializer = DemandeReinitialisationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        demander_reinitialisation_mot_de_passe(serializer.validated_data["email"])
        return Response(
            {"detail": MESSAGE_REINITIALISATION},
            status=status.HTTP_200_OK,
            headers={"Cache-Control": "no-store"},
        )


@method_decorator(csrf_protect, name="dispatch")
class ConfirmationReinitialisationView(VuePublique):
    """Consomme un lien F05 à usage unique et révoque toutes les sessions antérieures."""

    parser_classes = [JSONParser]
    throttle_classes = [LimiteConfirmation]

    @extend_schema(
        summary="Réinitialiser le mot de passe via un jeton temporaire",
        request=ConfirmationReinitialisationSerializer,
        responses={204: None},
    )
    def post(self, request):
        serializer = ConfirmationReinitialisationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        confirmer_reinitialisation_mot_de_passe(
            serializer.validated_data["token"],
            serializer.validated_data["new_password"],
        )
        return Response(status=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": "no-store"})


class MfaStatutView(APIView):
    """Consulte l'état du second facteur de la session administrateur (ADM-01)."""

    permission_classes = [IsAuthenticated, EstAdministrateurSansMfa]

    @extend_schema(
        summary="Consulter l'état MFA de l'administrateur connecté",
        responses={200: MfaStatutSerializer},
    )
    def get(self, request):
        utilisateur = request.user
        donnees = {
            "mfa_actif": bool(utilisateur.mfa_actif),
            "mfa_verifie": bool(request.session.get("mfa_verifie") is True),
            "mfa_requis": bool(utilisateur.mfa_actif or settings.ADMIN_MFA_REQUIRED),
            "codes_secours_restants": len(utilisateur.mfa_codes_secours or []),
        }
        return Response(donnees, headers={"Cache-Control": "no-store"})


class MfaSetupView(APIView):
    """Génère un secret TOTP temporaire en session avant confirmation (ADM-01)."""

    permission_classes = [IsAuthenticated, EstAdministrateurSansMfa]
    parser_classes = [JSONParser]
    throttle_classes = [LimiteMfa]

    @extend_schema(
        summary="Initier la configuration MFA TOTP d'un administrateur",
        request=MfaSetupRequeteSerializer,
        responses={200: MfaSetupReponseSerializer},
    )
    def post(self, request):
        serializer = MfaSetupRequeteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if request.user.mfa_actif:
            raise MfaDejaActif
        secret = generer_secret_totp()
        request.session["mfa_setup_secret"] = secret
        uri = construire_uri_otpauth(secret, request.user.email)
        return Response(
            {"secret": secret, "otpauth_uri": uri},
            headers={"Cache-Control": "no-store"},
        )


class MfaConfirmView(APIView):
    """Active définitivement le MFA après vérification d'un premier code TOTP (ADM-01)."""

    permission_classes = [IsAuthenticated, EstAdministrateurSansMfa]
    parser_classes = [JSONParser]
    throttle_classes = [LimiteMfa]

    @extend_schema(
        summary="Confirmer et activer le MFA TOTP administrateur",
        request=CodeMfaSerializer,
        responses={200: MfaConfirmReponseSerializer},
    )
    def post(self, request):
        serializer = CodeMfaSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        secret_temporaire = str(request.session.get("mfa_setup_secret", ""))
        codes_secours = activer_mfa_totp(
            request.user,
            secret_temporaire=secret_temporaire,
            code=serializer.validated_data["code"],
        )
        request.session.pop("mfa_setup_secret", None)
        # Rotation d'identifiant de session après élévation vers une session MFA vérifiée.
        request.session.cycle_key()
        request.session["mfa_verifie"] = True
        request.session["session_epoch"] = request.user.session_epoch
        return Response(
            {
                "mfa_actif": True,
                "mfa_verifie": True,
                "recovery_codes": codes_secours,
            },
            headers={"Cache-Control": "no-store"},
        )


class MfaVerifyView(APIView):
    """Vérifie le second facteur TOTP ou un code de secours sur une session admin (AS-ADM01)."""

    permission_classes = [IsAuthenticated, EstAdministrateurSansMfa]
    parser_classes = [JSONParser]
    throttle_classes = [LimiteMfa]

    @extend_schema(
        summary="Valider le second facteur TOTP ou un code de secours",
        request=CodeMfaSerializer,
        responses={200: MfaVerifyReponseSerializer},
    )
    def post(self, request):
        serializer = CodeMfaSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        methode = verifier_mfa_session(request.user, code=serializer.validated_data["code"])
        request.session.cycle_key()
        request.session["mfa_verifie"] = True
        request.session["session_epoch"] = request.user.session_epoch
        return Response(
            {"mfa_actif": True, "mfa_verifie": True, "methode": methode},
            headers={"Cache-Control": "no-store"},
        )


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
