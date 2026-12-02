import email
import uuid
from email.policy import default

from conftest import CUSTOMER, checkout, cup, pay, publish, stock_of, tea


def mails(settings):
    return sorted(settings.outbox_dir.iterdir())


def test_catalogue_hides_exact_stock_and_hidden_products(client, admin):
    shown = publish(admin, tea(stock=0))
    publish(admin, cup())
    hidden = publish(admin, tea("Skrytý", kind="black"))
    admin.post(f"/api/admin/products/{hidden['id']}/visibility", json={"hidden": True})

    listed = client.get("/api/products").json()
    assert [p["name"] for p in listed] == ["Sencha", "Šálek"]
    assert [v["size_g"] for v in listed[0]["variants"]] == [50, 100, 250]
    assert listed[0]["variants"][0] == {"id": shown["variants"][0]["id"], "size_g": 50, "price": 8900, "in_stock": False}
    assert [v["size_g"] for v in listed[1]["variants"]] == [None]
    assert client.get(f"/api/products/{hidden['id']}").status_code == 404
    assert client.get(listed[0]["photo_url"]).headers["content-type"] == "image/jpeg"


def test_paid_order_with_flat_shipping_and_one_email(client, admin, settings):
    product, mug = publish(admin, tea()), publish(admin, cup())
    placed = checkout(client, [(product["variants"][0]["id"], 2), (mug["variants"][0]["id"], 1)]).json()
    assert stock_of(admin, product["id"]) == 3  # reserved at once
    assert mails(settings) == []

    response = pay(client, placed)
    assert response.status_code == 303
    assert response.headers["location"] == f"/objednavka/{placed['order_token']}"

    order = client.get(f"/api/orders/{placed['order_token']}").json()
    assert order["status"] == "paid"
    assert order["shipping"] == 9900
    assert order["total"] == 2 * 8900 + 19000 + 9900
    assert "email" not in order and "street" not in order

    # Repeated notifications must not send a second email.
    ref = placed["redirect_url"].rsplit("/", 1)[1]
    client.post(f"/api/payments/notify?ref={ref}")
    client.post(f"/api/payments/notify?ref={ref}")
    [path] = mails(settings)
    message = email.message_from_bytes(path.read_bytes(), policy=default)
    assert message["To"] == CUSTOMER["email"]
    text = message.get_content()
    assert "Sencha (50 g)" in text and "602 00 Brno" in text and "Šálek: 190" in text


def test_declined_payment_returns_stock_and_sends_nothing(client, admin, settings):
    product = publish(admin, tea())
    placed = checkout(client, [(product["variants"][0]["id"], 5)]).json()
    assert stock_of(admin, product["id"]) == 0
    pay(client, placed, "decline")
    assert client.get(f"/api/orders/{placed['order_token']}").json()["status"] == "cancelled"
    assert stock_of(admin, product["id"]) == 5
    pay(client, placed, "pay")  # a closed payment cannot be paid afterwards
    assert client.get(f"/api/orders/{placed['order_token']}").json()["status"] == "cancelled"
    assert stock_of(admin, product["id"]) == 5
    assert mails(settings) == []


def test_notification_alone_cannot_mark_an_order_paid(client, admin):
    product = publish(admin, tea())
    placed = checkout(client, [(product["variants"][0]["id"], 1)]).json()
    ref = placed["redirect_url"].rsplit("/", 1)[1]
    client.post(f"/api/payments/notify?ref={ref}&status=paid")
    assert client.get(f"/api/orders/{placed['order_token']}").json()["status"] == "pending_payment"


def expire_all(app):
    with app.state.db.write() as conn:
        conn.execute("UPDATE orders SET expires_at = '2000-01-01T00:00:00Z'")
    app.state.orders.maintain()


