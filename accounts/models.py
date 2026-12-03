from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models


class OwnerManager(BaseUserManager):
    use_in_migrations = True

    def create_owner(self, email, password):
        if not email:
            raise ValueError("Owners need an email address")
        owner = self.model(email=self.normalize_email(email).lower())
        owner.set_password(password)
        owner.save(using=self._db)
        return owner

    def get_by_natural_key(self, email):
        return self.get(email__iexact=email)


class Owner(AbstractBaseUser):
    """One of the two shop owners. Signs in with email; no sign-up route exists."""

    email = models.EmailField(unique=True)
    is_active = models.BooleanField(default=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = OwnerManager()

    def __str__(self):
        return self.email
