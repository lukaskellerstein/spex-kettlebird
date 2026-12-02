"""The back office: the products. The signed-in owner guard comes from the office router."""

import base64
import binascii
import sqlite3
import uuid
from pathlib import Path as FilePath
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path
from pydantic import (
    AfterValidator,
    BaseModel,
    Field,
    StrictBool,
    StrictInt,
    model_validator,
)

from kettlebird.catalogue import OF_ITS_KIND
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
# The size of a tea; None for teaware.
Size = Literal[50, 100, 250] | None


def _sizes_of(kind: str) -> tuple[int | None, ...]:
    return (None,) if kind == "teaware" else TEA_SIZES_G


class NewVariant(Strict):
    size_g: Size = None
    # None: this size of a tea is not offered.
    price_czk: Price | None
    stock: Stock


class NewProduct(Strict):
    name: Name
    kind: Literal["green", "black", "oolong", "herbal", "teaware"]
    text: Description
    # The file's bytes in base64.
    photo: str
    # One for each size of the kind that gets a price or stock.
    variants: list[NewVariant]

    @model_validator(mode="after")
    def _sizes_fit_the_kind(self) -> "NewProduct":
        sizes = [variant.size_g for variant in self.variants]
        if len(set(sizes)) != len(sizes) or not set(sizes) <= set(_sizes_of(self.kind)):
            raise ValueError("The sizes do not fit the kind")
        # Teaware has its one price; a tea starts with at least one size for sale.
        if all(variant.price_czk is None for variant in self.variants):
            raise ValueError("A price is required")
        return self


class Details(Strict):
    name: Name
    text: Description
    # None keeps the photo.
    photo: str | None = None


class PriceAndStock(Strict):
    size_g: Size = None
    price_czk: Price | None
    stock: Stock
    # The stock the owner saw. Orders may have changed it since.
    seen_stock: Stock


class Hidden(Strict):
    hidden: StrictBool


class OfficeVariant(BaseModel):
    size_g: int | None
    price_czk: int | None
    stock: int


class OfficeProduct(BaseModel):
    id: int
    name: str
    kind: str
    text: str
    photo_url: str
    # All sizes of the kind, with a price or not.
    variants: list[OfficeVariant]
    hidden: bool


class OfficeProducts(BaseModel):
    products: list[OfficeProduct]


_PRODUCTS = "SELECT p.id, p.name, p.kind, p.text, p.photo, p.hidden FROM products p"


def _product(db: sqlite3.Connection, row: sqlite3.Row) -> OfficeProduct:
    saved = {
        variant["size_g"]: variant
        for variant in db.execute(
            "SELECT v.size_g, v.price_czk, v.stock FROM variants v"
            f" JOIN products p ON {OF_ITS_KIND} WHERE p.id = ?",
            (row["id"],),
        )
    }
    variants = [
        OfficeVariant(**dict(saved[size]))
        if size in saved
        else OfficeVariant(size_g=size, price_czk=None, stock=0)
        for size in _sizes_of(row["kind"])
    ]
    values = dict(row)
    return OfficeProduct(
        photo_url=f"/photos/{values.pop('photo')}", variants=variants, **values
    )


def _load(db: sqlite3.Connection, product_id: int) -> OfficeProduct:
    row = db.execute(_PRODUCTS + " WHERE p.id = ?", (product_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return _product(db, row)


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
            return OfficeProducts(products=[_product(db, row) for row in rows.fetchall()])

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
            # A tea has all its sizes from the start, with a price or not.
            given: dict[int | None, NewVariant] = {v.size_g: v for v in new.variants}
            for size in _sizes_of(new.kind):
                variant = given.get(size)
                db.execute(
                    "INSERT INTO variants (product_id, size_g, price_czk, stock)"
                    " VALUES (?, ?, ?, ?)",
                    (product_id, size, variant.price_czk if variant else None,
                     variant.stock if variant else 0),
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
            current = next((v for v in product.variants if v.size_g == change.size_g), None)
            if current is None:
                raise HTTPException(status_code=422, detail={"reason": "size"})
            # Teaware is taken out of the shop by hiding it, not by emptying its price.
            if change.size_g is None and change.price_czk is None:
                raise HTTPException(status_code=422, detail={"reason": "price"})
            stock = current.stock
            # A stock the owner did not touch stays as it is now.
            if change.stock != change.seen_stock:
                if change.seen_stock != current.stock:
                    raise HTTPException(
                        status_code=409, detail={"reason": "stock", "stock": current.stock}
                    )
                stock = change.stock
            saved = db.execute(
                "UPDATE variants SET price_czk = ?, stock = ?"
                " WHERE product_id = ? AND size_g IS ?",
                (change.price_czk, stock, product_id, change.size_g),
            ).rowcount
            if not saved:
                db.execute(
                    "INSERT INTO variants (product_id, size_g, price_czk, stock)"
                    " VALUES (?, ?, ?, ?)",
                    (product_id, change.size_g, change.price_czk, stock),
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
