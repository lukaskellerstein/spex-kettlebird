"""Spec 006. A1 and A2 are also checked on the pages in frontend/src/test/006.test.tsx."""

import email
from email.policy import default
from pathlib import Path

from fastapi.testclient import TestClient
from helpers import SETUP_CODE, order, sign_in, sql, stock, variant_of

from app.main import create_app

TEA = "Misty Hill Sencha"  # 89 / 159 / 349 CZK


def test_a1_each_priced_size_has_its_own_price_and_stock(
    client: TestClient, data_dir: Path
) -> None:
    small, big = variant_of(data_dir, TEA, 50), variant_of(data_dir, TEA, 250)
    sql(data_dir, "UPDATE variants SET stock = 0 WHERE id = ?", small)
    offered = client.get("/api/products/1").json()["variants"]
    assert [(v["size"], v["price"], v["in_stock"]) for v in offered] == [
        (50, 8900, False),
        (100, 15900, True),
        (250, 34900, True),
    ]
    assert order(client, {small: 1}).status_code == 409
    sql(data_dir, "UPDATE variants SET price = NULL WHERE id = ?", big)
    assert [v["size"] for v in client.get("/api/products/1").json()["variants"]] == [50, 100]
    assert order(client, {big: 1}).status_code == 409


def test_a2_teaware_has_no_size(client: TestClient) -> None:
    groups = client.get("/api/products").json()
    [ware] = [g for g in groups if g["kind"] == "teaware"]
    for product in ware["products"]:
        assert [v["size"] for v in product["variants"]] == [None]


def test_a3_order_email_and_back_office_show_the_size_and_count_its_stock(
    data_dir: Path, static_dir: Path
) -> None:
    client = TestClient(create_app(data_dir, static_dir, setup_code=SETUP_CODE))
    small, middle, big = (variant_of(data_dir, TEA, size) for size in (50, 100, 250))
    items = [{"variant_id": small, "quantity": 2}, {"variant_id": big, "quantity": 1}]
    quote = client.post("/api/basket/quote", json={"items": items}).json()
    assert [(line["size"], line["line_total"]) for line in quote["lines"]] == [
        (50, 17800),
        (250, 34900),
    ]
    failed = order(client, {big: 3}).json()["token"]
    assert stock(data_dir, big) == 17
    client.post(f"/fake-pay/{failed}/fail")
    assert stock(data_dir, big) == 20

    token = order(client, {small: 2, big: 1}).json()["token"]
    client.post(f"/fake-pay/{token}/pay")
    assert [stock(data_dir, v) for v in (small, middle, big)] == [18, 20, 19]
    [file] = (data_dir / "outbox").iterdir()
    text = email.message_from_bytes(file.read_bytes(), policy=default).get_content()
    assert f"2 x {TEA}, 50 g" in text and f"1 x {TEA}, 250 g" in text
    sign_in(client)
    [new] = client.get("/api/admin/orders").json()
    assert [line["size"] for line in new["lines"]] == [50, 250]


def test_a4_owner_sets_price_and_stock_of_all_three_sizes(
    data_dir: Path, static_dir: Path
) -> None:
    client = TestClient(create_app(data_dir, static_dir, setup_code=SETUP_CODE))
    sign_in(client)
    entries = [
        {"size": 50, "price": 5000, "stock": 1},
        {"size": 100, "price": None, "stock": 2},
        {"size": 250, "price": 20000, "stock": 0},
    ]
    body = {"name": "Three", "kind": "oolong", "description": "Sizes.", "variants": entries}
    added = client.post("/api/admin/products", json=body).json()
    assert added["variants"] == entries
    offered = client.get(f"/api/products/{added['id']}").json()["variants"]
    assert [(v["size"], v["price"], v["in_stock"]) for v in offered] == [
        (50, 5000, True),
        (250, 20000, False),
    ]
