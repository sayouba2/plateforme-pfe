"""Client OpenAI durci : liste blanche HTTPS stricte, anonymisation PII et JSON borné.

Conformément à la décision D21 (ARCHITECTURE.md), aux règles RULES.md §9 et aux risques
OWASP LLM 2026 / API7 :
- Aucun appel vers un hôte autre que ``api.openai.com`` en HTTPS vérifié (anti-SSRF) ;
- Aucune clé dans le code ni dans les logs ;
- Anonymisation / masquage PII systématique avant tout envoi vers OpenAI (loi 09-08) ;
- Séparation stricte prompt système / données délimitées ; aucun outil ni accès écriture ;
- Validation stricte du schéma JSON en sortie (échec fermé en 503).
"""

import http.client
import json
import re
import ssl
import zlib
from collections.abc import Iterable
from urllib.parse import urlsplit

from django.conf import settings

from .exceptions import (
    AssistantDelaiDepasse,
    AssistantIndisponible,
    OpenAiNonConfigure,
)

HOTE_OPENAI_AUTORISES = frozenset({"api.openai.com"})
MAX_OCTETS_FLUX_PDF = 65_536
MAX_TOTAL_OCTETS_PDF_DECOMPRESSE = 262_144
MAX_CARACTERES_CV_EXTRAIT = 4_000
MAX_CARACTERES_REPONSE_OPENAI = 32_768

_MOTIFS_ANONYMISATION: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[EMAIL]"),
    (re.compile(r"(?:\+212|00212|\+33|0033|\b0)[1-9](?:[\s.-]?\d){8,11}\b"), "[TELEPHONE]"),
    (
        re.compile(r"\b(?:CIN|CNI)(?:[:#-]\s*|\s+)[A-Z]{1,2}\d{4,6}\b", re.IGNORECASE),
        "[IDENTIFIANT]",
    ),
    (
        re.compile(r"\b(?:apog[ée]e|cne|massar)(?:[:#-]\s*|\s+)[A-Z0-9]{5,14}\b", re.IGNORECASE),
        "[ID]",
    ),
    (re.compile(r"\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b"), "[IBAN]"),
    (re.compile(r"https?://\S+|www\.\S+", re.IGNORECASE), "[LIEN]"),
    (
        re.compile(
            r"\b(?:n[ée]e?\s+le|date\s+de\s+naissance)(?:[:\-]\s*|\s+)"
            r"\d{1,4}[/\-.]\d{1,2}[/\-.]\d{2,4}\b",
            re.IGNORECASE,
        ),
        "[DATE_NAISSANCE]",
    ),
)

_REGEX_FLUX_PDF = re.compile(rb"stream\r?\n(.*?)\r?\nendstream", re.DOTALL)
_REGEX_CHAINE_PDF = re.compile(rb"\((?:\\.|[^\\()])*\)")
_REGEX_HEX_PDF = re.compile(rb"<([0-9A-Fa-f]{4,})>")


def _nettoyer_controles(texte: str) -> str:
    return "".join(
        ch for ch in texte if ch in ("\n", "\t") or (ord(ch) >= 32 and ord(ch) != 127)
    )


def anonymiser_pour_openai(
    texte: str,
    *,
    identifiants_connus: Iterable[str] = (),
    limite_caracteres: int = 3_000,
) -> str:
    """Masque toutes les PII connues et heuristiques avant tout envoi vers OpenAI."""
    propre = _nettoyer_controles(texte or "")
    for identifiant in identifiants_connus:
        terme = (identifiant or "").strip()
        if len(terme) >= 2:
            propre = re.sub(re.escape(terme), "[CANDIDAT]", propre, flags=re.IGNORECASE)
        for morceau in re.split(r"[\s@._-]+", terme):
            if len(morceau) >= 3:
                propre = re.sub(
                    rf"\b{re.escape(morceau)}\b",
                    "[CANDIDAT]",
                    propre,
                    flags=re.IGNORECASE,
                )

    for motif, remplacement in _MOTIFS_ANONYMISATION:
        propre = motif.sub(remplacement, propre)

    propre = re.sub(r"[ \t]+", " ", propre)
    propre = re.sub(r"\n{3,}", "\n\n", propre).strip()
    return propre[:limite_caracteres]


def _decoder_chaine_pdf(brut: bytes) -> str:
    interieur = brut[1:-1]
    sortie = bytearray()
    i = 0
    longueur = len(interieur)
    while i < longueur:
        octet = interieur[i]
        if octet == 0x5C and i + 1 < longueur:
            suivant = interieur[i + 1]
            correspondances = {ord("n"): 10, ord("r"): 13, ord("t"): 9}
            sortie.append(correspondances.get(suivant, suivant))
            i += 2
        else:
            sortie.append(octet)
            i += 1
    return sortie.decode("latin-1", errors="ignore")


