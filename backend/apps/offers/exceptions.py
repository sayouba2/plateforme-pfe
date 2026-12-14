from rest_framework import exceptions


class OffreNonModifiable(exceptions.APIException):
    """Seul un brouillon se modifie ; une offre publiée ou fermée est figée ici."""

    status_code = 409
    default_detail = "Seul un brouillon peut être modifié."
    default_code = "INVALID_STATE"
