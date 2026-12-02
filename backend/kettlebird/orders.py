"""The basket's price and the placing of orders. Every price comes from the database."""

import os
import secrets
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StrictBool, StrictInt

from kettlebird.catalogue import SHOP_PRODUCTS
from kettlebird.db import connect

DEFAULT_SHIPPING_CZK = 99

Problem = Literal["unavailable", "out_of_stock", "not_enough_stock"]


def shipping_from_settings() -> int:
    value = os.environ.get("KETTLEBIRD_SHIPPING_CZK", str(DEFAULT_SHIPPING_CZK))
    if not (value.isascii() and value.isdigit()):
        raise RuntimeError(f"KETTLEBIRD_SHIPPING_CZK must be whole koruna, 0 or more: {value!r}")
    return int(value)


class _Strict(BaseModel):
    # An unknown field, such as a price or a country, is an error and not silently dropped.
    model_config = ConfigDict(extra="forbid")


class LineIn(_Strict):
    product_id: Annotated[StrictInt, Field(ge=1, le=2**63 - 1)]
    quantity: Annotated[StrictInt, Field(ge=1, le=1_000_000)]


def _each_product_once(lines: list[LineIn]) -> list[LineIn]:
    if len({line.product_id for line in lines}) != len(lines):
        raise ValueError("Each product may be on one line only")
    return lines


Lines = Annotated[list[LineIn], Field(max_length=100), AfterValidator(_each_product_once)]


def _text(value: str) -> str:
    value = " ".join(value.split())
    if not value or not value.isprintable():
        raise ValueError("Required")
    return value


def _postcode(value: str) -> str:
    return value.strip().replace(" ", "")


def _email(value: str) -> str:
    if not value.isprintable():
        raise ValueError("Not a valid email address")
    return value


Text = Annotated[str, Field(max_length=200), AfterValidator(_text)]
# The same rules as the form: frontend/src/CheckoutPage.tsx
Postcode = Annotated[
    str, Field(pattern=r"^\s*[0-9]{3} ?[0-9]{2}\s*$"), AfterValidator(_postcode)
]
Email = Annotated[
    str,
    Field(max_length=254, pattern=r"^[^@\s,;<>]+@[^@\s,;<>.]+(\.[^@\s,;<>.]+)+$"),
    AfterValidator(_email),
]


def _accepted(value: bool) -> bool:
    if not value:
        raise ValueError("The terms must be accepted")
    return value


class BasketIn(_Strict):
    lines: Lines


class OrderIn(_Strict):
    lines: Annotated[Lines, Field(min_length=1)]
    # The total the customer saw. It is only compared, never charged.
    expected_total_czk: StrictInt
    name: Text
    street: Text
    city: Text
    postcode: Postcode
    email: Email
    accept_terms: Annotated[StrictBool, AfterValidator(_accepted)]


class QuoteLine(BaseModel):
    product_id: int
    quantity: int
    name: str | None
    size_g: int | None
    photo_url: str | None
    unit_price_czk: int | None
    line_total_czk: int | None
    available: int
    problem: Problem | None


class Quote(BaseModel):
    lines: list[QuoteLine]
    shipping_czk: int
    total_czk: int


class OrderLine(BaseModel):
    name: str
    size_g: int | None
    unit_price_czk: int
    quantity: int


class Order(BaseModel):
    """What the secret link shows: no name, address or email."""

    number: int
    status: str
    lines: list[OrderLine]
    shipping_czk: int
    total_czk: int


class PlacedOrder(Order):
    token: str


