"""The back office. Every route here needs a signed-in owner."""

import secrets
import sqlite3
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, StringConstraints

from .auth import require_owner
from .catalogue import photo_url
from .db import TEA_SIZES, Database

MAX_PHOTO_BYTES = 5 * 1024 * 1024

router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_owner)])


class Entry(BaseModel):
    """Price and stock of one size; size is null for teaware."""

    size: int | None
    price: int | None = Field(ge=1, le=100_000_000)  # hellers; null: not sold
    stock: int | None = Field(default=None, ge=0, le=1_000_000)  # null: leave as it is


class ProductData(BaseModel):
    name: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=100, pattern=r"^[^\x00-\x1f\x7f]+$"
        ),
    ]
    kind: Literal["green", "black", "oolong", "herbal", "teaware"]
    description: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
    ]
    variants: list[Entry] = Field(max_length=3)


class AdminProduct(ProductData):
    id: int
    hidden: bool
    photo_url: str


class Hidden(BaseModel):
    hidden: bool


def editable_sizes(kind: str) -> tuple[int | None, ...]:
    """Until spec 006 the back office edits only the 100 g size of a tea."""
    return (None,) if kind == "teaware" else (100,)


def _admin_product(conn: sqlite3.Connection, row: sqlite3.Row) -> AdminProduct:
    entries = []
    for size in editable_sizes(row["kind"]):
        entry = conn.execute(
            "SELECT price, stock FROM variants WHERE product_id = ? AND size IS ?",
            (row["id"], size),
        ).fetchone()
        entries.append(Entry(size=size, price=entry["price"], stock=entry["stock"]))
    return AdminProduct(
        id=row["id"],
        name=row["name"],
        kind=row["kind"],
        description=row["description"],
        hidden=bool(row["hidden"]),
        photo_url=photo_url(row["photo"]),
        variants=entries,
    )


def _row(conn: sqlite3.Connection, product_id: int) -> sqlite3.Row:
    row: sqlite3.Row | None = conn.execute(
        "SELECT * FROM products WHERE id = ?", (product_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Product not found")
    return row


def _save_entries(conn: sqlite3.Connection, product_id: int, data: ProductData) -> None:
    # Entries are never deleted: old orders point at them.
    for size in (None,) if data.kind == "teaware" else TEA_SIZES:
        conn.execute(
            "INSERT OR IGNORE INTO variants (product_id, size) VALUES (?, ?)", (product_id, size)
        )
    for entry in data.variants:
        if entry.size not in editable_sizes(data.kind):
            raise HTTPException(422, "Please check: size")
        conn.execute(
            "UPDATE variants SET price = ?, stock = coalesce(?, stock) "
            "WHERE product_id = ? AND size IS ?",
            (entry.price, entry.stock, product_id, entry.size),
        )


@router.get("/products")
def list_products(request: Request) -> list[AdminProduct]:
    db: Database = request.app.state.db
    with db.connect() as conn:
        rows = conn.execute("SELECT * FROM products ORDER BY name").fetchall()
        return [_admin_product(conn, row) for row in rows]


@router.get("/products/{product_id}")
def get_product(product_id: int, request: Request) -> AdminProduct:
    db: Database = request.app.state.db
    with db.connect() as conn:
        return _admin_product(conn, _row(conn, product_id))


@router.post("/products", status_code=201)
def add_product(data: ProductData, request: Request) -> AdminProduct:
    db: Database = request.app.state.db
    with db.connect(write=True) as conn:
        product_id = conn.execute(
            "INSERT INTO products (name, kind, description) VALUES (?, ?, ?)",
            (data.name, data.kind, data.description),
        ).lastrowid
        assert product_id is not None
        _save_entries(conn, product_id, data)
        return _admin_product(conn, _row(conn, product_id))


@router.put("/products/{product_id}")
def change_product(product_id: int, data: ProductData, request: Request) -> AdminProduct:
    db: Database = request.app.state.db
    with db.connect(write=True) as conn:
        _row(conn, product_id)
        conn.execute(
            "UPDATE products SET name = ?, kind = ?, description = ? WHERE id = ?",
            (data.name, data.kind, data.description, product_id),
        )
        _save_entries(conn, product_id, data)
        return _admin_product(conn, _row(conn, product_id))


@router.put("/products/{product_id}/hidden")
def set_hidden(product_id: int, body: Hidden, request: Request) -> AdminProduct:
    db: Database = request.app.state.db
    with db.connect(write=True) as conn:
        _row(conn, product_id)
        conn.execute("UPDATE products SET hidden = ? WHERE id = ?", (body.hidden, product_id))
        return _admin_product(conn, _row(conn, product_id))


def image_extension(content: bytes) -> str | None:
    """Judged by the first bytes of the file, not by what the browser calls it."""
    if content.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "webp"
    return None


def _store_photo(db: Database, folder: Path, product_id: int, content: bytes) -> AdminProduct:
    extension = image_extension(content)
    if extension is None:
        raise HTTPException(415, "The photo must be a JPEG, PNG or WebP image")
    name = f"{secrets.token_hex(16)}.{extension}"
    with db.connect(write=True) as conn:
        old = _row(conn, product_id)["photo"]
        (folder / name).write_bytes(content)
        conn.execute("UPDATE products SET photo = ? WHERE id = ?", (name, product_id))
        product = _admin_product(conn, _row(conn, product_id))
    if old:
        (folder / old).unlink(missing_ok=True)
    return product


@router.put("/products/{product_id}/photo")
async def set_photo(product_id: int, request: Request) -> AdminProduct:
    """The request body is the image file itself."""
    content = bytearray()
    async for chunk in request.stream():
        content += chunk
        if len(content) > MAX_PHOTO_BYTES:
            raise HTTPException(413, "The photo must be at most 5 MB")
    return await run_in_threadpool(
        _store_photo,
        request.app.state.db,
        request.app.state.data_dir / "photos",
        product_id,
        bytes(content),
    )
