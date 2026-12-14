from uuid import uuid4

from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.contrib.auth.models import UserManager as DjangoUserManager
from django.db import models
from django.db.models.functions import Lower


class Role(models.TextChoices):
    ETUDIANT = "etudiant", "Étudiant"
    RESPONSABLE_ENTREPRISE = "responsable_entreprise", "Responsable entreprise"
    TUTEUR_ENTREPRISE = "tuteur_entreprise", "Tuteur entreprise"
    ENCADRANT_ACADEMIQUE = "encadrant_academique", "Encadrant académique"
    ADMINISTRATEUR = "administrateur", "Administrateur"


class Entreprise(models.Model):
    """Entreprise partenaire, soumise à validation administrative (règle R3, F40)."""

    nom = models.CharField(max_length=150)
    secteur = models.CharField(max_length=150, blank=True, default="")
    ville = models.CharField(max_length=100, blank=True, default="")
    validee_le = models.DateTimeField(null=True, blank=True, db_index=True)
    validee_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="entreprises_validees",
    )
    creee_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    (models.Q(validee_le__isnull=True) & models.Q(validee_par__isnull=True))
                    | (models.Q(validee_le__isnull=False) & models.Q(validee_par__isnull=False))
                ),
                name="accounts_entreprise_validation_coherente",
            ),
        ]

    def __str__(self):
        return self.nom

    @property
    def est_validee(self) -> bool:
        return self.validee_le is not None


class UserManager(DjangoUserManager):
    def create_superuser(self, username, email=None, password=None, **extra_fields):
        extra_fields.setdefault("role", Role.ADMINISTRATEUR)
        if extra_fields["role"] != Role.ADMINISTRATEUR:
            raise ValueError("Un superutilisateur doit avoir le rôle administrateur.")
        return super().create_superuser(username, email, password, **extra_fields)


class User(AbstractUser):
    """Un compte porte un rôle métier ; les droits Django restent distincts."""

    role = models.CharField(max_length=32, choices=Role.choices, default=Role.ETUDIANT)
    entreprise = models.ForeignKey(
        Entreprise,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="membres",
    )

    # Inscription en deux temps (F01) : le compte reste inactif tant que l'adresse
    # n'est pas confirmée. ``en_attente_confirmation`` distingue ce cas d'un compte
    # désactivé par un administrateur, qui ne doit jamais être réactivé par un lien.
    en_attente_confirmation = models.BooleanField(default=False)
    email_verifie_le = models.DateTimeField(null=True, blank=True)
    confirmation_token_hash = models.CharField(max_length=64, blank=True, default="", db_index=True)
    confirmation_token_expire_le = models.DateTimeField(null=True, blank=True)

    objects = UserManager()

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(role__in=Role.values),
                name="accounts_user_role_valide",
            ),
            models.CheckConstraint(
                condition=models.Q(is_staff=False) | models.Q(role=Role.ADMINISTRATEUR),
                name="accounts_user_staff_administrateur",
            ),
            models.CheckConstraint(
                condition=models.Q(is_superuser=False) | models.Q(is_staff=True),
                name="accounts_user_superuser_staff",
            ),
            models.CheckConstraint(
                condition=models.Q(entreprise__isnull=True)
                | models.Q(role__in=[Role.RESPONSABLE_ENTREPRISE, Role.TUTEUR_ENTREPRISE]),
                name="accounts_user_entreprise_role",
            ),
            # L'adresse sert d'identifiant de connexion : pas de doublon, même en
            # changeant la casse. Les comptes sans adresse (techniques) restent permis.
            models.UniqueConstraint(
                Lower("email"),
                condition=~models.Q(email=""),
                name="accounts_user_email_unique",
            ),
        ]

    def save(self, *args, **kwargs):
        if self.email:
            self.email = self.email.strip().lower()
        super().save(*args, **kwargs)


class SessionMobile(models.Model):
    """État de révocation par appareil, sans stocker les jetons signés."""

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    utilisateur = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    jti_rafraichissement = models.CharField(max_length=32)
    expire_le = models.DateTimeField(db_index=True)
    revoquee_le = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"Session mobile de l'utilisateur {self.utilisateur_id}"
