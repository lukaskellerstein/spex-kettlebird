import base64
import sqlite3
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from test_office import set_up
from test_orders import line, order, product, stock
from test_payment import age, finish, place

PNG = b"\x89PNG\r\n\x1a\n" + b"png pixels"
JPEG = b"\xff\xd8\xff\xe0" + b"jpeg pixels"
WEBP = b"RIFF\x10\x00\x00\x00WEBP" + b"webp pixels"
MB5 = 5 * 1024 * 1024


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


@pytest.fixture
def owner(client: TestClient) -> TestClient:
    assert set_up(client) == 204
    return client


def variant(size: Any, price: Any, in_stock: Any) -> dict[str, Any]:
    return {"size_g": size, "price_czk": price, "stock": in_stock}


def new(**changes: Any) -> dict[str, Any]:
    return {
        "name": "Spring Dragon",
        "kind": "green",
        "text": "A new spring tea.",
        "photo": b64(PNG),
        "variants": [variant(100, 210, 7)],
        **changes,
    }


def add(owner: TestClient, **changes: Any) -> dict[str, Any]:
    response = owner.post("/api/office/products", json=new(**changes))
    assert response.status_code == 201, response.text
    added: dict[str, Any] = response.json()
    return added


def listed(client: TestClient) -> dict[str, list[str]]:
    groups = client.get("/api/products").json()["groups"]
    return {g["kind"]: [p["name"] for p in g["products"]] for g in groups}


def variants(db: sqlite3.Connection, product_id: int) -> list[tuple[Any, ...]]:
    return db.execute(
        "SELECT size_g, price_czk, stock FROM variants WHERE product_id = ? ORDER BY size_g",
        (product_id,),
    ).fetchall()


def photo_files(data_dir: Path) -> set[str]:
    return {path.name for path in (data_dir / "photos").iterdir()}


def test_a_new_product_appears_under_its_kind_in_the_shop_with_its_photo(
    owner: TestClient,
) -> None:
    added = add(owner)

    assert "Spring Dragon" in listed(owner)["green"]
    shown = owner.get(f"/api/products/{added['id']}").json()
    assert shown["text"] == "A new spring tea."
    assert shown["variants"] == [{"size_g": 100, "price_czk": 210, "in_stock": True}]
    photo = owner.get(shown["photo_url"])
    assert (photo.content, photo.headers["content-type"]) == (PNG, "image/png")


