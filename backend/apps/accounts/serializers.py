import re
from urllib.parse import urlsplit

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator
from rest_framework import serializers

from .models import FormeJuridique, ProfilEtudiant, ProfilTuteur

User = get_user_model()

# Domaine exact du PRD (F01) : les sous-domaines ne sont pas acceptés.
DOMAINE_INSTITUTIONNEL = re.compile(r"^[^@\s]+@uca\.ac\.ma$")
ICE_FORMAT = re.compile(r"^\d{15}$")
IDENTIFIANT_FISCAL_FORMAT = re.compile(r"^\d{7,10}$")
REGISTRE_COMMERCE_FORMAT = re.compile(r"^[A-Za-z0-9À-ÖØ-öø-ÿ \-/.,]{2,64}$")


class SerializerStrict(serializers.Serializer):
    """Refuse tout champ non déclaré (``additionalProperties: false`` du contrat)."""

    def to_internal_value(self, data):
        if hasattr(data, "keys"):
            inconnus = set(data.keys()) - set(self.fields)
            if inconnus:
                raise serializers.ValidationError(
                    {str(champ): ["Champ non autorisé."] for champ in sorted(inconnus)}
                )
        return super().to_internal_value(data)


class InscriptionEtudiantSerializer(SerializerStrict):
    email = serializers.EmailField(max_length=150)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    password = serializers.CharField(
        max_length=128,
        min_length=12,
        write_only=True,
        trim_whitespace=False,
    )

    def validate_email(self, valeur):
        email = valeur.strip().lower()
        if not DOMAINE_INSTITUTIONNEL.fullmatch(email):
            raise serializers.ValidationError("Utilisez votre adresse institutionnelle.")
        return email

    def validate(self, attrs):
        # Similitude vérifiée contre les informations du futur compte.
        utilisateur = User(
            username=attrs["email"],
            email=attrs["email"],
            first_name=attrs["first_name"],
            last_name=attrs["last_name"],
        )
        try:
            validate_password(attrs["password"], user=utilisateur)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc
        return attrs


def _valider_texte_sans_controle(valeur: str, *, label: str) -> str:
    """Rejette les caractères de contrôle ASCII dans un champ d'inscription."""
    if any(ord(caractere) < 32 or ord(caractere) == 127 for caractere in valeur):
        raise serializers.ValidationError(f"Caractères de contrôle interdits dans {label}.")
    return valeur.strip()


