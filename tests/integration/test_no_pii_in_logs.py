"""FR-020: names, addresses and emails never reach the logs."""

import logging

import pytest

from tests.conftest import webhook_event

NAME = "Zdeňka Příhodová"
ADDRESS = "Květinová 77, 602 00 Brno"
EMAIL = "zdenka.prihodova@example.org"


@pytest.mark.django_db
def test_checkout_and_webhook_leave_no_personal_data_in_logs(
    client, make_product, fake_stripe, post_webhook, caplog
):
    caplog.set_level(logging.DEBUG)
    tea = make_product(stock=3)
    client.post("/basket/add/", {"product_id": tea.pk, "quantity": 1})
    total = client.get("/checkout/").context["total"]
    client.post(
        "/checkout/pay/",
        {
            "name": NAME,
            "address": ADDRESS,
            "country": "Czechia",
            "email": EMAIL,
            "expected_total": total,
        },
    )
    post_webhook(webhook_event("checkout.session.completed", fake_stripe.sessions[0]["id"]))
    text = "\n".join(r.getMessage() for r in caplog.records)
    assert "order" in text  # something was logged...
    for secret in (NAME, ADDRESS, EMAIL, "Květinová", "prihodova"):
        assert secret not in text


def test_logging_filter_scrubs_checkout_query_strings_and_emails():
    from kettlebird.logging_filters import ScrubCheckoutFilter

    f = ScrubCheckoutFilter()
    rec = logging.LogRecord(
        "x", logging.INFO, __file__, 1, "GET /checkout/return/?o=abc&e=a@b.com 200", None, None
    )
    f.filter(rec)
    assert rec.getMessage() == "GET /checkout/return/ 200"
    rec = logging.LogRecord("x", logging.INFO, __file__, 1, "mail to jan@example.com", None, None)
    f.filter(rec)
    assert "jan@example.com" not in rec.getMessage()