def test_unpaid_order_expires_and_cannot_be_paid_late(app, client, admin):
    product = publish(admin, tea())
    placed = checkout(client, [(product["variants"][0]["id"], 2)]).json()
    expire_all(app)
    expire_all(app)  # stock must come back once, not twice
    assert stock_of(admin, product["id"]) == 5
    pay(client, placed)
    assert client.get(f"/api/orders/{placed['order_token']}").json()["status"] == "cancelled"


def test_paid_but_never_returned_order_is_kept_at_expiry(app, client, admin):
    product = publish(admin, tea())
    placed = checkout(client, [(product["variants"][0]["id"], 2)]).json()
    # The money arrives, but neither the customer nor a notification reaches us.
    with app.state.db.write() as conn:
        conn.execute("UPDATE fake_payments SET status = 'paid'")
    expire_all(app)
    assert client.get(f"/api/orders/{placed['order_token']}").json()["status"] == "paid"
    assert stock_of(admin, product["id"]) == 3


def test_cannot_oversell_and_problems_are_reported(client, admin):
    product = publish(admin, tea(stock=2))
    variant = product["variants"][0]["id"]
    lines = [{"variant_id": variant, "quantity": 2}, {"variant_id": variant, "quantity": 1}]
    [line] = client.post("/api/basket/quote", json={"lines": lines}).json()["lines"]
    assert (line["quantity"], line["problem"], line["available"]) == (3, "not_enough", 2)
    assert checkout(client, [(variant, 3)]).json() == {"error": "basket_changed"}
    assert checkout(client, [(variant, 2)]).status_code == 200
    assert checkout(client, [(variant, 1)], total=18800).json() == {"error": "basket_changed"}
    assert stock_of(admin, product["id"]) == 0


def test_price_change_and_hidden_product_stop_checkout(client, admin):
    product = publish(admin, tea())
    variant = product["variants"][0]["id"]
    assert checkout(client, [(variant, 1)], total=100).json() == {"error": "price_changed"}
    admin.post(f"/api/admin/products/{product['id']}/visibility", json={"hidden": True})
    assert checkout(client, [(variant, 1)], total=18800).json() == {"error": "basket_changed"}
    assert stock_of(admin, product["id"]) == 5


def test_sending_the_checkout_twice_makes_one_order(client, admin):
    product = publish(admin, tea())
    key = str(uuid.uuid4())
    first = checkout(client, [(product["variants"][0]["id"], 1)], key=key).json()
    again = checkout(client, [(product["variants"][0]["id"], 1)], key=key).json()
    assert first == again
    assert stock_of(admin, product["id"]) == 4


def test_customer_details_are_checked(client, admin):
    variant = publish(admin, tea())["variants"][0]["id"]
    for field, value in [
        ("email", "no-at-sign"),
        ("email", "a@b.cz\nBcc: x@y.cz"),
        ("name", "Jana\r\nBcc: x@y.cz"),
        ("postcode", "81101 SK"),
        ("postcode", "90001"),
        ("city", "   "),
    ]:
        response = checkout(client, [(variant, 1)], customer={**CUSTOMER, field: value}, total=18800)
        assert response.status_code == 422, (field, value)
        assert response.json()["fields"] == [field]


def test_failing_provider_leaves_stock_untouched(app, client, admin):
    product = publish(admin, tea())

    def boom(_):
        raise ConnectionError("gateway down")

    app.state.provider.create_payment = boom
    response = checkout(client, [(product["variants"][0]["id"], 1)])
    assert (response.status_code, response.json()["error"]) == (502, "payment_unavailable")
    assert stock_of(admin, product["id"]) == 5


def test_email_is_written_later_if_the_outbox_fails(app, client, admin, settings):
    product = publish(admin, tea())
    placed = checkout(client, [(product["variants"][0]["id"], 1)]).json()
    settings.outbox_dir.rmdir()
    settings.outbox_dir.write_text("in the way")
    assert pay(client, placed).status_code == 303
    settings.outbox_dir.unlink()
    app.state.orders.maintain()
    assert len(mails(settings)) == 1
