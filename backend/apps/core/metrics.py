"""Métriques Prometheus applicatives et de sécurité (zéro PII, cardinalité bornée)."""

import os
from pathlib import Path

from prometheus_client import (
    CONTENT_TYPE_LATEST,
    REGISTRY,
    CollectorRegistry,
    Counter,
    Histogram,
    generate_latest,
    multiprocess,
)

METHODES_AUTORISEES = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"})
STATUTS_SECURITE = frozenset({401, 403, 429})

PFE_HTTP_REQUESTS_TOTAL = Counter(
    "pfe_http_requests_total",
    "Nombre total de requêtes HTTP traitées par l'API Jôbizz.",
    ["method", "route", "status_class", "status_code"],
)

PFE_HTTP_REQUEST_DURATION_SECONDS = Histogram(
    "pfe_http_request_duration_seconds",
    "Durée de traitement des requêtes HTTP de l'API Jôbizz (secondes).",
    ["method", "route"],
    buckets=(0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
)

PFE_SECURITY_HTTP_REFUSALS_TOTAL = Counter(
    "pfe_security_http_refusals_total",
    "Refus HTTP de sécurité (401 non authentifié, 403 interdit, 429 débit limité).",
    ["status_code", "route"],
)

PFE_AUDIT_EVENTS_TOTAL = Counter(
    "pfe_audit_events_total",
    "Événements d'audit sécurité persistés par action et résultat.",
    ["action", "resultat"],
)


def normaliser_methode(methode: str | None) -> str:
    """Limite les libellés de méthode HTTP à une liste blanche fixe."""
    brute = (methode or "").upper()
    return brute if brute in METHODES_AUTORISEES else "OTHER"


def normaliser_route(request) -> str:
    """Retourne le motif de route Django (jamais l'URL brute ni de paramètres)."""
    match = getattr(request, "resolver_match", None)
    if match is None:
        return "unmatched"
    route = (match.route or match.url_name or "unmatched").strip("/")
    return f"/{route}"[:80] if route else "/"


def enregistrer_metrique_http(
    *,
    methode: str | None,
    route: str,
    statut: int,
    duree_secondes: float,
) -> None:
    """Enregistre les compteurs HTTP, latence et refus de sécurité."""
    methode_propre = normaliser_methode(methode)
    classe = f"{statut // 100}xx" if 100 <= statut <= 599 else "other"
    code = str(statut) if 100 <= statut <= 599 else "other"

    PFE_HTTP_REQUESTS_TOTAL.labels(
        method=methode_propre,
        route=route,
        status_class=classe,
        status_code=code,
    ).inc()
    PFE_HTTP_REQUEST_DURATION_SECONDS.labels(
        method=methode_propre,
        route=route,
    ).observe(max(duree_secondes, 0.0))

    if statut in STATUTS_SECURITE:
        PFE_SECURITY_HTTP_REFUSALS_TOTAL.labels(
            status_code=code,
            route=route,
        ).inc()


def enregistrer_metrique_audit(*, action: str, resultat: str) -> None:
    """Incrémente le compteur Prometheus d'événements d'audit."""
    PFE_AUDIT_EVENTS_TOTAL.labels(action=action, resultat=resultat).inc()


def generer_metriques_prometheus() -> tuple[bytes, str]:
    """Sérialise les métriques Prometheus (compatible mono et multi-processus Gunicorn)."""
    dossier_multiproc = os.environ.get("PROMETHEUS_MULTIPROC_DIR", "").strip()
    if dossier_multiproc and Path(dossier_multiproc).is_dir():
        registre = CollectorRegistry()
        multiprocess.MultiProcessCollector(registre)
        return generate_latest(registre), CONTENT_TYPE_LATEST
    return generate_latest(REGISTRY), CONTENT_TYPE_LATEST
