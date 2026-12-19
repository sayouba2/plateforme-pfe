"""Service partagé d'écriture d'audit (F45, R9, AS-ADM13).

Toutes les valeurs issues du contexte sont assainies avant enregistrement :
- aucune clé sensible (mot de passe, jeton, cookie, secret MFA, contenu de CV/rapport) ;
- aucun caractère de contrôle (``\\r``, ``\\n``, ``\\x00``…) pour prévenir l'injection de logs ;
- acteur, rôle et horodatage toujours fixés par le serveur.
"""

import re

from apps.core.metrics import enregistrer_metrique_audit

from .models import ActionAudit, EvenementAudit, ResultatAudit

_MOTS_CLES_INTERDITS = (
    "password",
    "mot_de_passe",
    "passwd",
    "secret",
    "token",
    "jeton",
    "cookie",
    "session",
    "authorization",
    "csrf",
    "mfa",
    "otp",
    "cv_content",
    "contenu_cv",
    "contenu_rapport",
    "lien_recuperation",
)

_CARACTERES_CONTROLE = re.compile(r"[\x00-\x1f\x7f]+")
_MAX_CLES_DETAILS = 10
_MAX_LONGUEUR_VALEUR = 200


def nettoyer_texte_audit(valeur: object, longueur_max: int = _MAX_LONGUEUR_VALEUR) -> str:
    """Supprime les caractères de contrôle (anti-CRLF) et borne la longueur."""
    texte = _CARACTERES_CONTROLE.sub(" ", str(valeur)).strip()
    return texte[:longueur_max]


def _est_cle_sensible(cle: str) -> bool:
    normalisee = cle.strip().lower()
    return any(interdit in normalisee for interdit in _MOTS_CLES_INTERDITS)


def _assainir_details(details: dict | None) -> dict:
    if not isinstance(details, dict):
        return {}
    propre: dict[str, object] = {}
    for cle_brute, valeur in details.items():
        if len(propre) >= _MAX_CLES_DETAILS:
            break
        cle = nettoyer_texte_audit(cle_brute, longueur_max=64)
        if not cle or _est_cle_sensible(cle):
            continue
        if isinstance(valeur, bool) or isinstance(valeur, int):
            propre[cle] = valeur
        elif valeur is None:
            propre[cle] = None
        else:
            propre[cle] = nettoyer_texte_audit(valeur)
    return propre


def enregistrer_evenement(
    *,
    action: str,
    resultat: str,
    acteur=None,
    cible_type: str = "",
    cible_id: object = "",
    details: dict | None = None,
) -> EvenementAudit:
    """Enregistre un événement d'audit immuable avec auteur et horodatage serveur."""
    if action not in ActionAudit.values:
        raise ValueError(f"Action d'audit inconnue : {action!r}")
    if resultat not in ResultatAudit.values:
        raise ValueError(f"Résultat d'audit inconnu : {resultat!r}")

    est_authentifie = acteur is not None and getattr(acteur, "is_authenticated", False)
    utilisateur = acteur if est_authentifie else None
    role = getattr(utilisateur, "role", "") if utilisateur is not None else ""

    evenement = EvenementAudit.objects.create(
        acteur=utilisateur,
        acteur_role=nettoyer_texte_audit(role, longueur_max=32),
        action=action,
        resultat=resultat,
        cible_type=nettoyer_texte_audit(cible_type, longueur_max=64),
        cible_id=nettoyer_texte_audit(cible_id, longueur_max=64) if cible_id != "" else "",
        details=_assainir_details(details),
    )
    enregistrer_metrique_audit(action=action, resultat=resultat)
    return evenement
