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
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone
from rest_framework import serializers as drf_serializers
from rest_framework.exceptions import NotFound

from .exceptions import (
    AutoDesactivationInterdite,
    CodeMfaInvalide,
    CompteDejaActif,
    CompteDejaInactif,
    CompteTechniqueProtege,
    ConfirmationInvalide,
    DernierAdministrateurProtege,
    EmailCompteDejaUtilise,
    EmailEncadrantDejaUtilise,
    EmailNonVerifie,
    EntrepriseDejaValidee,
    EntrepriseNonEligible,
    LienReinitialisationInvalide,
    MfaDejaActif,
    MfaNonConfigure,
    MotDePasseActuelInvalide,
)
from .mfa import (
    consommer_code_secours,
    generer_codes_secours,
    verifier_code_totp,
)
from .models import Entreprise, Role, SessionMobile

User = get_user_model()
logger = logging.getLogger(__name__)

MESSAGE_INSCRIPTION = "Si l'adresse est admissible, un e-mail vient d'être envoyé."
MESSAGE_REINITIALISATION = (
    "Si un compte actif correspond à cette adresse, "
    "un lien de réinitialisation vient d'être envoyé."
)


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
        "Confirmez votre adresse e-mail — Jôbizz",
        (
            "Bonjour,\n\n"
            "Une inscription a été demandée sur Jôbizz (plateforme de gestion des stages et PFE).\n"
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
        "Confirmez votre adresse e-mail entreprise — Jôbizz",
        (
            "Bonjour,\n\n"
            "Une demande d'inscription entreprise a été enregistrée sur Jôbizz.\n"
            f"Pour confirmer votre adresse e-mail, ouvrez ce lien :\n\n{lien}\n\n"
            f"Ce lien expire dans {duree_heures} heures et ne sert qu'une fois.\n"
            "Après confirmation de votre adresse, votre compte restera en attente de "
            "validation par un administrateur avant toute connexion.\n"
            "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n"
        ),
    )


def envoyer_validation_entreprise(utilisateur, entreprise) -> None:
    """Informe le responsable que son compte entreprise a été validé par un administrateur."""
    lien_connexion = f"{settings.PUBLIC_WEB_URL}/connexion"
    prenom = (utilisateur.first_name or "").strip()
    salutation = f"Bonjour {prenom}," if prenom else "Bonjour,"
    _envoyer(
        utilisateur.email,
        "Votre compte entreprise est activé — Jôbizz",
        (
            f"{salutation}\n\n"
            f"Votre compte entreprise ({entreprise.nom}) a été validé par un administrateur "
            "sur Jôbizz.\n"
            "Vous pouvez dès à présent vous connecter pour publier vos offres de stage / PFE "
            "et suivre les candidatures :\n\n"
            f"{lien_connexion}\n\n"
            "— Jôbizz · Gestion des stages et PFE\n"
        ),
    )


def envoyer_bienvenue_tuteur_entreprise(tuteur, entreprise) -> None:
    """Informe un tuteur entreprise de la création de son accès (sans jamais envoyer le MDP)."""
    lien_connexion = f"{settings.PUBLIC_WEB_URL}/connexion"
    prenom = (tuteur.first_name or "").strip()
    salutation = f"Bonjour {prenom}," if prenom else "Bonjour,"
    _envoyer(
        tuteur.email,
        "Votre compte tuteur entreprise est prêt — Jôbizz",
        (
            f"{salutation}\n\n"
            f"Votre responsable chez {entreprise.nom} vient de créer votre accès tuteur "
            "entreprise sur Jôbizz.\n"
            "Demandez-lui le mot de passe initial défini lors de la création (ou utilisez "
            "« Mot de passe oublié » sur la page de connexion) pour accéder à votre espace :\n\n"
            f"{lien_connexion}\n\n"
            "— Jôbizz · Gestion des stages et PFE\n"
        ),
    )


