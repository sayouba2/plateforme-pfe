"""Logique transactionnelle des candidatures (F11, F12, R1, R2, R7, AS-ETU04, AS-ETU05)."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from rest_framework.exceptions import NotFound

from apps.offers.models import Offre, StatutOffre

from .exceptions import (
    CandidatureDejaExistante,
    PlafondCandidaturesAtteint,
    RetraitCandidatureInvalide,
)
from .models import (
    STATUTS_ACTIFS_CANDIDATURE,
    Candidature,
    HistoriqueCandidature,
    StatutCandidature,
)
from .storage import enregistrer_cv_prive, supprimer_cv_prive, valider_pdf_cv

User = get_user_model()


def soumettre_candidature(
    *,
    etudiant,
    offre_id: int,
    fichier_cv,
    message_motivation: str = "",
) -> Candidature:
    """Crée atomiquement une candidature avec verrouillage étudiant pour R2 (<= 10 actives)."""
    contenu_pdf, nom_affichage, sha256 = valider_pdf_cv(fichier_cv)
    cle_stockage: str | None = None

    try:
        with transaction.atomic():
            # Verrou sur la ligne étudiant : sérialise deux soumissions simultanées (R2).
            User.objects.select_for_update().get(pk=etudiant.pk)

            offre = (
                Offre.objects.select_related("company")
                .filter(
                    pk=offre_id,
                    status=StatutOffre.PUBLIEE,
                    company__validee_le__isnull=False,
                    company__responsable__is_active=True,
                )
                .first()
            )
            if offre is None:
                raise NotFound

            if Candidature.objects.filter(etudiant=etudiant, offre=offre).exists():
                raise CandidatureDejaExistante

            actives = Candidature.objects.filter(
                etudiant=etudiant,
                statut__in=STATUTS_ACTIFS_CANDIDATURE,
            ).count()
            if actives >= settings.MAX_ACTIVE_APPLICATIONS:
                raise PlafondCandidaturesAtteint

            cle_stockage = enregistrer_cv_prive(contenu_pdf)
            candidature = Candidature.objects.create(
                etudiant=etudiant,
                offre=offre,
                statut=StatutCandidature.SOUMISE,
                message_motivation=message_motivation,
                cv_stockage_cle=cle_stockage,
                cv_nom_original=nom_affichage,
                cv_taille=len(contenu_pdf),
                cv_sha256=sha256,
            )
            HistoriqueCandidature.objects.create(
                candidature=candidature,
                ancien_statut="",
                nouveau_statut=StatutCandidature.SOUMISE,
                auteur=etudiant,
                note="Candidature soumise par l'étudiant.",
            )
            candidature.offre = offre
            return candidature
    except IntegrityError as exc:
        if cle_stockage is not None:
            supprimer_cv_prive(cle_stockage)
        raise CandidatureDejaExistante from exc
    except Exception:
        if cle_stockage is not None:
            supprimer_cv_prive(cle_stockage)
        raise


def retirer_candidature(*, etudiant, candidature_id: int) -> Candidature:
    """Retire une candidature au statut soumise (R1 : l'historique reste conservé)."""
    with transaction.atomic():
        candidature = (
            Candidature.objects.select_for_update(of=("self",))
            .select_related("offre", "offre__company")
            .filter(pk=candidature_id, etudiant=etudiant)
            .first()
        )
        if candidature is None:
            raise NotFound
        if candidature.statut not in STATUTS_ACTIFS_CANDIDATURE:
            raise RetraitCandidatureInvalide
        ancien = candidature.statut
        candidature.statut = StatutCandidature.RETIREE
        candidature.save(update_fields=["statut", "mise_a_jour_le"])
        HistoriqueCandidature.objects.create(
            candidature=candidature,
            ancien_statut=ancien,
            nouveau_statut=StatutCandidature.RETIREE,
            auteur=etudiant,
            note="Candidature retirée par l'étudiant.",
        )
        return candidature