def _price(db: sqlite3.Connection, lines: list[LineIn], shipping_czk: int) -> tuple[
    Quote, list[int | None]
]:
    """The quote, and the variant that each of its lines would take stock from."""
    quoted: list[QuoteLine] = []
    variants: list[int | None] = []
    goods = 0
    for line in lines:
        # No row: unknown or hidden. No price: not offered. Both say nothing about the product.
        row = db.execute(SHOP_PRODUCTS + " AND p.id = ?", (line.product_id,)).fetchone()
        offered = row is not None and row["price_czk"] is not None
        price: int | None = row["price_czk"] if offered else None
        line_total = None if price is None else price * line.quantity
        available = row["stock"] if offered else 0
        problem: Problem | None = None
        if line_total is None:
            problem = "unavailable"
        elif available == 0:
            problem = "out_of_stock"
        elif line.quantity > available:
            problem = "not_enough_stock"
        else:
            goods += line_total
        quoted.append(
            QuoteLine(
                product_id=line.product_id,
                quantity=line.quantity,
                name=row["name"] if offered else None,
                size_g=row["size_g"] if offered else None,
                photo_url=f"/photos/{row['photo']}" if offered else None,
                unit_price_czk=price,
                line_total_czk=line_total,
                available=available,
                problem=problem,
            )
        )
        variants.append(row["variant_id"] if offered else None)
    # Shipping is once per order, and only when there is something to ship.
    shipping = shipping_czk if goods else 0
    return Quote(lines=quoted, shipping_czk=shipping, total_czk=goods + shipping), variants


def _place(db: sqlite3.Connection, order: OrderIn, shipping_czk: int) -> PlacedOrder:
    """Save the order and take its stock. The caller holds the write lock."""
    quote, variants = _price(db, order.lines, shipping_czk)
    if any(line.problem for line in quote.lines):
        raise HTTPException(status_code=409, detail={"reason": "stock"})
    if quote.total_czk != order.expected_total_czk:
        raise HTTPException(status_code=409, detail={"reason": "price"})

    token = secrets.token_urlsafe(32)
    now = datetime.now(UTC).isoformat(timespec="seconds")
    number = db.execute(
        "INSERT INTO orders (token, status, name, street, city, postcode, email,"
        " shipping_czk, total_czk, created_at, terms_accepted_at)"
        " VALUES (?, 'awaiting_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (token, order.name, order.street, order.city, order.postcode, order.email,
         quote.shipping_czk, quote.total_czk, now, now),
    ).lastrowid
    assert number is not None
    for line, variant_id in zip(quote.lines, variants, strict=True):
        db.execute(
            "INSERT INTO order_lines (order_number, product_id, variant_id, name, size_g,"
            " unit_price_czk, quantity) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (number, line.product_id, variant_id, line.name, line.size_g,
             line.unit_price_czk, line.quantity),
        )
        db.execute(
            "UPDATE variants SET stock = stock - ? WHERE id = ?", (line.quantity, variant_id)
        )
    saved = _load(db, token)
    assert saved is not None
    return PlacedOrder(token=token, **saved.model_dump())


def _load(db: sqlite3.Connection, token: str) -> Order | None:
    row = db.execute(
        "SELECT number, status, shipping_czk, total_czk FROM orders WHERE token = ?", (token,)
    ).fetchone()
    if row is None:
        return None
    lines = db.execute(
        "SELECT name, size_g, unit_price_czk, quantity FROM order_lines"
        " WHERE order_number = ? ORDER BY id",
        (row["number"],),
    )
    return Order(**dict(row), lines=[OrderLine(**dict(line)) for line in lines])


def router(data_dir: Path, shipping_czk: int) -> APIRouter:
    api = APIRouter(prefix="/api")

    @api.post("/basket")
    def price_basket(basket: BasketIn) -> Quote:
        with connect(data_dir) as db:
            return _price(db, basket.lines, shipping_czk)[0]

    @api.post("/orders", status_code=201)
    def place_order(order: OrderIn) -> PlacedOrder:
        with connect(data_dir) as db:
            # IMMEDIATE takes the write lock before the stock is read, so two orders cannot
            # both see the last item. A refusal leaves before COMMIT, and closing rolls back.
            db.execute("BEGIN IMMEDIATE")
            placed = _place(db, order, shipping_czk)
            db.execute("COMMIT")
        return placed

    @api.get("/orders/{token}")
    def get_order(token: str) -> Order:
        with connect(data_dir) as db:
            order = _load(db, token)
        if order is None:
            raise HTTPException(status_code=404, detail="Order not found")
        return order

    return api
