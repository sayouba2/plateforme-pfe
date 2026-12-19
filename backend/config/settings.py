"""
Configuration Django de la plateforme de gestion des stages / PFE.

Règle : aucune valeur sensible ou propre à un environnement n'est écrite ici.
Elles viennent de variables d'environnement (fichier .env en local, jamais commité ;
variables du conteneur ou de la CI ailleurs). Voir config.local.example à la racine du dépôt.
"""

from datetime import timedelta
from pathlib import Path
from tempfile import gettempdir
from urllib.parse import urlsplit

import environ
from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.core.validators import URLValidator

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env()
_FICHIER_ENV = BASE_DIR.parent / ".env"
if env.bool("DJANGO_READ_DOT_ENV", default=False) and _FICHIER_ENV.exists():
    environ.Env.read_env(_FICHIER_ENV)

# --- Base -------------------------------------------------------------------

SECRET_KEY = env("DJANGO_SECRET_KEY")  # obligatoire : l'application refuse de démarrer sans
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=[])

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "drf_spectacular",
    "apps.core",
    "apps.accounts",
    "apps.audit",
    "apps.offers",
    "apps.applications",
    "apps.internships",
    "apps.assistant",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "apps.core.middleware.MetriquesPrometheusMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    # PostgreSQL via Docker Compose ; SQLite par défaut pour les tests et le développement rapide.
    "default": env.db("DATABASE_URL", default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}"),
}

# --- Authentification ---------------------------------------------------------

AUTH_USER_MODEL = "accounts.User"

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",  # recommandé par l'OWASP
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 12},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# Session web (décision D10) : 8 heures, cookie non lisible par JavaScript.
SESSION_COOKIE_AGE = env.int("DJANGO_SESSION_COOKIE_AGE", default=8 * 60 * 60)
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"
# Un échec CSRF renvoie le format d'erreur JSON de l'API, sans détail technique.
CSRF_FAILURE_VIEW = "apps.core.exceptions.csrf_failure"

# Inscription étudiante (F01) : le lien de confirmation pointe vers le client web.
CONFIRMATION_TOKEN_TTL = env.int("CONFIRMATION_TOKEN_TTL_SECONDS", default=24 * 60 * 60)
# Récupération de mot de passe (F05) : 30 minutes (ASVS V6.4).
PASSWORD_RESET_TOKEN_TTL = env.int("PASSWORD_RESET_TOKEN_TTL_SECONDS", default=30 * 60)
# MFA TOTP administrateur obligatoire hors développement (ADM-01 / AS-ADM01 / PRD §8).
ADMIN_MFA_REQUIRED = env.bool("DJANGO_ADMIN_MFA_REQUIRED", default=not DEBUG)
# Candidatures & fichiers privés (F11, R2, R7, ASVS V5).
MAX_ACTIVE_APPLICATIONS = env.int("MAX_ACTIVE_APPLICATIONS", default=10)
_DEFAULT_PRIVATE_MEDIA = (
    str(BASE_DIR / "var" / "private_media")
    if DEBUG
    else str(Path(gettempdir()) / "pfe_private_media")
)
PRIVATE_MEDIA_ROOT = Path(env("DJANGO_PRIVATE_MEDIA_ROOT", default=_DEFAULT_PRIVATE_MEDIA))
DATA_UPLOAD_MAX_MEMORY_SIZE = 6 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 6 * 1024 * 1024
# Politique dédiée à l'assistant réglementaire RAG (F04, F44, AS-ADM10..12, D5).
# Seuils distincts des 5 Mo de CV/rapports afin de borner l'extraction et l'inférence.
RAG_MAX_DOCUMENT_BYTES = env.int("RAG_MAX_DOCUMENT_BYTES", default=512 * 1024)
RAG_MAX_DOCUMENT_CHARS = env.int("RAG_MAX_DOCUMENT_CHARS", default=50_000)
RAG_MAX_FRAGMENTS_PER_DOCUMENT = env.int("RAG_MAX_FRAGMENTS_PER_DOCUMENT", default=80)
RAG_MAX_QUESTION_CHARS = env.int("RAG_MAX_QUESTION_CHARS", default=500)
RAG_MAX_RESPONSE_CHARS = env.int("RAG_MAX_RESPONSE_CHARS", default=2000)
RAG_MAX_CONCURRENT_REQUESTS = env.int("RAG_MAX_CONCURRENT_REQUESTS", default=4)
RAG_OLLAMA_BASE_URL = env("RAG_OLLAMA_BASE_URL", default="")
RAG_OLLAMA_MODEL = env("RAG_OLLAMA_MODEL", default="llama3.2:3b")
RAG_OLLAMA_TIMEOUT_SECONDS = env.int("RAG_OLLAMA_TIMEOUT_SECONDS", default=15)
# Assistant IA OpenAI (F22 matching candidat & suggestions d'offres étudiant, décision D21).
# Anonymisation PII obligatoire avant tout envoi et liste blanche stricte sur api.openai.com.
OPENAI_API_KEY = env("OPENAI_API_KEY", default="")
OPENAI_MODEL = env("OPENAI_MODEL", default="gpt-4o-mini")
OPENAI_BASE_URL = env("OPENAI_BASE_URL", default="https://api.openai.com")
OPENAI_TIMEOUT_SECONDS = env.int("OPENAI_TIMEOUT_SECONDS", default=20)
# Point de collecte Prometheus interne (/api/metrics) : désactivé (404) tant que vide.
METRICS_SCRAPE_TOKEN = env("DJANGO_METRICS_SCRAPE_TOKEN", default="")

