"""Consultation en lecture seule du journal d'audit (F45, AS-ADM02, AS-ADM08, AS-ADM13).

Seul ``GET`` est exposé (toute mutation renvoie ``405``). Chaque consultation est
journalisée une seule fois, après lecture du queryset, sans boucle récursive.
"""

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import EstAdministrateur
from apps.core.pagination import PaginationStandard

from .models import ActionAudit, EvenementAudit, ResultatAudit
from .serializers import EvenementAuditSerializer, FiltreAuditSerializer
from .services import enregistrer_evenement


class JournalAuditListView(APIView):
    permission_classes = [IsAuthenticated, EstAdministrateur]

    def permission_denied(self, request, message=None, code=None):
        if request.user and request.user.is_authenticated:
            enregistrer_evenement(
                action=ActionAudit.CONSULTATION_JOURNAL_AUDIT,
                resultat=ResultatAudit.REFUS,
                acteur=request.user,
                cible_type="journal_audit",
                details={"motif": "role_non_autorise"},
            )
        super().permission_denied(request, message=message, code=code)

    @extend_schema(
        summary="Consulter le journal d'audit (lecture seule, paginé)",
        parameters=[
            OpenApiParameter("action", str, required=False),
            OpenApiParameter("resultat", str, required=False),
            OpenApiParameter("acteur_id", int, required=False),
            OpenApiParameter("date_debut", str, required=False),
            OpenApiParameter("date_fin", str, required=False),
        ],
        responses={200: EvenementAuditSerializer(many=True)},
    )
    def get(self, request):
        filtre = FiltreAuditSerializer(data=request.query_params)
        filtre.is_valid(raise_exception=True)
        criteres = filtre.validated_data

        queryset = EvenementAudit.objects.all()
        if "action" in criteres:
            queryset = queryset.filter(action=criteres["action"])
        if "resultat" in criteres:
            queryset = queryset.filter(resultat=criteres["resultat"])
        if "acteur_id" in criteres:
            queryset = queryset.filter(acteur_id=criteres["acteur_id"])
        if "date_debut" in criteres:
            queryset = queryset.filter(horodate__gte=criteres["date_debut"])
        if "date_fin" in criteres:
            queryset = queryset.filter(horodate__lte=criteres["date_fin"])

        pagination = PaginationStandard()
        page = pagination.paginate_queryset(queryset, request, view=self)
        donnees = EvenementAuditSerializer(page, many=True).data
        reponse = pagination.get_paginated_response(donnees)
        reponse["Cache-Control"] = "no-store"

        # Trace la consultation après évaluation du queryset : aucune boucle récursive.
        filtres_traces = {
            cle: str(valeur)
            for cle, valeur in criteres.items()
            if cle not in ("page", "page_size")
        }
        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_JOURNAL_AUDIT,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="journal_audit",
            details=filtres_traces or {"portee": "tous"},
        )
        return reponse


class JournalAuditDetailView(APIView):
    permission_classes = [IsAuthenticated, EstAdministrateur]

    def permission_denied(self, request, message=None, code=None):
        if request.user and request.user.is_authenticated:
            enregistrer_evenement(
                action=ActionAudit.CONSULTATION_JOURNAL_AUDIT,
                resultat=ResultatAudit.REFUS,
                acteur=request.user,
                cible_type="journal_audit",
                details={"motif": "role_non_autorise"},
            )
        super().permission_denied(request, message=message, code=code)

    @extend_schema(
        summary="Consulter le détail d'un événement d'audit (lecture seule)",
        responses={200: EvenementAuditSerializer},
    )
    def get(self, request, pk: int):
        evenement = EvenementAudit.objects.filter(pk=pk).first()
        if evenement is None:
            raise NotFound
        donnees = EvenementAuditSerializer(evenement).data

        enregistrer_evenement(
            action=ActionAudit.CONSULTATION_JOURNAL_AUDIT,
            resultat=ResultatAudit.SUCCES,
            acteur=request.user,
            cible_type="evenement_audit",
            cible_id=evenement.pk,
        )
        return Response(donnees, headers={"Cache-Control": "no-store"})
