"""Validation et stockage privé des rapports de stage PDF (F13, R7, ASVS V5)."""

import re
from pathlib import Path
from uuid import uuid4

from django.conf import settings

from apps.applications.exceptions import CvInvalide
from apps.applications.storage import valider_pdf_cv

from .exceptions import RapportInvalide

_CLE_RAPPORT_VALIDE = re.compile(r"^reports/[0-9a-f]{32}\.pdf$")


def valider_pdf_rapport(fichier) -> tuple[bytes, str, str]:
    """Vérifie la signature %PDF, la structure, l'absence d'actions actives et la taille <= 5 Mo."""
    try:
        return valider_pdf_cv(fichier)
    except CvInvalide as exc:
        raise RapportInvalide(str(exc.detail)) from None


def _racine_privee() -> Path:
    racine = Path(settings.PRIVATE_MEDIA_ROOT).resolve()
    racine.mkdir(parents=True, exist_ok=True)
    return racine


def _chemin_rapport_securise(cle: str) -> Path:
    if not _CLE_RAPPORT_VALIDE.fullmatch(cle):
        raise ValueError("Clé de stockage rapport invalide.")
    racine = _racine_privee()
    cible = (racine / cle).resolve()
    if not cible.is_relative_to(racine):
        raise ValueError("Chemin de stockage hors racine privée.")
    return cible


def enregistrer_rapport_prive(contenu: bytes) -> str:
    """Enregistre les octets PDF sous un identifiant UUID pur généré par le serveur."""
    cle = f"reports/{uuid4().hex}.pdf"
    cible = _chemin_rapport_securise(cle)
    cible.parent.mkdir(parents=True, exist_ok=True)
    cible.write_bytes(contenu)
    return cle


def lire_rapport_prive(cle: str) -> bytes:
    """Lit un rapport stocké depuis le répertoire privé uniquement."""
    return _chemin_rapport_securise(cle).read_bytes()


def supprimer_rapport_prive(cle: str) -> None:
    """Nettoie un fichier rapport en cas d'échec transactionnel."""
    try:
        _chemin_rapport_securise(cle).unlink(missing_ok=True)
    except (ValueError, OSError):
        return
