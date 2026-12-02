"""The back office: the products. The signed-in owner guard comes from the office router."""

import base64
import binascii
import sqlite3
import uuid
from pathlib import Path as FilePath
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path
from pydantic import AfterValidator, BaseModel, Field, StrictBool, StrictInt

from kettlebird.db import TEA_SIZES_G, connect, photos_dir
from kettlebird.orders import Strict, required_text

PHOTO_MAX_BYTES = 5 * 1024 * 1024
# The longest base64 of a photo that is not too big.
_PHOTO_MAX_BASE64 = 4 * ((PHOTO_MAX_BYTES + 2) // 3)

# The same limits as the forms: frontend/src/OfficeProducts.tsx
Name = Annotated[str, Field(max_length=100), AfterValidator(required_text)]
Description = Annotated[str, Field(max_length=2000), AfterValidator(required_text)]
Price = Annotated[StrictInt, Field(ge=1, le=1_000_000)]
Stock = Annotated[StrictInt, Field(ge=0, le=1_000_000)]


class NewProduct(Strict):
    name: Name
    kind: Literal["green", "black", "oolong", "herbal", "teaware"]
    text: Description
    # The file's bytes in base64.
    photo: str
    price_czk: Price
    stock: Stock


class Details(Strict):
    name: Name
    text: Description
    # None keeps the photo.
    photo: str | None = None


class PriceAndStock(Strict):
    price_czk: Price
    stock: Stock
    # The stock the owner saw. Orders may have changed it since.
    seen_stock: Stock


class Hidden(Strict):
    hidden: StrictBool


class OfficeProduct(BaseModel):
    id: int
    name: str
    kind: str
    text: str
    photo_url: str
    size_g: int | None
    price_czk: int | None
    stock: int
    hidden: bool


class OfficeProducts(BaseModel):
    products: list[OfficeProduct]


# The variant the owners edit until spec 006: 100 g of a tea, the only one of teaware.
_PRODUCTS = """
    SELECT p.id, p.name, p.kind, p.text, p.photo, p.hidden, v.size_g, v.price_czk,
        ifnull(v.stock, 0) AS stock
    FROM products p
    LEFT JOIN variants v
        ON v.product_id = p.id
        AND v.size_g IS (CASE WHEN p.kind = 'teaware' THEN NULL ELSE 100 END)
"""


def _product(row: sqlite3.Row) -> OfficeProduct:
    values = dict(row)
    return OfficeProduct(photo_url=f"/photos/{values.pop('photo')}", **values)


def _load(db: sqlite3.Connection, product_id: int) -> OfficeProduct:
    row = db.execute(_PRODUCTS + " WHERE p.id = ?", (product_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return _product(row)


def _photo_type(data: bytes) -> str | None:
    """The file ending for what the bytes are, whatever the file was called."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def _save_photo(data_dir: FilePath, encoded: str) -> str:
    """Check the photo and keep it under a new name, which is returned."""
    data = b""
    if len(encoded) <= _PHOTO_MAX_BASE64:
        try:
            data = base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError):
            pass
    ending = _photo_type(data)
    if ending is None or len(data) > PHOTO_MAX_BYTES:
        raise HTTPException(status_code=422, detail={"reason": "photo"})
    name = f"{uuid.uuid4().hex}.{ending}"
    (photos_dir(data_dir) / name).write_bytes(data)
    return name


ProductId = Annotated[int, Path(ge=1, le=2**63 - 1)]


def router(data_dir: FilePath) -> APIRouter:
    api = APIRouter(prefix="/products")

    @api.get("")
    def list_products() -> OfficeProducts:
        with connect(data_dir) as db:
            rows = db.execute(_PRODUCTS + " ORDER BY p.name COLLATE NOCASE, p.id")
            return OfficeProducts(products=[_product(row) for row in rows])

    @api.get("/{product_id}")
    def get_product(product_id: ProductId) -> OfficeProduct:
        with connect(data_dir) as db:
            return _load(db, product_id)

    @api.post("", status_code=201)
    def add_product(new: NewProduct) -> OfficeProduct:
        photo = _save_photo(data_dir, new.photo)
        with connect(data_dir) as db:
            db.execute("BEGIN IMMEDIATE")
            product_id = db.execute(
                "INSERT INTO products (name, kind, text, photo) VALUES (?, ?, ?, ?)",
                (new.name, new.kind, new.text, photo),
            ).lastrowid
            assert product_id is not None
            # A tea has all its sizes from the start; only 100 g is for sale until spec 006.
            sizes = (None,) if new.kind == "teaware" else TEA_SIZES_G
            for size in sizes:
                sold = size in (None, 100)
                db.execute(
                    "INSERT INTO variants (product_id, size_g, price_czk, stock)"
                    " VALUES (?, ?, ?, ?)",
                    (product_id, size, new.price_czk if sold else None, new.stock if sold else 0),
                )
            db.execute("COMMIT")
            return _load(db, product_id)

    @api.put("/{product_id}")
    def change_details(product_id: ProductId, details: Details) -> OfficeProduct:
        with connect(data_dir) as db:
            _load(db, product_id)  # No photo is saved for a product that does not exist.
            # The old photo's file stays with the data.
            photo = None if details.photo is None else _save_photo(data_dir, details.photo)
            db.execute(
                "UPDATE products SET name = ?, text = ?, photo = ifnull(?, photo) WHERE id = ?",
                (details.name, details.text, photo, product_id),
            )
            return _load(db, product_id)

    @api.put("/{product_id}/price-stock")
    def change_price_and_stock(product_id: ProductId, change: PriceAndStock) -> OfficeProduct:
        with connect(data_dir) as db:
            # The write lock: no order can take stock between the check and the change.
            db.execute("BEGIN IMMEDIATE")
            product = _load(db, product_id)
            stock = product.stock
            # A stock the owner did not touch stays as it is now.
            if change.stock != change.seen_stock:
                if change.seen_stock != product.stock:
                    raise HTTPException(
                        status_code=409, detail={"reason": "stock", "stock": product.stock}
                    )
                stock = change.stock
            db.execute(
                "UPDATE variants SET price_czk = ?, stock = ?"
                " WHERE product_id = ? AND size_g IS ?",
                (change.price_czk, stock, product_id, None if product.kind == "teaware" else 100),
            )
            db.execute("COMMIT")
            return _load(db, product_id)

    @api.put("/{product_id}/hidden")
    def set_hidden(product_id: ProductId, change: Hidden) -> OfficeProduct:
        with connect(data_dir) as db:
            db.execute(
                "UPDATE products SET hidden = ? WHERE id = ?", (int(change.hidden), product_id)
            )
            return _load(db, product_id)

    return api
