"""The basket's price, the placing of orders and what payment does to them.

Every price comes from the database. Payment is used only through kettlebird.payments.
"""

import logging
import os
import secrets
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StrictBool, StrictInt

from kettlebird.catalogue import OF_ITS_KIND
from kettlebird.confirmation import confirmation
from kettlebird.db import connect
from kettlebird.mail import Mailer
from kettlebird.payments import Outcome, PaymentProvider, PaymentRequest

DEFAULT_SHIPPING_CZK = 99
PAY_WITHIN = timedelta(minutes=30)

log = logging.getLogger(__name__)

Problem = Literal["unavailable", "out_of_stock", "not_enough_stock"]


def shipping_from_settings() -> int:
    value = os.environ.get("KETTLEBIRD_SHIPPING_CZK", str(DEFAULT_SHIPPING_CZK))
    if not (value.isascii() and value.isdigit()):
        raise RuntimeError(f"KETTLEBIRD_SHIPPING_CZK must be whole koruna, 0 or more: {value!r}")
    return int(value)


class Strict(BaseModel):
    # An unknown field, such as a price or a country, is an error and not silently dropped.
    model_config = ConfigDict(extra="forbid")


class LineIn(Strict):
    product_id: Annotated[StrictInt, Field(ge=1, le=2**63 - 1)]
    # The size of a tea; None for teaware.
    size_g: Literal[50, 100, 250] | None = None
    quantity: Annotated[StrictInt, Field(ge=1, le=1_000_000)]


def _each_size_once(lines: list[LineIn]) -> list[LineIn]:
    if len({(line.product_id, line.size_g) for line in lines}) != len(lines):
        raise ValueError("Each size of a product may be on one line only")
    return lines


Lines = Annotated[list[LineIn], Field(max_length=100), AfterValidator(_each_size_once)]


def required_text(value: str) -> str:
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


Text = Annotated[str, Field(max_length=200), AfterValidator(required_text)]
# The same rules as the form: frontend/src/CheckoutPage.tsx
Postcode = Annotated[
    str, Field(pattern=r"^\s*[0-9]{3} ?[0-9]{2}\s*$"), AfterValidator(_postcode)
]
EMAIL_PATTERN = r"^[^@\s,;<>]+@[^@\s,;<>.]+(\.[^@\s,;<>.]+)+$"
Email = Annotated[
    str,
    Field(max_length=254, pattern=EMAIL_PATTERN),
    AfterValidator(_email),
]


def _accepted(value: bool) -> bool:
    if not value:
        raise ValueError("The terms must be accepted")
    return value


class BasketIn(Strict):
    lines: Lines


class OrderIn(Strict):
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
    # Only while the order can still be paid.
    payment_url: str | None


class PlacedOrder(Order):
    token: str


# A product in the shop, with the variant of the asked size if it has one.
_LINE = f"""
    SELECT p.name, p.photo, v.id AS variant_id, v.price_czk, v.stock
    FROM products p
    LEFT JOIN variants v ON {OF_ITS_KIND} AND v.size_g IS ?
    WHERE p.hidden = 0 AND p.id = ?
"""


def _price(db: sqlite3.Connection, lines: list[LineIn], shipping_czk: int) -> tuple[
    Quote, list[int | None]
]:
    """The quote, and the variant that each of its lines would take stock from."""
    quoted: list[QuoteLine] = []
    variants: list[int | None] = []
    goods = 0
    for line in lines:
        # No row: unknown or hidden, and nothing is said about it. A row with no price: the
        # product is in the shop, but this size of it is not offered.
        row = db.execute(_LINE, (line.size_g, line.product_id)).fetchone()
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
                name=None if row is None else row["name"],
                # As asked, so that the browser knows which of its lines this is.
                size_g=line.size_g,
                photo_url=None if row is None else f"/photos/{row['photo']}",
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


