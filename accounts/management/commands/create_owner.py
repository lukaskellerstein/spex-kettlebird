from getpass import getpass

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Create an owner who can sign in to the back office: create_owner <email>"

    def add_arguments(self, parser):
        parser.add_argument("email")

    def handle(self, *args, email, **options):
        Owner = get_user_model()
        if Owner.objects.filter(email__iexact=email).exists():
            raise CommandError("An owner with that email already exists.")
        password = getpass("Password: ")
        if password != getpass("Password (again): "):
            raise CommandError("The passwords do not match.")
        try:
            validate_password(password)
        except ValidationError as exc:
            raise CommandError(" ".join(exc.messages)) from exc
        Owner.objects.create_owner(email, password)
        self.stdout.write(self.style.SUCCESS("Owner created."))
