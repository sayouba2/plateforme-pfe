from uuid import uuid4

from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.contrib.auth.models import UserManager as DjangoUserManager
from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone


class Role(models.TextChoices):
    ETUDIANT = "etudiant", "Étudiant"
    RESPONSABLE_ENTREPRISE = "responsable_entreprise", "Responsable entreprise"
    TUTEUR_ENTREPRISE = "tuteur_entreprise", "Tuteur entreprise"
    ENCADRANT_ACADEMIQUE = "encadrant_academique", "Encadrant académique"
    ADMINISTRATEUR = "administrateur", "Administrateur"


class UserManager(DjangoUserManager):
    def create_superuser(self, username, email=None, password=None, **extra_fields):
        extra_fields.setdefault("role", Role.ADMINISTRATEUR)
        if extra_fields["role"] != Role.ADMINISTRATEUR:
            raise ValueError("Un superutilisateur doit avoir le rôle administrateur.")
        return super().create_superuser(username, email, password, **extra_fields)


class User(AbstractUser):
    """Un compte porte un rôle métier ; les droits Django restent distincts."""

    role = models.CharField(max_length=32, choices=Role.choices, default=Role.ETUDIANT)

    # Inscription en deux temps (F01) : le compte reste inactif tant que l'adresse
    # n'est pas confirmée. ``en_attente_confirmation`` distingue ce cas d'un compte
    # désactivé par un administrateur, qui ne doit jamais être réactivé par un lien.
    en_attente_confirmation = models.BooleanField(default=False)
    email_verifie_le = models.DateTimeField(null=True, blank=True)
    confirmation_token_hash = models.CharField(max_length=64, blank=True, default="", db_index=True)
    confirmation_token_expire_le = models.DateTimeField(null=True, blank=True)

    # Récupération de mot de passe (F05) : jeton 256 bits haché SHA-256, TTL 30 min.
    reset_token_hash = models.CharField(max_length=64, blank=True, default="", db_index=True)
    reset_token_expire_le = models.DateTimeField(null=True, blank=True)

    # Double authentification TOTP RFC 6238 pour les administrateurs (ADM-01 / AS-ADM01).
    mfa_secret = models.CharField(max_length=128, blank=True, default="")
    mfa_actif = models.BooleanField(default=False)
    mfa_codes_secours = models.JSONField(default=list, blank=True)
    mfa_dernier_creneau = models.BigIntegerField(null=True, blank=True)

    # Incrémenté lors d'un changement/réinitialisation de mot de passe ou d'une désactivation
    # pour invalider immédiatement toutes les autres sessions web et jetons mobiles.
    session_epoch = models.PositiveIntegerField(default=1)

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


class FormeJuridique(models.TextChoices):
    SARL = "SARL", "SARL"
    SARL_AU = "SARL_AU", "SARL AU"
    SA = "SA", "SA"
    SAS = "SAS", "SAS"
    SNC = "SNC", "SNC"
    SCS = "SCS", "SCS"
    AUTO_ENTREPRENEUR = "AUTO_ENTREPRENEUR", "Auto-entrepreneur"
    ASSOCIATION = "ASSOCIATION", "Association / Coopérative"
    ETABLISSEMENT_PUBLIC = "ETABLISSEMENT_PUBLIC", "Établissement public"
    AUTRE = "AUTRE", "Autre"


class Entreprise(models.Model):
    """Entreprise d'un responsable, soumise à validation administrative (règle R3, F40)."""

    nom = models.CharField(max_length=150)
    responsable = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="entreprise"
    )
    secteur = models.CharField(max_length=150, blank=True, default="")
    ville = models.CharField(max_length=100, blank=True, default="")
    # Informations juridiques recueillies à l'inscription pour le contrôle F40 (R3).
    # Valeurs par défaut vides pour préserver la compatibilité ascendante en base.
    forme_juridique = models.CharField(
        max_length=40,
        choices=FormeJuridique.choices,
        blank=True,
        default="",
    )
    ice = models.CharField(max_length=15, blank=True, default="")
    identifiant_fiscal = models.CharField(max_length=20, blank=True, default="")
    registre_commerce = models.CharField(max_length=64, blank=True, default="")
    adresse = models.CharField(max_length=255, blank=True, default="")
    # Vide tant que l'administrateur n'a pas validé l'entreprise (règle R3).
    validee_le = models.DateTimeField(null=True, blank=True, db_index=True)
    validee_par = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="entreprises_validees",
    )
    creee_le = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(validee_par__isnull=True) | models.Q(validee_le__isnull=False),
                name="accounts_entreprise_validation_coherente",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(forme_juridique="")
                    | models.Q(forme_juridique__in=FormeJuridique.values)
                ),
                name="accounts_entreprise_forme_juridique_valide",
            ),
        ]

    def __str__(self):
        return self.nom

    @property
    def est_validee(self) -> bool:
        return self.validee_le is not None

    @property
    def ice_cle_valide(self) -> bool | None:
        """Indique si la clé modulo 97 de l'ICE (15 chiffres) est mathématiquement valide."""
        if not self.ice:
            return None
        return len(self.ice) == 15 and self.ice.isdigit() and int(self.ice) % 97 == 0


class ProfilEtudiant(models.Model):
    """Profil académique et compétences de l'étudiant (F03, suggestions IA, dossier candidat)."""

    utilisateur = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profil_etudiant",
    )
    filiere = models.CharField(max_length=120, blank=True, default="")
    niveau = models.CharField(max_length=80, blank=True, default="")
    telephone = models.CharField(max_length=30, blank=True, default="")
    ville = models.CharField(max_length=100, blank=True, default="")
    competences = models.TextField(max_length=1500, blank=True, default="")
    bio = models.TextField(max_length=2000, blank=True, default="")
    disponibilite = models.CharField(max_length=120, blank=True, default="")
    url_portfolio = models.CharField(max_length=255, blank=True, default="")
    mise_a_jour_le = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Profil étudiant #{self.utilisateur_id}"


class ProfilTuteur(models.Model):
    """Rattachement exclusif d'un tuteur entreprise à son entreprise (F25, règle R4)."""

    utilisateur = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profil_tuteur",
    )
    entreprise = models.ForeignKey(
        Entreprise,
        on_delete=models.PROTECT,
        related_name="tuteurs",
    )
    poste = models.CharField(max_length=120, blank=True, default="")
    cree_le = models.DateTimeField(default=timezone.now)

    def __str__(self):
        return f"Tuteur #{self.utilisateur_id} ({self.entreprise_id})"
