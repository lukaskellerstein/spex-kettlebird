"""SC-008 / Constitution V: browse → basket → checkout → pay → confirmation page and email →
owner notice → sign in to /office/ → order visible → mark shipped.

Stripe is stubbed at shop/services/payments.py (its hosted page is replaced by a redirect back
to our return URL); the webhook is POSTed with a genuinely signed payload so the real signature
check runs. Runs on a desktop and a phone viewport.
"""

import json

import pytest
from django.core import mail

from shop.models import Order, Product
from shop.services import payments
from tests.conftest import stripe_signature, webhook_event

pytestmark = pytest.mark.e2e

VIEWPORTS = {
    "desktop": {"width": 1280, "height": 800},
    "phone": {"width": 390, "height": 844},
}


@pytest.fixture
def stub_stripe(monkeypatch, live_server):
    refunds = []

    def create_checkout_session(order):
        session_id = f"cs_e2e_{order.pk}"
        # Stripe's hosted page is skipped: send the browser straight to the success URL.
        return session_id, f"{live_server.url}/checkout/return/?o={order.token}"

    monkeypatch.setattr(payments, "create_checkout_session", create_checkout_session)
    monkeypatch.setattr(payments, "refund_session", refunds.append)
    return refunds


def assert_fits_screen(page):
    overflow = page.evaluate(
        "document.documentElement.scrollWidth - document.documentElement.clientWidth"
    )
    assert overflow <= 1, f"page scrolls sideways by {overflow}px"


@pytest.mark.parametrize("device", ["desktop", "phone"])
def test_critical_path(device, browser, live_server, make_product, make_owner, stub_stripe):
    sencha = make_product(kind="green", name="Sencha Fuji", price=1250, stock=4)
    make_product(kind="cup", name="Porcelain cup", price=800, stock=2)
    make_product(kind="black", name="Hidden blend", visible=False)
    owner = make_owner("owner@example.com", "correct-horse-battery")

    context = browser.new_context(viewport=VIEWPORTS[device])
    page = context.new_page()
    page.set_default_timeout(10_000)

    # --- Browse ---
    page.goto(live_server.url + "/")
    assert page.locator("text=Sencha Fuji").count() >= 1
    assert page.locator("text=Hidden blend").count() == 0
    assert_fits_screen(page)
    page.click("a:has-text('Sencha Fuji') >> nth=-1")
    assert "In stock" in page.content()

    # --- Basket ---
    page.fill("#qty", "2")
    page.click("button:has-text('Add to basket')")
    page.wait_for_url("**/basket/")
    assert "€25.00" in page.content()
    assert_fits_screen(page)

    # --- Checkout ---
    page.click("a:has-text('Check out')")
    page.wait_for_url("**/checkout/")
    assert "€30.00" in page.inner_text("#order-total")  # 25.00 + 5.00 shipping, no tax line
    page.fill("#id_name", "Eva Černá")
    page.fill("#id_address", "Krátká 3, 602 00 Brno")
    page.fill("#id_email", "eva@example.com")
    assert_fits_screen(page)
    page.click("button:has-text('Pay')")

    # Back from the (stubbed) payment page: the order is still processing until the webhook.
    page.wait_for_url("**/checkout/return/**")
    assert "confirming your payment" in page.content()
    order = Order.objects.get()
    assert order.payment_status == "pending" and order.customer_name == "Eva Černá"

    # --- Stripe's signed webhook marks it paid ---
    payload = json.dumps(
        webhook_event(
            "checkout.session.completed", order.stripe_session_id, order_token=order.token
        )
    ).encode()
    response = context.request.post(
        live_server.url + "/webhooks/stripe/",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Stripe-Signature": stripe_signature(payload),
        },
    )
    assert response.status == 200

    page.reload()
    assert "Thank you" in page.content() and "Eva Černá" in page.content()
    assert_fits_screen(page)
    order.refresh_from_db()
    sencha.refresh_from_db()
    assert order.payment_status == "paid" and sencha.stock == 2

    # --- Emails: customer confirmation and the owners' notice ---
    customer_mail = [m for m in mail.outbox if m.to == ["eva@example.com"]]
    owner_mail = [m for m in mail.outbox if m.to == [owner.email]]
    assert len(customer_mail) == 1 and "Sencha Fuji" in customer_mail[0].body
    assert len(owner_mail) == 1
    order_link = [w for w in owner_mail[0].body.split() if "/office/orders/" in w][0]

    # --- Back office: signed out first, then in ---
    office = browser.new_context(viewport=VIEWPORTS[device])
    admin = office.new_page()
    admin.set_default_timeout(10_000)
    admin.goto(live_server.url + "/office/")
    admin.wait_for_url("**/office/login/")  # signed-out visitors are sent to sign in
    admin.fill("#id_username", "owner@example.com")
    admin.fill("#id_password", "correct-horse-battery")
    admin.click("button:has-text('Sign in')")
    admin.wait_for_url(live_server.url + "/office/")
    assert "Eva Černá" in admin.content()  # order visible under new orders
    assert_fits_screen(admin)

    # The link from the owners' email leads to the order with all the details.
    admin.goto(order_link.replace("http://testserver", live_server.url))
    detail = admin.content()
    assert "Krátká 3, 602 00 Brno" in detail and "eva@example.com" in detail and "2 ×" in detail

    # --- Mark shipped ---
    admin.click("button:has-text('Mark as shipped')")
    admin.wait_for_url(live_server.url + "/office/")
    assert "Eva Černá" not in admin.content()  # it left the new-orders list
    order.refresh_from_db()
    assert order.status == "shipped" and order.shipped_at

    context.close()
    office.close()
    assert Product.objects.get(pk=sencha.pk).stock == 2
