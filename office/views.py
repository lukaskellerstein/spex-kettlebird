from django.conf import settings
from django.contrib import messages
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.views import LoginView
from django.core.cache import cache
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_POST

from shop.models import Order, Product, ShopSettings
from shop.services import email as email_service
from shop.services.money import to_decimal_string

from .forms import AccountForm, ProductForm, SettingsForm

# --- Sign-in -----------------------------------------------------------------


def _client_ip(request):
    return request.META.get("REMOTE_ADDR", "")


class ThrottledLoginView(LoginView):
    """Email + password sign-in. After repeated failures the owner/IP stays locked out
    for a while, even if the correct password is then entered (FR-014)."""

    template_name = "office/login.html"
    redirect_authenticated_user = True

    def _keys(self, request):
        email = (request.POST.get("username") or "").strip().lower()
        return [f"login-fail:ip:{_client_ip(request)}", f"login-fail:email:{email}"]

    def _locked(self, request):
        return any(
            cache.get(key, 0) >= settings.LOGIN_MAX_FAILURES for key in self._keys(request)
        )

    def post(self, request, *args, **kwargs):
        if self._locked(request):
            form = self.get_form()
            form.full_clean()
            form.add_error(None, "Too many failed attempts. Please wait a while and try again.")
            return self.render_to_response(self.get_context_data(form=form), status=429)
        return super().post(request, *args, **kwargs)

    def form_invalid(self, form):
        for key in self._keys(self.request):
            try:
                cache.incr(key)
            except ValueError:
                cache.set(key, 1, settings.LOGIN_LOCKOUT_SECONDS)
        return super().form_invalid(form)

    def form_valid(self, form):
        for key in self._keys(self.request):
            cache.delete(key)
        return super().form_valid(form)


# --- Orders ------------------------------------------------------------------


def order_new(request):
    orders = Order.objects.filter(payment_status="paid", status="new")
    return render(request, "office/order_list.html", {"orders": orders, "title": "New orders"})


def order_all(request):
    orders = Order.objects.filter(payment_status="paid")
    return render(request, "office/order_list.html", {"orders": orders, "title": "All orders"})


def _paid_order(token):
    # Only paid orders are visible to owners; pending, failed and refunded are not (4.3).
    return get_object_or_404(Order, token=token, payment_status="paid")


def order_detail(request, token):
    order = _paid_order(token)
    return render(request, "office/order_detail.html", {"order": order, "lines": order.lines.all()})


@require_POST
def order_ship(request, token):
    order = _paid_order(token)
    if order.status != "shipped":
        order.status = "shipped"
        order.shipped_at = timezone.now()
        order.save(update_fields=["status", "shipped_at"])
        messages.success(request, f"Order #{order.pk} marked as shipped.")
    return redirect("/office/")


@require_POST
def order_resend_email(request, token):
    order = _paid_order(token)
    if email_service.resend_confirmation(order):
        messages.success(request, "The email was sent.")
    else:
        messages.error(request, "The email could not be sent. The error is shown on the order.")
    return redirect(f"/office/orders/{order.token}/")


# --- Products ----------------------------------------------------------------


def product_list(request):
    return render(request, "office/product_list.html", {"products": Product.objects.all()})


def product_new(request):
    form = ProductForm(request.POST or None, request.FILES or None)
    if request.method == "POST" and form.is_valid():
        product = form.save()
        messages.success(request, f"“{product.name}” was added.")
        return redirect("/office/products/")
    return render(request, "office/product_form.html", {"form": form, "product": None})


def product_edit(request, pk):
    product = get_object_or_404(Product, pk=pk)
    if request.method == "POST":
        form = ProductForm(request.POST, request.FILES, instance=product)
        if form.is_valid():
            form.save()
            messages.success(request, f"“{product.name}” was saved.")
            return redirect("/office/products/")
    else:
        form = ProductForm(instance=product)
    return render(request, "office/product_form.html", {"form": form, "product": product})


def _set_visible(request, pk, visible):
    product = get_object_or_404(Product, pk=pk)
    product.visible = visible
    product.save(update_fields=["visible", "updated_at"])
    messages.success(
        request, f"“{product.name}” is now {'shown in' if visible else 'hidden from'} the shop."
    )
    return redirect("/office/products/")


@require_POST
def product_hide(request, pk):
    return _set_visible(request, pk, False)


@require_POST
def product_show(request, pk):
    return _set_visible(request, pk, True)


# --- Settings and account ----------------------------------------------------


def settings_view(request):
    row = ShopSettings.load()
    if request.method == "POST":
        form = SettingsForm(request.POST)
        if form.is_valid():
            row.shipping_charge = form.cleaned_data["shipping_charge"]
            row.terms_text = form.cleaned_data["terms_text"]
            row.privacy_text = form.cleaned_data["privacy_text"]
            row.save()
            messages.success(request, "Settings saved.")
            return redirect("/office/settings/")
    else:
        form = SettingsForm(
            initial={
                "shipping_charge": to_decimal_string(row.shipping_charge),
                "terms_text": row.terms_text,
                "privacy_text": row.privacy_text,
            }
        )
    return render(request, "office/settings.html", {"form": form})


def account_view(request):
    owner = request.user
    if request.method == "POST":
        form = AccountForm(request.POST, owner=owner)
        if form.is_valid():
            owner.email = form.cleaned_data["email"]
            new = form.cleaned_data.get("new_password")
            if new:
                owner.set_password(new)
            owner.save()
            if new:
                update_session_auth_hash(request, owner)  # stay signed in here only
            messages.success(request, "Your account was updated.")
            return redirect("/office/account/")
    else:
        form = AccountForm(initial={"email": owner.email}, owner=owner)
    return render(request, "office/account.html", {"form": form})
