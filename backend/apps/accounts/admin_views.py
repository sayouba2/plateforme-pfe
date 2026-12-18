"""Parcours administratif de validation des comptes entreprise (F40, #45, AS-ADM02, AS-ADM05).

Seul un administrateur actif accède à ces routes ; le rôle métier administrateur
n'accorde aucun privilège technique Django (`is_staff`, `is_superuser`).
"""

from django.contrib.auth import get_user_model
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement
from apps.core.pagination import PaginationStandard

from .models import Entreprise, Role
from .permissions import EstAdministrateur
from .serializers import SerializerStrict
from .services import valider_compte_entreprise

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
