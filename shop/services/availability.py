"""The single seam for stock and availability (research §14).

Every read of "how many can be bought" goes through this module so that tea
sizes can be added later by changing only these functions.
"""

from django.db.models import Sum
from django.utils import timezone

from shop.models import StockHold


def held_units(product, exclude_order=None):
    """Units in active holds: not released, not expired, order still pending."""
    holds = StockHold.objects.filter(
        product=product,
        released=False,
        expires_at__gt=timezone.now(),
        order__payment_status="pending",
    )
    if exclude_order is not None:
        holds = holds.exclude(order=exclude_order)
    return holds.aggregate(total=Sum("quantity"))["total"] or 0


def available_units(product, exclude_order=None):
    return max(0, product.stock - held_units(product, exclude_order))


def in_stock(product):
    return available_units(product) > 0
