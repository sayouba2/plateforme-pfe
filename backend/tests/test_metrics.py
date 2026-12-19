"""Tests unitaires et de sécurité de la collecte Prometheus (/api/metrics)."""

import secrets

import pytest
from django.test import override_settings

from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement


@pytest.mark.django_db
def test_metrics_ferme_par_defaut_si_jeton_non_configure(client):
    with override_settings(METRICS_SCRAPE_TOKEN=""):
        reponse = client.get("/api/metrics")

    assert reponse.status_code == 404
    assert reponse["Cache-Control"] == "no-store"


@pytest.mark.django_db
def test_metrics_refuse_sans_jeton_ou_jeton_invalide(client):
    jeton_valide = secrets.token_hex(24)
    mauvais_jeton = secrets.token_hex(24)

    with override_settings(METRICS_SCRAPE_TOKEN=jeton_valide):
        assert client.get("/api/metrics").status_code == 404
        assert (
            client.get(
                "/api/metrics",
                HTTP_AUTHORIZATION=f"Bearer {mauvais_jeton}",
            ).status_code
            == 404
        )
        assert (
            client.get(
                "/api/metrics",
                HTTP_AUTHORIZATION=f"Token {jeton_valide}",
            ).status_code
            == 404
        )


@pytest.mark.django_db
def test_metrics_refuse_jeton_trop_court(client):
    jeton_court = secrets.token_hex(4)
    with override_settings(METRICS_SCRAPE_TOKEN=jeton_court):
        reponse = client.get("/api/metrics", HTTP_AUTHORIZATION=f"Bearer {jeton_court}")

    assert reponse.status_code == 404


@pytest.mark.django_db
def test_metrics_expose_compteurs_http_securite_et_audit_sans_pii(client):
    jeton_valide = secrets.token_hex(24)
    email_sensible = "victime.test@uca.ac.ma"

    client.get("/api/health/")
    client.get(f"/api/v1/offers?q={email_sensible}")
    client.get("/api/v1/route-inexistante-999999")
    enregistrer_evenement(
        action=ActionAudit.AUTH_ECHEC,
        resultat=ResultatAudit.REFUS,
        cible_type="auth",
    )

    with override_settings(METRICS_SCRAPE_TOKEN=jeton_valide):
        reponse = client.get("/api/metrics", HTTP_AUTHORIZATION=f"Bearer {jeton_valide}")

    assert reponse.status_code == 200
    assert reponse["Cache-Control"] == "no-store"
    assert "text/plain" in reponse["Content-Type"]

    corps = reponse.content.decode("utf-8")
    assert "pfe_http_requests_total" in corps
    assert 'route="/api/health"' in corps
    assert 'route="unmatched"' in corps
    assert "pfe_http_request_duration_seconds_bucket" in corps
    assert 'pfe_security_http_refusals_total{route="/api/v1/offers",status_code="401"}' in corps
    assert 'pfe_audit_events_total{action="auth_echec",resultat="refus"}' in corps
    assert email_sensible not in corps
    assert "route-inexistante-999999" not in corps
    assert jeton_valide not in corps
    assert 'route="/api/metrics"' not in corps


def test_metrics_helpers_et_multiproc(monkeypatch, tmp_path):
    from apps.core.metrics import generer_metriques_prometheus, normaliser_methode

    assert normaliser_methode("get") == "GET"
    assert normaliser_methode("CUSTOM_VERB") == "OTHER"
    assert normaliser_methode(None) == "OTHER"

    monkeypatch.setenv("PROMETHEUS_MULTIPROC_DIR", str(tmp_path))
    contenu, content_type = generer_metriques_prometheus()
    assert isinstance(contenu, bytes)
    assert "text/plain" in content_type


def test_gunicorn_hooks_multiproc(monkeypatch, tmp_path):
    import importlib.util
    from pathlib import Path
    from types import SimpleNamespace

    conf_path = Path(__file__).resolve().parents[1] / "config" / "gunicorn.conf.py"
    spec = importlib.util.spec_from_file_location("pfe_gunicorn_conf", conf_path)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(module)

    monkeypatch.delenv("PROMETHEUS_MULTIPROC_DIR", raising=False)
    module.on_starting(None)
    module.child_exit(None, SimpleNamespace(pid=4242))

    stale = tmp_path / "counter_1.db"
    stale.write_bytes(b"stale")
    monkeypatch.setenv("PROMETHEUS_MULTIPROC_DIR", str(tmp_path))
    module.on_starting(None)
    assert not stale.exists()

    appels: list[int] = []
    monkeypatch.setattr(module.multiprocess, "mark_process_dead", appels.append)
    module.child_exit(None, SimpleNamespace(pid=4242))
    assert appels == [4242]
