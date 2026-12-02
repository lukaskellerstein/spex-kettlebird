"""Pricing a basket and placing an order. Prices always come from the database."""

import secrets
import sqlite3
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, StringConstraints

from .catalogue import OFFERED
from .db import Database
from .settlement import find_order

SHIPPING = 9900  # hellers: one flat 99 CZK charge per order
MAX_QUANTITY = 99

router = APIRouter(prefix="/api")

# No control characters: these values go into the order email.
Text = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=100, pattern=r"^[^\x00-\x1f\x7f]+$"
    ),
]
Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        max_length=200,
        pattern=r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$",
    ),
]
Postcode = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9]{3} ?[0-9]{2}$")]


class Item(BaseModel):
    variant_id: int
    quantity: int = Field(ge=1, le=MAX_QUANTITY)


class Basket(BaseModel):
    items: list[Item] = Field(max_length=50)


class Checkout(Basket):
    name: Text
    email: Email
    street: Text
    city: Text
    postcode: Postcode


class Line(BaseModel):
    variant_id: int
    name: str
    size: int | None
    unit_price: int
    quantity: int
    line_total: int
    max_quantity: int
    problem: str | None


class Quote(BaseModel):
    lines: list[Line]
    items_total: int
    shipping: int
    total: int


class Placed(BaseModel):
    token: str
    total: int
    payment_url: str


class OrderState(BaseModel):
    status: str
    total: int
    payment_url: str | None


def price_basket(conn: sqlite3.Connection, items: list[Item]) -> Quote:
    quantities: dict[int, int] = {}
    for item in items:
        quantities[item.variant_id] = quantities.get(item.variant_id, 0) + item.quantity
    lines = []
    for variant_id, quantity in quantities.items():
        row = conn.execute(
            "SELECT p.name, v.size, v.price, v.stock FROM variants v "
            f"JOIN products p ON p.id = v.product_id WHERE v.id = ? AND p.hidden = 0 AND {OFFERED}",
            (variant_id,),
        ).fetchone()
        if row is None:
            name, size, price, stock = "Unavailable product", None, 0, 0
            problem: str | None = "No longer available"
        else:
            name, size, price, stock = row["name"], row["size"], row["price"], row["stock"]
            problem = None
            if stock == 0:
                problem = "Sold out"
            elif quantity > min(stock, MAX_QUANTITY):
                problem = f"Only {min(stock, MAX_QUANTITY)} available"
        lines.append(
            Line(
                variant_id=variant_id,
                name=name,
                size=size,
                unit_price=price,
                quantity=quantity,
                line_total=price * quantity,
                max_quantity=min(stock, MAX_QUANTITY),
                problem=problem,
            )
        )
    items_total = sum(line.line_total for line in lines)
    shipping = SHIPPING if lines else 0
    total = items_total + shipping
    return Quote(lines=lines, items_total=items_total, shipping=shipping, total=total)


@router.post("/basket/quote")
def quote(basket: Basket, request: Request) -> Quote:
    db: Database = request.app.state.db
    with db.connect() as conn:
        return price_basket(conn, basket.items)


@router.post("/orders", status_code=201)
def place_order(checkout: Checkout, request: Request) -> Placed:
    db: Database = request.app.state.db
    if not checkout.items:
        raise HTTPException(409, "The basket is empty")
    token = secrets.token_urlsafe(24)
    with db.connect(write=True) as conn:
        priced = price_basket(conn, checkout.items)
        for line in priced.lines:
            if line.problem:
                size = f", {line.size} g" if line.size else ""
                raise HTTPException(409, f"{line.name}{size}: {line.problem}")
        order_id = conn.execute(
            "INSERT INTO orders (token, created_at, status, name, email, street, city, postcode, "
            "shipping, total) VALUES (?, ?, 'awaiting_payment', ?, ?, ?, ?, ?, ?, ?)",
            (
                token,
                request.app.state.clock(),
                checkout.name,
                checkout.email,
                checkout.street,
                checkout.city,
                checkout.postcode.replace(" ", ""),
                priced.shipping,
                priced.total,
            ),
        ).lastrowid
        for line in priced.lines:
            conn.execute(
                "INSERT INTO order_lines (order_id, variant_id, name, size, unit_price, quantity) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (order_id, line.variant_id, line.name, line.size, line.unit_price, line.quantity),
            )
            conn.execute(
                "UPDATE variants SET stock = stock - ? WHERE id = ?",
                (line.quantity, line.variant_id),
            )
    payment_url = request.app.state.payments.start(token, priced.total)
    return Placed(token=token, total=priced.total, payment_url=payment_url)


@router.get("/orders/{token}")
def order_state(token: str, request: Request) -> OrderState:
    order = find_order(request.app.state.db, token)
    if order is None:
        raise HTTPException(404, "Order not found")
    url = None
    if order.status == "awaiting_payment":
        url = request.app.state.payments.start(token, order.total)
    return OrderState(status=order.status, total=order.total, payment_url=url)
