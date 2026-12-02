"""Spec 002. A1 and A6 are checked on the pages in frontend/src/test/002.test.tsx."""

from pathlib import Path

from fastapi.testclient import TestClient
from helpers import CUSTOMER, order, sql, stock, variant_of


def test_a2_sold_out_hidden_or_too_much_cannot_be_ordered(
    client: TestClient, data_dir: Path
) -> None:
    sencha = variant_of(data_dir, "Misty Hill Sencha")
    cup = variant_of(data_dir, "Porcelain Cup", None)
    assert order(client, {sencha: 1, cup: 13}).status_code == 409
    assert (stock(data_dir, sencha), stock(data_dir, cup)) == (20, 12)
    assert order(client, {cup: 12}).status_code == 201
    assert order(client, {cup: 1}).status_code == 409
    sql(data_dir, "UPDATE products SET hidden = 1 WHERE name = 'Misty Hill Sencha'")
    assert order(client, {sencha: 1}).status_code == 409
    assert sql(data_dir, "SELECT count(*) FROM orders") == [(1,)]


def test_a3_checkout_requires_a_czech_address(client: TestClient, data_dir: Path) -> None:
    sencha = variant_of(data_dir, "Misty Hill Sencha")
    for field in CUSTOMER:
        assert order(client, {sencha: 1}, **{field: "  "}).status_code == 422, field
    for bad in ({"email": "jana"}, {"postcode": "1100"}, {"postcode": "ABCDE"}):
        assert order(client, {sencha: 1}, **bad).status_code == 422, bad
    assert order(client, {sencha: 1}, country="Germany", postcode="11000").status_code == 201
    columns = [row[1] for row in sql(data_dir, "PRAGMA table_info(orders)")]
    assert "country" not in columns  # there is only Czechia


def test_a4_total_is_server_prices_plus_99_once(client: TestClient, data_dir: Path) -> None:
    sencha = variant_of(data_dir, "Misty Hill Sencha")  # 159 CZK
    cup = variant_of(data_dir, "Porcelain Cup", None)  # 190 CZK
    items = [
        {"variant_id": sencha, "quantity": 2, "unit_price": 1},
        {"variant_id": cup, "quantity": 1},
    ]
    quote = client.post("/api/basket/quote", json={"items": items}).json()
    assert (quote["items_total"], quote["shipping"], quote["total"]) == (50800, 9900, 60700)
    placed = client.post("/api/orders", json={**CUSTOMER, "items": items, "total": 1})
    assert placed.json()["total"] == 60700


def test_a5_order_is_saved_with_prices_and_stock_is_taken(
    client: TestClient, data_dir: Path
) -> None:
    sencha = variant_of(data_dir, "Misty Hill Sencha")
    assert order(client, {sencha: 3}).status_code == 201
    sql(data_dir, "UPDATE variants SET price = 99900 WHERE id = ?", sencha)
    assert sql(data_dir, "SELECT status, postcode, total FROM orders") == [
        ("awaiting_payment", "11000", 57600)
    ]
    assert sql(data_dir, "SELECT name, size, unit_price, quantity FROM order_lines") == [
        ("Misty Hill Sencha", 100, 15900, 3)
    ]
    assert stock(data_dir, sencha) == 17
