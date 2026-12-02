import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from kettlebird.db import KINDS, init_store


def test_every_tea_has_50_100_and_250_g_variants_each_with_own_price_and_stock(
    db: sqlite3.Connection,
) -> None:
    teas = db.execute("SELECT id FROM products WHERE kind != 'teaware'").fetchall()
    assert teas
    for (product_id,) in teas:
        rows = db.execute(
            "SELECT size_g, price_czk, stock FROM variants WHERE product_id = ? ORDER BY size_g",
            (product_id,),
        ).fetchall()
        assert [size for size, _, _ in rows] == [50, 100, 250]
        prices = [price for _, price, _ in rows if price is not None]
        assert len(set(prices)) == len(prices)


def test_every_teaware_product_has_one_variant_with_no_size(db: sqlite3.Connection) -> None:
    wares = db.execute("SELECT id FROM products WHERE kind = 'teaware'").fetchall()
    assert wares
    for (product_id,) in wares:
        rows = db.execute("SELECT size_g FROM variants WHERE product_id = ?", (product_id,))
        assert rows.fetchall() == [(None,)]


@pytest.mark.parametrize(
    "column, value", [("price_czk", 12.5), ("price_czk", 0), ("price_czk", -1), ("stock", -1),
                      ("stock", None), ("stock", 1.5), ("size_g", 75)]
)
def test_database_refuses_bad_price_stock_or_size(
    db: sqlite3.Connection, column: str, value: float | None
) -> None:
    with pytest.raises(sqlite3.IntegrityError):
        db.execute(f"UPDATE variants SET {column} = ? WHERE id = 1", (value,))


def test_price_may_be_empty_and_stock_may_be_zero(db: sqlite3.Connection) -> None:
    db.execute("UPDATE variants SET price_czk = NULL, stock = 0 WHERE id = 1")


def test_a_product_cannot_have_two_variants_of_one_size(db: sqlite3.Connection) -> None:
    for product_id, size in db.execute("SELECT product_id, size_g FROM variants").fetchall():
        with pytest.raises(sqlite3.IntegrityError):
            db.execute(
                "INSERT INTO variants (product_id, size_g, stock) VALUES (?, ?, 0)",
                (product_id, size),
            )


def test_fresh_start_has_samples_of_every_kind_with_placeholder_photos(
    db: sqlite3.Connection, data_dir: Path, client: TestClient
) -> None:
    kinds = {kind for (kind,) in db.execute("SELECT DISTINCT kind FROM products")}
    assert kinds == set(KINDS)
    for (photo,) in db.execute("SELECT photo FROM products"):
        assert (data_dir / "photos" / photo).is_file()
        response = client.get(f"/photos/{photo}")
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("image/svg+xml")


def test_second_start_does_not_duplicate_or_overwrite(
    db: sqlite3.Connection, data_dir: Path
) -> None:
    db.execute("UPDATE products SET name = 'Changed by the owners' WHERE id = 1")
    db.execute("UPDATE variants SET price_czk = 999, stock = 7 WHERE id = 1")
    db.execute("DELETE FROM variants WHERE product_id = 2")
    db.execute("DELETE FROM products WHERE id = 2")
    (photo,) = db.execute("SELECT photo FROM products WHERE id = 1").fetchone()
    (data_dir / "photos" / photo).write_text("the owners' own photo")
    before = list(db.iterdump())

    init_store(data_dir)

    assert list(db.iterdump()) == before
    assert (data_dir / "photos" / photo).read_text() == "the owners' own photo"


def test_an_emptied_store_is_not_filled_again(db: sqlite3.Connection, data_dir: Path) -> None:
    db.execute("DELETE FROM variants")
    db.execute("DELETE FROM products")
    init_store(data_dir)
    assert db.execute("SELECT count(*) FROM products").fetchone() == (0,)
