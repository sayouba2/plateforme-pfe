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
from rest_framework.exceptions import NotFound

from .exceptions import (
    ConfirmationInvalide,
    EmailNonVerifie,
    EntrepriseDejaValidee,
    EntrepriseNonEligible,
)
from .models import Entreprise, Role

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


def envoyer_confirmation_entreprise(utilisateur, jeton: str) -> None:
    lien = f"{settings.PUBLIC_WEB_URL}/confirmation-entreprise#token={jeton}"
    duree_heures = settings.CONFIRMATION_TOKEN_TTL // 3600
    _envoyer(
        utilisateur.email,
        "Confirmez votre adresse e-mail entreprise",
        (
            "Bonjour,\n\n"
            "Une demande d'inscription entreprise a été enregistrée sur la plateforme "
            "de gestion des stages / PFE.\n"
            f"Pour confirmer votre adresse e-mail, ouvrez ce lien :\n\n{lien}\n\n"
            f"Ce lien expire dans {duree_heures} heures et ne sert qu'une fois.\n"
            "Après confirmation de votre adresse, votre compte restera en attente de "
            "validation par un administrateur avant toute connexion.\n"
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


def inscrire_responsable_entreprise(donnees: dict) -> None:
    """Crée un compte entreprise inactif et son entreprise en attente (F01, R3, #129, #136).

    Réponse publique identique en cas de doublon ; aucun compte existant n'est altéré.
    Si un compte ``responsable_entreprise`` existant attend encore sa confirmation e-mail,
    son lien est renouvelé (l'ancien devient inutilisable).
    """
    email = donnees["email"]
    try:
        with transaction.atomic():
            utilisateur = User.objects.select_for_update().filter(email__iexact=email).first()
            if utilisateur is None:
                utilisateur = User.objects.create_user(
                    username=email,
                    email=email,
                    first_name=donnees["first_name"],
                    last_name=donnees["last_name"],
                    password=donnees["password"],
                    role=Role.RESPONSABLE_ENTREPRISE,
                    is_active=False,
                    en_attente_confirmation=True,
                )
                Entreprise.objects.create(
                    responsable=utilisateur,
                    nom=donnees["company_name"],
                    secteur=donnees.get("company_sector", ""),
                    ville=donnees.get("company_city", ""),
                    forme_juridique=donnees["company_legal_form"],
                    ice=donnees["company_ice"],
                    identifiant_fiscal=donnees["company_if"],
                    registre_commerce=donnees["company_rc"],
                    adresse=donnees["company_address"],
                    validee_le=None,
                    validee_par=None,
                )
            jeton = None
            if (
                utilisateur.role == Role.RESPONSABLE_ENTREPRISE
                and utilisateur.en_attente_confirmation
                and not utilisateur.is_active
            ):
                jeton = _preparer_confirmation(utilisateur)
    except IntegrityError:
        logger.info("Inscription entreprise concurrente pour une même adresse ignorée.")
        return

    if jeton is None:
        envoyer_information_compte(utilisateur.email)
    else:
        envoyer_confirmation_entreprise(utilisateur, jeton)


def confirmer_adresse(jeton: str, *, role_attendu: str | None = None) -> None:
    """Confirme un jeton en attente. Lève ``ConfirmationInvalide`` sinon.

    R3 : un responsable entreprise reste ``is_active=False`` après confirmation
    jusqu'à la validation administrative dédiée (F40, #45).
    """
    empreinte = hacher_jeton(jeton)
    with transaction.atomic():
        queryset = User.objects.select_for_update().filter(
            confirmation_token_hash=empreinte,
            en_attente_confirmation=True,
            is_active=False,
        )
        if role_attendu is not None:
            queryset = queryset.filter(role=role_attendu)
        utilisateur = queryset.first()
        maintenant = timezone.now()
        if (
            utilisateur is None
            or utilisateur.confirmation_token_expire_le is None
            or utilisateur.confirmation_token_expire_le < maintenant
        ):
            raise ConfirmationInvalide

        # R3 : un responsable entreprise reste inactif après confirmation e-mail
        # jusqu'à la validation administrative dédiée (F40, #45).
        if utilisateur.role != Role.RESPONSABLE_ENTREPRISE:
            utilisateur.is_active = True
        utilisateur.en_attente_confirmation = False
        utilisateur.email_verifie_le = maintenant
        utilisateur.confirmation_token_hash = ""
        utilisateur.confirmation_token_expire_le = None
        utilisateur.save(
            update_fields=[
                "is_active",
                "en_attente_confirmation",
                "email_verifie_le",
                "confirmation_token_hash",
                "confirmation_token_expire_le",
            ]
        )


def valider_compte_entreprise(*, compte_id: int, administrateur):
    """Valide atomiquement un compte entreprise et son entreprise (F40, R3, R9, AS-ADM05).

    Le verrouillage ``select_for_update()`` garantit qu'une seule validation
    concurrente aboutit ; les succès comme les refus sont journalisés.
    """
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    refus: tuple[str, type[Exception]] | None = None
    cible_validee = None

    with transaction.atomic():
        # Ne pas combiner select_for_update() avec un LEFT OUTER JOIN nullable
        # (refusé par PostgreSQL) : l'entreprise est verrouillée explicitement ensuite.
        cible = User.objects.select_for_update().filter(pk=compte_id).first()
        if cible is None:
            refus = ("compte_introuvable", NotFound)
        elif cible.role != Role.RESPONSABLE_ENTREPRISE:
            refus = ("role_ou_entreprise_invalide", EntrepriseNonEligible)
        else:
            entreprise = (
                Entreprise.objects.select_for_update().filter(responsable_id=cible.pk).first()
            )
            if entreprise is None:
                refus = ("role_ou_entreprise_invalide", EntrepriseNonEligible)
            elif cible.en_attente_confirmation or cible.email_verifie_le is None:
                refus = ("email_non_verifie", EmailNonVerifie)
            elif cible.is_active or entreprise.validee_le is not None:
                refus = ("deja_valide", EntrepriseDejaValidee)
            else:
                maintenant = timezone.now()
                cible.is_active = True
                cible.save(update_fields=["is_active"])
                entreprise.validee_le = maintenant
                entreprise.validee_par = administrateur
                entreprise.save(update_fields=["validee_le", "validee_par"])
                enregistrer_evenement(
                    action=ActionAudit.VALIDATION_ENTREPRISE,
                    resultat=ResultatAudit.SUCCES,
                    acteur=administrateur,
                    cible_type="compte_entreprise",
                    cible_id=cible.pk,
                    details={"entreprise_id": entreprise.pk},
                )
                cible.entreprise = entreprise
                cible_validee = cible

    if refus is not None:
        motif, classe_erreur = refus
        enregistrer_evenement(
            action=ActionAudit.VALIDATION_ENTREPRISE,
            resultat=ResultatAudit.REFUS,
            acteur=administrateur,
            cible_type="compte_entreprise",
            cible_id=compte_id,
            details={"motif": motif},
        )
        raise classe_erreur

    return cible_validee
