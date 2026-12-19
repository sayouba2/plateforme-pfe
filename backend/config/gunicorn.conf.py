"""Configuration Gunicorn de production (gthread + agrégation Prometheus multi-processus)."""

import os
from pathlib import Path

from prometheus_client import multiprocess

bind = "0.0.0.0:8000"
workers = int(os.environ.get("GUNICORN_WORKERS", "3"))
worker_class = "gthread"
threads = int(os.environ.get("GUNICORN_THREADS", "4"))
timeout = int(os.environ.get("GUNICORN_TIMEOUT", "60"))
# Conteneur durci en lecture seule (read_only: true) : pas de socket de contrôle local.
control_socket_disable = True


def on_starting(_server):
    dossier = os.environ.get("PROMETHEUS_MULTIPROC_DIR", "").strip()
    if not dossier:
        return
    chemin = Path(dossier)
    chemin.mkdir(parents=True, exist_ok=True)
    for fichier in chemin.glob("*.db"):
        fichier.unlink(missing_ok=True)


def child_exit(_server, worker):
    if os.environ.get("PROMETHEUS_MULTIPROC_DIR", "").strip():
        multiprocess.mark_process_dead(worker.pid)
