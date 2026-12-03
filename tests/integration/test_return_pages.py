import pytest

from shop.models import StockHold


@pytest.fixture
def pending(make_product, make_order):
    tea = make_product(stock=5)
    return make_order([(tea, 1)], payment_status="pending", hold=True)


@pytest.mark.django_db
def test_return_shows_paid_confirmation(client, make_product, make_order):
    order = make_order([(make_product(name="Assam"), 1)], payment_status="paid")
    html = client.get(f"/checkout/return/?o={order.token}").content.decode()
    assert "confirmed" in html and "Assam" in html


@pytest.mark.django_db
def test_return_shows_refunded_out_of_stock_notice(client, make_product, make_order):
    order = make_order([(make_product(), 1)], payment_status="refunded")
    html = client.get(f"/checkout/return/?o={order.token}").content.decode()
    assert "sold out" in html and "refunded" in html


@pytest.mark.django_db
def test_return_shows_still_processing_for_pending(client, pending):
    html = client.get(f"/checkout/return/?o={pending.token}").content.decode()
    assert "confirming your payment" in html and "Thank you" not in html


@pytest.mark.django_db
def test_return_ignores_query_string_for_state(client, pending):
    url = f"/checkout/return/?o={pending.token}&payment_status=paid&status=success&redirect_status=succeeded"
    html = client.get(url).content.decode()
    assert "confirming your payment" in html
    pending.refresh_from_db()
    assert pending.payment_status == "pending"


@pytest.mark.django_db
def test_return_unknown_or_missing_token_is_404(client):
    assert client.get("/checkout/return/?o=nope").status_code == 404
    assert client.get("/checkout/return/").status_code == 404
    assert client.get("/checkout/cancelled/?o=nope").status_code == 404


@pytest.mark.django_db
def test_cancelled_releases_holds_keeps_basket_creates_no_paid_order(
    client, make_product, fake_stripe
):
    from shop.models import Order

    tea = make_product(stock=1)
    client.post("/basket/add/", {"product_id": tea.pk, "quantity": 1})
    total = client.get("/checkout/").context["total"]
    client.post(
        "/checkout/pay/",
        {
            "name": "A B",
            "address": "Some street 1, Town",
            "country": "Czechia",
            "email": "a@example.com",
            "expected_total": total,
        },
    )
    order = Order.objects.get()
    assert StockHold.objects.filter(order=order, released=False).exists()
    r = client.get(f"/checkout/cancelled/?o={order.token}")
    assert r.status_code == 200 and "cancelled" in r.content.decode().lower()
    order.refresh_from_db()
    assert order.payment_status == "failed"
    assert not StockHold.objects.filter(order=order, released=False).exists()
    assert not Order.objects.filter(payment_status="paid").exists()
    assert "Basket (1)" in client.get("/basket/").content.decode()  # basket kept
    # and the unit is buyable again by someone else
    from shop.services.availability import available_units

    assert available_units(tea) == 1


@pytest.mark.django_db
def test_cancelled_never_downgrades_a_paid_order(client, make_product, make_order):
    order = make_order([(make_product(), 1)], payment_status="paid")
    client.get(f"/checkout/cancelled/?o={order.token}")
    order.refresh_from_db()
    assert order.payment_status == "paid"
