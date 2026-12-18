"""Exceptions métier stables pour les conventions, stages et affectations."""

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
