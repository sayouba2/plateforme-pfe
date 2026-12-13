"""Inscription étudiante : jeton de confirmation et envoi d'e-mails.

Le jeton n'est jamais stocké en clair : seule son empreinte SHA-256 est conservée,
et il n'apparaît ni dans les journaux ni dans une réponse de l'API.
"""

import hashlib
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.utils import timezone

from .exceptions import ConfirmationInvalide
from .models import Role

User = get_user_model()
logger = logging.getLogger(__name__)

MESSAGE_INSCRIPTION = "Si l'adresse est admissible, un e-mail vient d'être envoyé."


def hacher_jeton(jeton: str) -> str:
    return hashlib.sha256(jeton.encode("utf-8")).hexdigest()


def _envoyer(destinataire: str, sujet: str, message: str) -> None:
    try:
        send_mail(
            sujet,
            message,
            settings.DEFAULT_FROM_EMAIL,
            [destinataire],
            fail_silently=False,
        )
    except Exception:
        # Une panne SMTP ne doit pas révéler l'existence d'un compte ni provoquer
        # une erreur 500. Le jeton et l'adresse ne sont jamais journalisés.
        logger.warning("Envoi d'un e-mail de compte impossible.")


def envoyer_confirmation(utilisateur, jeton: str) -> None:
    lien = f"{settings.PUBLIC_WEB_URL}/confirmation#token={jeton}"
    duree_heures = settings.CONFIRMATION_TOKEN_TTL // 3600
    _envoyer(
        utilisateur.email,
        "Confirmez votre adresse e-mail",
        (
            "Bonjour,\n\n"
            "Une inscription a été demandée sur la plateforme de gestion des stages / PFE.\n"
            f"Pour activer votre compte, ouvrez ce lien :\n\n{lien}\n\n"
            f"Ce lien expire dans {duree_heures} heures et ne sert qu'une fois.\n"
            "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n"
        ),
    )


def envoyer_information_compte(email: str) -> None:
    _envoyer(
        email,
        "Demande d'inscription reçue",
        (
            "Une demande d'inscription a été reçue pour cette adresse, "
            "qui possède déjà un compte.\n"
            "Si vous êtes à l'origine de cette demande, utilisez la connexion ou la "
            "récupération d'accès. Aucune modification n'a été apportée à votre compte.\n"
        ),
    )


def _preparer_confirmation(utilisateur) -> str:
    """Génère un nouveau jeton (l'ancien devient inutilisable) et l'enregistre haché."""
    jeton = secrets.token_urlsafe(32)
    utilisateur.confirmation_token_hash = hacher_jeton(jeton)
    utilisateur.confirmation_token_expire_le = timezone.now() + timedelta(
        seconds=settings.CONFIRMATION_TOKEN_TTL
    )
    utilisateur.save(
        update_fields=[
            "confirmation_token_hash",
            "confirmation_token_expire_le",
        ]
    )
    return jeton


def inscrire_etudiant(donnees: dict) -> None:
    """Crée un compte en attente ou renvoie le lien ; réponse identique dans tous les cas.

    Le rôle et les identifiants d'un compte existant sont conservés. Son lien est
    renouvelé si la confirmation est toujours en attente.
    """
    email = donnees["email"]
    try:
        with transaction.atomic():
            # Le renvoi et la confirmation doivent observer le même état du compte.
            utilisateur = User.objects.select_for_update().filter(email__iexact=email).first()
            if utilisateur is None:
                utilisateur = User.objects.create_user(
                    username=email,
                    email=email,
                    first_name=donnees["first_name"],
                    last_name=donnees["last_name"],
                    password=donnees["password"],
                    role=Role.ETUDIANT,
                    is_active=False,
                    en_attente_confirmation=True,
                )
            jeton = None
            if utilisateur.en_attente_confirmation and not utilisateur.is_active:
                jeton = _preparer_confirmation(utilisateur)
    except IntegrityError:
        # Deux inscriptions simultanées : la contrainte d'unicité tranche et le
        # client reçoit la même réponse, sans indice sur l'existence du compte.
        logger.info("Inscription concurrente pour une même adresse ignorée.")
        return

    if jeton is None:
        envoyer_information_compte(utilisateur.email)
    else:
        envoyer_confirmation(utilisateur, jeton)


def confirmer_adresse(jeton: str) -> None:
    """Active un compte en attente. Lève ``ConfirmationInvalide`` sinon."""
    empreinte = hacher_jeton(jeton)
    with transaction.atomic():
        utilisateur = (
            User.objects.select_for_update()
            .filter(
                confirmation_token_hash=empreinte,
                en_attente_confirmation=True,
                is_active=False,
            )
            .first()
        )
        maintenant = timezone.now()
        if (
            utilisateur is None
            or utilisateur.confirmation_token_expire_le is None
            or utilisateur.confirmation_token_expire_le < maintenant
        ):
            raise ConfirmationInvalide

        utilisateur.is_active = True
        utilisateur.en_attente_confirmation = False
        utilisateur.confirmation_token_hash = ""
        utilisateur.confirmation_token_expire_le = None
        utilisateur.save(
            update_fields=[
                "is_active",
                "en_attente_confirmation",
                "confirmation_token_hash",
                "confirmation_token_expire_le",
            ]
        )
