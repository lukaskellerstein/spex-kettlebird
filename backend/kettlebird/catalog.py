"""Products: what customers see and what the owners edit."""

from __future__ import annotations

import sqlite3

from .config import KINDS, SIZES_G, TEA_KINDS
from .db import Database, now
from .errors import ShopError


def expected_sizes(kind: str) -> tuple:
    return SIZES_G if kind in TEA_KINDS else (None,)


def _product(conn: sqlite3.Connection, row: sqlite3.Row, admin: bool) -> dict:
    variants = []
    for v in conn.execute(
        "SELECT * FROM variants WHERE product_id = ? ORDER BY size_g", (row["id"],)
    ):
        item = {"id": v["id"], "size_g": v["size_g"], "price": v["price"]}
        if admin:
            item["stock"] = v["stock"]
        else:
            item["in_stock"] = v["stock"] > 0  # exact stock stays private
        variants.append(item)
    product = {
        "id": row["id"],
        "kind": row["kind"],
        "name": row["name"],
        "description": row["description"],
        "photo_url": f"/photos/{row['photo']}" if row["photo"] else None,
        "variants": variants,
    }
    if admin:
        product["hidden"] = bool(row["hidden"])
    return product


class Catalog:
    def __init__(self, db: Database):
        self.db = db

    def list(self, admin: bool = False) -> list[dict]:
        where = "" if admin else "WHERE hidden = 0"
        with self.db.read() as conn:
            rows = conn.execute(f"SELECT * FROM products {where}").fetchall()
            products = [_product(conn, row, admin) for row in rows]
        return sorted(products, key=lambda p: (KINDS.index(p["kind"]), p["name"].casefold()))

    def get(self, product_id: int, admin: bool = False) -> dict:
        with self.db.read() as conn:
            row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
            if row is None or (row["hidden"] and not admin):
                raise ShopError("not_found", 404)
            return _product(conn, row, admin)

    def create(self, kind: str, name: str, description: str, variants: list[dict]) -> int:
        """A new product starts hidden: it goes on sale once it has a photo."""
        by_size = {v["size_g"]: v for v in variants}
        if len(by_size) != len(variants) or set(by_size) != set(expected_sizes(kind)):
            raise ShopError("wrong_sizes")
        with self.db.write() as conn:
            product_id = conn.execute(
                "INSERT INTO products (kind, name, description, created_at) VALUES (?, ?, ?, ?)",
                (kind, name, description, now()),
            ).lastrowid
            for size in expected_sizes(kind):
                conn.execute(
                    "INSERT INTO variants (product_id, size_g, price, stock) VALUES (?, ?, ?, ?)",
                    (product_id, size, by_size[size]["price"], by_size[size]["stock"]),
                )
        return product_id

    def update(
        self, product_id: int, kind: str, name: str, description: str, variants: list[dict]
    ) -> None:
        """Change texts, prices and stock.

        Each variant may carry `stock_was`, the stock the owner was looking at.
        If an order changed it meanwhile, nothing is saved. Without this, saving
        an old form would silently put sold goods back on the shelf.
        """
        by_size = {v["size_g"]: v for v in variants}
        with self.db.write() as conn:
            row = conn.execute("SELECT kind FROM products WHERE id = ?", (product_id,)).fetchone()
            if row is None:
                raise ShopError("not_found", 404)
            # A tea cannot turn into a cup: past variants and orders would not fit.
            if expected_sizes(kind) != expected_sizes(row["kind"]):
                raise ShopError("kind_change_not_allowed")
            if len(by_size) != len(variants) or set(by_size) != set(expected_sizes(kind)):
                raise ShopError("wrong_sizes")
            conn.execute(
                "UPDATE products SET kind = ?, name = ?, description = ? WHERE id = ?",
                (kind, name, description, product_id),
            )
            for size, variant in by_size.items():
                current = conn.execute(
                    "SELECT id, stock FROM variants WHERE product_id = ? AND size_g IS ?",
                    (product_id, size),
                ).fetchone()
                stock = variant["stock"]
                was = variant.get("stock_was")
                if was is not None:
                    if stock == was:
                        stock = current["stock"]  # not edited: keep the live number
                    elif current["stock"] != was:
                        raise ShopError("stock_changed", 409)
                conn.execute(
                    "UPDATE variants SET price = ?, stock = ? WHERE id = ?",
                    (variant["price"], stock, current["id"]),
                )

    def set_hidden(self, product_id: int, hidden: bool) -> None:
        with self.db.write() as conn:
            row = conn.execute("SELECT photo FROM products WHERE id = ?", (product_id,)).fetchone()
            if row is None:
                raise ShopError("not_found", 404)
            if not hidden and not row["photo"]:
                raise ShopError("photo_required", 409)
            conn.execute("UPDATE products SET hidden = ? WHERE id = ?", (hidden, product_id))

    def set_photo(self, product_id: int, filename: str) -> str | None:
        """Return the previous file name, so the caller can delete the file."""
        with self.db.write() as conn:
            row = conn.execute("SELECT photo FROM products WHERE id = ?", (product_id,)).fetchone()
            if row is None:
                raise ShopError("not_found", 404)
            conn.execute("UPDATE products SET photo = ? WHERE id = ?", (filename, product_id))
        return row["photo"]
