import logging

from django.contrib import messages
from django.http import Http404, HttpResponse, HttpResponseBadRequest
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from shop.forms import CheckoutForm
from shop.models import Order, Product, ShopSettings
from shop.services import basket, orders, payments
from shop.services import checkout as checkout_service
from shop.services import email as email_service
from shop.services.availability import in_stock

logger = logging.getLogger(__name__)


# --- Catalogue -------------------------------------------------------------


def catalogue(request):
    products = Product.objects.filter(visible=True)
    by_kind = {key: [] for key in Product.KIND_ORDER}
    for product in products:
        by_kind[product.kind].append({"product": product, "in_stock": in_stock(product)})
    groups = [
        {"key": key, "label": label, "items": by_kind[key]}
        for key, label in Product.KINDS
        if by_kind[key]
    ]
    return render(request, "shop/catalogue.html", {"groups": groups})


def product_detail(request, pk):
    product = get_object_or_404(Product, pk=pk)
    if not product.visible:
        raise Http404()
    return render(
        request,
        "shop/product_detail.html",
        {"product": product, "in_stock": in_stock(product)},
    )


def terms(request):
    return render(
        request,
        "shop/legal.html",
        {"title": "Terms", "text": ShopSettings.load().terms_text},
    )


def privacy(request):
    return render(
        request,
        "shop/legal.html",
        {"title": "Privacy", "text": ShopSettings.load().privacy_text},
    )


# --- Basket ----------------------------------------------------------------


@require_POST
def basket_add(request):
    product_id = request.POST.get("product_id")
    try:
        basket.add(request, product_id, request.POST.get("quantity", 1))
    except basket.BasketError as exc:
        messages.error(request, str(exc))
        visible = Product.objects.filter(pk=product_id, visible=True)
        if str(product_id).isdigit() and visible.exists():
            return redirect(f"/products/{int(product_id)}/")
        return redirect("/")
    messages.success(request, "Added to your basket.")
    return redirect("/basket/")


def basket_view(request):
    lines = basket.lines(request)
    items_total = sum(line.line_total for line in lines)
    return render(
        request,
        "shop/basket.html",
        {
            "lines": lines,
            "items_total": items_total,
            "has_problem": any(not line.ok for line in lines),
        },
    )


@require_POST
def basket_update(request):
    try:
        basket.update(request, request.POST.get("product_id"), request.POST.get("quantity"))
    except (basket.BasketError, ValueError, TypeError) as exc:
        messages.error(request, str(exc))
    return redirect("/basket/")


@require_POST
def basket_remove(request):
    try:
        basket.remove(request, request.POST.get("product_id"))
    except (ValueError, TypeError):
        pass
    return redirect("/basket/")


# --- Checkout --------------------------------------------------------------


def _render_checkout(request, form, lines, status=200):
    items_total, shipping, total = checkout_service.quote(lines)
    return render(
        request,
        "shop/checkout.html",
        {
            "form": form,
            "lines": lines,
            "items_total": items_total,
            "shipping": shipping,
            "total": total,
        },
        status=status,
    )


def checkout(request):
    """GET shows the form with items, shipping and the final total. A POST here is the same
    as POST /checkout/pay/ so the form works whichever URL it was sent to."""
    lines = basket.lines(request)
    if not lines:
        return redirect("/basket/")
    if request.method != "POST":
        if any(not line.ok for line in lines):
            messages.error(request, "Some items in your basket are no longer available.")
            return redirect("/basket/")
        return _render_checkout(request, CheckoutForm(), lines)
    # On POST the stock check inside start_payment is authoritative (409 page if short).

    form = CheckoutForm(request.POST)
    if not form.is_valid():
        return _render_checkout(request, form, lines)

    _, _, total = checkout_service.quote(lines)
    if request.POST.get("expected_total") != str(total):
        messages.warning(request, "The total changed since you opened this page. Please check it.")
        return _render_checkout(request, form, lines)

    previous = None
    previous_token = request.session.get("pending_order")
    if previous_token:
        previous = Order.objects.filter(token=previous_token, payment_status="pending").first()
    customer = {
        "name": form.cleaned_data["name"],
        "address": form.cleaned_data["address"],
        "email": form.cleaned_data["email"],
        "country": form.cleaned_data["country"],
    }
    try:
        order, url = checkout_service.start_payment(lines, customer, replace_order=previous)
    except checkout_service.StockChanged:
        return render(request, "shop/checkout_conflict.html", status=409)
    except checkout_service.PaymentUnavailable:
        messages.error(request, "Payment is not available right now. Nothing was charged.")
        return _render_checkout(request, form, lines, status=503)
    request.session["pending_order"] = order.token
    return redirect(url)


@require_POST
def checkout_pay(request):
    return checkout(request)


def _order_from_token(request):
    token = request.GET.get("o", "")
    return get_object_or_404(Order, token=token) if token else _raise_404()


def _raise_404():
    raise Http404()


def checkout_return(request):
    """State comes from our database only; the query string just says which order."""
    order = _order_from_token(request)
    if order.payment_status == "paid":
        basket.clear(request)
    return render(
        request,
        "shop/confirmation.html",
        {"order": order, "lines": order.lines.all()},
    )


def checkout_cancelled(request):
    order = _order_from_token(request)
    order = orders.cancel_order(order)
    return render(request, "shop/cancelled.html", {"order": order})


# --- Stripe webhook --------------------------------------------------------


@csrf_exempt
@require_POST
def stripe_webhook(request):
    signature = request.META.get("HTTP_STRIPE_SIGNATURE", "")
    try:
        event = payments.verify_webhook(request.body, signature)
    except payments.InvalidSignature:
        return HttpResponseBadRequest("Invalid signature")

    event_type = event.get("type")
    session = (event.get("data") or {}).get("object") or {}
    session_id = session.get("id")

    if event_type == "checkout.session.completed":
        if session.get("payment_status") == "paid" and session_id:
            outcome = orders.complete_payment(session_id)
            if outcome.state == "paid":
                email_service.send_paid_emails(outcome.order)
            elif outcome.state == "refunded":
                email_service.send_refund_notice(outcome.order)
    elif event_type == "checkout.session.expired":
        if session_id:
            orders.expire_session(session_id)
    return HttpResponse("ok")
