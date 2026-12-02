import sqlite3
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient

from kettlebird.db import SCHEMA, init_store
from kettlebird.main import create_app

CUSTOMER = {
    "name": "Jana Nováková",
    "street": "Dlouhá 12",
    "city": "Brno",
    "postcode": "602 00",
    "email": "jana@example.com",
}


def product(
    db: sqlite3.Connection,
    name: str = "Sencha",
    price: int | None = 110,
    stock: int = 5,
    kind: str = "green",
    hidden: bool = False,
) -> int:
    product_id = db.execute(
        "INSERT INTO products (name, kind, text, photo, hidden) VALUES (?, ?, 't', 'p.svg', ?)",
        (name, kind, int(hidden)),
    ).lastrowid
    assert product_id is not None
    db.execute(
        "INSERT INTO variants (product_id, size_g, price_czk, stock) VALUES (?, ?, ?, ?)",
        (product_id, None if kind == "teaware" else 100, price, stock),
    )
    return product_id


def stock(db: sqlite3.Connection, product_id: int) -> int:
    row = db.execute("SELECT stock FROM variants WHERE product_id = ?", (product_id,)).fetchone()
    return int(row[0])


def order_count(db: sqlite3.Connection) -> tuple[int, int]:
    orders = db.execute("SELECT count(*) FROM orders").fetchone()[0]
    lines = db.execute("SELECT count(*) FROM order_lines").fetchone()[0]
    return orders, lines


def line(product_id: int, quantity: Any = 1, size: int | None = 100) -> dict[str, Any]:
    return {"product_id": product_id, "size_g": size, "quantity": quantity}


def ware(product_id: int, quantity: int = 1) -> dict[str, Any]:
    return line(product_id, quantity, size=None)


def order(lines: list[dict[str, Any]], total: int, **changes: Any) -> dict[str, Any]:
    return {
        **CUSTOMER,
        "lines": lines,
        "expected_total_czk": total,
        "accept_terms": True,
        **changes,
    }


def test_basket_is_priced_by_the_server_with_one_shipping_charge_of_99(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db, "Sencha", price=110)
    pot = product(db, "Pot", price=900, kind="teaware")

    quote = client.post("/api/basket", json={"lines": [line(tea, 2), ware(pot)]}).json()

    assert [
        (x["name"], x["size_g"], x["unit_price_czk"], x["quantity"], x["line_total_czk"])
        for x in quote["lines"]
    ] == [("Sencha", 100, 110, 2, 220), ("Pot", None, 900, 1, 900)]
    assert [x["problem"] for x in quote["lines"]] == [None, None]
    assert (quote["shipping_czk"], quote["total_czk"]) == (99, 1219)


def test_a_price_sent_by_the_browser_is_refused(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db)
    cheap = {**line(tea), "unit_price_czk": 1}
    assert client.post("/api/basket", json={"lines": [cheap]}).status_code == 422
    assert client.post("/api/orders", json=order([cheap], 100)).status_code == 422


def test_an_empty_basket_costs_nothing(client: TestClient) -> None:
    quote = client.post("/api/basket", json={"lines": []}).json()
    assert quote == {"lines": [], "shipping_czk": 0, "total_czk": 0}


@pytest.mark.parametrize(
    "changes, quantity, problem, available",
    [
        ({"hidden": True}, 1, "unavailable", 0),
        ({"price": None}, 1, "unavailable", 0),
        ({"stock": 0}, 1, "out_of_stock", 0),
        ({"stock": 2}, 3, "not_enough_stock", 2),
    ],
)
def test_lines_that_cannot_be_ordered_are_reported_and_refused(
    client: TestClient,
    db: sqlite3.Connection,
    changes: dict[str, Any],
    quantity: int,
    problem: str,
    available: int,
) -> None:
    bad = product(db, **changes)

    [quoted] = client.post("/api/basket", json={"lines": [line(bad, quantity)]}).json()["lines"]
    assert (quoted["problem"], quoted["available"]) == (problem, available)
    if changes.get("hidden"):
        assert (quoted["name"], quoted["unit_price_czk"], quoted["photo_url"]) == (None,) * 3

    response = client.post("/api/orders", json=order([line(bad, quantity)], 110 * quantity + 99))
    assert response.status_code == 409
    assert response.json()["detail"]["reason"] == "stock"
    assert order_count(db) == (0, 0)
    assert stock(db, bad) == changes.get("stock", 5)


def test_an_unknown_product_cannot_be_ordered(client: TestClient, db: sqlite3.Connection) -> None:
    response = client.post("/api/orders", json=order([line(999999)], 99))
    assert response.status_code == 409
    assert order_count(db) == (0, 0)


