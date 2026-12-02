import io
import uuid

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from kettlebird.app import create_app
from kettlebird.config import Settings

PASSWORD = "correct horse battery"
HEADERS = {"X-Kettlebird": "1"}
CUSTOMER = {
    "name": "Jana Nováková",
    "email": "jana@example.cz",
    "street": "Dlouhá 12",
    "city": "Brno",
    "postcode": "60200",
}


@pytest.fixture
def settings(tmp_path):
    return Settings(
        data_dir=tmp_path / "data",
        outbox_dir=tmp_path / "outbox",
        static_dir=None,
        public_url="http://testserver",
        payment_provider="fake",
        reservation_minutes=30,
        shop_email="obchod@kettlebird.example",
    )


@pytest.fixture
def app(settings):
    return create_app(settings)


@pytest.fixture
def client(app):
    return TestClient(app)


@pytest.fixture
def admin(app):
    app.state.auth.add_owner("eva@example.cz", PASSWORD)
    admin = TestClient(app, headers=HEADERS)
    response = admin.post("/api/admin/login", json={"email": "eva@example.cz", "password": PASSWORD})
    assert response.status_code == 200
    return admin


def picture(fmt="PNG", size=(40, 30)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, "green").save(out, fmt)
    return out.getvalue()


def tea(name="Sencha", stock=5, price=8900, kind="green"):
    return {
        "kind": kind,
        "name": name,
        "description": "Svěží zelený čaj.",
        "variants": [{"size_g": g, "price": price * i, "stock": stock} for i, g in ((1, 50), (2, 100), (4, 250))],
    }


def cup(stock=3):
    return {
        "kind": "cup",
        "name": "Šálek",
        "description": "Bílý šálek.",
        "variants": [{"size_g": None, "price": 19000, "stock": stock}],
    }


def publish(admin, body) -> dict:
    """Create a product, give it a photo, show it. Returns the admin view."""
    product_id = admin.post("/api/admin/products", json=body).json()["id"]
    assert admin.post(
        f"/api/admin/products/{product_id}/photo", files={"file": ("a.png", picture(), "image/png")}
    ).status_code == 200
    assert admin.post(f"/api/admin/products/{product_id}/visibility", json={"hidden": False}).status_code == 200
    return admin.get(f"/api/admin/products/{product_id}").json()


def checkout(client, lines, customer=CUSTOMER, key=None, total=None):
    lines = [{"variant_id": v, "quantity": q} for v, q in lines]
    if total is None:
        total = client.post("/api/basket/quote", json={"lines": lines}).json()["total"]
    return client.post(
        "/api/checkout",
        json={
            "lines": lines,
            "customer": customer,
            "checkout_key": key or str(uuid.uuid4()),
            "expected_total": total,
        },
    )


def pay(client, placed: dict, action="pay"):
    return client.post(placed["redirect_url"], data={"action": action}, follow_redirects=False)


def stock_of(admin, product_id, size=50):
    product = admin.get(f"/api/admin/products/{product_id}").json()
    return next(v["stock"] for v in product["variants"] if v["size_g"] in (size, None))
