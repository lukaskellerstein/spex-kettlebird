import io
import itertools
import json
from datetime import timedelta

import pytest
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.utils import timezone
from PIL import Image

_counter = itertools.count(1)


def make_image_bytes(size=(40, 30), fmt="PNG"):
    buf = io.BytesIO()
    Image.new("RGB", size, (60, 120, 60)).save(buf, fmt)
    return buf.getvalue()


@pytest.fixture(autouse=True)
def _isolate(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path / "media"
    settings.STORAGES = {
        **settings.STORAGES,
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    }
    settings.SHIP_TO_COUNTRY = "Czechia"
    settings.CURRENCY = "eur"
    settings.SITE_URL = "http://testserver"
    settings.STRIPE_WEBHOOK_SECRET = "whsec_test"
    settings.SECURE_SSL_REDIRECT = False
    settings.SESSION_COOKIE_SECURE = False
    settings.CSRF_COOKIE_SECURE = False
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def make_product(db):
    from shop.models import Product

    def _make(**kwargs):
        n = next(_counter)
        data = {
            "kind": "green",
            "name": f"Tea {n}",
            "short_text": "A fine tea.",
            "price": 1000,
            "stock": 10,
            "visible": True,
        }
        data.update(kwargs)
        product = Product(**data)
        product.photo.save(f"p{n}.png", ContentFile(make_image_bytes()), save=False)
        product.save()
        return product

    return _make


@pytest.fixture
def make_owner(db):
    from accounts.models import Owner

    def _make(email=None, password="correct-horse-battery"):
        email = email or f"owner{next(_counter)}@example.com"
        return Owner.objects.create_owner(email, password)

    return _make


@pytest.fixture
def owner(make_owner):
    return make_owner("owner@example.com", "correct-horse-battery")


@pytest.fixture
def owner_client(owner):
    """A browser signed in as the owner, separate from the public `client`."""
    from django.test import Client

    browser = Client()
    browser.force_login(owner)
    return browser


@pytest.fixture
def make_order(db):
    """Order with lines. `lines` is a list of (product, quantity)."""
    from shop.models import Order, OrderLine, ShopSettings, StockHold

    def _make(lines, payment_status="paid", status="new", hold=False, shipping=None, **kwargs):
        shipping = ShopSettings.load().shipping_charge if shipping is None else shipping
        items_total = sum(p.price * q for p, q in lines)
        n = next(_counter)
        order = Order.objects.create(
            customer_name=kwargs.pop("customer_name", "Jana Nováková"),
            address=kwargs.pop("address", "Hlavní 1, 110 00 Praha"),
            country="Czechia",
            email=kwargs.pop("email", f"buyer{n}@example.com"),
            items_total=items_total,
            shipping=shipping,
            total=items_total + shipping,
            payment_status=payment_status,
            status=status,
            stripe_session_id=kwargs.pop("stripe_session_id", f"cs_test_{n}"),
            paid_at=timezone.now() if payment_status in ("paid", "refunded") else None,
            **kwargs,
        )
        for product, qty in lines:
            OrderLine.objects.create(
                order=order,
                product=product,
                product_name=product.name,
                unit_price=product.price,
                quantity=qty,
            )
            if hold:
                StockHold.objects.create(
                    order=order,
                    product=product,
                    quantity=qty,
                    expires_at=timezone.now() + timedelta(minutes=15),
                )
        return order

    return _make


class FakeStripe:
    """Stands in for shop.services.payments at the SDK boundary."""

    def __init__(self):
        self.sessions = []
        self.refunds = []
        self.fail_refund = False

    def create_checkout_session(self, order):
        session_id = f"cs_fake_{order.pk}"
        self.sessions.append(
            {"id": session_id, "order": order.token, "total": order.total, "email": order.email}
        )
        return session_id, f"https://stripe.test/pay/{session_id}"

    def refund_session(self, session_id):
        if self.fail_refund:
            raise RuntimeError("refund failed")
        self.refunds.append(session_id)

    def verify_webhook(self, payload, signature):
        from shop.services import payments

        if signature != "valid":
            raise payments.InvalidSignature("bad signature")
        return json.loads(payload)


@pytest.fixture
def fake_stripe(monkeypatch):
    from shop.services import payments

    fake = FakeStripe()
    monkeypatch.setattr(payments, "create_checkout_session", fake.create_checkout_session)
    monkeypatch.setattr(payments, "refund_session", fake.refund_session)
    monkeypatch.setattr(payments, "verify_webhook", fake.verify_webhook)
    return fake


def stripe_signature(payload, secret="whsec_test", timestamp=None):
    """A genuine Stripe-Signature header value for the payload (what Stripe would send)."""
    import hashlib
    import hmac
    import time

    ts = int(timestamp or time.time())
    mac = hmac.new(secret.encode(), f"{ts}.".encode() + payload, hashlib.sha256)
    return f"t={ts},v1={mac.hexdigest()}"


def webhook_event(event_type, session_id, payment_status="paid", order_token=None):
    return {
        "id": "evt_1",
        "type": event_type,
        "data": {
            "object": {
                "id": session_id,
                "payment_status": payment_status,
                "client_reference_id": order_token,
            }
        },
    }


@pytest.fixture
def post_webhook(client):
    def _post(event, signature="valid"):
        return client.post(
            "/webhooks/stripe/",
            data=json.dumps(event),
            content_type="application/json",
            HTTP_STRIPE_SIGNATURE=signature,
        )

    return _post
