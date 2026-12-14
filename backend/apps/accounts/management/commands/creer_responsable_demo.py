"""Compte fictif d'entreprise validée, pour la démonstration en local uniquement."""

from getpass import getpass

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Entreprise, Role

EMAIL_DEMO = "responsable.demo@example.com"


class Command(BaseCommand):
    help = "Crée un responsable fictif d'une entreprise validée (DJANGO_DEBUG=true requis)."

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Commande réservée au développement (DJANGO_DEBUG=true).")
        utilisateurs = get_user_model().objects
        if utilisateurs.filter(email=EMAIL_DEMO).exists():
            raise CommandError(f"Le compte {EMAIL_DEMO} existe déjà.")
        mot_de_passe = getpass("Mot de passe du compte de démonstration : ")
        try:
            validate_password(mot_de_passe)
        except ValidationError as exc:
            raise CommandError(" ".join(exc.messages)) from exc
        with transaction.atomic():
            compte = utilisateurs.create_user(
                username=EMAIL_DEMO,
                email=EMAIL_DEMO,
                password=mot_de_passe,
                first_name="Nadia",
                last_name="Démo",
                role=Role.RESPONSABLE_ENTREPRISE,
            )
            Entreprise.objects.create(
                nom="Atlas Démo (fictive)", responsable=compte, validee_le=timezone.now()
            )
        self.stdout.write(self.style.SUCCESS(f"Compte créé : {EMAIL_DEMO}"))