@pytest.mark.parametrize("quantity", [0, -1, 1.5, "2", True, None, 10**30])
def test_a_quantity_that_is_not_a_positive_whole_number_is_refused(
    client: TestClient, db: sqlite3.Connection, quantity: Any
) -> None:
    tea = product(db)
    response = client.post("/api/orders", json=order([line(tea, quantity)], 209))
    assert response.status_code == 422
    assert stock(db, tea) == 5


def test_one_product_cannot_be_split_over_lines_to_pass_the_stock(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db, stock=5)
    response = client.post("/api/orders", json=order([line(tea, 3), line(tea, 3)], 759))
    assert response.status_code == 422
    assert stock(db, tea) == 5


def test_an_order_with_no_lines_is_refused(client: TestClient, db: sqlite3.Connection) -> None:
    assert client.post("/api/orders", json=order([], 0)).status_code == 422
    assert order_count(db) == (0, 0)


def test_the_order_is_saved_complete_and_awaiting_payment_and_takes_the_stock(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db, "Sencha", price=110, stock=5)
    pot = product(db, "Pot", price=900, stock=1, kind="teaware")

    response = client.post("/api/orders", json=order([line(tea, 2), ware(pot)], 1219))

    assert response.status_code == 201
    placed = response.json()
    assert (placed["number"], placed["status"]) == (1001, "awaiting_payment")
    assert (placed["shipping_czk"], placed["total_czk"]) == (99, 1219)
    row = db.execute(
        "SELECT number, status, name, street, city, postcode, email, shipping_czk, total_czk,"
        " created_at, terms_accepted_at, paid_at, ended_at, shipped_at FROM orders"
    ).fetchone()
    assert row[:9] == (
        1001, "awaiting_payment", "Jana Nováková", "Dlouhá 12", "Brno", "60200",
        "jana@example.com", 99, 1219,
    )
    assert row[9].endswith("+00:00") and row[10] == row[9]
    assert row[11:] == (None, None, None)
    assert db.execute(
        "SELECT product_id, name, size_g, unit_price_czk, quantity FROM order_lines ORDER BY id"
    ).fetchall() == [(tea, "Sencha", 100, 110, 2), (pot, "Pot", None, 900, 1)]
    assert (stock(db, tea), stock(db, pot)) == (3, 0)


def test_the_order_keeps_the_prices_and_names_of_that_moment(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db, "Sencha", price=110)
    token = client.post("/api/orders", json=order([line(tea)], 209)).json()["token"]
    db.execute("UPDATE variants SET price_czk = 500")
    db.execute("UPDATE products SET name = 'Renamed'")

    saved = client.get(f"/api/orders/{token}").json()

    assert saved["lines"] == [
        {"name": "Sencha", "size_g": 100, "unit_price_czk": 110, "quantity": 1}
    ]
    assert saved["total_czk"] == 209


def test_a_total_that_changed_since_the_customer_saw_it_is_not_charged(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db, price=110)
    db.execute("UPDATE variants SET price_czk = 120")

    response = client.post("/api/orders", json=order([line(tea)], 209))

    assert response.status_code == 409
    assert response.json()["detail"]["reason"] == "price"
    assert order_count(db) == (0, 0)
    assert stock(db, tea) == 5


def test_a_refused_order_changes_nothing(client: TestClient, db: sqlite3.Connection) -> None:
    tea = product(db, "Sencha", stock=5)
    gone = product(db, "Gone", stock=0)
    before = list(db.iterdump())

    response = client.post("/api/orders", json=order([line(tea, 2), line(gone)], 429))

    assert response.status_code == 409
    assert list(db.iterdump()) == before


def test_orders_placed_at_once_never_take_the_same_last_item(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db, stock=1)
    buyers = 8
    together = Barrier(buyers, timeout=5)

    def buy(_: int) -> int:
        together.wait()
        response = client.post("/api/orders", json=order([line(tea)], 209))
        return int(response.status_code)

    with ThreadPoolExecutor(buyers) as pool:
        statuses = sorted(pool.map(buy, range(buyers)))

    assert statuses == [201] + [409] * (buyers - 1)
    assert stock(db, tea) == 0
    assert order_count(db) == (1, 1)


def test_an_order_is_found_only_by_its_secret_link_and_shows_no_personal_data(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db)
    first = client.post("/api/orders", json=order([line(tea)], 209)).json()
    second = client.post("/api/orders", json=order([line(tea)], 209)).json()

    assert len(first["token"]) >= 40 and first["token"] != second["token"]
    for guess in ("1001", str(first["number"]), "1", first["token"][:-1]):
        assert client.get(f"/api/orders/{guess}").status_code == 404
    assert client.get("/api/orders").status_code in (404, 405)
    shown = client.get(f"/api/orders/{first['token']}")
    assert shown.status_code == 200
    for value in CUSTOMER.values():
        assert value not in shown.text


