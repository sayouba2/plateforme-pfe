"""Parcours administratif de validation des comptes entreprise (F40, #45, AS-ADM02, AS-ADM05).

Seul un administrateur actif accède à ces routes ; le rôle métier administrateur
n'accorde aucun privilège technique Django (`is_staff`, `is_superuser`).
"""

from django.contrib.auth import get_user_model
from django.db.models import Q
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement
from apps.core.pagination import PaginationStandard

from .models import Entreprise, Role
from .permissions import EstAdministrateur
from .serializers import (
    CreationEncadrantAdminSerializer,
    CreationEntrepriseAdminSerializer,
    CreationEtudiantAdminSerializer,
    SerializerStrict,
    _valider_texte_sans_controle,
)
from .services import (
    creer_encadrant_academique,
    creer_entreprise_par_admin,
    creer_etudiant_par_admin,
    desactiver_compte_utilisateur,
    initier_reinitialisation_par_admin,
    reactiver_compte_utilisateur,
    valider_compte_entreprise,
)
from .throttles import LimiteReinitialisation

User = get_user_model()


class EntrepriseResumeSerializer(serializers.ModelSerializer):
    ice_cle_valide = serializers.BooleanField(read_only=True, allow_null=True)

    class Meta:
        model = Entreprise
        fields = [
            "id",
            "nom",
            "secteur",
            "ville",
            "forme_juridique",
            "ice",
            "ice_cle_valide",
            "identifiant_fiscal",
            "registre_commerce",
            "adresse",
            "creee_le",
            "validee_le",
        ]
        read_only_fields = fields


class CompteEntrepriseAdminSerializer(serializers.ModelSerializer):
    """Champs minimaux pour l'examen administratif ; aucun secret ni droit Django."""

    entreprise = EntrepriseResumeSerializer(read_only=True)
    email_verifie = serializers.SerializerMethodField()
    pret_pour_validation = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "role",
            "is_active",
            "date_joined",
            "email_verifie",
            "pret_pour_validation",
            "entreprise",
        ]
        read_only_fields = fields

    def get_email_verifie(self, obj) -> bool:
        return bool(not obj.en_attente_confirmation and obj.email_verifie_le is not None)

    def get_pret_pour_validation(self, obj) -> bool:
        entreprise = getattr(obj, "entreprise", None)
        return bool(
            self.get_email_verifie(obj)
            and not obj.is_active
            and entreprise is not None
            and not entreprise.est_validee
        )


class FiltrePaginationAdminSerializer(SerializerStrict):
    page = serializers.IntegerField(min_value=1, required=False)
    page_size = serializers.IntegerField(min_value=1, required=False)


class ValidationCompteEntrepriseSerializer(SerializerStrict):
    """Exige une confirmation explicite de la cible ; rejette tout champ forgé."""

    confirmation = serializers.BooleanField(required=True)

    def validate_confirmation(self, valeur: bool) -> bool:
        if valeur is not True:
            raise serializers.ValidationError("La confirmation explicite de la cible est requise.")
        return valeur


class VueAdministrativeEntreprise(APIView):
    """Base des routes F40 : rôle administrateur actif et traçabilité des refus."""

    permission_classes = [IsAuthenticated, EstAdministrateur]
    action_audit_refus = ActionAudit.VALIDATION_ENTREPRISE

    def permission_denied(self, request, message=None, code=None):
        if request.user and request.user.is_authenticated:
            enregistrer_evenement(
                action=self.action_audit_refus,
                resultat=ResultatAudit.REFUS,
                acteur=request.user,
                cible_type="compte_entreprise",
                cible_id=self.kwargs.get("pk", ""),
                details={"motif": "role_non_autorise"},
            )
        super().permission_denied(request, message=message, code=code)


class ComptesEntrepriseEnAttenteView(VueAdministrativeEntreprise):
    action_audit_refus = ActionAudit.CONSULTATION_ENTREPRISES_ATTENTE

    @extend_schema(
        summary="Lister les comptes entreprise en attente de validation (paginé)",
        responses={200: CompteEntrepriseAdminSerializer(many=True)},
    )
    def get(self, request):
        filtre = FiltrePaginationAdminSerializer(data=request.query_params)
        filtre.is_valid(raise_exception=True)

        queryset = (
            User.objects.select_related("entreprise")
            .filter(
                role=Role.RESPONSABLE_ENTREPRISE,
                is_active=False,
                entreprise__isnull=False,
                entreprise__validee_le__isnull=True,
            )
            .order_by("date_joined", "id")
        )
        pagination = PaginationStandard()
        page = pagination.paginate_queryset(queryset, request, view=self)
        donnees = CompteEntrepriseAdminSerializer(page, many=True).data
        reponse = pagination.get_paginated_response(donnees)
        reponse["Cache-Control"] = "no-store"

        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_ENTREPRISES_ATTENTE,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="compte_entreprise",
            details={"resultats": len(donnees)},
        )
        return reponse


