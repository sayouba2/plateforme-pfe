from rest_framework import exceptions


class OffreNonModifiable(exceptions.APIException):
    """Seul un brouillon se modifie ; une offre publiée ou fermée est figée ici."""

    status_code = 409
    default_detail = "Seul un brouillon peut être modifié."
    default_code = "INVALID_STATE"


class TransitionInvalide(exceptions.APIException):
    """La transition demandée est impossible depuis l'état actuel de l'offre."""

    status_code = 409
    default_detail = "Cette transition n'est pas autorisée depuis l'état actuel."
    default_code = "INVALID_STATE"
