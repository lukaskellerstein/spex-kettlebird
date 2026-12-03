from django import forms
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password

from shop.models import Product
from shop.services import photos
from shop.services.money import parse_money, to_decimal_string


class ProductForm(forms.Form):
    kind = forms.ChoiceField(choices=Product.KINDS, label="Kind")
    name = forms.CharField(max_length=120, label="Name")
    short_text = forms.CharField(
        max_length=500, label="Short text", widget=forms.Textarea(attrs={"rows": 3})
    )
    photo = forms.FileField(required=False, label="Photo")
    price = forms.CharField(label="Price (tax included)")
    stock = forms.IntegerField(min_value=0, label="Stock")

    def __init__(self, *args, instance=None, **kwargs):
        self.instance = instance
        if instance is not None and not args and "initial" not in kwargs:
            kwargs["initial"] = {
                "kind": instance.kind,
                "name": instance.name,
                "short_text": instance.short_text,
                "price": to_decimal_string(instance.price),
                "stock": instance.stock,
            }
        super().__init__(*args, **kwargs)

    def clean_name(self):
        value = self.cleaned_data["name"].strip()
        if not value:
            raise forms.ValidationError("This field is required.")
        return value

    def clean_short_text(self):
        value = self.cleaned_data["short_text"].strip()
        if not value:
            raise forms.ValidationError("This field is required.")
        return value

    def clean_price(self):
        try:
            minor = parse_money(self.cleaned_data["price"])
        except ValueError as exc:
            raise forms.ValidationError(str(exc)) from exc
        if minor < 0:
            raise forms.ValidationError("The price cannot be negative.")
        return minor

    def clean_stock(self):
        value = self.cleaned_data["stock"]
        if value < 0:
            raise forms.ValidationError("Stock cannot be negative.")
        return value

    def clean(self):
        cleaned = super().clean()
        upload = self.files.get("photo") if self.files else None
        if upload:
            try:
                photos.process_photo(upload)
            except forms.ValidationError as exc:
                self.add_error("photo", exc)
        elif self.instance is None or not self.instance.photo:
            self.add_error("photo", "A photo is required.")
        return cleaned

    def save(self):
        data = self.cleaned_data
        product = self.instance or Product()
        product.kind = data["kind"]
        product.name = data["name"]
        product.short_text = data["short_text"]
        product.price = data["price"]
        product.stock = data["stock"]
        upload = self.files.get("photo") if self.files else None
        if upload:
            product.photo.name = photos.store_photo(upload)
        product.save()
        return product


class SettingsForm(forms.Form):
    shipping_charge = forms.CharField(label="Shipping charge (flat, per order)")
    terms_text = forms.CharField(
        required=False, label="Terms of sale", widget=forms.Textarea(attrs={"rows": 8})
    )
    privacy_text = forms.CharField(
        required=False, label="Privacy notice", widget=forms.Textarea(attrs={"rows": 8})
    )

    def clean_shipping_charge(self):
        try:
            minor = parse_money(self.cleaned_data["shipping_charge"])
        except ValueError as exc:
            raise forms.ValidationError(str(exc)) from exc
        if minor < 0:
            raise forms.ValidationError("The shipping charge cannot be negative.")
        return minor


class AccountForm(forms.Form):
    email = forms.EmailField(label="Email")
    current_password = forms.CharField(
        widget=forms.PasswordInput, label="Current password", required=False
    )
    new_password = forms.CharField(
        widget=forms.PasswordInput, label="New password", required=False
    )
    new_password_again = forms.CharField(
        widget=forms.PasswordInput, label="New password (again)", required=False
    )

    def __init__(self, *args, owner, **kwargs):
        self.owner = owner
        super().__init__(*args, **kwargs)

    def clean_email(self):
        email = self.cleaned_data["email"].strip().lower()
        Owner = get_user_model()
        if Owner.objects.filter(email__iexact=email).exclude(pk=self.owner.pk).exists():
            raise forms.ValidationError("That email is already used by another owner.")
        return email

    def clean(self):
        cleaned = super().clean()
        new = cleaned.get("new_password")
        email = cleaned.get("email")
        email_changed = email and email != self.owner.email.lower()
        if new or email_changed:
            if not self.owner.check_password(cleaned.get("current_password") or ""):
                self.add_error("current_password", "Enter your current password to change these.")
        if new:
            if new != cleaned.get("new_password_again"):
                self.add_error("new_password_again", "The two passwords do not match.")
            else:
                try:
                    validate_password(new, self.owner)
                except forms.ValidationError as exc:
                    self.add_error("new_password", exc)
        return cleaned
