"""What customers see: visible products and the sizes on offer."""

import sqlite3

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .db import KINDS, Database

router = APIRouter(prefix="/api")

# Which entries of `variants v` of `products p` are sold. Until spec 006 a tea is offered as
# its 100 g size. A product that changed its kind keeps its old entries; they are not sold.
OFFERED = (
    "v.price IS NOT NULL AND ((p.kind = 'teaware' AND v.size IS NULL) "
    "OR (p.kind != 'teaware' AND v.size = 100))"
)


class Variant(BaseModel):
    id: int
    size: int | None
    price: int
    in_stock: bool


class Product(BaseModel):
    id: int
    name: str
    kind: str
    description: str
    photo_url: str
    variants: list[Variant]


class KindGroup(BaseModel):
    kind: str
    products: list[Product]


def photo_url(file_name: str) -> str:
    return f"/photos/{file_name}" if file_name else ""


def offered_variants(conn: sqlite3.Connection, product_id: int) -> list[Variant]:
    rows = conn.execute(
        "SELECT v.id, v.size, v.price, v.stock FROM variants v "
        f"JOIN products p ON p.id = v.product_id WHERE v.product_id = ? AND {OFFERED} "
        "ORDER BY v.size",
        (product_id,),
    )
    return [
        Variant(id=r["id"], size=r["size"], price=r["price"], in_stock=r["stock"] > 0)
        for r in rows
    ]


def _product(conn: sqlite3.Connection, row: sqlite3.Row) -> Product:
    return Product(
        id=row["id"],
        name=row["name"],
        kind=row["kind"],
        description=row["description"],
        photo_url=photo_url(row["photo"]),
        variants=offered_variants(conn, row["id"]),
    )


@router.get("/products")
def list_products(request: Request) -> list[KindGroup]:
    db: Database = request.app.state.db
    with db.connect() as conn:
        rows = conn.execute("SELECT * FROM products WHERE hidden = 0 ORDER BY name").fetchall()
        products = [_product(conn, row) for row in rows]
    groups = [KindGroup(kind=k, products=[p for p in products if p.kind == k]) for k in KINDS]
    return [group for group in groups if group.products]


@router.get("/products/{product_id}")
def get_product(product_id: int, request: Request) -> Product:
    db: Database = request.app.state.db
    with db.connect() as conn:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ? AND hidden = 0", (product_id,)
        ).fetchone()
        if row is None:
            raise HTTPException(404, "Product not found")
        return _product(conn, row)