class InscriptionEntrepriseSerializer(SerializerStrict):
    """Champs minimaux pour l'inscription responsable entreprise (F01, #129, AS-ENT00).

    Tout champ privilégié ou inconnu (``role``, ``is_active``, ``is_staff``,
    ``est_validee``, ``status``, ``company_id``…) est rejeté en 422.
    """

    email = serializers.EmailField(max_length=150)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    password = serializers.CharField(
        max_length=128,
        min_length=12,
        write_only=True,
        trim_whitespace=False,
    )
    company_name = serializers.CharField(min_length=2, max_length=150)
    company_sector = serializers.CharField(
        max_length=150, required=False, allow_blank=True, default=""
    )
    company_city = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )
    company_legal_form = serializers.ChoiceField(choices=FormeJuridique.choices)
    company_ice = serializers.CharField(min_length=15, max_length=15)
    company_if = serializers.CharField(min_length=7, max_length=10)
    company_rc = serializers.CharField(min_length=2, max_length=64)
    company_address = serializers.CharField(min_length=5, max_length=255)

    def validate_email(self, valeur: str) -> str:
        return valeur.strip().lower()

    def validate_first_name(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le prénom")

    def validate_last_name(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le nom")

    def validate_company_name(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le nom de l'entreprise")
        if len(nettoye) < 2:
            raise serializers.ValidationError(
                "Le nom de l'entreprise doit contenir au moins 2 caractères."
            )
        return nettoye

    def validate_company_sector(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le secteur")

    def validate_company_city(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="la ville")

    def validate_company_ice(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="l'ICE")
        if not ICE_FORMAT.fullmatch(nettoye):
            raise serializers.ValidationError("L'ICE doit contenir exactement 15 chiffres.")
        return nettoye

    def validate_company_if(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="l'identifiant fiscal")
        if not IDENTIFIANT_FISCAL_FORMAT.fullmatch(nettoye):
            raise serializers.ValidationError(
                "L'identifiant fiscal (IF / IFU) doit contenir entre 7 et 10 chiffres."
            )
        return nettoye

    def validate_company_rc(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le registre de commerce")
        if not REGISTRE_COMMERCE_FORMAT.fullmatch(nettoye):
            raise serializers.ValidationError(
                "Le registre de commerce (RC / RCE) contient des caractères non autorisés."
            )
        return nettoye

    def validate_company_address(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="l'adresse du siège")
        if len(nettoye) < 5:
            raise serializers.ValidationError(
                "L'adresse du siège doit contenir au moins 5 caractères."
            )
        return nettoye

    def validate(self, attrs):
        utilisateur = User(
            username=attrs["email"],
            email=attrs["email"],
            first_name=attrs["first_name"],
            last_name=attrs["last_name"],
        )
        try:
            validate_password(attrs["password"], user=utilisateur)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc
        return attrs


class ConfirmationSerializer(SerializerStrict):
    token = serializers.CharField(max_length=512, min_length=1, trim_whitespace=False)


class ConnexionSerializer(SerializerStrict):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(
        max_length=128,
        min_length=1,
        write_only=True,
        trim_whitespace=False,
    )

    def validate_email(self, valeur):
        return valeur.strip().lower()


class MeSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "role"]
        read_only_fields = fields


class ProfilLectureSerializer(serializers.ModelSerializer):
    """Vue détaillée du profil personnel ; distingue l'état MFA sans exposer de secret."""

    mfa_verifie = serializers.SerializerMethodField()
    mfa_requis = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "role",
            "mfa_actif",
            "mfa_verifie",
            "mfa_requis",
        ]
        read_only_fields = fields

    def get_mfa_verifie(self, obj) -> bool:
        requete = self.context.get("request")
        session = getattr(requete, "session", None)
        return bool(session is not None and session.get("mfa_verifie") is True)

    def get_mfa_requis(self, obj) -> bool:
        from django.conf import settings

        from .models import Role

        if obj.role != Role.ADMINISTRATEUR:
            return False
        return bool(obj.mfa_actif or settings.ADMIN_MFA_REQUIRED)


class ProfilEditionSerializer(SerializerStrict):
    """Liste blanche explicite (F03 / AS-ADM03 / AS-ETU02) : seuls nom et prénom."""

    first_name = serializers.CharField(min_length=1, max_length=150)
    last_name = serializers.CharField(min_length=1, max_length=150)

    def validate_first_name(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le prénom")
        if not nettoye:
            raise serializers.ValidationError("Le prénom est obligatoire.")
        return nettoye

    def validate_last_name(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le nom")
        if not nettoye:
            raise serializers.ValidationError("Le nom est obligatoire.")
        return nettoye


class ChangementMotDePasseSerializer(SerializerStrict):
    """Changement de mot de passe authentifié (F03 / ADM-02 / ENC-02 / ETU-02)."""

    current_password = serializers.CharField(
        min_length=1,
        max_length=128,
        write_only=True,
        trim_whitespace=False,
    )
    new_password = serializers.CharField(
        min_length=12,
        max_length=128,
        write_only=True,
        trim_whitespace=False,
    )


class DemandeReinitialisationSerializer(SerializerStrict):
    """Demande publique de réinitialisation de mot de passe (F05 / ADM-03)."""

    email = serializers.EmailField(max_length=254)

    def validate_email(self, valeur: str) -> str:
        return valeur.strip().lower()


class ConfirmationReinitialisationSerializer(SerializerStrict):
    """Consommation d'un lien de réinitialisation (F05 / AS-ADM04)."""

    token = serializers.CharField(min_length=1, max_length=512, trim_whitespace=False)
    new_password = serializers.CharField(
        min_length=12,
        max_length=128,
        write_only=True,
        trim_whitespace=False,
    )


class CodeMfaSerializer(SerializerStrict):
    """Code TOTP à 6 chiffres ou code de secours (ADM-01 / AS-ADM01)."""

    code = serializers.CharField(min_length=6, max_length=16, trim_whitespace=True)


class MfaSetupRequeteSerializer(SerializerStrict):
    """Corps vide obligatoire pour initier l'enrôlement MFA."""


class MfaStatutSerializer(serializers.Serializer):
    mfa_actif = serializers.BooleanField()
    mfa_verifie = serializers.BooleanField()
    mfa_requis = serializers.BooleanField()
    codes_secours_restants = serializers.IntegerField()


class MfaSetupReponseSerializer(serializers.Serializer):
    secret = serializers.CharField()
    otpauth_uri = serializers.CharField()


class MfaConfirmReponseSerializer(serializers.Serializer):
    mfa_actif = serializers.BooleanField()
    mfa_verifie = serializers.BooleanField()
    recovery_codes = serializers.ListField(child=serializers.CharField())


class MfaVerifyReponseSerializer(serializers.Serializer):
    mfa_actif = serializers.BooleanField()
    mfa_verifie = serializers.BooleanField()
    methode = serializers.CharField()


def _valider_texte_multiligne(valeur: str, *, label: str) -> str:
    if any(
        (ord(caractere) < 32 and caractere not in ("\n", "\r", "\t")) or ord(caractere) == 127
        for caractere in valeur
    ):
        raise serializers.ValidationError(f"Caractères de contrôle interdits dans {label}.")
    return valeur.strip()


def _calculer_completude_profil(profil: ProfilEtudiant | None) -> int:
    if profil is None:
        return 0
    champs = (
        profil.filiere,
        profil.niveau,
        profil.ville,
        profil.competences,
        profil.bio,
        profil.disponibilite,
    )
    remplis = sum(1 for c in champs if (c or "").strip())
    return round((remplis / len(champs)) * 100)


class ProfilEtudiantLectureSerializer(serializers.Serializer):
    """Profil académique complet de l'étudiant (lecture seule côté API)."""

    filiere = serializers.CharField(read_only=True)
    niveau = serializers.CharField(read_only=True)
    telephone = serializers.CharField(read_only=True)
    ville = serializers.CharField(read_only=True)
    competences = serializers.CharField(read_only=True)
    bio = serializers.CharField(read_only=True)
    disponibilite = serializers.CharField(read_only=True)
    url_portfolio = serializers.CharField(read_only=True)
    completude = serializers.IntegerField(read_only=True)
    mise_a_jour_le = serializers.DateTimeField(read_only=True, allow_null=True)

    @classmethod
    def depuis_utilisateur(cls, utilisateur) -> dict:
        profil = getattr(utilisateur, "profil_etudiant", None)
        if profil is None:
            profil = ProfilEtudiant.objects.filter(utilisateur=utilisateur).first()
        return {
            "filiere": profil.filiere if profil else "",
            "niveau": profil.niveau if profil else "",
            "telephone": profil.telephone if profil else "",
            "ville": profil.ville if profil else "",
            "competences": profil.competences if profil else "",
            "bio": profil.bio if profil else "",
            "disponibilite": profil.disponibilite if profil else "",
            "url_portfolio": profil.url_portfolio if profil else "",
            "completude": _calculer_completude_profil(profil),
            "mise_a_jour_le": profil.mise_a_jour_le if profil else None,
        }


class ProfilEtudiantEditionSerializer(SerializerStrict):
    """Édition stricte du profil étudiant (F03) : rejette tout champ inconnu (422)."""

    filiere = serializers.CharField(max_length=120, required=False, allow_blank=True)
    niveau = serializers.CharField(max_length=80, required=False, allow_blank=True)
    telephone = serializers.CharField(max_length=30, required=False, allow_blank=True)
    ville = serializers.CharField(max_length=100, required=False, allow_blank=True)
    competences = serializers.CharField(max_length=1500, required=False, allow_blank=True)
    bio = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    disponibilite = serializers.CharField(max_length=120, required=False, allow_blank=True)
    url_portfolio = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate_filiere(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="la filière")

    def validate_niveau(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le niveau")

    def validate_telephone(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le téléphone")
        if nettoye and not re.fullmatch(r"[+0-9 .-]{8,25}", nettoye):
            raise serializers.ValidationError("Format de numéro de téléphone invalide.")
        return nettoye

    def validate_ville(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="la ville")

    def validate_competences(self, valeur: str) -> str:
        return _valider_texte_multiligne(valeur, label="les compétences")

    def validate_bio(self, valeur: str) -> str:
        return _valider_texte_multiligne(valeur, label="la présentation")

    def validate_disponibilite(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="la disponibilité")

    def validate_url_portfolio(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le lien portfolio")
        if not nettoye:
            return ""
        try:
            URLValidator(schemes=["https"])(nettoye)
            analyse = urlsplit(nettoye)
            if analyse.username is not None or analyse.password is not None:
                raise DjangoValidationError("Identifiants interdits dans l'URL.")
        except (DjangoValidationError, ValueError) as exc:
            raise serializers.ValidationError(
                "Le lien portfolio doit être une URL HTTPS valide."
            ) from exc
        return nettoye


class CreationTuteurEntrepriseSerializer(SerializerStrict):
    """Création d'un compte tuteur entreprise rattaché à l'entreprise (F25, R4)."""

    email = serializers.EmailField(max_length=150)
    first_name = serializers.CharField(min_length=1, max_length=150)
    last_name = serializers.CharField(min_length=1, max_length=150)
    poste = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    password = serializers.CharField(
        min_length=12,
        max_length=128,
        write_only=True,
        trim_whitespace=False,
    )

    def validate_email(self, valeur: str) -> str:
        return valeur.strip().lower()

    def validate_first_name(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le prénom")

    def validate_last_name(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le nom")

    def validate_poste(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le poste")

    def validate(self, attrs):
        utilisateur = User(
            username=attrs["email"],
            email=attrs["email"],
            first_name=attrs["first_name"],
            last_name=attrs["last_name"],
        )
        try:
            validate_password(attrs["password"], user=utilisateur)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc
        return attrs


class TuteurEntrepriseSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(source="utilisateur.id", read_only=True)
    email = serializers.EmailField(source="utilisateur.email", read_only=True)
    first_name = serializers.CharField(source="utilisateur.first_name", read_only=True)
    last_name = serializers.CharField(source="utilisateur.last_name", read_only=True)
    is_active = serializers.BooleanField(source="utilisateur.is_active", read_only=True)

    class Meta:
        model = ProfilTuteur
        fields = ["id", "email", "first_name", "last_name", "poste", "is_active", "cree_le"]
        read_only_fields = fields


class CreationEncadrantAdminSerializer(SerializerStrict):
    """Création d'un encadrant académique (@uca.ac.ma) par un administrateur."""

    email = serializers.EmailField(max_length=150)
    first_name = serializers.CharField(min_length=1, max_length=150)
    last_name = serializers.CharField(min_length=1, max_length=150)

    def validate_email(self, valeur: str) -> str:
        email = valeur.strip().lower()
        if not DOMAINE_INSTITUTIONNEL.fullmatch(email):
            raise serializers.ValidationError(
                "Utilisez une adresse institutionnelle (@uca.ac.ma)."
            )
        return email

    def validate_first_name(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le prénom")
        if not nettoye:
            raise serializers.ValidationError("Le prénom est obligatoire.")
        return nettoye

    def validate_last_name(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le nom")
        if not nettoye:
            raise serializers.ValidationError("Le nom est obligatoire.")
        return nettoye


class CreationEtudiantAdminSerializer(CreationEncadrantAdminSerializer):
    """Création manuelle d'un compte étudiant (@uca.ac.ma) par un administrateur."""


class CreationEntrepriseAdminSerializer(SerializerStrict):
    """Création d'une entreprise validée et de son responsable par un administrateur (sans MDP)."""

    email = serializers.EmailField(max_length=150)
    first_name = serializers.CharField(min_length=1, max_length=150)
    last_name = serializers.CharField(min_length=1, max_length=150)
    company_name = serializers.CharField(min_length=2, max_length=150)
    company_sector = serializers.CharField(
        max_length=150, required=False, allow_blank=True, default=""
    )
    company_city = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )
    company_legal_form = serializers.ChoiceField(choices=FormeJuridique.choices)
    company_ice = serializers.CharField(min_length=15, max_length=15)
    company_if = serializers.CharField(min_length=7, max_length=10)
    company_rc = serializers.CharField(min_length=2, max_length=64)
    company_address = serializers.CharField(min_length=5, max_length=255)

    def validate_email(self, valeur: str) -> str:
        return valeur.strip().lower()

    def validate_first_name(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le prénom")
        if not nettoye:
            raise serializers.ValidationError("Le prénom est obligatoire.")
        return nettoye

    def validate_last_name(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le nom")
        if not nettoye:
            raise serializers.ValidationError("Le nom est obligatoire.")
        return nettoye

    def validate_company_name(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le nom de l'entreprise")
        if len(nettoye) < 2:
            raise serializers.ValidationError(
                "Le nom de l'entreprise doit contenir au moins 2 caractères."
            )
        return nettoye

    def validate_company_sector(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="le secteur")

    def validate_company_city(self, valeur: str) -> str:
        return _valider_texte_sans_controle(valeur, label="la ville")

    def validate_company_ice(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="l'ICE")
        if not ICE_FORMAT.fullmatch(nettoye) or int(nettoye) % 97 != 0:
            raise serializers.ValidationError(
                "L'ICE doit contenir 15 chiffres avec une clé de contrôle valide."
            )
        return nettoye

    def validate_company_if(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="l'identifiant fiscal")
        if not IDENTIFIANT_FISCAL_FORMAT.fullmatch(nettoye):
            raise serializers.ValidationError(
                "L'identifiant fiscal (IF / IFU) doit contenir entre 7 et 10 chiffres."
            )
        return nettoye

    def validate_company_rc(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="le registre de commerce")
        if not REGISTRE_COMMERCE_FORMAT.fullmatch(nettoye):
            raise serializers.ValidationError(
                "Le registre de commerce (RC / RCE) contient des caractères non autorisés."
            )
        return nettoye

    def validate_company_address(self, valeur: str) -> str:
        nettoye = _valider_texte_sans_controle(valeur, label="l'adresse du siège")
        if len(nettoye) < 5:
            raise serializers.ValidationError(
                "L'adresse du siège doit contenir au moins 5 caractères."
            )
        return nettoye
