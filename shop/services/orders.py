"""Order state changes driven by the payment provider's verified webhook."""

import logging
from collections import Counter
from dataclasses import dataclass

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from shop.models import Order, Product
from shop.services import holds, payments

logger = logging.getLogger(__name__)


@dataclass
class Outcome:
    order: Order | None
    state: str  # paid | refunded | duplicate | unknown


def complete_payment(session_id):
    """Record a verified, paid Checkout Session exactly once (FR-010, FR-011a)."""
    with transaction.atomic():
        order = Order.objects.filter(stripe_session_id=session_id).first()
        if order is None:
            logger.warning("payment for an unknown session was ignored")
            return Outcome(None, "unknown")
        if order.payment_status in ("paid", "refunded"):
            return Outcome(order, "duplicate")

        wanted = Counter()
        for line in order.lines.all():
            wanted[line.product_id] += line.quantity
        products = {p.pk: p for p in Product.objects.filter(pk__in=wanted)}
        if all(products[pk].stock >= qty for pk, qty in wanted.items()):
            for pk, qty in wanted.items():
                Product.objects.filter(pk=pk).update(stock=F("stock") - qty)
            order.payment_status = "paid"
            order.status = "new"
            order.paid_at = timezone.now()
            order.save(update_fields=["payment_status", "status", "paid_at"])
            holds.release_holds(order)
            logger.info("order %s: paid", order.pk)
            return Outcome(order, "paid")

    # The stock is gone: refund in full. If the refund call fails the exception
    # propagates, the webhook answers 500 and Stripe redelivers it.
    payments.refund_session(session_id)
    with transaction.atomic():
        order = Order.objects.get(pk=order.pk)
        if order.payment_status in ("paid", "refunded"):
            return Outcome(order, "duplicate")
        order.payment_status = "refunded"
        order.save(update_fields=["payment_status"])
        holds.release_holds(order)
    logger.info("order %s: refunded, stock gone", order.pk)
    return Outcome(order, "refunded")


def expire_session(session_id):
    """The Stripe session expired unpaid: mark failed and free the holds."""
    with transaction.atomic():
        order = Order.objects.filter(stripe_session_id=session_id).first()
        if order is None:
            return None
        if order.payment_status == "pending":
            order.payment_status = "failed"
            order.save(update_fields=["payment_status"])
        holds.release_holds(order)
    return order


def cancel_order(order):
    """The customer came back from the payment page without paying."""
    with transaction.atomic():
        order = Order.objects.get(pk=order.pk)
        if order.payment_status == "pending":
            order.payment_status = "failed"
            order.save(update_fields=["payment_status"])
            holds.release_holds(order)
    return order
