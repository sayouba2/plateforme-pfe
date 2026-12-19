"""Middleware d'instrumentation Prometheus pour l'API Django."""

import time

from .metrics import enregistrer_metrique_http, normaliser_route

_CHEMINS_EXCLUS = frozenset({"/api/metrics", "/api/metrics/"})


class MetriquesPrometheusMiddleware:
    """Mesure la latence, les codes HTTP et les refus 401/403/429 sans exposer de PII."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path_info in _CHEMINS_EXCLUS:
            return self.get_response(request)

        debut = time.perf_counter()
        statut = 500
        try:
            response = self.get_response(request)
            statut = response.status_code
            return response
        finally:
            duree = time.perf_counter() - debut
            enregistrer_metrique_http(
                methode=request.method,
                route=normaliser_route(request),
                statut=statut,
                duree_secondes=duree,
            )
