"""Permissions transverses aux comptes."""

from rest_framework.permissions import BasePermission

from .models import Entreprise, Role


class PermissionDeRole(BasePermission):
    """Refuse aussi les comptes désactivés, y compris avec une session existante."""

    role = None

    def has_permission(self, request, view):
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and self.role is not None
            and user.role == self.role
        )


class EstCompteActif(BasePermission):
    """Refuse un compte désactivé même si sa session n'a pas encore expiré."""

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.is_active)


class EstAccesCatalogueAutorise(EstCompteActif):
    """Compte authentifié actif doté d'un rôle valide (et entreprise validée si responsable)."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        user = request.user
        if user.role not in Role.values:
            return False
        if user.role == Role.RESPONSABLE_ENTREPRISE:
            return Entreprise.objects.filter(
                responsable=user, validee_le__isnull=False
            ).exists()
        return True


class EstEtudiant(PermissionDeRole):
    role = Role.ETUDIANT


class EstResponsableEntreprise(PermissionDeRole):
    role = Role.RESPONSABLE_ENTREPRISE


class EstResponsableEntrepriseValidee(EstResponsableEntreprise):
    """Responsable actif dont l'entreprise a été validée (règle R3)."""

    def has_permission(self, request, view):
        return (
            super().has_permission(request, view)
            and Entreprise.objects.filter(
                responsable=request.user, validee_le__isnull=False
            ).exists()
        )


class EstTuteurEntreprise(PermissionDeRole):
    role = Role.TUTEUR_ENTREPRISE


class EstEncadrantAcademique(PermissionDeRole):
    role = Role.ENCADRANT_ACADEMIQUE


class EstAdministrateur(PermissionDeRole):
    role = Role.ADMINISTRATEUR
