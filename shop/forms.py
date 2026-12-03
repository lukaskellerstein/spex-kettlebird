from django import forms
from django.conf import settings


class CheckoutForm(forms.Form):
    name = forms.CharField(max_length=200, label="Full name")
    address = forms.CharField(
        max_length=500, label="Delivery address", widget=forms.Textarea(attrs={"rows": 3})
    )
    email = forms.EmailField(max_length=254, label="Email")
    country = forms.CharField(max_length=100, label="Country")

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["country"].initial = settings.SHIP_TO_COUNTRY

    def clean_name(self):
        return self.cleaned_data["name"].strip()

    def clean_address(self):
        value = self.cleaned_data["address"].strip()
        if len(value) < 5:
            raise forms.ValidationError("Please enter your full delivery address.")
        return value

    def clean_country(self):
        value = self.cleaned_data["country"].strip()
        if value.casefold() != settings.SHIP_TO_COUNTRY.casefold():
            raise forms.ValidationError(f"We ship only inside {settings.SHIP_TO_COUNTRY}.")
        return settings.SHIP_TO_COUNTRY
