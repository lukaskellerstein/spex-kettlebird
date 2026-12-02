"""What customers see: the products that are not hidden."""

import sqlite3
from collections.abc import Iterable
from pathlib import Path as FilePath
from typing import Annotated

from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel

from kettlebird.db import KINDS, connect


class Variant(BaseModel):
    # None for teaware, which has no sizes.
    size_g: int | None
    price_czk: int
    in_stock: bool


class Product(BaseModel):
    id: int
    name: str
    kind: str
    text: str
    photo_url: str
    # What is offered: the variants with a price, the smallest size first.
    variants: list[Variant]


class Group(BaseModel):
    kind: str
    products: list[Product]


class Catalogue(BaseModel):
    groups: list[Group]


# The variants that belong to a product: sizes for a tea, the one with no size for teaware.
OF_ITS_KIND = "v.product_id = p.id AND (v.size_g IS NULL) = (p.kind = 'teaware')"

_SHOP_PRODUCTS = f"""
    SELECT p.id, p.name, p.kind, p.text, p.photo, v.size_g, v.price_czk, v.stock
    FROM products p
    LEFT JOIN variants v ON {OF_ITS_KIND} AND v.price_czk IS NOT NULL
    WHERE p.hidden = 0
"""


def _products(rows: Iterable[sqlite3.Row]) -> list[Product]:
    """One product for each id, from rows of one variant each, in the order of the rows."""
    products: dict[int, Product] = {}
    for row in rows:
        product = products.get(row["id"])
        if product is None:
            product = products[row["id"]] = Product(
                id=row["id"],
                name=row["name"],
                kind=row["kind"],
                text=row["text"],
                photo_url=f"/photos/{row['photo']}",
                variants=[],
            )
        if row["price_czk"] is not None:
            product.variants.append(
                Variant(
                    size_g=row["size_g"], price_czk=row["price_czk"], in_stock=row["stock"] > 0
                )
            )
    return list(products.values())


def router(data_dir: FilePath) -> APIRouter:
    api = APIRouter(prefix="/api")

    @api.get("/products")
    def list_products() -> Catalogue:
        with connect(data_dir) as db:
            rows = db.execute(
                _SHOP_PRODUCTS + " ORDER BY p.name COLLATE NOCASE, p.id, v.size_g"
            )
            products = _products(rows)
        groups = [Group(kind=k, products=[p for p in products if p.kind == k]) for k in KINDS]
        return Catalogue(groups=[group for group in groups if group.products])

    @api.get("/products/{product_id}")
    def get_product(product_id: Annotated[int, Path(ge=1, le=2**63 - 1)]) -> Product:
        with connect(data_dir) as db:
            products = _products(
                db.execute(_SHOP_PRODUCTS + " AND p.id = ? ORDER BY v.size_g", (product_id,))
            )
        if not products:
            raise HTTPException(status_code=404, detail="Product not found")
        return products[0]

    return api