# Par défaut, aucun e-mail n'est réellement envoyé (tests et développement isolé).
EMAIL_BACKEND = env(
    "DJANGO_EMAIL_BACKEND",
    default="django.core.mail.backends.locmem.EmailBackend",
)
EMAIL_HOST = env("DJANGO_EMAIL_HOST", default="localhost")
EMAIL_HOST_USER = env("DJANGO_EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = env("DJANGO_EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_SSL = env.bool("DJANGO_EMAIL_USE_SSL", default=False)
EMAIL_USE_TLS = env.bool("DJANGO_EMAIL_USE_TLS", default=not EMAIL_USE_SSL)
EMAIL_PORT = env.int("DJANGO_EMAIL_PORT", default=465 if EMAIL_USE_SSL else 587)
EMAIL_TIMEOUT = env.int("DJANGO_EMAIL_TIMEOUT", default=10)
EMAIL_FILE_PATH = env("DJANGO_EMAIL_FILE_PATH", default=None)
DEFAULT_FROM_EMAIL = env("DJANGO_DEFAULT_FROM_EMAIL", default="ne-pas-repondre@uca.ac.ma")

if EMAIL_BACKEND == "django.core.mail.backends.console.EmailBackend":
    raise ImproperlyConfigured(
        "Le backend e-mail console journalise les liens de confirmation. "
        "Utilisez le backend filebased avec une boîte locale privée."
    )
if EMAIL_BACKEND == "django.core.mail.backends.filebased.EmailBackend" and not EMAIL_FILE_PATH:
    raise ImproperlyConfigured(
        "DJANGO_EMAIL_FILE_PATH doit désigner une boîte de réception locale."
    )

_public_web_url = env("PUBLIC_WEB_URL", default=None)
if _public_web_url is None:
    if not DEBUG and EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend":
        raise ImproperlyConfigured(
            "PUBLIC_WEB_URL doit être définie pour l'envoi SMTP en production."
        )
    _public_web_url = "http://localhost:5173" if DEBUG else "https://localhost:5173"

PUBLIC_WEB_URL = _public_web_url.rstrip("/")
try:
    URLValidator(schemes=["http", "https"] if DEBUG else ["https"])(PUBLIC_WEB_URL)
    _url_web = urlsplit(PUBLIC_WEB_URL)
    if _url_web.username is not None or "?" in PUBLIC_WEB_URL or "#" in PUBLIC_WEB_URL:
        raise ValidationError("Composant d'URL non autorisé.")
except (ValidationError, ValueError):
    raise ImproperlyConfigured(
        "PUBLIC_WEB_URL doit être une URL absolue, en HTTPS hors développement, "
        "sans identifiants, paramètre de requête ni fragment."
    ) from None

# --- API REST -----------------------------------------------------------------

REST_FRAMEWORK = {
    # Refus par défaut : un endpoint public doit le déclarer explicitement (AllowAny),
    # ce qui est signalé par la règle Semgrep « drf-allowany-a-justifier ».
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "apps.core.authentication.AuthentificationSession",
    ],
    # API JSON uniquement (ASVS V4.1 / V13.4) : désactive le BrowsableAPIRenderer HTML.
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.PaginationStandard",
    "PAGE_SIZE": 20,
    # Limitation de débit (OWASP API4). CACHE_URL active le cache partagé Redis.
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": env("DJANGO_THROTTLE_ANON", default="60/min"),
        "user": env("DJANGO_THROTTLE_USER", default="300/min"),
        "inscription": env("DJANGO_THROTTLE_INSCRIPTION", default="5/hour"),
        "confirmation": env("DJANGO_THROTTLE_CONFIRMATION", default="10/min"),
        "connexion": env("DJANGO_THROTTLE_CONNEXION", default="5/min"),
        "mfa": env("DJANGO_THROTTLE_MFA", default="5/min"),
        "reset": env("DJANGO_THROTTLE_RESET", default="5/hour"),
        "rag_query": env("DJANGO_THROTTLE_RAG_QUERY", default="20/min"),
        "rag_ingest": env("DJANGO_THROTTLE_RAG_INGEST", default="10/hour"),
        "ia_matching": env("DJANGO_THROTTLE_IA_MATCHING", default="20/min"),
        "ia_suggestions": env("DJANGO_THROTTLE_IA_SUGGESTIONS", default="10/min"),
    },
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    # Format d'erreur commun : 422 pour une saisie invalide, 401 sans session.
    "EXCEPTION_HANDLER": "apps.core.exceptions.gestionnaire_exceptions",
    # L'IP cliente vient du proxy de confiance (Nginx), jamais d'un en-tête libre.
    "NUM_PROXIES": env.int("DJANGO_NUM_PROXIES", default=1),
}

