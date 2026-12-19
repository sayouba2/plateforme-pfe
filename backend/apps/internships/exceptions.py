"""Exceptions métier stables pour les conventions, stages, rapports et évaluations."""

from rest_framework import status
from rest_framework.exceptions import APIException


class TransitionEtatInvalide(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Cette transition d'état n'est pas autorisée dans l'état actuel."
    default_code = "INVALID_STATE"


class CibleEncadrantInvalide(APIException):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_detail = "L'utilisateur sélectionné n'est pas un encadrant académique actif."
    default_code = "INVALID_SUPERVISOR_TARGET"


class RapportInvalide(APIException):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_detail = "Le rapport doit être un fichier PDF valide d'au plus 5 Mo."
    default_code = "INVALID_REPORT_FILE"


class DejaEvalue(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Cette évaluation a déjà été enregistrée et ne peut plus être modifiée."
    default_code = "ALREADY_GRADED"


class EvaluationNonFinalisee(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "L'évaluation n'est pas encore finalisée pour ce stage."
    default_code = "EVALUATION_NOT_FINALIZED"


class CibleTuteurInvalide(APIException):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
    default_detail = (
        "L'utilisateur sélectionné n'est pas un tuteur actif rattaché à votre entreprise."
    )
    default_code = "INVALID_TUTOR_TARGET"
