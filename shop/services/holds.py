from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from shop.models import StockHold


def create_holds(order, quantities):
    """quantities: iterable of (product, quantity). Holds expire HOLD_MINUTES from now."""
    expires = timezone.now() + timedelta(minutes=settings.HOLD_MINUTES)
    for product, quantity in quantities:
        StockHold.objects.create(
            order=order, product=product, quantity=quantity, expires_at=expires
        )


def release_holds(order):
    StockHold.objects.filter(order=order, released=False).update(released=True)