def extraire_texte_pdf_securise(contenu_pdf: bytes) -> str:
    """Extrait le texte d'un CV PDF de façon bornée (résistant aux zip-bombs)."""
    morceaux: list[str] = []
    total_decompresse = 0

    for correspondance in _REGEX_FLUX_PDF.finditer(contenu_pdf):
        if total_decompresse >= MAX_TOTAL_OCTETS_PDF_DECOMPRESSE:
            break
        flux_brut = correspondance.group(1)
        donnees = flux_brut
        try:
            decompresseur = zlib.decompressobj()
            donnees_decomp = decompresseur.decompress(flux_brut, MAX_OCTETS_FLUX_PDF)
            if donnees_decomp:
                donnees = donnees_decomp
                total_decompresse += len(donnees_decomp)
        except zlib.error:
            total_decompresse += min(len(flux_brut), MAX_OCTETS_FLUX_PDF)
            donnees = flux_brut[:MAX_OCTETS_FLUX_PDF]

        if b"BT" not in donnees and b"Tj" not in donnees and b"TJ" not in donnees:
            continue

        for chaine in _REGEX_CHAINE_PDF.findall(donnees):
            texte = _decoder_chaine_pdf(chaine).strip()
            if texte:
                morceaux.append(texte)
        for hex_brut in _REGEX_HEX_PDF.findall(donnees):
            if len(hex_brut) % 2 == 0:
                try:
                    brut = bytes.fromhex(hex_brut.decode("ascii"))
                    texte_hex = brut.decode("utf-16-be", errors="ignore").strip()
                    if any(ch.isalpha() for ch in texte_hex):
                        morceaux.append(texte_hex)
                except ValueError:
                    continue

        if sum(len(m) for m in morceaux) >= MAX_CARACTERES_CV_EXTRAIT:
            break

    return _nettoyer_controles(" ".join(morceaux))[:MAX_CARACTERES_CV_EXTRAIT].strip()


def _valider_base_url_openai() -> tuple[str, int, str]:
    base_url = (getattr(settings, "OPENAI_BASE_URL", "") or "https://api.openai.com").strip()
    analyse = urlsplit(base_url)
    if (
        analyse.scheme != "https"
        or not analyse.hostname
        or analyse.username is not None
        or analyse.password is not None
        or analyse.query
        or analyse.fragment
    ):
        raise AssistantIndisponible("Configuration OpenAI invalide (HTTPS strict requis).")
    hote = analyse.hostname.lower()
    if hote not in HOTE_OPENAI_AUTORISES:
        raise AssistantIndisponible("Hôte OpenAI non autorisé par la politique de sécurité.")
    port = analyse.port or 443
    if port != 443:
        raise AssistantIndisponible("Port OpenAI non autorisé.")
    prefixe = analyse.path.rstrip("/")
    return hote, port, f"{prefixe}/v1/chat/completions"


def appeler_openai_json(
    *,
    prompt_systeme: str,
    contenu_utilisateur: str,
    max_tokens: int = 700,
) -> tuple[str, str]:
    """Appelle l'API OpenAI Chat Completions en mode JSON strict (aucun outil, zéro PII)."""
    cle_api = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
    if not cle_api:
        raise OpenAiNonConfigure

    modele = (getattr(settings, "OPENAI_MODEL", "") or "gpt-4o-mini").strip()
    timeout = max(3, int(getattr(settings, "OPENAI_TIMEOUT_SECONDS", 20)))
    hote, port, chemin = _valider_base_url_openai()

    charge = json.dumps(
        {
            "model": modele,
            "temperature": 0.2,
            "max_tokens": max_tokens,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": prompt_systeme},
                {"role": "user", "content": contenu_utilisateur},
            ],
        },
        ensure_ascii=False,
    ).encode("utf-8")

    contexte_tls = ssl.create_default_context()
    connexion = http.client.HTTPSConnection(hote, port=port, timeout=timeout, context=contexte_tls)
    try:
        connexion.request(
            "POST",
            chemin,
            body=charge,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {cle_api}",
                "Accept": "application/json",
            },
        )
        reponse = connexion.getresponse()
        corps_brut = reponse.read(MAX_CARACTERES_REPONSE_OPENAI + 1)
    except TimeoutError as exc:
        raise AssistantDelaiDepasse from exc
    except (OSError, http.client.HTTPException, ssl.SSLError) as exc:
        raise AssistantIndisponible from exc
    finally:
        connexion.close()

    if reponse.status != 200 or len(corps_brut) > MAX_CARACTERES_REPONSE_OPENAI:
        raise AssistantIndisponible

    try:
        donnees = json.loads(corps_brut.decode("utf-8"))
        choix = donnees["choices"][0]
        contenu = choix["message"]["content"]
        modele_retourne = str(donnees.get("model") or modele)[:64]
    except (UnicodeDecodeError, json.JSONDecodeError, KeyError, IndexError, TypeError) as exc:
        raise AssistantIndisponible from exc

    if not isinstance(contenu, str) or not contenu.strip():
        raise AssistantIndisponible
    return contenu, modele_retourne
