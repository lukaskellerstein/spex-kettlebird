"""The only module that imports the Stripe SDK. No card data is ever handled here."""

import json
import time

import stripe
from django.conf import settings

from shop.services.money import line_total

# Stripe requires a Checkout Session to live at least 30 minutes.
SESSION_LIFETIME_SECONDS = 31 * 60


class InvalidSignature(Exception):
    pass


def _line_items(order):
    items = [
        {
            "quantity": line.quantity,
            "price_data": {
                "currency": settings.CURRENCY,
                "unit_amount": line.unit_price,
                "product_data": {"name": line.product_name},
            },
        }
        for line in order.lines.all()
    ]
    if order.shipping > 0:
        items.append(
            {
                "quantity": 1,
                "price_data": {
                    "currency": settings.CURRENCY,
                    "unit_amount": order.shipping,
                    "product_data": {"name": "Shipping"},
                },
            }
        )
    return items


def create_checkout_session(order):
    """Create a hosted Checkout Session for the order. Returns (session_id, redirect_url)."""
    items = _line_items(order)
    charged = sum(i["price_data"]["unit_amount"] * i["quantity"] for i in items)
    expected = (
        sum(line_total(line.unit_price, line.quantity) for line in order.lines.all())
        + order.shipping
    )
    if charged != order.total or expected != order.total:
        raise ValueError("Stripe total does not match the order total")
    session = stripe.checkout.Session.create(
        api_key=settings.STRIPE_SECRET_KEY,
        mode="payment",
        line_items=items,
        client_reference_id=order.token,
        customer_email=order.email,
        metadata={"order": order.token},
        success_url=f"{settings.SITE_URL}/checkout/return/?o={order.token}",
        cancel_url=f"{settings.SITE_URL}/checkout/cancelled/?o={order.token}",
        expires_at=int(time.time()) + SESSION_LIFETIME_SECONDS,
    )
    return session["id"], session["url"]


def refund_session(session_id):
    """Fully refund the payment behind a Checkout Session (idempotent per session)."""
    session = stripe.checkout.Session.retrieve(session_id, api_key=settings.STRIPE_SECRET_KEY)
    intent = session.get("payment_intent")
    if not intent:
        raise RuntimeError("Checkout Session has no payment to refund")
    stripe.Refund.create(
        api_key=settings.STRIPE_SECRET_KEY,
        payment_intent=intent,
        idempotency_key=f"kettlebird-refund-{session_id}",
    )


def verify_webhook(payload, signature):
    """Return the verified event as a plain dict, or raise InvalidSignature."""
    try:
        stripe.Webhook.construct_event(payload, signature, settings.STRIPE_WEBHOOK_SECRET)
        # The SDK's event object is not a dict; the payload is now known to be authentic,
        # so hand the rest of the code plain JSON.
        return json.loads(payload)
    except (ValueError, stripe.SignatureVerificationError) as exc:
        raise InvalidSignature("Invalid webhook signature") from exc
