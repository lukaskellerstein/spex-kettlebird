"""SC-003: exactly one of two buyers gets the last unit."""

import threading

import pytest
from django.db import connection
from django.utils import timezone

from shop.models import Order, StockHold
from shop.services import basket, checkout
from tests.conftest import webhook_event

CUSTOMER = {
    "name": "A B",
    "address": "Some street 1, Town",
    "country": "Czechia",
    "email": "a@example.com",
}


def lines_for(product, qty=1):
    return [basket.BasketLine(product, qty, product.price)]


@pytest.mark.django_db(transaction=True)
def test_concurrent_buyers_of_the_last_unit(make_product, fake_stripe):
    tea = make_product(stock=1)
    results = []
    barrier = threading.Barrier(2)

    def buyer():
        try:
            barrier.wait(timeout=5)
            checkout.start_payment(lines_for(tea), CUSTOMER)
            results.append("ok")
        except checkout.StockChanged:
            results.append("stock")
        except Exception as exc:  # pragma: no cover - surfaced by the assert below
            results.append(repr(exc))
        finally:
            connection.close()

    threads = [threading.Thread(target=buyer) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    assert sorted(results) == ["ok", "stock"]
    assert Order.objects.filter(payment_status="pending").count() == 1
    assert StockHold.objects.filter(released=False).count() == 1


@pytest.mark.django_db
def test_second_buyer_is_told_out_of_stock_while_first_holds(make_product, fake_stripe):
    tea = make_product(stock=1)
    checkout.start_payment(lines_for(tea), CUSTOMER)
    with pytest.raises(checkout.StockChanged):
        checkout.start_payment(lines_for(tea), CUSTOMER)


@pytest.mark.django_db
def test_expired_hold_lets_another_buyer_succeed_and_late_first_payment_is_refunded(
    make_product, fake_stripe, post_webhook
):
    tea = make_product(stock=1)
    first, _ = checkout.start_payment(lines_for(tea), CUSTOMER)
    StockHold.objects.filter(order=first).update(expires_at=timezone.now())  # lapses
    second, _ = checkout.start_payment(lines_for(tea), CUSTOMER)  # now allowed
    # The second buyer pays first.
    post_webhook(webhook_event("checkout.session.completed", second.stripe_session_id))
    # The first buyer's late payment lands on stock that is gone.
    post_webhook(webhook_event("checkout.session.completed", first.stripe_session_id))
    first.refresh_from_db()
    second.refresh_from_db()
    tea.refresh_from_db()
    assert second.payment_status == "paid"
    assert first.payment_status == "refunded"
    assert fake_stripe.refunds == [first.stripe_session_id]
    assert tea.stock == 0
