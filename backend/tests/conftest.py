import uuid

import pytest


@pytest.fixture(autouse=True)
def isoler_cache_des_tests(request, settings, tmp_path):
    """Chaque test unitaire a son cache et son stockage privé isolés."""
    if request.node.get_closest_marker("integration") is None:
        settings.CACHES = {
            "default": {
                "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                "LOCATION": uuid.uuid4().hex,
            },
        }
    settings.PRIVATE_MEDIA_ROOT = tmp_path / "private_media"
    # Par défaut, les anciens tests F40/F45 testent sans enrôlement TOTP préalable ;
    # la configuration de production (DEBUG=False -> True) et l'exigence MFA sont
    # vérifiées explicitement dans test_mfa_profils_reset.py.
    settings.ADMIN_MFA_REQUIRED = False
