import sqlite3

import pytest
from fastapi.testclient import TestClient


def add_product(
    db: sqlite3.Connection,
    name: str,
    kind: str,
    variants: list[tuple[int | None, int | None, int]],
    hidden: bool = False,
) -> int:
    cursor = db.execute(
        "INSERT INTO products (name, kind, text, photo, hidden) VALUES (?, ?, ?, ?, ?)",
        (name, kind, f"About {name}.", "photo.svg", int(hidden)),
    )
    assert cursor.lastrowid is not None
    db.executemany(
        "INSERT INTO variants (product_id, size_g, price_czk, stock) VALUES (?, ?, ?, ?)",
        [(cursor.lastrowid, *variant) for variant in variants],
    )
    return cursor.lastrowid


@pytest.fixture
def empty(db: sqlite3.Connection) -> sqlite3.Connection:
    db.execute("DELETE FROM variants")
    db.execute("DELETE FROM products")
    return db


TEA: list[tuple[int | None, int | None, int]] = [(50, 60, 0), (100, 110, 4), (250, 250, 0)]


def test_list_shows_every_product_not_hidden_grouped_in_kind_order(
    client: TestClient, empty: sqlite3.Connection
) -> None:
    add_product(empty, "Pot", "teaware", [(None, 900, 1)])
    add_product(empty, "Mint", "herbal", TEA)
    add_product(empty, "Milk Oolong", "oolong", TEA)
    add_product(empty, "Assam", "black", TEA)
    add_product(empty, "Sencha", "green", TEA)
    add_product(empty, "Bancha", "green", TEA)
    add_product(empty, "Secret", "green", TEA, hidden=True)

    groups = client.get("/api/products").json()["groups"]

    assert [(g["kind"], [p["name"] for p in g["products"]]) for g in groups] == [
        ("green", ["Bancha", "Sencha"]),
        ("black", ["Assam"]),
        ("oolong", ["Milk Oolong"]),
        ("herbal", ["Mint"]),
        ("teaware", ["Pot"]),
    ]


def test_a_kind_with_nothing_to_show_is_left_out(
    client: TestClient, empty: sqlite3.Connection
) -> None:
    add_product(empty, "Assam", "black", TEA)
    add_product(empty, "Secret", "green", TEA, hidden=True)
    assert [g["kind"] for g in client.get("/api/products").json()["groups"]] == ["black"]


def test_listed_tea_has_photo_name_text_and_100_g_price_and_stock(
    client: TestClient, empty: sqlite3.Connection
) -> None:
    product_id = add_product(empty, "Sencha", "green", TEA)
    [group] = client.get("/api/products").json()["groups"]
    assert group["products"] == [
        {
            "id": product_id,
            "name": "Sencha",
            "kind": "green",
            "text": "About Sencha.",
            "photo_url": "/photos/photo.svg",
            "size_g": 100,
            "price_czk": 110,
            "in_stock": True,
        }
    ]


@pytest.mark.parametrize(
    "variants, price",
    [
        # 100 g is sold out, other sizes are not: the shop says out of stock.
        ([(50, 60, 5), (100, 110, 0), (250, 250, 5)], 110),
        # 100 g is not offered.
        ([(50, 60, 5), (100, None, 5), (250, 250, 5)], None),
    ],
)
def test_only_the_100_g_variant_decides_price_and_stock_of_a_tea(
    client: TestClient,
    empty: sqlite3.Connection,
    variants: list[tuple[int | None, int | None, int]],
    price: int | None,
) -> None:
    product_id = add_product(empty, "Sencha", "green", variants)
    product = client.get(f"/api/products/{product_id}").json()
    assert (product["price_czk"], product["in_stock"]) == (price, False)


def test_teaware_uses_its_one_variant(client: TestClient, empty: sqlite3.Connection) -> None:
    product_id = add_product(empty, "Pot", "teaware", [(None, 900, 2)])
    product = client.get(f"/api/products/{product_id}").json()
    assert (product["size_g"], product["price_czk"], product["in_stock"]) == (None, 900, True)


def test_product_has_photo_text_price_and_stock(
    client: TestClient, empty: sqlite3.Connection
) -> None:
    product_id = add_product(empty, "Sencha", "green", TEA)
    response = client.get(f"/api/products/{product_id}")
    assert response.status_code == 200
    assert response.json()["photo_url"] == "/photos/photo.svg"
    assert response.json()["text"] == "About Sencha."
    assert (response.json()["price_czk"], response.json()["in_stock"]) == (110, True)


def test_hidden_product_is_not_found(client: TestClient, empty: sqlite3.Connection) -> None:
    product_id = add_product(empty, "Secret", "green", TEA, hidden=True)
    assert client.get(f"/api/products/{product_id}").status_code == 404


@pytest.mark.parametrize(
    "path, status",
    [
        ("/api/products/999999", 404),
        ("/api/products/abc", 422),
        ("/api/products/99999999999999999999", 422),
        ("/api/nothing", 404),
        ("/api", 404),
        ("/photos/missing.svg", 404),
        ("/assets/missing.js", 404),
        ("/photos/..%2Fkettlebird.db", 404),
    ],
)
def test_unknown_things_are_refused_not_served_as_the_ui(
    client: TestClient, path: str, status: int
) -> None:
    response = client.get(path)
    assert response.status_code == status
    assert "Kettlebird UI" not in response.text


@pytest.mark.parametrize("path", ["/", "/products/1", "/products/999999"])
def test_one_app_serves_the_built_web_ui(client: TestClient, path: str) -> None:
    response = client.get(path)
    assert response.status_code == 200
    assert "Kettlebird UI" in response.text
    assert client.get("/assets/app.js").status_code == 200