@pytest.mark.parametrize("field", ["name", "street", "city", "postcode", "email"])
def test_each_customer_detail_is_required(
    client: TestClient, db: sqlite3.Connection, field: str
) -> None:
    tea = product(db)
    missing = order([line(tea)], 209)
    del missing[field]
    for body in (missing, order([line(tea)], 209, **{field: "   "})):
        response = client.post("/api/orders", json=body)
        assert response.status_code == 422
        assert response.json()["detail"][0]["loc"] == ["body", field]
    assert order_count(db) == (0, 0)


@pytest.mark.parametrize("postcode", ["60200", "602 00", " 602 00 "])
def test_a_czech_postcode_with_or_without_the_space_is_accepted(
    client: TestClient, db: sqlite3.Connection, postcode: str
) -> None:
    tea = product(db)
    body = order([line(tea)], 209, postcode=postcode)
    assert client.post("/api/orders", json=body).status_code == 201
    assert db.execute("SELECT postcode FROM orders").fetchone() == ("60200",)


@pytest.mark.parametrize(
    "field, value",
    [
        ("postcode", "6020"),
        ("postcode", "602000"),
        ("postcode", "6020a"),
        ("postcode", "60 200"),
        ("postcode", "602  00"),
        ("postcode", "６０２００"),
        ("email", "jana"),
        ("email", "jana@example"),
        ("email", "jana@@example.com"),
        ("email", "ja na@example.com"),
        ("email", "a@example.com,b@example.com"),
        ("email", "jana@example..com"),
        ("email", "a" * 250 + "@example.com"),
        ("name", "x" * 201),
        ("street", "Dlouhá\x00 12"),
    ],
)
def test_an_invalid_postcode_email_or_text_is_refused(
    client: TestClient, db: sqlite3.Connection, field: str, value: str
) -> None:
    tea = product(db)
    response = client.post("/api/orders", json=order([line(tea)], 209, **{field: value}))
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", field]
    assert order_count(db) == (0, 0)


def test_there_is_no_country_and_no_account(client: TestClient, db: sqlite3.Connection) -> None:
    tea = product(db)
    abroad = order([line(tea)], 209, country="SK")
    assert client.post("/api/orders", json=abroad).status_code == 422
    # With no sign-in of any kind, the five details are enough.
    assert client.post("/api/orders", json=order([line(tea)], 209)).status_code == 201


@pytest.mark.parametrize("accepted", [False, None, "true", "yes", 1, "missing"])
def test_the_api_refuses_an_order_without_accepted_terms(
    client: TestClient, db: sqlite3.Connection, accepted: Any
) -> None:
    tea = product(db)
    body = order([line(tea)], 209, accept_terms=accepted)
    if accepted == "missing":
        del body["accept_terms"]
    assert client.post("/api/orders", json=body).status_code == 422
    assert order_count(db) == (0, 0)
    assert stock(db, tea) == 5


def test_no_response_sets_a_cookie(client: TestClient, db: sqlite3.Connection) -> None:
    tea = product(db)
    placed = client.post("/api/orders", json=order([line(tea)], 209))
    responses = [
        placed,
        client.get(f"/api/orders/{placed.json()['token']}"),
        client.post("/api/basket", json={"lines": [line(tea)]}),
        client.get("/api/products"),
        client.get("/checkout"),
        client.get("/assets/app.js"),
    ]
    for response in responses:
        assert "set-cookie" not in response.headers


