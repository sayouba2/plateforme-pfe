"""Limites de débit propres au parcours d'authentification (OWASP API4)."""

import hashlib
import json

from rest_framework.throttling import AnonRateThrottle, SimpleRateThrottle


class LimiteInscription(AnonRateThrottle):
    scope = "inscription"


class LimiteConfirmation(AnonRateThrottle):
    scope = "confirmation"


class LimiteConnexion(SimpleRateThrottle):
    """5 tentatives par minute, par IP **et** par adresse normalisée.

    L'adresse est hachée dans la clé de cache : aucun e-mail en clair dans Redis.
    Le corps brut est lu ici pour ne pas déclencher l'analyse DRF : une erreur de
    lecture doit rester un 400 de la vue, pas être consommée par la limitation.
    """

    scope = "connexion"

    def get_cache_key(self, request, view):
        email = ""
        try:
            corps = request.body
            donnees = json.loads(corps) if corps else {}
        except (TypeError, ValueError, UnicodeDecodeError):
            donnees = {}
        if isinstance(donnees, dict):
            email = str(donnees.get("email", ""))[:254].strip().lower()
        empreinte = hashlib.sha256(
            f"{self.get_ident(request)}|{email}".encode()
        ).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": empreinte}


class LimiteMfa(SimpleRateThrottle):
    """Limite les tentatives de validation MFA (AS-ADM01) par compte et par IP."""

    scope = "mfa"

    def get_cache_key(self, request, view):
        identifiant = (
            f"u:{request.user.pk}"
            if getattr(request, "user", None) and request.user.is_authenticated
            else f"ip:{self.get_ident(request)}"
        )
        empreinte = hashlib.sha256(f"{self.get_ident(request)}|{identifiant}".encode()).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": empreinte}


class LimiteReinitialisation(LimiteConnexion):
    """Limite les demandes de réinitialisation de mot de passe (F05 / AS-ADM04)."""

    scope = "reset"