def envoyer_information_compte(email: str) -> None:
    _envoyer(
        email,
        "Demande d'inscription reçue — Jôbizz",
        (
            "Une demande d'inscription a été reçue pour cette adresse sur Jôbizz, "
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
            if (
                utilisateur.role == Role.ETUDIANT
                and utilisateur.en_attente_confirmation
                and not utilisateur.is_active
            ):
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

    if cible_validee is not None:
        envoyer_validation_entreprise(cible_validee, cible_validee.entreprise)
    return cible_validee


def revoquer_sessions_utilisateur(utilisateur, *, exclure_session_mobile_id=None) -> int:
    """Incrémente ``session_epoch`` et révoque les sessions mobiles (hors courante si fournie)."""
    User.objects.filter(pk=utilisateur.pk).update(session_epoch=F("session_epoch") + 1)
    utilisateur.refresh_from_db(fields=["session_epoch"])

    maintenant = timezone.now()
    qs_mobile = SessionMobile.objects.filter(utilisateur=utilisateur, revoquee_le__isnull=True)
    if exclure_session_mobile_id is not None:
        qs_mobile = qs_mobile.exclude(pk=exclure_session_mobile_id)
    qs_mobile.update(revoquee_le=maintenant)
    return utilisateur.session_epoch


def mettre_a_jour_profil(utilisateur, *, first_name: str, last_name: str):
    """Met à jour uniquement les champs autorisés du profil personnel (F03, AS-ADM03)."""
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    with transaction.atomic():
        cible = User.objects.select_for_update().get(pk=utilisateur.pk)
        cible.first_name = first_name
        cible.last_name = last_name
        cible.save(update_fields=["first_name", "last_name"])
        enregistrer_evenement(
            action=ActionAudit.MODIFICATION_PROFIL,
            resultat=ResultatAudit.SUCCES,
            acteur=cible,
            cible_type="compte",
            cible_id=cible.pk,
            details={"champs": "first_name,last_name"},
        )
    return cible


def changer_mot_de_passe(
    utilisateur,
    *,
    mot_de_passe_actuel: str,
    nouveau_mot_de_passe: str,
    exclure_session_mobile_id=None,
):
    """Change le mot de passe après vérification de l'ancien et révoque les autres sessions."""
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    if not utilisateur.check_password(mot_de_passe_actuel):
        enregistrer_evenement(
            action=ActionAudit.CHANGEMENT_MOT_DE_PASSE,
            resultat=ResultatAudit.REFUS,
            acteur=utilisateur,
            cible_type="compte",
            cible_id=utilisateur.pk,
            details={"motif": "mot_de_passe_actuel_invalide"},
        )
        raise MotDePasseActuelInvalide

    try:
        validate_password(nouveau_mot_de_passe, user=utilisateur)
    except DjangoValidationError as exc:
        raise drf_serializers.ValidationError({"new_password": list(exc.messages)}) from exc

    with transaction.atomic():
        cible = User.objects.select_for_update().get(pk=utilisateur.pk)
        cible.set_password(nouveau_mot_de_passe)
        cible.save(update_fields=["password"])
        revoquer_sessions_utilisateur(cible, exclure_session_mobile_id=exclure_session_mobile_id)
        enregistrer_evenement(
            action=ActionAudit.CHANGEMENT_MOT_DE_PASSE,
            resultat=ResultatAudit.SUCCES,
            acteur=cible,
            cible_type="compte",
            cible_id=cible.pk,
        )
    return cible


def envoyer_reinitialisation_mot_de_passe(utilisateur, jeton: str) -> None:
    lien = f"{settings.PUBLIC_WEB_URL}/reinitialiser-mot-de-passe#token={jeton}"
    duree_minutes = max(1, settings.PASSWORD_RESET_TOKEN_TTL // 60)
    _envoyer(
        utilisateur.email,
        "Réinitialisez votre mot de passe — Jôbizz",
        (
            "Bonjour,\n\n"
            "Une demande de réinitialisation de mot de passe a été enregistrée sur Jôbizz.\n"
            f"Pour choisir un nouveau mot de passe, ouvrez ce lien :\n\n{lien}\n\n"
            f"Ce lien expire dans {duree_minutes} minutes et ne sert qu'une seule fois.\n"
            "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n"
        ),
    )


def demander_reinitialisation_mot_de_passe(email: str, *, acteur_admin=None) -> None:
    """Émet un lien F05 à usage unique uniquement à l'adresse enregistrée d'un compte actif."""
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    jeton: str | None = None
    cible = None
    with transaction.atomic():
        utilisateur = User.objects.select_for_update().filter(email__iexact=email).first()
        if utilisateur is not None and utilisateur.is_active:
            jeton = secrets.token_urlsafe(32)
            utilisateur.reset_token_hash = hacher_jeton(jeton)
            utilisateur.reset_token_expire_le = timezone.now() + timedelta(
                seconds=settings.PASSWORD_RESET_TOKEN_TTL
            )
            utilisateur.save(update_fields=["reset_token_hash", "reset_token_expire_le"])
            cible = utilisateur
            enregistrer_evenement(
                action=ActionAudit.REINITIALISATION_MOT_DE_PASSE,
                resultat=ResultatAudit.SUCCES,
                acteur=acteur_admin if acteur_admin is not None else utilisateur,
                cible_type="compte",
                cible_id=utilisateur.pk,
                details={
                    "etape": "demande",
                    "origine": "administrateur" if acteur_admin is not None else "utilisateur",
                },
            )
    if jeton is not None and cible is not None:
        envoyer_reinitialisation_mot_de_passe(cible, jeton)


def confirmer_reinitialisation_mot_de_passe(jeton: str, nouveau_mot_de_passe: str) -> None:
    """Consomme atomiquement un lien F05 : révoque les sessions, conserve état actif et MFA."""
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    empreinte = hacher_jeton(jeton)
    with transaction.atomic():
        utilisateur = (
            User.objects.select_for_update()
            .filter(reset_token_hash=empreinte)
            .exclude(reset_token_hash="")
            .first()
        )
        maintenant = timezone.now()
        if (
            utilisateur is None
            or utilisateur.reset_token_expire_le is None
            or utilisateur.reset_token_expire_le < maintenant
        ):
            raise LienReinitialisationInvalide

        try:
            validate_password(nouveau_mot_de_passe, user=utilisateur)
        except DjangoValidationError as exc:
            raise drf_serializers.ValidationError({"new_password": list(exc.messages)}) from exc

        # AS-ADM04 : ne réactive jamais un compte désactivé et ne désactive jamais le MFA.
        utilisateur.set_password(nouveau_mot_de_passe)
        utilisateur.reset_token_hash = ""
        utilisateur.reset_token_expire_le = None
        champs_maj = ["password", "reset_token_hash", "reset_token_expire_le"]
        if utilisateur.is_active and utilisateur.email_verifie_le is None:
            utilisateur.email_verifie_le = maintenant
            champs_maj.append("email_verifie_le")
        utilisateur.save(update_fields=champs_maj)
        revoquer_sessions_utilisateur(utilisateur)
        enregistrer_evenement(
            action=ActionAudit.REINITIALISATION_MOT_DE_PASSE,
            resultat=ResultatAudit.SUCCES,
            acteur=utilisateur,
            cible_type="compte",
            cible_id=utilisateur.pk,
            details={"etape": "confirmation"},
        )


def activer_mfa_totp(utilisateur, *, secret_temporaire: str, code: str) -> list[str]:
    """Confirme et active le second facteur TOTP d'un administrateur (ADM-01, AS-ADM01)."""
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    with transaction.atomic():
        cible = User.objects.select_for_update().get(pk=utilisateur.pk)
        if cible.mfa_actif:
            raise MfaDejaActif
        if not secret_temporaire:
            raise MfaNonConfigure
        creneau = verifier_code_totp(secret_temporaire, code)
        if creneau is None:
            enregistrer_evenement(
                action=ActionAudit.MFA_ACTIVATION,
                resultat=ResultatAudit.REFUS,
                acteur=cible,
                cible_type="compte",
                cible_id=cible.pk,
                details={"motif": "code_invalide"},
            )
            raise CodeMfaInvalide

        codes_clair, empreintes = generer_codes_secours()
        cible.mfa_secret = secret_temporaire
        cible.mfa_actif = True
        cible.mfa_codes_secours = empreintes
        cible.mfa_dernier_creneau = creneau
        cible.save(
            update_fields=["mfa_secret", "mfa_actif", "mfa_codes_secours", "mfa_dernier_creneau"]
        )
        enregistrer_evenement(
            action=ActionAudit.MFA_ACTIVATION,
            resultat=ResultatAudit.SUCCES,
            acteur=cible,
            cible_type="compte",
            cible_id=cible.pk,
            details={"methode": "totp"},
        )
    return codes_clair


def verifier_mfa_session(utilisateur, *, code: str) -> str:
    """Valide un code TOTP (anti-rejeu) ou un code de secours à usage unique (ADM-01)."""
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    refus = False
    methode = ""
    with transaction.atomic():
        cible = User.objects.select_for_update().get(pk=utilisateur.pk)
        if not cible.mfa_actif or not cible.mfa_secret:
            raise MfaNonConfigure

        creneau = verifier_code_totp(
            cible.mfa_secret,
            code,
            dernier_creneau=cible.mfa_dernier_creneau,
        )
        if creneau is not None:
            cible.mfa_dernier_creneau = creneau
            cible.save(update_fields=["mfa_dernier_creneau"])
            methode = "totp"
            enregistrer_evenement(
                action=ActionAudit.MFA_VERIFICATION,
                resultat=ResultatAudit.SUCCES,
                acteur=cible,
                cible_type="compte",
                cible_id=cible.pk,
                details={"methode": "totp"},
            )
        else:
            ok_secours, restants = consommer_code_secours(list(cible.mfa_codes_secours), code)
            if ok_secours:
                cible.mfa_codes_secours = restants
                cible.save(update_fields=["mfa_codes_secours"])
                methode = "code_secours"
                enregistrer_evenement(
                    action=ActionAudit.MFA_VERIFICATION,
                    resultat=ResultatAudit.SUCCES,
                    acteur=cible,
                    cible_type="compte",
                    cible_id=cible.pk,
                    details={"methode": "code_secours", "restants": len(restants)},
                )
            else:
                refus = True

    if refus:
        enregistrer_evenement(
            action=ActionAudit.MFA_VERIFICATION,
            resultat=ResultatAudit.REFUS,
            acteur=utilisateur,
            cible_type="compte",
            cible_id=utilisateur.pk,
            details={"motif": "code_invalide"},
        )
        raise CodeMfaInvalide

    return methode


def desactiver_compte_utilisateur(*, compte_id: int, administrateur):
    """Désactive atomiquement un compte utilisateur et révoque toutes ses sessions (F43, AS-ADM09).

    Politique de protection des comptes privilégiés :
    - interdit l'auto-désactivation ;
    - interdit la désactivation de comptes techniques Django (`is_staff`/`is_superuser`) ;
    - verrouille en ordre déterministe tous les administrateurs actifs afin de garantir
      qu'au moins un administrateur actif subsiste même en cas de requêtes concurrentes.
    """
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    refus: tuple[str, type[Exception]] | None = None
    cible_desactivee = None

    with transaction.atomic():
        role_cible = User.objects.filter(pk=compte_id).values_list("role", flat=True).first()
        admins_actifs_ids: set[int] = set()
        if role_cible == Role.ADMINISTRATEUR:
            admins_actifs_ids = set(
                User.objects.select_for_update()
                .filter(role=Role.ADMINISTRATEUR, is_active=True)
                .order_by("pk")
                .values_list("pk", flat=True)
            )

        cible = User.objects.select_for_update().filter(pk=compte_id).first()
        if cible is None:
            refus = ("compte_introuvable", NotFound)
        elif cible.pk == administrateur.pk:
            refus = ("auto_desactivation", AutoDesactivationInterdite)
        elif cible.is_staff or cible.is_superuser:
            refus = ("compte_technique", CompteTechniqueProtege)
        elif not cible.is_active:
            refus = ("deja_inactif", CompteDejaInactif)
        elif (
            cible.role == Role.ADMINISTRATEUR
            and len(admins_actifs_ids - {cible.pk}) == 0
        ):
            refus = ("dernier_administrateur", DernierAdministrateurProtege)
        else:
            cible.is_active = False
            cible.save(update_fields=["is_active"])
            revoquer_sessions_utilisateur(cible)
            enregistrer_evenement(
                action=ActionAudit.DESACTIVATION_COMPTE,
                resultat=ResultatAudit.SUCCES,
                acteur=administrateur,
                cible_type="compte",
                cible_id=cible.pk,
                details={"role_cible": cible.role},
            )
            cible_desactivee = cible

    if refus is not None:
        motif, classe_erreur = refus
        enregistrer_evenement(
            action=ActionAudit.DESACTIVATION_COMPTE,
            resultat=ResultatAudit.REFUS,
            acteur=administrateur,
            cible_type="compte",
            cible_id=compte_id,
            details={"motif": motif},
        )
        raise classe_erreur

    return cible_desactivee


def initier_reinitialisation_par_admin(*, compte_id: int, administrateur):
    """Initie l'envoi d'un lien F05 à l'adresse enregistrée de la cible (ADM-09, AS-ADM04).

    Le lien n'est jamais renvoyé à l'administrateur ni inscrit dans les journaux.
    """
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    refus: tuple[str, type[Exception]] | None = None
    cible_valide = None
    jeton: str | None = None

    with transaction.atomic():
        cible = User.objects.select_for_update().filter(pk=compte_id).first()
        if cible is None:
            refus = ("compte_introuvable", NotFound)
        elif cible.is_staff or cible.is_superuser:
            refus = ("compte_technique", CompteTechniqueProtege)
        elif not cible.is_active:
            refus = ("compte_inactif", CompteDejaInactif)
        else:
            jeton = secrets.token_urlsafe(32)
            cible.reset_token_hash = hacher_jeton(jeton)
            cible.reset_token_expire_le = timezone.now() + timedelta(
                seconds=settings.PASSWORD_RESET_TOKEN_TTL
            )
            cible.save(update_fields=["reset_token_hash", "reset_token_expire_le"])
            enregistrer_evenement(
                action=ActionAudit.REINITIALISATION_MOT_DE_PASSE,
                resultat=ResultatAudit.SUCCES,
                acteur=administrateur,
                cible_type="compte",
                cible_id=cible.pk,
                details={"etape": "demande", "origine": "administrateur"},
            )
            cible_valide = cible

    if refus is not None:
        motif, classe_erreur = refus
        enregistrer_evenement(
            action=ActionAudit.REINITIALISATION_MOT_DE_PASSE,
            resultat=ResultatAudit.REFUS,
            acteur=administrateur,
            cible_type="compte",
            cible_id=compte_id,
            details={"motif": motif, "origine": "administrateur"},
        )
        raise classe_erreur

    if jeton is not None and cible_valide is not None:
        envoyer_reinitialisation_mot_de_passe(cible_valide, jeton)
    return cible_valide


def envoyer_invitation_compte(
    utilisateur,
    jeton: str,
    *,
    role_libelle: str,
    detail: str = "",
) -> None:
    """Envoie un lien à usage unique (#token) pour définir le mot de passe initial (ASVS V6.4)."""
    lien = f"{settings.PUBLIC_WEB_URL}/reinitialiser-mot-de-passe#token={jeton}"
    duree_heures = max(1, settings.CONFIRMATION_TOKEN_TTL // 3600)
    prenom = (utilisateur.first_name or "").strip()
    salutation = f"Bonjour {prenom}," if prenom else "Bonjour,"
    bloc_detail = f"{detail}\n" if detail else ""
    _envoyer(
        utilisateur.email,
        f"Activez votre compte {role_libelle} — Jôbizz",
        (
            f"{salutation}\n\n"
            f"Un compte {role_libelle} vient d'être créé pour vous sur Jôbizz "
            "(gestion des stages et PFE).\n"
            f"{bloc_detail}"
            "Pour définir votre mot de passe personnel et accéder à votre espace, "
            "ouvrez ce lien :\n\n"
            f"{lien}\n\n"
            f"Ce lien est personnel, à usage unique et valable {duree_heures} heures.\n"
        ),
    )


def _creer_compte_par_admin(
    *,
    donnees: dict,
    role: str,
    action_audit: str,
    erreur_conflit: type[Exception],
    administrateur,
    creer_entreprise: bool = False,
):
    from apps.audit.models import ResultatAudit
    from apps.audit.services import enregistrer_evenement

    email = donnees["email"]
    jeton = secrets.token_urlsafe(32)
    expiration = timezone.now() + timedelta(seconds=settings.CONFIRMATION_TOKEN_TTL)
    conflit = False
    compte = None
    entreprise = None

    try:
        with transaction.atomic():
            if User.objects.filter(email__iexact=email).exists():
                conflit = True
            else:
                compte = User(
                    username=email,
                    email=email,
                    first_name=donnees["first_name"],
                    last_name=donnees["last_name"],
                    role=role,
                    is_active=True,
                    is_staff=False,
                    is_superuser=False,
                    en_attente_confirmation=False,
                    email_verifie_le=None,
                    reset_token_hash=hacher_jeton(jeton),
                    reset_token_expire_le=expiration,
                )
                compte.set_unusable_password()
                compte.save()
                details_audit: dict = {"role_cible": role}
                if creer_entreprise:
                    entreprise = Entreprise.objects.create(
                        nom=donnees["company_name"],
                        responsable=compte,
                        secteur=donnees.get("company_sector", ""),
                        ville=donnees.get("company_city", ""),
                        forme_juridique=donnees["company_legal_form"],
                        ice=donnees["company_ice"],
                        identifiant_fiscal=donnees["company_if"],
                        registre_commerce=donnees["company_rc"],
                        adresse=donnees["company_address"],
                        validee_le=timezone.now(),
                        validee_par=administrateur,
                    )
                    details_audit["entreprise_id"] = entreprise.pk
                enregistrer_evenement(
                    action=action_audit,
                    resultat=ResultatAudit.SUCCES,
                    acteur=administrateur,
                    cible_type="compte",
                    cible_id=compte.pk,
                    details=details_audit,
                )
    except IntegrityError:
        conflit = True

    if conflit or compte is None:
        enregistrer_evenement(
            action=action_audit,
            resultat=ResultatAudit.REFUS,
            acteur=administrateur,
            cible_type="compte",
            details={"motif": "email_deja_utilise"},
        )
        raise erreur_conflit

    return compte, jeton, entreprise


def creer_encadrant_academique(*, donnees: dict, administrateur):
    """Crée un encadrant académique sans mot de passe utilisable et envoie un lien #token."""
    from apps.audit.models import ActionAudit

    compte, jeton, _ = _creer_compte_par_admin(
        donnees=donnees,
        role=Role.ENCADRANT_ACADEMIQUE,
        action_audit=ActionAudit.CREATION_ENCADRANT,
        erreur_conflit=EmailEncadrantDejaUtilise,
        administrateur=administrateur,
    )
    envoyer_invitation_compte(compte, jeton, role_libelle="encadrant académique")
    return compte


def creer_etudiant_par_admin(*, donnees: dict, administrateur):
    """Crée manuellement un étudiant (@uca.ac.ma) sans mot de passe et envoie un lien #token."""
    from apps.audit.models import ActionAudit

    compte, jeton, _ = _creer_compte_par_admin(
        donnees=donnees,
        role=Role.ETUDIANT,
        action_audit=ActionAudit.CREATION_ETUDIANT,
        erreur_conflit=EmailCompteDejaUtilise,
        administrateur=administrateur,
    )
    envoyer_invitation_compte(compte, jeton, role_libelle="étudiant")
    return compte


def creer_entreprise_par_admin(*, donnees: dict, administrateur):
    """Crée une entreprise validée et son responsable sans mot de passe + lien #token 24 h."""
    from apps.audit.models import ActionAudit

    compte, jeton, entreprise = _creer_compte_par_admin(
        donnees=donnees,
        role=Role.RESPONSABLE_ENTREPRISE,
        action_audit=ActionAudit.CREATION_ENTREPRISE,
        erreur_conflit=EmailCompteDejaUtilise,
        administrateur=administrateur,
        creer_entreprise=True,
    )
    nom_entreprise = entreprise.nom if entreprise is not None else donnees["company_name"]
    envoyer_invitation_compte(
        compte,
        jeton,
        role_libelle="responsable entreprise",
        detail=f"Votre entreprise ({nom_entreprise}) est déjà validée sur la plateforme.",
    )
    return compte


def reactiver_compte_utilisateur(*, compte_id: int, administrateur):
    """Réactive atomiquement un compte métier désactivé sans jamais contourner F40/R3."""
    from apps.audit.models import ActionAudit, ResultatAudit
    from apps.audit.services import enregistrer_evenement

    refus: tuple[str, type[Exception]] | None = None
    cible_reactivee = None

    with transaction.atomic():
        cible = User.objects.select_for_update().filter(pk=compte_id).first()
        if cible is None:
            refus = ("compte_introuvable", NotFound)
        elif cible.is_staff or cible.is_superuser:
            refus = ("compte_technique", CompteTechniqueProtege)
        elif cible.is_active:
            refus = ("deja_actif", CompteDejaActif)
        elif cible.en_attente_confirmation:
            refus = ("email_non_verifie", EmailNonVerifie)
        elif cible.role == Role.RESPONSABLE_ENTREPRISE and not Entreprise.objects.filter(
            responsable=cible, validee_le__isnull=False
        ).exists():
            refus = ("entreprise_non_validee", EntrepriseNonEligible)
        else:
            cible.is_active = True
            cible.save(update_fields=["is_active"])
            enregistrer_evenement(
                action=ActionAudit.REACTIVATION_COMPTE,
                resultat=ResultatAudit.SUCCES,
                acteur=administrateur,
                cible_type="compte",
                cible_id=cible.pk,
                details={"role_cible": cible.role},
            )
            cible_reactivee = cible

    if refus is not None:
        motif, classe_erreur = refus
        enregistrer_evenement(
            action=ActionAudit.REACTIVATION_COMPTE,
            resultat=ResultatAudit.REFUS,
            acteur=administrateur,
            cible_type="compte",
            cible_id=compte_id,
            details={"motif": motif},
        )
        raise classe_erreur

    return cible_reactivee
