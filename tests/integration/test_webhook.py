import pytest
from django.core import mail

from shop.models import Order, StockHold
from tests.conftest import webhook_event


@pytest.fixture
def pending(make_product, make_order):
    tea = make_product(stock=5, price=1000, name="Sencha")
    order = make_order([(tea, 2)], payment_status="pending", hold=True, stripe_session_id="cs_1")
    return tea, order


def completed(session_id="cs_1", status="paid"):
    return webhook_event("checkout.session.completed", session_id, status)


@pytest.mark.django_db
def test_bad_signature_is_rejected_and_nothing_processed(post_webhook, fake_stripe, pending):
    tea, order = pending
    r = post_webhook(completed(), signature="forged")
    assert r.status_code == 400
    order.refresh_from_db()
    tea.refresh_from_db()
    assert order.payment_status == "pending" and tea.stock == 5 and mail.outbox == []


@pytest.mark.django_db
def test_completed_marks_paid_decrements_stock_releases_holds_and_emails(
    post_webhook, fake_stripe, pending, owner, make_owner
):
    make_owner("second@example.com")
    tea, order = pending
    r = post_webhook(completed())
    assert r.status_code == 200
    order.refresh_from_db()
    tea.refresh_from_db()
    assert order.payment_status == "paid" and order.status == "new" and order.paid_at
    assert tea.stock == 3
    assert not StockHold.objects.filter(order=order, released=False).exists()
    customer = [m for m in mail.outbox if m.to == [order.email]]
    owners = [m for m in mail.outbox if m.to != [order.email]]
    assert len(customer) == 1 and "Sencha" in customer[0].body and "Total" in customer[0].body
    assert order.address in customer[0].body
    assert len(owners) == 1 and set(owners[0].to) == {"owner@example.com", "second@example.com"}
    assert f"/office/orders/{order.token}/" in owners[0].body


@pytest.mark.django_db
def test_replayed_delivery_yields_exactly_one_paid_order(post_webhook, fake_stripe, pending):
    tea, order = pending
    for _ in range(3):
        assert post_webhook(completed()).status_code == 200
    tea.refresh_from_db()
    assert tea.stock == 3  # decremented once
    assert Order.objects.filter(payment_status="paid").count() == 1
    assert len([m for m in mail.outbox if m.to == [order.email]]) == 1  # one customer email
    assert fake_stripe.refunds == []


@pytest.mark.django_db
def test_late_payment_on_gone_stock_is_refunded(post_webhook, fake_stripe, pending):
    tea, order = pending
    tea.stock = 1  # someone else bought it meanwhile
    tea.save()
    assert post_webhook(completed()).status_code == 200
    order.refresh_from_db()
    tea.refresh_from_db()
    assert fake_stripe.refunds == ["cs_1"]
    assert order.payment_status == "refunded"
    assert tea.stock == 1  # untouched
    assert not Order.objects.filter(payment_status="paid").exists()
    assert [m.to for m in mail.outbox] == [[order.email]]
    assert "refunded" in mail.outbox[0].subject
    # a replay does not refund twice
    post_webhook(completed())
    assert fake_stripe.refunds == ["cs_1"]


@pytest.mark.django_db
def test_refund_failure_returns_error_so_stripe_retries(client, fake_stripe, pending):
    tea, order = pending
    tea.stock = 0
    tea.save()
    fake_stripe.fail_refund = True
    client.raise_request_exception = False
    import json

    r = client.post(
        "/webhooks/stripe/",
        data=json.dumps(completed()),
        content_type="application/json",
        HTTP_STRIPE_SIGNATURE="valid",
    )
    assert r.status_code == 500
    order.refresh_from_db()
    assert order.payment_status == "pending"  # redelivery can finish the job
    fake_stripe.fail_refund = False
    assert client.post(
        "/webhooks/stripe/",
        data=json.dumps(completed()),
        content_type="application/json",
        HTTP_STRIPE_SIGNATURE="valid",
    ).status_code == 200
    order.refresh_from_db()
    assert order.payment_status == "refunded"


@pytest.mark.django_db
def test_expired_marks_failed_and_releases_holds(post_webhook, fake_stripe, pending):
    tea, order = pending
    assert post_webhook(webhook_event("checkout.session.expired", "cs_1", "unpaid")).status_code == 200
    order.refresh_from_db()
    assert order.payment_status == "failed"
    assert not StockHold.objects.filter(order=order, released=False).exists()
    tea.refresh_from_db()
    assert tea.stock == 5


@pytest.mark.django_db
def test_unpaid_completed_and_unknown_events_are_ignored(post_webhook, fake_stripe, pending):
    tea, order = pending
    assert post_webhook(completed(status="unpaid")).status_code == 200
    assert post_webhook(webhook_event("charge.refunded", "cs_1")).status_code == 200
    assert post_webhook(completed(session_id="cs_unknown")).status_code == 200
    order.refresh_from_db()
    assert order.payment_status == "pending"


@pytest.mark.django_db
def test_email_failure_keeps_order_paid_and_records_error(
    post_webhook, fake_stripe, pending, owner, monkeypatch
):
    tea, order = pending

    def boom(*args, **kwargs):
        raise OSError("smtp down")

    monkeypatch.setattr("django.core.mail.EmailMessage.send", boom)
    assert post_webhook(completed()).status_code == 200
    order.refresh_from_db()
    assert order.payment_status == "paid"
    assert "smtp down" in order.customer_email_error
    assert "smtp down" in order.owner_email_error
    tea.refresh_from_db()
    assert tea.stock == 3


@pytest.mark.django_db
def test_real_signature_verification_without_any_fake(client, pending):
    """Uses the real Stripe SDK check: a correctly signed event is accepted, a forged one is not."""
    import json

    tea, order = pending
    payload = json.dumps(
        {
            "id": "evt_real",
            "object": "event",
            "type": "checkout.session.completed",
            "data": {"object": {"id": "cs_1", "object": "checkout.session", "payment_status": "paid"}},
        }
    ).encode()
    from tests.conftest import stripe_signature

    forged = client.post(
        "/webhooks/stripe/", payload, content_type="application/json",
        HTTP_STRIPE_SIGNATURE=stripe_signature(payload, secret="whsec_wrong"),
    )
    assert forged.status_code == 400
    order.refresh_from_db()
    assert order.payment_status == "pending"

    missing = client.post("/webhooks/stripe/", payload, content_type="application/json")
    assert missing.status_code == 400

    ok = client.post(
        "/webhooks/stripe/", payload, content_type="application/json",
        HTTP_STRIPE_SIGNATURE=stripe_signature(payload),
    )
    assert ok.status_code == 200
    order.refresh_from_db()
    assert order.payment_status == "paid"


@pytest.mark.django_db
def test_get_is_not_allowed(client):
    assert client.get("/webhooks/stripe/").status_code == 405
