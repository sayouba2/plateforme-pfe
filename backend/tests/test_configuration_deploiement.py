import runpy

import pytest
from django.core.checks import Tags, run_checks
from django.core.exceptions import ImproperlyConfigured

from config import settings as configuration


def test_deploiement_refuse_cache_memoire():
    erreurs = run_checks(tags=[Tags.caches], include_deployment_checks=True)
    assert any(erreur.id == "core.E001" for erreur in erreurs)


def test_deploiement_accepte_configuration_redis(settings):
    settings.CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": "redis://localhost:6379/1",
        },
    }
    erreurs = run_checks(tags=[Tags.caches], include_deployment_checks=True)
    assert not any(erreur.id == "core.E001" for erreur in erreurs)


def test_confirmation_exige_https_en_production(monkeypatch):
    monkeypatch.setenv("DJANGO_DEBUG", "False")
    monkeypatch.setenv("PUBLIC_WEB_URL", "http://pfe.example.org")
    monkeypatch.setenv("DJANGO_EMAIL_BACKEND", "django.core.mail.backends.locmem.EmailBackend")

    with pytest.raises(ImproperlyConfigured, match="HTTPS hors développement"):
        runpy.run_path(configuration.__file__)


def test_confirmation_refuse_de_journaliser_les_liens(monkeypatch):
    monkeypatch.setenv("DJANGO_EMAIL_BACKEND", "django.core.mail.backends.console.EmailBackend")

    with pytest.raises(ImproperlyConfigured, match="backend e-mail console"):
        runpy.run_path(configuration.__file__)
