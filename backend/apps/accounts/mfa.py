"""Double authentification TOTP conforme RFC 6238 / RFC 4226 (ADM-01, AS-ADM01).

Implémentation minimale sur la bibliothèque standard Python (aucune dépendance externe) :
- secret Base32 160 bits (CSPRNG ``secrets``) ;
- pas de temps 30 s, 6 chiffres, tolérance ±1 créneau avec anti-rejeu strict ;
- 8 codes de secours à usage unique stockés uniquement sous forme d'empreintes SHA-256.
"""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

PERIODE_TOTP = 30
CHIFFRES_TOTP = 6
FENETRE_DERIVE = 1
EMETTEUR_TOTP = "Plateforme PFE UCA"
NOMBRE_CODES_SECOURS = 8


def generer_secret_totp() -> str:
    """Génère un secret Base32 de 160 bits sans remplissage ``=``."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _decoder_secret_base32(secret: str) -> bytes:
    normalise = secret.strip().upper().replace(" ", "")
    padding = (-len(normalise)) % 8
    return base64.b32decode(normalise + ("=" * padding), casefold=True)


def calculer_code_totp(secret: str, *, creneau: int | None = None) -> str:
    """Calcule un code TOTP à 6 chiffres pour un créneau donné (RFC 6238, HMAC-SHA1)."""
    if creneau is None:
        creneau = int(time.time()) // PERIODE_TOTP
    cle = _decoder_secret_base32(secret)
    compteur = struct.pack(">Q", creneau)
    # RFC 6238 impose HMAC-SHA1 pour la compatibilité avec les applications TOTP standards.
    condensat = hmac.digest(cle, compteur, "sha1")
    decalage = condensat[-1] & 0x0F
    code_entier = struct.unpack(">I", condensat[decalage : decalage + 4])[0] & 0x7FFFFFFF
    return f"{code_entier % (10**CHIFFRES_TOTP):0{CHIFFRES_TOTP}d}"


def construire_uri_otpauth(secret: str, email: str) -> str:
    """Construit l'URI standard ``otpauth://totp/...`` pour enrôlement dans une app TOTP."""
    label = quote(f"{EMETTEUR_TOTP}:{email}")
    emetteur = quote(EMETTEUR_TOTP)
    return (
        f"otpauth://totp/{label}?secret={secret}&issuer={emetteur}"
        f"&algorithm=SHA1&digits={CHIFFRES_TOTP}&period={PERIODE_TOTP}"
    )


def verifier_code_totp(
    secret: str,
    code_saisi: str,
    *,
    dernier_creneau: int | None = None,
    horodatage: float | None = None,
) -> int | None:
    """Retourne le créneau validé si le code TOTP est correct et non rejoué, sinon ``None``."""
    nettoye = code_saisi.strip().replace(" ", "")
    if not secret or len(nettoye) != CHIFFRES_TOTP or not nettoye.isdigit():
        return None
    instant = time.time() if horodatage is None else horodatage
    creneau_courant = int(instant) // PERIODE_TOTP
    for decalage in range(-FENETRE_DERIVE, FENETRE_DERIVE + 1):
        creneau = creneau_courant + decalage
        if creneau < 0:
            continue
        if dernier_creneau is not None and creneau <= dernier_creneau:
            continue
        attendu = calculer_code_totp(secret, creneau=creneau)
        if hmac.compare_digest(attendu, nettoye):
            return creneau
    return None


def hacher_code_secours(code: str) -> str:
    normalise = code.strip().upper().replace("-", "").replace(" ", "")
    return hashlib.sha256(normalise.encode("utf-8")).hexdigest()


def generer_codes_secours() -> tuple[list[str], list[str]]:
    """Retourne ``(codes_en_clair, empreintes_sha256)`` ; seuls les hachages sont persistés."""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    codes_clair: list[str] = []
    empreintes: list[str] = []
    for _ in range(NOMBRE_CODES_SECOURS):
        part1 = "".join(secrets.choice(alphabet) for _ in range(4))
        part2 = "".join(secrets.choice(alphabet) for _ in range(4))
        code = f"{part1}-{part2}"
        codes_clair.append(code)
        empreintes.append(hacher_code_secours(code))
    return codes_clair, empreintes


def consommer_code_secours(empreintes: list[str], code_saisi: str) -> tuple[bool, list[str]]:
    """Vérifie et consomme un code de secours en temps constant sur toute la liste."""
    if not empreintes:
        return False, []
    cible = hacher_code_secours(code_saisi)
    indice_trouve: int | None = None
    for idx, empreinte in enumerate(empreintes):
        if hmac.compare_digest(str(empreinte), cible):
            indice_trouve = idx
    if indice_trouve is None:
        return False, list(empreintes)
    restants = [e for idx, e in enumerate(empreintes) if idx != indice_trouve]
    return True, restants
