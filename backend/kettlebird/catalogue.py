"""What customers see: the products that are not hidden."""

import sqlite3
from pathlib import Path as FilePath
from typing import Annotated

from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel

from kettlebird.db import KINDS, connect


class Product(BaseModel):
    id: int
    name: str
    kind: str
    text: str
    photo_url: str
    size_g: int | None
    price_czk: int | None
    in_stock: bool


class Group(BaseModel):
    kind: str
    products: list[Product]


class Catalogue(BaseModel):
    groups: list[Group]


# Until spec 006 the shop offers one variant of each product: 100 g of a tea,
# and the one variant with no size of teaware.
SHOP_PRODUCTS = """
    SELECT p.id, p.name, p.kind, p.text, p.photo, v.id AS variant_id, v.size_g, v.price_czk, v.stock
    FROM products p
    LEFT JOIN variants v
        ON v.product_id = p.id
        AND v.size_g IS (CASE WHEN p.kind = 'teaware' THEN NULL ELSE 100 END)
    WHERE p.hidden = 0
"""


def _product(row: sqlite3.Row) -> Product:
    return Product(
        id=row["id"],
        name=row["name"],
        kind=row["kind"],
        text=row["text"],
        photo_url=f"/photos/{row['photo']}",
        size_g=row["size_g"],
        price_czk=row["price_czk"],
        in_stock=row["price_czk"] is not None and row["stock"] > 0,
    )


def router(data_dir: FilePath) -> APIRouter:
    api = APIRouter(prefix="/api")

    @api.get("/products")
    def list_products() -> Catalogue:
        with connect(data_dir) as db:
            rows = db.execute(SHOP_PRODUCTS + " ORDER BY p.name COLLATE NOCASE, p.id")
            products = [_product(row) for row in rows]
        groups = [Group(kind=k, products=[p for p in products if p.kind == k]) for k in KINDS]
        return Catalogue(groups=[group for group in groups if group.products])

    @api.get("/products/{product_id}")
    def get_product(product_id: Annotated[int, Path(ge=1, le=2**63 - 1)]) -> Product:
        with connect(data_dir) as db:
            row = db.execute(SHOP_PRODUCTS + " AND p.id = ?", (product_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Product not found")
        return _product(row)

    return api
