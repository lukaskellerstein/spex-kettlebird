"""Spec 004. A2 for the pages is also checked in frontend/src/test/004.test.tsx."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from helpers import ACCOUNTS, SETUP_CODE, order, sign_in, sql, variant_of

from app import admin, admin_orders
from app.main import create_app

ROOT = Path(__file__).resolve().parents[2]
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 100


@pytest.fixture
def shop(data_dir: Path, static_dir: Path) -> Iterator[TestClient]:
    with TestClient(create_app(data_dir, static_dir, setup_code=SETUP_CODE)) as client:
        yield client


def tea(**changes: Any) -> dict[str, Any]:
    return {
        "name": "New Leaf",
        "kind": "green",
        "description": "Very new.",
        "variants": [{"size": 100, "price": 12300, "stock": 4}],
        **changes,
    }


def test_a1_setup_needs_the_code_makes_two_accounts_then_closes(
    shop: TestClient, data_dir: Path, static_dir: Path
) -> None:
    def setup(client: TestClient, code: str, accounts: Any = ACCOUNTS) -> int:
        body = {"code": code, "accounts": accounts}
        return int(client.post("/api/auth/setup", json=body).status_code)

    assert shop.get("/api/auth/status").json()["setup_needed"] is True
    assert setup(shop, "wrong") == 403
    assert setup(shop, "") == 403
    assert setup(shop, SETUP_CODE, ACCOUNTS[:1]) == 422
    assert setup(shop, SETUP_CODE, [ACCOUNTS[0], ACCOUNTS[0]]) == 422
    unconfigured = TestClient(create_app(data_dir, static_dir, setup_code=""))
    assert setup(unconfigured, "") == 403
    assert setup(shop, SETUP_CODE) == 201
    assert setup(shop, SETUP_CODE) == 409
    assert shop.get("/api/auth/status").json()["setup_needed"] is False
    assert sql(data_dir, "SELECT count(*) FROM owners") == [(2,)]
    for account in ACCOUNTS:
        assert shop.post("/api/auth/login", json=account).status_code == 200


def test_a2_back_office_routes_refuse_without_a_session(shop: TestClient) -> None:
    every = [*admin.router.routes, *admin_orders.router.routes]
    routes = [r for r in every if isinstance(r, APIRoute)]
    assert routes

    def all_refused() -> None:
        for route in routes:
            path = route.path.replace("{product_id}", "1").replace("{order_id}", "1")
            for method in route.methods or set():
                assert shop.request(method, path).status_code == 401, (method, path)

    all_refused()
    sign_in(shop)
    assert shop.get("/api/admin/products").status_code == 200
    cookie = dict(shop.cookies)
    shop.post("/api/auth/logout")
    all_refused()
    shop.cookies.update(cookie)  # the old session is dead on the server too
    all_refused()


def test_a3_only_salted_hashes_and_no_secret_in_the_repo(
    shop: TestClient, data_dir: Path
) -> None:
    same = [{"username": n, "password": "one and the same"} for n in ("ann", "ben")]
    shop.post("/api/auth/setup", json={"code": SETUP_CODE, "accounts": same})
    hashes = [row[0] for row in sql(data_dir, "SELECT password_hash FROM owners")]
    assert len(set(hashes)) == 2
    assert not any("one and the same" in h for h in hashes)
    compose = (ROOT / "compose.yaml").read_text()
    assert "KETTLEBIRD_SETUP_CODE: ${KETTLEBIRD_SETUP_CODE:-}" in compose


def test_a4_owner_adds_and_changes_a_product(shop: TestClient) -> None:
    sign_in(shop)
    added = shop.post("/api/admin/products", json=tea())
    assert added.status_code == 201
    product_id = added.json()["id"]
    public = shop.get(f"/api/products/{product_id}").json()
    assert [(v["size"], v["price"], v["in_stock"]) for v in public["variants"]] == [
        (100, 12300, True)
    ]
    changed = tea(
        name="Old Leaf",
        kind="black",
        description="Aged.",
        variants=[{"size": 100, "price": 45600, "stock": 0}],
    )
    assert shop.put(f"/api/admin/products/{product_id}", json=changed).status_code == 200
    public = shop.get(f"/api/products/{product_id}").json()
    assert (public["name"], public["kind"], public["description"]) == ("Old Leaf", "black", "Aged.")
    assert (public["variants"][0]["price"], public["variants"][0]["in_stock"]) == (45600, False)
    for bad in ({"price": -1, "stock": 1}, {"price": 100, "stock": -1}):
        body = tea(variants=[{"size": 100, **bad}])
        assert shop.put(f"/api/admin/products/{product_id}", json=body).status_code == 422

    pot = tea(kind="teaware", variants=[{"size": None, "price": 50000, "stock": 2}])
    assert shop.put(f"/api/admin/products/{product_id}", json=pot).status_code == 200
    offered = shop.get(f"/api/products/{product_id}").json()["variants"]
    assert [(v["size"], v["price"]) for v in offered] == [(None, 50000)]


def test_a5_photo_upload_accepts_only_small_images_and_survives_restart(
    shop: TestClient, data_dir: Path, static_dir: Path
) -> None:
    sign_in(shop)
    url = "/api/admin/products/1/photo"
    assert shop.put(url, content=b"<svg onload=alert(1)>").status_code == 415
    assert shop.put(url, content=PNG + b"0" * (5 * 1024 * 1024)).status_code == 413
    uploaded = shop.put(url, content=PNG)
    assert uploaded.status_code == 200
    photo = shop.get("/api/products/1").json()["photo_url"]
    assert photo == uploaded.json()["photo_url"] and photo.endswith(".png")
    restarted = TestClient(create_app(data_dir, static_dir))
    assert restarted.get(photo).content == PNG


def test_a6_hidden_product_leaves_the_store_and_returns(
    shop: TestClient, data_dir: Path
) -> None:
    sign_in(shop)
    variant = variant_of(data_dir, "Misty Hill Sencha")
    product_id = sql(data_dir, "SELECT product_id FROM variants WHERE id = ?", variant)[0][0]
    shop.put(f"/api/admin/products/{product_id}/hidden", json={"hidden": True})
    assert shop.get(f"/api/products/{product_id}").status_code == 404
    assert "Misty Hill Sencha" not in shop.get("/api/products").text
    assert order(shop, {variant: 1}).status_code == 409
    shop.put(f"/api/admin/products/{product_id}/hidden", json={"hidden": False})
    assert shop.get(f"/api/products/{product_id}").status_code == 200
    assert order(shop, {variant: 1}).status_code == 201
