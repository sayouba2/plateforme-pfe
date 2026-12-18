import uuid

import pytest


@pytest.fixture(autouse=True)
def isoler_cache_des_tests(request, settings):
    """Chaque test unitaire a son cache ; le MFA admin reste testé explicitement."""
    if request.node.get_closest_marker("integration") is None:
        settings.CACHES = {
            "default": {
                "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                "LOCATION": uuid.uuid4().hex,
            },
        }
    # Par défaut, les anciens tests F40/F45 testent sans enrôlement TOTP préalable ;
    # la configuration de production (DEBUG=False -> True) et l'exigence MFA sont
    # vérifiées explicitement dans test_mfa_profils_reset.py.
    settings.ADMIN_MFA_REQUIRED = False
