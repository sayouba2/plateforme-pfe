# syntax=docker/dockerfile:1

# --- Étape 1 : installation des dépendances (versions et hachages du uv.lock) ---
FROM python:3.14-slim AS dependances

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv

RUN pip install "uv==0.13.0"

WORKDIR /build
COPY pyproject.toml uv.lock ./
# --locked : refuse d'installer si le uv.lock ne correspond plus au pyproject.toml
RUN uv sync --locked --no-dev


# --- Étape 2 : image d'exécution minimale, sans installateur de paquets ---
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH"

# Correctifs de sécurité Debian (CVE-2026-150246 / CVE-2026-135901 sur shadow)
# avant la mise à jour de l'image de base python:3.14-slim.
RUN apt-get -o Acquire::Retries=3 update \
    && DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=3 install --yes --no-install-recommends \
        login.defs=1:4.17.5-0+deb13u1 \
        passwd=1:4.17.5-0+deb13u1 \
    && rm -rf /var/lib/apt/lists/*

# Les dépendances sont déjà installées dans /opt/venv par l'étape de construction.
# Retirer pip et le bootstrap ensurepip supprime aussi leurs bibliothèques embarquées,
# inutiles à l'exécution et auditées par Trivy (msgpack, setuptools, urllib3, etc.).
RUN python -m pip uninstall --yes pip \
    && python -c "import ensurepip, pathlib, shutil; shutil.rmtree(pathlib.Path(ensurepip.__file__).parent)"

# Utilisateur sans privilèges : le processus ne tourne jamais en root.
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin app

WORKDIR /app
COPY --from=dependances /opt/venv /opt/venv
# Le code reste la propriété de root : l'utilisateur « app » peut le lire, pas le modifier.
COPY . .

USER app
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health/', timeout=2)"]

CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "3"]