def test_shipping_comes_from_the_settings(
    data_dir: Path, web_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("KETTLEBIRD_SHIPPING_CZK", "120")
    with TestClient(create_app(data_dir=data_dir, web_dir=web_dir)) as client:
        quote = client.post("/api/basket", json={"lines": [line(1)]}).json()
    assert quote["shipping_czk"] == 120


@pytest.mark.parametrize("setting", ["-1", "9.5", "free", ""])
def test_a_bad_shipping_setting_stops_the_start(
    data_dir: Path, web_dir: Path, monkeypatch: pytest.MonkeyPatch, setting: str
) -> None:
    monkeypatch.setenv("KETTLEBIRD_SHIPPING_CZK", setting)
    with pytest.raises(RuntimeError, match="KETTLEBIRD_SHIPPING_CZK"):
        create_app(data_dir=data_dir, web_dir=web_dir)


def test_a_store_made_before_orders_gets_them_and_keeps_its_data(data_dir: Path) -> None:
    data_dir.mkdir()
    old = sqlite3.connect(data_dir / "kettlebird.db", isolation_level=None)
    for statement in SCHEMA:
        old.execute(statement)
    old.execute(
        "INSERT INTO products (name, kind, text, photo) VALUES ('Own tea', 'green', 't', 'p')"
    )
    old.execute("PRAGMA user_version = 1")

    init_store(data_dir)
    init_store(data_dir)

    assert old.execute("SELECT name FROM products").fetchall() == [("Own tea",)]
    assert old.execute("SELECT count(*) FROM orders").fetchone() == (0,)
    assert old.execute("SELECT seq FROM sqlite_sequence WHERE name = 'orders'").fetchall() == [
        (1000,)
    ]
    old.close()


def sized_tea(db: sqlite3.Connection, name: str = "Sencha") -> int:
    """A tea with 50 g and 100 g for sale and 250 g not offered."""
    tea = product(db, name, price=110, stock=5)
    db.executemany(
        "INSERT INTO variants (product_id, size_g, price_czk, stock) VALUES (?, ?, ?, ?)",
        [(tea, 50, 60, 3), (tea, 250, None, 9)],
    )
    return tea


def stocks(db: sqlite3.Connection, product_id: int) -> dict[int, int]:
    return dict(
        db.execute("SELECT size_g, stock FROM variants WHERE product_id = ?", (product_id,))
    )


def test_two_sizes_of_one_tea_are_two_lines_priced_and_saved_with_their_size(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = sized_tea(db)
    lines = [line(tea, 2, size=50), line(tea, 1, size=100)]

    quote = client.post("/api/basket", json={"lines": lines}).json()
    placed = client.post("/api/orders", json=order(lines, 329)).json()

    assert [(x["size_g"], x["unit_price_czk"], x["available"]) for x in quote["lines"]] == [
        (50, 60, 3),
        (100, 110, 5),
    ]
    assert [(x["name"], x["size_g"], x["quantity"]) for x in placed["lines"]] == [
        ("Sencha", 50, 2),
        ("Sencha", 100, 1),
    ]
    assert stocks(db, tea) == {50: 1, 100: 4, 250: 9}


@pytest.mark.parametrize("outcome", ["failed", "cancelled", "expired"])
def test_releasing_an_order_gives_back_the_stock_of_that_size_only(
    client: TestClient, db: sqlite3.Connection, outcome: str
) -> None:
    tea = sized_tea(db)
    placed = client.post("/api/orders", json=order([line(tea, 2, size=50)], 219)).json()
    assert stocks(db, tea) == {50: 1, 100: 5, 250: 9}

    if outcome == "expired":
        db.execute("UPDATE orders SET created_at = '2000-01-01T00:00:00+00:00'")
        client.get(f"/api/orders/{placed['token']}")
    else:
        client.post(f"{placed['payment_url']}/{outcome}", follow_redirects=False)

    assert stocks(db, tea) == {50: 3, 100: 5, 250: 9}


def test_each_size_is_limited_by_its_own_stock(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = sized_tea(db)
    [quoted] = client.post(
        "/api/basket", json={"lines": [line(tea, 4, size=50)]}
    ).json()["lines"]
    assert (quoted["problem"], quoted["available"]) == ("not_enough_stock", 3)
    response = client.post("/api/orders", json=order([line(tea, 4, size=50)], 339))
    assert response.status_code == 409
    assert stocks(db, tea) == {50: 3, 100: 5, 250: 9}


@pytest.mark.parametrize("size", [250, None])
def test_a_size_with_no_price_or_a_tea_with_no_size_cannot_be_ordered(
    client: TestClient, db: sqlite3.Connection, size: int | None
) -> None:
    tea = sized_tea(db)
    wanted = [line(tea, size=size)]

    [quoted] = client.post("/api/basket", json={"lines": wanted}).json()["lines"]

    assert (quoted["problem"], quoted["name"], quoted["size_g"], quoted["unit_price_czk"]) == (
        "unavailable",
        "Sencha",
        size,
        None,
    )
    assert client.post("/api/orders", json=order(wanted, 99)).status_code == 409
    assert order_count(db) == (0, 0)
    assert stocks(db, tea) == {50: 3, 100: 5, 250: 9}


def test_teaware_cannot_be_ordered_with_a_size(
    client: TestClient, db: sqlite3.Connection
) -> None:
    pot = product(db, "Pot", price=900, kind="teaware")
    wanted = [line(pot, size=100)]
    assert client.post("/api/orders", json=order(wanted, 999)).status_code == 409
    assert stock(db, pot) == 5


@pytest.mark.parametrize("size", [75, 0, "100"])
def test_a_size_that_does_not_exist_is_refused(
    client: TestClient, db: sqlite3.Connection, size: Any
) -> None:
    tea = sized_tea(db)
    response = client.post("/api/orders", json=order([line(tea, size=size)], 209))
    assert response.status_code == 422
    assert order_count(db) == (0, 0)


def test_one_size_cannot_be_split_over_two_lines(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = sized_tea(db)
    lines = [line(tea, 3, size=50), line(tea, 3, size=50)]
    assert client.post("/api/orders", json=order(lines, 459)).status_code == 422
    assert stocks(db, tea) == {50: 3, 100: 5, 250: 9}
