from django.contrib.auth import get_user_model
from django.contrib.auth.backends import ModelBackend


class EmailBackend(ModelBackend):
    """Email + password sign-in for owners. Inactive owners are refused."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        email = username or kwargs.get("email")
        if not email or not password:
            return None
        Owner = get_user_model()
        try:
            owner = Owner.objects.get(email__iexact=email)
        except Owner.DoesNotExist:
            Owner().set_password(password)  # constant-ish timing
            return None
        if owner.check_password(password) and self.user_can_authenticate(owner):
            return owner
        return None
