import pytest

from shop.models import Order, ShopSettings, StockHold

VALID = {
    "name": "Jana Nováková",
    "address": "Hlavní 1, 110 00 Praha",
    "country": "Czechia",
    "email": "jana@example.com",
}


def fill_basket(client, *items):
    for product, qty in items:
        r = client.post("/basket/add/", {"product_id": product.pk, "quantity": qty})
        assert r.status_code == 302


def total_shown(client):
    return client.get("/checkout/").context["total"]


def pay(client, **overrides):
    data = {**VALID, "expected_total": total_shown(client)}
    data.update(overrides)
    return client.post("/checkout/pay/", data)


@pytest.mark.django_db
def test_basket_views(client, make_product):
    tea = make_product(price=1000)
    fill_basket(client, (tea, 2))
    html = client.get("/basket/").content.decode()
    assert tea.name in html and "€20.00" in html and "Basket (2)" in html
    client.post("/basket/update/", {"product_id": tea.pk, "quantity": 3})
    assert "€30.00" in client.get("/basket/").content.decode()
    client.post("/basket/remove/", {"product_id": tea.pk})
    assert "empty" in client.get("/basket/").content.decode()


@pytest.mark.django_db
def test_add_hidden_or_out_of_stock_is_refused(client, make_product):
    hidden = make_product(visible=False)
    out = make_product(stock=0)
    client.post("/basket/add/", {"product_id": hidden.pk, "quantity": 1})
    client.post("/basket/add/", {"product_id": out.pk, "quantity": 1})
    assert "empty" in client.get("/basket/").content.decode()


@pytest.mark.django_db
def test_empty_basket_redirects(client):
    r = client.get("/checkout/")
    assert r.status_code == 302 and r["Location"] == "/basket/"


@pytest.mark.django_db
def test_total_is_items_plus_shipping_without_tax_line(client, make_product, fake_stripe):
    tea = make_product(price=1250)
    cup = make_product(price=399, kind="cup")
    fill_basket(client, (tea, 2), (cup, 1))
    html = client.get("/checkout/").content.decode()
    assert "€28.99" in html  # items 25.00 + 3.99
    assert "€5.00" in html  # default shipping
    assert "€33.99" in html
    assert "VAT" not in html and "Tax</td>" not in html
    r = pay(client)
    assert r.status_code == 302 and r["Location"].startswith("https://stripe.test/")
    order = Order.objects.get()
    assert order.total == order.items_total + order.shipping == 3399
    assert fake_stripe.sessions[0]["total"] == order.total  # Stripe is charged exactly this
    assert order.payment_status == "pending" and order.stripe_session_id == "cs_fake_%d" % order.pk
    assert StockHold.objects.filter(order=order).count() == 2


@pytest.mark.django_db
@pytest.mark.parametrize(
    "field,value,fragment",
    [
        ("name", "", "required"),
        ("address", "", "required"),
        ("address", "x", "full delivery address"),
        ("email", "not-an-email", "valid email"),
        ("email", "", "required"),
    ],
)
def test_invalid_details_show_inline_errors_and_no_payment(
    client, make_product, fake_stripe, field, value, fragment
):
    fill_basket(client, (make_product(), 1))
    r = pay(client, **{field: value})
    assert r.status_code == 200
    assert fragment in r.content.decode()
    assert Order.objects.count() == 0 and fake_stripe.sessions == []
    # what the customer typed stays in the form
    assert "jana@example.com" in r.content.decode() or field == "email"


@pytest.mark.django_db
def test_other_country_is_refused_before_payment(client, make_product, fake_stripe):
    fill_basket(client, (make_product(), 1))
    r = pay(client, country="Germany")
    assert r.status_code == 200
    assert "We ship only inside Czechia" in r.content.decode()
    assert Order.objects.count() == 0 and fake_stripe.sessions == []


@pytest.mark.django_db
def test_stock_gone_at_pay_time_shows_conflict_page(client, make_product, fake_stripe):
    tea = make_product(stock=3)
    fill_basket(client, (tea, 3))
    total = total_shown(client)
    tea.stock = 1
    tea.save()
    r = client.post("/checkout/pay/", {**VALID, "expected_total": total})
    assert r.status_code == 409
    assert "sold out" in r.content.decode()
    assert Order.objects.count() == 0 and fake_stripe.sessions == []


@pytest.mark.django_db
def test_price_change_is_shown_before_paying_and_charged_as_shown(client, make_product, fake_stripe):
    tea = make_product(price=1000)
    fill_basket(client, (tea, 1))
    old_total = total_shown(client)
    tea.price = 1200
    tea.save()
    # The customer submits the old total: nothing is charged, the new total is shown.
    r = client.post("/checkout/pay/", {**VALID, "expected_total": old_total})
    assert r.status_code == 200 and Order.objects.count() == 0
    assert "total changed" in r.content.decode() and "€17.00" in r.content.decode()
    # Confirming the new total charges exactly that.
    r = client.post("/checkout/pay/", {**VALID, "expected_total": 1700})
    assert r.status_code == 302
    assert Order.objects.get().total == 1700 and fake_stripe.sessions[0]["total"] == 1700


@pytest.mark.django_db
def test_changed_shipping_charge_applies_to_next_checkout(client, make_product, fake_stripe):
    s = ShopSettings.load()
    s.shipping_charge = 0
    s.save()
    fill_basket(client, (make_product(price=1000), 1))
    pay(client)
    assert Order.objects.get().total == 1000


@pytest.mark.django_db
def test_starting_again_releases_the_previous_hold(client, make_product, fake_stripe):
    tea = make_product(stock=1)
    fill_basket(client, (tea, 1))
    assert pay(client).status_code == 302
    # The customer goes back and presses Pay again: their own hold must not block them.
    assert pay(client).status_code == 302
    assert Order.objects.filter(payment_status="pending").count() == 1
    assert Order.objects.filter(payment_status="failed").count() == 1


@pytest.mark.django_db
def test_payment_provider_down_creates_no_pending_order(client, make_product, monkeypatch):
    from shop.services import payments

    def boom(order):
        raise RuntimeError("stripe unreachable")

    monkeypatch.setattr(payments, "create_checkout_session", boom)
    tea = make_product(stock=1)
    fill_basket(client, (tea, 1))
    r = pay(client)
    assert r.status_code == 503 and "Nothing was charged" in r.content.decode()
    assert not Order.objects.filter(payment_status="pending").exists()
    assert not StockHold.objects.filter(released=False).exists()
