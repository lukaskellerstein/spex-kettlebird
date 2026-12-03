import pytest
from django.core import mail

from shop.services import email as email_service
from tests.conftest import webhook_event


@pytest.mark.django_db
def test_paid_order_appears_as_new_with_full_details(owner_client, make_product, make_order):
    tea = make_product(name="Sencha", price=1250)
    order = make_order([(tea, 2)], customer_name="Petra Svobodová", address="Nová 5, Plzeň")
    html = owner_client.get("/office/").content.decode()
    assert f"#{order.pk}" in html and "Petra Svobodová" in html and "€30.00" in html
    assert "New orders (1)" in html  # nav count
    detail = owner_client.get(f"/office/orders/{order.token}/").content.decode()
    for text in ("Sencha", "2 ×", "Nová 5, Plzeň", order.email, "€25.00", "€5.00", "€30.00"):
        assert text in detail


@pytest.mark.django_db
def test_mark_shipped_removes_it_from_new_orders(owner_client, make_product, make_order):
    order = make_order([(make_product(), 1)])
    r = owner_client.post(f"/office/orders/{order.token}/ship/")
    assert r.status_code == 302
    order.refresh_from_db()
    assert order.status == "shipped" and order.shipped_at
    assert order not in owner_client.get("/office/").context["orders"]
    assert order in owner_client.get("/office/orders/").context["orders"]  # still listed


@pytest.mark.django_db
@pytest.mark.parametrize("state", ["pending", "failed", "refunded"])
def test_unpaid_orders_are_never_listed_or_shippable(owner_client, make_product, make_order, state):
    order = make_order([(make_product(), 1)], payment_status=state)
    for url in ("/office/", "/office/orders/"):
        assert f"#{order.pk}" not in owner_client.get(url).content.decode()
    assert owner_client.get(f"/office/orders/{order.token}/").status_code == 404
    assert owner_client.post(f"/office/orders/{order.token}/ship/").status_code == 404
    order.refresh_from_db()
    assert order.status == "new"


@pytest.mark.django_db
def test_owner_notice_link_leads_to_the_order(
    owner_client, owner, make_product, make_order, fake_stripe, post_webhook
):
    tea = make_product(stock=3)
    order = make_order([(tea, 1)], payment_status="pending", hold=True, stripe_session_id="cs_9")
    post_webhook(webhook_event("checkout.session.completed", "cs_9"))
    notice = [m for m in mail.outbox if owner.email in m.to][0]
    link = [w for w in notice.body.split() if "/office/orders/" in w][0]
    path = link.replace("http://testserver", "")
    assert owner_client.get(path).status_code == 200
    assert order.token in path


@pytest.mark.django_db
def test_email_failure_is_visible_and_resend_retries_it(
    owner_client, make_product, make_order, monkeypatch
):
    order = make_order([(make_product(), 1)])
    real_send = mail.EmailMessage.send

    def boom(self, *a, **k):
        raise OSError("smtp down")

    monkeypatch.setattr(mail.EmailMessage, "send", boom)
    email_service.send_paid_emails(order)
    order.refresh_from_db()
    assert order.customer_email_error and order.owner_email_error
    html = owner_client.get(f"/office/orders/{order.token}/").content.decode()
    assert "was not sent" in html and "smtp down" in html
    assert "Email problem" in owner_client.get("/office/").content.decode()

    monkeypatch.setattr(mail.EmailMessage, "send", real_send)
    r = owner_client.post(f"/office/orders/{order.token}/resend-email/")
    assert r.status_code == 302
    order.refresh_from_db()
    assert order.customer_email_error is None and order.owner_email_error is None
    assert any(order.email in m.to for m in mail.outbox)
    assert "was not sent" not in owner_client.get(f"/office/orders/{order.token}/").content.decode()
