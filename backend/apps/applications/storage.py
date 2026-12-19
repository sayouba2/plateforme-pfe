"""Validation stricte et stockage privé des CV PDF (R7, ASVS V5, AS-ETU04).

Aucune confiance n'est accordée à l'extension ni à l'en-tête Content-Type du client :
- lecture bornée à 5 Mo + 1 octet pour éviter l'épuisement mémoire ;
- vérification de la signature réelle ``%PDF-1.`` / ``%PDF-2.``, structure ``obj``/``endobj``
  et marqueur final ``%%EOF`` ;
- rejet des directives PDF actives dangereuses (``/JavaScript``, ``/JS``, ``/Launch``) ;
- nom de stockage régénéré en UUID pur (aucun path traversal possible) dans un répertoire privé.
"""

import hashlib
import re
from pathlib import Path, PurePosixPath, PureWindowsPath
from uuid import uuid4

from django.conf import settings

from .exceptions import CvInvalide
from .models import MAX_TAILLE_CV_OCTETS

_CLE_CV_VALIDE = re.compile(r"^cv/[0-9a-f]{32}\.pdf$")
_SIGNATURE_PDF = re.compile(rb"^%PDF-[12]\.\d[\r\n]")
_DIRECTIVES_ACTIVES_INTERDITES = (
    b"/JavaScript",
    b"/JS ",
    b"/JS\n",
    b"/JS\r",
    b"/JS(",
    b"/Launch",
)


def assainir_nom_affichage_cv(nom_brut: str | None) -> str:
    """Ne conserve qu'un nom de fichier simple et sûr pour l'affichage uniquement."""
    brut = (nom_brut or "cv.pdf").replace("\x00", "")
    nom = PurePosixPath(PureWindowsPath(brut).name).name
    nom = re.sub(r"[^A-Za-z0-9À-ÖØ-öø-ÿ._ -]", "_", nom).strip(" .")
    if not nom:
        nom = "cv.pdf"
    if not nom.lower().endswith(".pdf"):
        nom = f"{nom[:140]}.pdf"
    return nom[:150]


def valider_pdf_cv(fichier) -> tuple[bytes, str, str]:
    """Valide un fichier CV envoyé et retourne ``(contenu, nom_affichage, sha256)``."""
    if fichier is None:
        raise CvInvalide("Un fichier CV au format PDF est obligatoire.")

    taille_declaree = getattr(fichier, "size", None)
    if taille_declaree is not None and taille_declaree > MAX_TAILLE_CV_OCTETS:
        raise CvInvalide("Le fichier CV dépasse la taille maximale autorisée de 5 Mo.")

    contenu = fichier.read(MAX_TAILLE_CV_OCTETS + 1)
    if not contenu:
        raise CvInvalide("Le fichier CV est vide.")
    if len(contenu) > MAX_TAILLE_CV_OCTETS:
        raise CvInvalide("Le fichier CV dépasse la taille maximale autorisée de 5 Mo.")

    if not _SIGNATURE_PDF.match(contenu[:16]):
        raise CvInvalide("Le fichier envoyé n'est pas un document PDF valide.")

    queue = contenu[-2048:]
    if b"%%EOF" not in queue or b"obj" not in contenu or b"endobj" not in contenu:
        raise CvInvalide("La structure du document PDF est incomplète ou invalide.")

    for directive in _DIRECTIVES_ACTIVES_INTERDITES:
        if directive in contenu:
            raise CvInvalide("Le document PDF contient des actions actives non autorisées.")

    nom_affichage = assainir_nom_affichage_cv(getattr(fichier, "name", "cv.pdf"))
    empreinte = hashlib.sha256(contenu).hexdigest()
    return contenu, nom_affichage, empreinte


def _racine_privee() -> Path:
    racine = Path(settings.PRIVATE_MEDIA_ROOT).resolve()
    racine.mkdir(parents=True, exist_ok=True)
    return racine


def _chemin_securise(cle: str) -> Path:
    if not _CLE_CV_VALIDE.fullmatch(cle):
        raise ValueError("Clé de stockage CV invalide.")
    racine = _racine_privee()
    cible = (racine / cle).resolve()
    if not cible.is_relative_to(racine):
        raise ValueError("Chemin de stockage hors racine privée.")
    return cible


def enregistrer_cv_prive(contenu: bytes) -> str:
    """Enregistre les octets PDF sous un nom UUID généré par le serveur."""
    cle = f"cv/{uuid4().hex}.pdf"
    cible = _chemin_securise(cle)
    cible.parent.mkdir(parents=True, exist_ok=True)
    cible.write_bytes(contenu)
    return cle


def lire_cv_prive(cle: str) -> bytes:
    """Lit un CV stocké depuis le répertoire privé uniquement."""
    cible = _chemin_securise(cle)
    return cible.read_bytes()


def supprimer_cv_prive(cle: str) -> None:
    """Nettoie un fichier CV privé (ex. en cas de rollback transactionnel)."""
    try:
        cible = _chemin_securise(cle)
        cible.unlink(missing_ok=True)
    except (ValueError, OSError):
        return