def now_utc() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _place(db: sqlite3.Connection, order: OrderIn, shipping_czk: int) -> PlacedOrder:
    """Save the order and take its stock. The caller holds the write lock."""
    quote, variants = _price(db, order.lines, shipping_czk)
    if any(line.problem for line in quote.lines):
        raise HTTPException(status_code=409, detail={"reason": "stock"})
    if quote.total_czk != order.expected_total_czk:
        raise HTTPException(status_code=409, detail={"reason": "price"})

    token = secrets.token_urlsafe(32)
    now = now_utc()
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
        "SELECT number, status, shipping_czk, total_czk,"
        " CASE status WHEN 'awaiting_payment' THEN payment_url END AS payment_url"
        " FROM orders WHERE token = ?",
        (token,),
    ).fetchone()
    if row is None:
        return None
    lines = db.execute(
        "SELECT name, size_g, unit_price_czk, quantity FROM order_lines"
        " WHERE order_number = ? ORDER BY id",
        (row["number"],),
    )
    return Order(**dict(row), lines=[OrderLine(**dict(line)) for line in lines])


def _close_unpaid(db: sqlite3.Connection, number: int) -> None:
    """End an order that is still unpaid and put its stock back, once."""
    closed = db.execute(
        "UPDATE orders SET status = 'payment_failed', ended_at = ?"
        " WHERE number = ? AND status = 'awaiting_payment'",
        (now_utc(), number),
    ).rowcount
    if not closed:
        return
    for line in db.execute(
        "SELECT variant_id, quantity FROM order_lines WHERE order_number = ?", (number,)
    ).fetchall():
        db.execute(
            "UPDATE variants SET stock = stock + ? WHERE id = ?",
            (line["quantity"], line["variant_id"]),
        )


_OVERDUE = "SELECT number FROM orders WHERE status = 'awaiting_payment' AND created_at <= ?"


def _expire(db: sqlite3.Connection) -> None:
    """Close the orders that were not paid in time. The caller holds the write lock."""
    cutoff = (datetime.now(UTC) - PAY_WITHIN).isoformat(timespec="seconds")
    for row in db.execute(_OVERDUE, (cutoff,)).fetchall():
        _close_unpaid(db, row["number"])


def expire_unpaid(data_dir: Path) -> None:
    cutoff = (datetime.now(UTC) - PAY_WITHIN).isoformat(timespec="seconds")
    with connect(data_dir) as db:
        # Most requests find nothing, and then take no write lock.
        if db.execute(_OVERDUE, (cutoff,)).fetchone() is None:
            return
        db.execute("BEGIN IMMEDIATE")
        _expire(db)
        db.execute("COMMIT")


def settle(data_dir: Path, mailer: Mailer, number: int, outcome: Outcome) -> None:
    """Take in the provider's result. Only an order that awaits payment changes."""
    with connect(data_dir) as db:
        db.execute("BEGIN IMMEDIATE")
        _expire(db)
        newly_paid = False
        if outcome == "paid":
            newly_paid = bool(
                db.execute(
                    "UPDATE orders SET status = 'paid', paid_at = ?"
                    " WHERE number = ? AND status = 'awaiting_payment'",
                    (now_utc(), number),
                ).rowcount
            )
            row = db.execute("SELECT status FROM orders WHERE number = ?", (number,)).fetchone()
            if row is not None and row["status"] == "payment_failed":
                log.warning("Order %s was paid after it was closed; it stays closed", number)
        else:
            _close_unpaid(db, number)
        db.execute("COMMIT")
        # After COMMIT, and only for the one call that made the order paid.
        if newly_paid:
            try:
                mailer.send(confirmation(db, number))
            except Exception:
                log.exception("The confirmation email of order %s was not sent", number)


def router(data_dir: Path, shipping_czk: int, payments: PaymentProvider) -> APIRouter:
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
            # Outside the lock: a real provider takes its time to answer.
            try:
                url = payments.start(
                    PaymentRequest(placed.number, placed.total_czk, f"/orders/{placed.token}")
                )
            except Exception:
                log.exception("The payment of order %s could not be started", placed.number)
                db.execute("BEGIN IMMEDIATE")
                _close_unpaid(db, placed.number)
                db.execute("COMMIT")
                raise HTTPException(status_code=502, detail="Payment is not available") from None
            db.execute("UPDATE orders SET payment_url = ? WHERE number = ?", (url, placed.number))
        placed.payment_url = url
        return placed

    @api.get("/orders/{token}")
    def get_order(token: str) -> Order:
        with connect(data_dir) as db:
            order = _load(db, token)
        if order is None:
            raise HTTPException(status_code=404, detail="Order not found")
        return order

    return api