class ValiderCompteEntrepriseView(VueAdministrativeEntreprise):
    parser_classes = [JSONParser]
    action_audit_refus = ActionAudit.VALIDATION_ENTREPRISE

    @extend_schema(
        summary="Valider un compte responsable entreprise (action dédiée atomique)",
        request=ValidationCompteEntrepriseSerializer,
        responses={200: CompteEntrepriseAdminSerializer},
    )
    def post(self, request, pk: int):
        serializer = ValidationCompteEntrepriseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        compte = valider_compte_entreprise(compte_id=pk, administrateur=request.user)
        return Response(
            CompteEntrepriseAdminSerializer(compte).data,
            headers={"Cache-Control": "no-store"},
        )


class UtilisateurAdminSerializer(serializers.ModelSerializer):
    """Champs minimaux pour la gestion F43 : aucun secret ni privilège technique Django."""

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "role",
            "is_active",
            "mfa_actif",
            "date_joined",
        ]
        read_only_fields = fields


class FiltreUtilisateursAdminSerializer(SerializerStrict):
    role = serializers.ChoiceField(choices=Role.choices, required=False)
    is_active = serializers.ChoiceField(choices=["true", "false"], required=False)
    q = serializers.CharField(
        required=False, allow_blank=True, max_length=100, trim_whitespace=False
    )
    page = serializers.IntegerField(min_value=1, required=False)
    page_size = serializers.IntegerField(min_value=1, required=False)

    def validate_q(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="la recherche")


class ListeUtilisateursAdminView(VueAdministrativeEntreprise):
    """Liste paginée et filtrable des comptes utilisateurs métier (F43, ADM-08, AS-ADM09)."""

    action_audit_refus = ActionAudit.CONSULTATION_UTILISATEURS

    @extend_schema(
        summary="Lister les comptes utilisateurs (paginé et filtrable)",
        responses={200: UtilisateurAdminSerializer(many=True)},
    )
    def get(self, request):
        filtre = FiltreUtilisateursAdminSerializer(data=request.query_params)
        filtre.is_valid(raise_exception=True)
        params = filtre.validated_data

        queryset = User.objects.filter(is_staff=False, is_superuser=False).order_by(
            "-date_joined", "id"
        )
        if "role" in params:
            queryset = queryset.filter(role=params["role"])
        if "is_active" in params:
            queryset = queryset.filter(is_active=(params["is_active"] == "true"))
        if params.get("q"):
            terme = params["q"]
            queryset = queryset.filter(
                Q(email__icontains=terme)
                | Q(first_name__icontains=terme)
                | Q(last_name__icontains=terme)
            )

        pagination = PaginationStandard()
        page = pagination.paginate_queryset(queryset, request, view=self)
        donnees = UtilisateurAdminSerializer(page, many=True).data
        reponse = pagination.get_paginated_response(donnees)
        reponse["Cache-Control"] = "no-store"

        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_UTILISATEURS,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="compte",
            details={"resultats": len(donnees)},
        )
        return reponse


class DesactiverUtilisateurAdminView(VueAdministrativeEntreprise):
    """Désactive un compte utilisateur et révoque immédiatement ses sessions (ADM-08, AS-ADM09)."""

    parser_classes = [JSONParser]
    action_audit_refus = ActionAudit.DESACTIVATION_COMPTE

    @extend_schema(
        summary="Désactiver un compte utilisateur avec confirmation explicite",
        request=ValidationCompteEntrepriseSerializer,
        responses={200: UtilisateurAdminSerializer},
    )
    def post(self, request, pk: int):
        serializer = ValidationCompteEntrepriseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        compte = desactiver_compte_utilisateur(compte_id=pk, administrateur=request.user)
        return Response(
            UtilisateurAdminSerializer(compte).data,
            headers={"Cache-Control": "no-store"},
        )


class ReinitialiserMotDePasseAdminView(VueAdministrativeEntreprise):
    """Envoie un lien F05 à l'adresse enregistrée de la cible sans exposer le lien (ADM-09)."""

    parser_classes = [JSONParser]
    throttle_classes = [LimiteReinitialisation]
    action_audit_refus = ActionAudit.REINITIALISATION_MOT_DE_PASSE

    @extend_schema(
        summary="Initier la réinitialisation du mot de passe d'un utilisateur",
        request=ValidationCompteEntrepriseSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request, pk: int):
        serializer = ValidationCompteEntrepriseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cible = initier_reinitialisation_par_admin(compte_id=pk, administrateur=request.user)
        return Response(
            {
                "detail": (
                    "Un lien de réinitialisation a été envoyé à l'adresse enregistrée du compte."
                ),
                "user_id": cible.pk,
            },
            headers={"Cache-Control": "no-store"},
        )


