from datetime import timedelta

from django.utils import timezone

from shop.models import StockHold
from shop.services.availability import available_units, in_stock


def test_stock_without_holds(make_product):
    product = make_product(stock=5)
    assert available_units(product) == 5
    assert in_stock(product)


def test_zero_stock_is_out(make_product):
    assert not in_stock(make_product(stock=0))


def test_active_hold_of_other_order_reduces_availability(make_product, make_order):
    product = make_product(stock=3)
    make_order([(product, 2)], payment_status="pending", hold=True)
    assert available_units(product) == 1


def test_own_hold_can_be_excluded(make_product, make_order):
    product = make_product(stock=3)
    order = make_order([(product, 2)], payment_status="pending", hold=True)
    assert available_units(product, exclude_order=order) == 3


def test_expired_hold_is_ignored(make_product, make_order):
    product = make_product(stock=3)
    order = make_order([(product, 2)], payment_status="pending", hold=True)
    StockHold.objects.filter(order=order).update(expires_at=timezone.now() - timedelta(seconds=1))
    assert available_units(product) == 3


def test_released_hold_is_ignored(make_product, make_order):
    product = make_product(stock=3)
    order = make_order([(product, 2)], payment_status="pending", hold=True)
    StockHold.objects.filter(order=order).update(released=True)
    assert available_units(product) == 3


def test_hold_of_non_pending_order_is_ignored(make_product, make_order):
    product = make_product(stock=3)
    make_order([(product, 2)], payment_status="failed", hold=True)
    assert available_units(product) == 3


def test_never_negative(make_product, make_order):
    product = make_product(stock=1)
    make_order([(product, 5)], payment_status="pending", hold=True)
    assert available_units(product) == 0
