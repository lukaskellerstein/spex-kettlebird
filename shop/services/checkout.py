"""Starting a payment: re-check stock, create the pending order and its holds, open Stripe."""

import logging

from django.db import transaction

from shop.models import Order, OrderLine, Product, ShopSettings
from shop.services import holds, payments
from shop.services.availability import available_units
from shop.services.money import order_total

logger = logging.getLogger(__name__)


class StockChanged(Exception):
    """A product in the basket is no longer available in the requested quantity."""


class PaymentUnavailable(Exception):
    """The payment provider could not be reached; nothing was charged."""


def quote(basket_lines):
    """Totals for the basket as priced right now: (items_total, shipping, total)."""
    shipping = ShopSettings.load().shipping_charge
    items_total, total = order_total(
        [(line.unit_price, line.quantity) for line in basket_lines], shipping
    )
    return items_total, shipping, total


def abandon_pending(order):
    """Customer started again or went back: free the old hold so it does not block them."""
    if order.payment_status == "pending":
        order.payment_status = "failed"
        order.save(update_fields=["payment_status"])
    holds.release_holds(order)


def start_payment(basket_lines, customer, replace_order=None):
    """Create a pending order with holds, then a Stripe session. Returns (order, redirect_url).

    Raises StockChanged (no order is created) if any line is short.
    """
    with transaction.atomic():  # SQLite BEGIN IMMEDIATE: writers are serialised
        if replace_order is not None:
            replace_order = Order.objects.filter(pk=replace_order.pk).first()
            if replace_order is not None:
                abandon_pending(replace_order)
        fresh = []
        for line in basket_lines:
            product = Product.objects.get(pk=line.product.pk)
            if not product.visible or available_units(product) < line.quantity:
                raise StockChanged(product.pk)
            fresh.append((product, line.quantity))
        shipping = ShopSettings.load().shipping_charge
        items_total, total = order_total([(p.price, q) for p, q in fresh], shipping)
        order = Order.objects.create(
            customer_name=customer["name"],
            address=customer["address"],
            country=customer["country"],
            email=customer["email"],
            items_total=items_total,
            shipping=shipping,
            total=total,
        )
        for product, quantity in fresh:
            OrderLine.objects.create(
                order=order,
                product=product,
                product_name=product.name,
                unit_price=product.price,
                quantity=quantity,
            )
        holds.create_holds(order, fresh)

    try:
        session_id, url = payments.create_checkout_session(order)
    except Exception as exc:
        logger.error("order %s: could not open payment session (%s)", order.pk, type(exc).__name__)
        abandon_pending(order)
        raise PaymentUnavailable() from exc
    order.stripe_session_id = session_id
    order.save(update_fields=["stripe_session_id"])
    logger.info("order %s: payment started", order.pk)
    return order, url