class EncadrantResumeSerializer(serializers.ModelSerializer):
    """Identité minimale d'un encadrant actif pour la liste d'affectation."""

    class Meta:
        model = User
        fields = ["id", "first_name", "last_name", "email"]
        read_only_fields = fields


class AdminEncadrantsView(VueAdministrativeEntreprise):
    """GET/POST /api/v1/admin/supervisors — Liste et création d'encadrants académiques."""

    parser_classes = [JSONParser]
    action_audit_refus = ActionAudit.CREATION_ENCADRANT

    @extend_schema(
        summary="Lister les encadrants académiques actifs éligibles à une affectation",
        responses={200: EncadrantResumeSerializer(many=True)},
    )
    def get(self, request):
        filtre = FiltrePaginationAdminSerializer(data=request.query_params)
        filtre.is_valid(raise_exception=True)

        queryset = User.objects.filter(
            role=Role.ENCADRANT_ACADEMIQUE,
            is_active=True,
        ).order_by("last_name", "first_name", "id")
        pagination = PaginationStandard()
        page = pagination.paginate_queryset(queryset, request, view=self)
        donnees = EncadrantResumeSerializer(page, many=True).data
        reponse = pagination.get_paginated_response(donnees)
        reponse["Cache-Control"] = "no-store"
        return reponse

    @extend_schema(
        summary="Créer un compte encadrant académique (@uca.ac.ma)",
        request=CreationEncadrantAdminSerializer,
        responses={201: UtilisateurAdminSerializer},
    )
    def post(self, request):
        serializer = CreationEncadrantAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        compte = creer_encadrant_academique(
            donnees=serializer.validated_data,
            administrateur=request.user,
        )
        return Response(
            UtilisateurAdminSerializer(compte).data,
            status=status.HTTP_201_CREATED,
            headers={"Cache-Control": "no-store"},
        )


class CreerEtudiantAdminView(VueAdministrativeEntreprise):
    """POST /api/v1/admin/students — Crée un compte étudiant (@uca.ac.ma) par admin."""

    parser_classes = [JSONParser]
    action_audit_refus = ActionAudit.CREATION_ETUDIANT

    @extend_schema(
        summary="Créer manuellement un compte étudiant (@uca.ac.ma)",
        request=CreationEtudiantAdminSerializer,
        responses={201: UtilisateurAdminSerializer},
    )
    def post(self, request):
        serializer = CreationEtudiantAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        compte = creer_etudiant_par_admin(
            donnees=serializer.validated_data,
            administrateur=request.user,
        )
        return Response(
            UtilisateurAdminSerializer(compte).data,
            status=status.HTTP_201_CREATED,
            headers={"Cache-Control": "no-store"},
        )


class CreerEntrepriseAdminView(VueAdministrativeEntreprise):
    """POST /api/v1/admin/companies — Crée une entreprise validée et son responsable."""

    parser_classes = [JSONParser]
    action_audit_refus = ActionAudit.CREATION_ENTREPRISE

    @extend_schema(
        summary="Créer une entreprise validée et son compte responsable",
        request=CreationEntrepriseAdminSerializer,
        responses={201: UtilisateurAdminSerializer},
    )
    def post(self, request):
        serializer = CreationEntrepriseAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        compte = creer_entreprise_par_admin(
            donnees=serializer.validated_data,
            administrateur=request.user,
        )
        return Response(
            UtilisateurAdminSerializer(compte).data,
            status=status.HTTP_201_CREATED,
            headers={"Cache-Control": "no-store"},
        )


class ReactiverUtilisateurAdminView(VueAdministrativeEntreprise):
    """POST /api/v1/admin/users/<pk>/reactivate — Réactive un compte métier désactivé."""

    parser_classes = [JSONParser]
    action_audit_refus = ActionAudit.REACTIVATION_COMPTE

    @extend_schema(
        summary="Réactiver un compte utilisateur désactivé avec confirmation explicite",
        request=ValidationCompteEntrepriseSerializer,
        responses={200: UtilisateurAdminSerializer},
    )
    def post(self, request, pk: int):
        serializer = ValidationCompteEntrepriseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        compte = reactiver_compte_utilisateur(compte_id=pk, administrateur=request.user)
        return Response(
            UtilisateurAdminSerializer(compte).data,
            headers={"Cache-Control": "no-store"},
        )
