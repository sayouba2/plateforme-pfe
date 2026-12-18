"""Exceptions métier des candidatures (R1, R2, R7, AS-ETU04, AS-ETU05)."""

from rest_framework import exceptions, status


class CandidatureDejaExistante(exceptions.APIException):
    """Règle R1 : une seule candidature autorisée par offre, même après retrait."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Vous avez déjà soumis une candidature pour cette offre."
    default_code = "APPLICATION_ALREADY_EXISTS"


class PlafondCandidaturesAtteint(exceptions.APIException):
    """Règle R2 : 10 candidatures au statut soumise maximum simultanément."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Vous avez atteint le plafond de 10 candidatures actives."
    default_code = "MAX_ACTIVE_APPLICATIONS"


class RetraitCandidatureInvalide(exceptions.APIException):
    """Seule une candidature au statut soumise peut être retirée."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "Seule une candidature au statut soumise peut être retirée."
    default_code = "INVALID_STATE"


class CvInvalide(exceptions.ValidationError):
    """Règle R7 : fichier CV non PDF, corrompu, actif/dangereux ou > 5 Mo."""

    default_detail = "Le CV doit être un document PDF valide de 5 Mo maximum."
    default_code = "INVALID_CV_FILE"