# Les vues mobiles déclarent leur authentification JWT séparément des vues web.
# Algorithme, émetteur et audience épinglés explicitement (ASVS V9.1 / V9.2).
SIMPLE_JWT = {
    "ALGORITHM": "HS256",
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=1),
    "ISSUER": "plateforme-pfe",
    "AUDIENCE": "plateforme-pfe-mobile",
}

# Sans CACHE_URL : développement à un seul processus et tests unitaires uniquement.
# Compose et les tests d'intégration fournissent un Redis partagé entre les workers.
_CACHE_URL = env("CACHE_URL", default="")
if _CACHE_URL:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": _CACHE_URL,
            "KEY_PREFIX": "pfe",
            "OPTIONS": {
                "password": env("REDIS_PASSWORD", default=None),
                "socket_connect_timeout": 2,
                "socket_timeout": 2,
            },
        },
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "pfe-local",
        },
    }

# Documentation de l'API (schéma OpenAPI + Swagger) : désactivée par défaut,
# activée en développement et pour le DAST dans la pipeline.
API_DOCS_ENABLED = env.bool("DJANGO_API_DOCS_ENABLED", default=False)
_URL_PUBLIQUE_API = env("DJANGO_API_PUBLIC_URL", default="")

SPECTACULAR_SETTINGS = {
    "TITLE": "API Plateforme de gestion des stages / PFE",
    "VERSION": "0.1.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SERVERS": [{"url": _URL_PUBLIQUE_API}] if _URL_PUBLIQUE_API else [],
    "ENUM_NAME_OVERRIDES": {
        "FormeJuridiqueEnum": "apps.accounts.models.FormeJuridique",
        "StatutCandidatureEnum": "apps.applications.models.StatutCandidature",
        "StatutConventionEnum": "apps.internships.models.StatutConvention",
        "StatutStageEnum": "apps.internships.models.StatutStage",
        "TypeRapportEnum": "apps.internships.models.TypeRapport",
        "StatutDocumentRagEnum": "apps.assistant.models.StatutDocumentRag",
        "FormatDocumentRagEnum": "apps.assistant.models.FormatDocumentRag",
    },
}

CORS_ALLOWED_ORIGINS = env.list("DJANGO_CORS_ALLOWED_ORIGINS", default=[])
CSRF_TRUSTED_ORIGINS = env.list("DJANGO_CSRF_TRUSTED_ORIGINS", default=[])

# --- Sécurité HTTP (vérifiée par « manage.py check --deploy » dans la pipeline) ---

SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

# L'API est servie derrière Nginx, qui termine TLS et transmet X-Forwarded-Proto.
# Ne jamais exposer Django directement à Internet avec ce réglage.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = env.bool("DJANGO_SECURE_SSL_REDIRECT", default=False)
# Collecte Prometheus interne sur le réseau Docker privé (bloquée en 404 par Nginx en façade).
SECURE_REDIRECT_EXEMPT = [r"^api/metrics$"]
SECURE_HSTS_SECONDS = env.int("DJANGO_SECURE_HSTS_SECONDS", default=0)
SECURE_HSTS_INCLUDE_SUBDOMAINS = SECURE_HSTS_SECONDS > 0

# Exception assumée : pas d'inscription du domaine à la liste HSTS preload des navigateurs
# (inscription difficile à annuler, inutile pour un projet académique).
SILENCED_SYSTEM_CHECKS = ["security.W021"]

# --- Divers -------------------------------------------------------------------

LANGUAGE_CODE = "fr-fr"
TIME_ZONE = "Africa/Casablanca"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# Conservation cible du journal d'audit (PRD §12, loi 09-08, AS-ADM13).
AUDIT_RETENTION_YEARS = env.int("DJANGO_AUDIT_RETENTION_YEARS", default=5)

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "simple": {"format": "{asctime} {levelname} {name} {message}", "style": "{"},
    },
    "handlers": {
        "console": {"class": "logging.StreamHandler", "formatter": "simple"},
    },
    "root": {"handlers": ["console"], "level": env("DJANGO_LOG_LEVEL", default="INFO")},
    "loggers": {
        # Événements de sécurité (hôte invalide, échec CSRF…) : à centraliser (Loki) en phase 2.
        "django.security": {"handlers": ["console"], "level": "WARNING", "propagate": False},
        "pfe.audit.authentication": {"level": "INFO", "propagate": True},
        "pfe.audit.offers": {"level": "INFO", "propagate": True},
    },
}
