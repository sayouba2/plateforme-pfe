import hmac

from django.conf import settings
from django.http import HttpRequest, HttpResponse, HttpResponseNotFound
from django.views.decorators.http import require_GET
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response

from .metrics import generer_metriques_prometheus

_MIN_METRICS_TOKEN_LENGTH = 16


@extend_schema(summary="État du service", responses={200: OpenApiTypes.OBJECT})
@api_view(["GET"])
@authentication_classes([])
# Exception justifiée : sonde de supervision, publique par conception, sans aucune donnée.
@permission_classes([AllowAny])  # nosemgrep: drf-allowany-a-justifier
def health(request: Request) -> Response:
    """Sonde utilisée par Docker, la pipeline et le monitoring. Ne renvoie aucune donnée."""
    return Response({"status": "ok"})


@require_GET
def metrics(request: HttpRequest) -> HttpResponse:
    """Point de collecte Prometheus interne, fermé par défaut (404) sans jeton Bearer valide."""
    jeton_attendu = getattr(settings, "METRICS_SCRAPE_TOKEN", "").strip()
    if len(jeton_attendu) < _MIN_METRICS_TOKEN_LENGTH:
        reponse = HttpResponseNotFound()
        reponse["Cache-Control"] = "no-store"
        return reponse

    entete = request.META.get("HTTP_AUTHORIZATION", "")
    prefixe = "Bearer "
    if not entete.startswith(prefixe):
        reponse = HttpResponseNotFound()
        reponse["Cache-Control"] = "no-store"
        return reponse

    jeton_fourni = entete[len(prefixe) :].strip()
    if not hmac.compare_digest(jeton_fourni, jeton_attendu):
        reponse = HttpResponseNotFound()
        reponse["Cache-Control"] = "no-store"
        return reponse

    contenu, content_type = generer_metriques_prometheus()
    reponse = HttpResponse(contenu, content_type=content_type)
    reponse["Cache-Control"] = "no-store"
    return reponse