def test_a_new_tea_gets_three_sizes_and_teaware_one_variant(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    tea = add(owner)
    pot = add(owner, name="Iron Pot", kind="teaware", variants=[variant(None, 900, 2)])

    assert variants(db, tea["id"]) == [(50, None, 0), (100, 210, 7), (250, None, 0)]
    assert variants(db, pot["id"]) == [(None, 900, 2)]
    assert "Iron Pot" in listed(owner)["teaware"]


@pytest.mark.parametrize(
    "data, ending, media_type",
    [(JPEG, "jpg", "image/jpeg"), (PNG, "png", "image/png"), (WEBP, "webp", "image/webp"),
     (PNG + bytes(MB5 - len(PNG)), "png", "image/png")],
)
def test_jpeg_png_and_webp_up_to_5_mb_are_taken(
    owner: TestClient, data: bytes, ending: str, media_type: str
) -> None:
    added = add(owner, photo=b64(data))

    assert added["photo_url"].endswith(f".{ending}")
    photo = owner.get(added["photo_url"])
    assert (photo.headers["content-type"], photo.content == data) == (media_type, True)


BAD_PHOTOS = {
    "gif": b64(b"GIF89a pixels"),
    "svg": b64(b"<svg xmlns='http://www.w3.org/2000/svg'/>"),
    "wav": b64(b"RIFF\x10\x00\x00\x00WAVEfmt "),
    "empty": "",
    "not base64": "!!!",
    "one byte too big": b64(PNG + bytes(MB5 + 1 - len(PNG))),
    "far too big": b64(PNG + bytes(2 * MB5)),
}


@pytest.mark.parametrize("what", BAD_PHOTOS)
def test_other_file_types_and_files_over_5_mb_are_refused_on_add_and_change(
    owner: TestClient, data_dir: Path, what: str
) -> None:
    kept = add(owner)
    files, products = photo_files(data_dir), listed(owner)

    refused = owner.post("/api/office/products", json=new(photo=BAD_PHOTOS[what]))
    changed = owner.put(
        f"/api/office/products/{kept['id']}",
        json={"name": "Other", "text": "Other", "photo": BAD_PHOTOS[what]},
    )

    for response in (refused, changed):
        assert (response.status_code, response.json()["detail"]) == (422, {"reason": "photo"})
    assert (photo_files(data_dir), listed(owner)) == (files, products)
    assert owner.get(f"/api/office/products/{kept['id']}").json() == kept


@pytest.mark.parametrize(
    "changes",
    [{"name": "  "}, {"name": "x" * 101}, {"text": ""}, {"kind": "coffee"},
     {"variants": [variant(100, 0, 1)]}, {"variants": [variant(100, 1, -1)]}, {"photo": None},
     {"variants": []}, {"variants": [variant(100, None, 1)]}, {"variants": [variant(None, 1, 1)]},
     {"variants": [variant(75, 1, 1)]}, {"variants": [variant(100, 1, 1)] * 2},
     {"kind": "teaware"}],
)
def test_a_new_product_with_a_missing_or_invalid_field_is_refused(
    owner: TestClient, data_dir: Path, changes: dict[str, Any]
) -> None:
    files, products = photo_files(data_dir), listed(owner)

    assert owner.post("/api/office/products", json=new(**changes)).status_code == 422
    assert (photo_files(data_dir), listed(owner)) == (files, products)


def test_name_text_and_photo_can_be_changed_and_the_shop_shows_the_change(
    owner: TestClient,
) -> None:
    added = add(owner)
    url = f"/api/office/products/{added['id']}"

    response = owner.put(url, json={"name": "Autumn Dragon", "text": "Roasted.",
                                    "photo": b64(JPEG)})

    assert response.status_code == 200
    shown = owner.get(f"/api/products/{added['id']}").json()
    assert (shown["name"], shown["text"]) == ("Autumn Dragon", "Roasted.")
    assert owner.get(shown["photo_url"]).content == JPEG
    assert shown["photo_url"] != added["photo_url"]
    assert "Autumn Dragon" in listed(owner)["green"]


def test_a_change_with_no_photo_keeps_the_photo_price_and_stock(owner: TestClient) -> None:
    added = add(owner)

    changed = owner.put(
        f"/api/office/products/{added['id']}", json={"name": "New name", "text": "New text"}
    ).json()

    assert changed == {**added, "name": "New name", "text": "New text"}


def set_price(
    client: TestClient,
    product_id: int,
    price: Any,
    new_stock: Any,
    seen: int,
    size: int | None = 100,
) -> Any:
    body = {"size_g": size, "price_czk": price, "stock": new_stock, "seen_stock": seen}
    return client.put(f"/api/office/products/{product_id}/price-stock", json=body)


def test_an_owner_adds_a_tea_with_price_and_stock_for_each_size(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    sizes = [variant(50, 60, 3), variant(100, None, 0), variant(250, 250, 1)]

    tea = add(owner, variants=sizes)

    assert tea["variants"] == sizes
    assert variants(db, tea["id"]) == [(50, 60, 3), (100, None, 0), (250, 250, 1)]


def test_an_owner_sets_price_and_stock_for_each_of_the_three_sizes(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    tea = add(owner)

    assert set_price(owner, tea["id"], 60, 3, seen=0, size=50).status_code == 200
    assert set_price(owner, tea["id"], 220, 8, seen=7, size=100).status_code == 200
    response = set_price(owner, tea["id"], 450, 2, seen=0, size=250)

    assert response.json()["variants"] == [
        variant(50, 60, 3), variant(100, 220, 8), variant(250, 450, 2)
    ]
    assert variants(db, tea["id"]) == [(50, 60, 3), (100, 220, 8), (250, 450, 2)]


def test_emptying_a_price_stops_that_size_being_offered(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    tea = add(owner, variants=[variant(50, 60, 3), variant(100, 210, 7)])

    assert set_price(owner, tea["id"], None, 7, seen=7).status_code == 200

    assert variants(db, tea["id"]) == [(50, 60, 3), (100, None, 7), (250, None, 0)]
    shown = owner.get(f"/api/products/{tea['id']}").json()
    assert [v["size_g"] for v in shown["variants"]] == [50]
    assert owner.post("/api/orders", json=order([line(tea["id"])], 309)).status_code == 409


def test_a_size_the_database_does_not_have_yet_is_added(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db)

    assert set_price(owner, tea, 60, 4, seen=0, size=50).status_code == 200

    assert variants(db, tea) == [(50, 60, 4), (100, 110, 5)]


def test_teaware_has_one_price_and_stock_that_can_be_changed(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    pot = product(db, "Pot", price=900, stock=4, kind="teaware")
    assert owner.get(f"/api/office/products/{pot}").json()["variants"] == [variant(None, 900, 4)]

    assert set_price(owner, pot, 950, 6, seen=4, size=None).status_code == 200
    # No size to give it, and no emptying: hiding takes teaware out of the shop.
    assert set_price(owner, pot, 950, 6, seen=0, size=50).status_code == 422
    assert set_price(owner, pot, None, 6, seen=6, size=None).status_code == 422

    assert variants(db, pot) == [(None, 950, 6)]


def test_a_tea_has_no_price_without_a_size(owner: TestClient, db: sqlite3.Connection) -> None:
    tea = product(db)
    assert set_price(owner, tea, 90, 5, seen=0, size=None).status_code == 422
    assert variants(db, tea) == [(100, 110, 5)]


@pytest.mark.parametrize(
    "price, new_stock",
    [(0, 5), (-10, 5), (99.5, 5), ("100", 5), (1_000_001, 5), (100, -1), (100, 1.5),
     (100, None), (100, 1_000_001)],
)
def test_a_price_that_is_not_whole_czk_above_zero_or_a_negative_stock_is_refused(
    owner: TestClient, db: sqlite3.Connection, price: Any, new_stock: Any
) -> None:
    tea = product(db, price=110, stock=5)

    assert set_price(owner, tea, price, new_stock, seen=5).status_code == 422
    assert variants(db, tea) == [(100, 110, 5)]


def test_existing_orders_keep_their_prices(owner: TestClient, db: sqlite3.Connection) -> None:
    placed, tea = place(owner, db)
    finish(owner, placed, "paid")

    assert set_price(owner, tea, 500, 9, seen=3).status_code == 200

    for url in (f"/api/orders/{placed['token']}", f"/api/office/orders/{placed['number']}"):
        shown = owner.get(url).json()
        assert (shown["lines"][0]["unit_price_czk"], shown["total_czk"]) == (110, 319)


def test_saving_the_price_does_not_undo_stock_reserved_by_an_order_placed_meanwhile(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    # The owner saw 5; an order then takes 2.
    _, tea = place(owner, db)

    response = set_price(owner, tea, 130, 5, seen=5)

    assert (response.status_code, response.json()["variants"][1]["stock"]) == (200, 3)
    assert variants(db, tea) == [(100, 130, 3)]


def test_a_new_stock_based_on_an_old_one_is_refused_and_nothing_is_saved(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    _, tea = place(owner, db)

    response = set_price(owner, tea, 130, 8, seen=5)

    assert response.status_code == 409
    assert response.json()["detail"] == {"reason": "stock", "stock": 3}
    assert variants(db, tea) == [(100, 110, 3)]
    assert set_price(owner, tea, 130, 8, seen=3).status_code == 200
    assert variants(db, tea) == [(100, 130, 8)]


def test_the_back_office_counts_stock_of_expired_orders_as_free_again(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    _, tea = place(owner, db)
    age(db, 31)

    assert owner.get(f"/api/office/products/{tea}").json()["variants"][1]["stock"] == 5


def hide(client: TestClient, product_id: int, hidden: bool = True) -> None:
    response = client.put(f"/api/office/products/{product_id}/hidden", json={"hidden": hidden})
    assert (response.status_code, response.json()["hidden"]) == (200, hidden)


def test_a_hidden_product_is_not_listed_has_no_page_and_cannot_be_ordered(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db, "Sencha", price=110)

    hide(owner, tea)

    assert "Sencha" not in listed(owner)["green"]
    assert owner.get(f"/api/products/{tea}").status_code == 404
    quote = owner.post("/api/basket", json={"lines": [line(tea)]}).json()
    assert quote["lines"][0]["problem"] == "unavailable"
    assert owner.post("/api/orders", json=order([line(tea)], 209)).status_code == 409
    assert stock(db, tea) == 5


def test_a_hidden_product_can_be_shown_again(owner: TestClient, db: sqlite3.Connection) -> None:
    tea = product(db, "Sencha", price=110)
    hide(owner, tea)

    hide(owner, tea, False)

    assert "Sencha" in listed(owner)["green"]
    assert owner.get(f"/api/products/{tea}").status_code == 200
    assert owner.post("/api/orders", json=order([line(tea)], 209)).status_code == 201


def test_a_hidden_product_stays_in_the_back_office_and_in_past_orders(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    placed, tea = place(owner, db)
    finish(owner, placed, "paid")

    hide(owner, tea)

    products = owner.get("/api/office/products").json()["products"]
    assert [(p["name"], p["hidden"]) for p in products if p["id"] == tea] == [("Sencha", True)]
    assert owner.get(f"/api/office/products/{tea}").status_code == 200
    for url in (f"/api/orders/{placed['token']}", f"/api/office/orders/{placed['number']}"):
        assert owner.get(url).json()["lines"][0]["name"] == "Sencha"


def test_a_product_that_does_not_exist_is_not_found(owner: TestClient, data_dir: Path) -> None:
    files = photo_files(data_dir)
    url = "/api/office/products/999"

    assert owner.get(url).status_code == 404
    body = {"name": "n", "text": "t", "photo": b64(PNG)}
    assert owner.put(url, json=body).status_code == 404
    assert set_price(owner, 999, 1, 1, seen=0).status_code == 404
    assert owner.put(f"{url}/hidden", json={"hidden": True}).status_code == 404
    assert photo_files(data_dir) == files


@pytest.mark.parametrize(
    "method, path, body",
    [
        ("GET", "", None),
        ("GET", "/1", None),
        ("POST", "", new()),
        ("PUT", "/1", {"name": "n", "text": "t"}),
        ("PUT", "/1/price-stock", {"price_czk": 1, "stock": 1, "seen_stock": 12}),
        ("PUT", "/1/hidden", {"hidden": True}),
    ],
)
def test_nobody_but_a_signed_in_owner_can_see_or_change_products(
    client: TestClient, db: sqlite3.Connection, method: str, path: str, body: Any
) -> None:
    before = db.execute("SELECT * FROM products JOIN variants USING (id)").fetchall()

    assert client.request(method, f"/api/office/products{path}", json=body).status_code == 401
    assert db.execute("SELECT * FROM products JOIN variants USING (id)").fetchall() == before


@pytest.mark.parametrize("path", ["products", "products/new", "products/1"])
def test_the_product_pages_send_a_visitor_to_sign_in(client: TestClient, path: str) -> None:
    response = client.get(f"/office/{path}", follow_redirects=False)

    assert (response.status_code, response.headers["location"]) == (303, "/office/sign-in")
