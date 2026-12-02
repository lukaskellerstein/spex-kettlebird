"""The back office: the orders to ship and the products. Every route needs a signed-in owner."""

import sqlite3
from pathlib import Path as FilePath
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Request, Response
from pydantic import BaseModel

from kettlebird import office_products
from kettlebird.db import connect
from kettlebird.orders import OrderLine, now_utc
from kettlebird.owners import COOKIE, Settings, forget_session, signed_in


class NewOrder(BaseModel):
    number: int
    paid_at: str
    name: str
    total_czk: int


class NewOrders(BaseModel):
    orders: list[NewOrder]


class OfficeOrder(BaseModel):
    number: int
    status: str
    name: str
    street: str
    city: str
    postcode: str
    email: str
    lines: list[OrderLine]
    shipping_czk: int
    total_czk: int
    paid_at: str
    shipped_at: str | None


def _load(db: sqlite3.Connection, number: int) -> OfficeOrder:
    # Only orders that were paid: an unpaid one is not the owners' to handle.
    row = db.execute(
        "SELECT number, status, name, street, city, postcode, email, shipping_czk, total_czk,"
        " paid_at, shipped_at FROM orders WHERE number = ? AND status IN ('paid', 'shipped')",
        (number,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Order not found")
    lines = db.execute(
        "SELECT name, size_g, unit_price_czk, quantity FROM order_lines"
        " WHERE order_number = ? ORDER BY id",
        (number,),
    )
    return OfficeOrder(**dict(row), lines=[OrderLine(**dict(line)) for line in lines])


Number = Annotated[int, Path(ge=1, le=2**63 - 1)]


def router(data_dir: FilePath, settings: Settings) -> APIRouter:
    def owner_only(request: Request, response: Response) -> None:
        if signed_in(data_dir, settings, request) is None:
            raise HTTPException(status_code=401, detail="Sign in first")
        # Customers' names and addresses are not for a browser's cache.
        response.headers["Cache-Control"] = "no-store"

    # The guard is on the router, so a route added here cannot be left open.
    api = APIRouter(prefix="/api/office", dependencies=[Depends(owner_only)])

    @api.post("/sign-out", status_code=204)
    def sign_out(request: Request, response: Response) -> None:
        forget_session(data_dir, request)
        response.delete_cookie(COOKIE, httponly=True, samesite="strict")

    @api.get("/orders")
    def new_orders() -> NewOrders:
        with connect(data_dir) as db:
            # The longest waiting first.
            rows = db.execute(
                "SELECT number, paid_at, name, total_czk FROM orders WHERE status = 'paid'"
                " ORDER BY paid_at, number"
            )
            return NewOrders(orders=[NewOrder(**dict(row)) for row in rows])

    @api.get("/orders/{number}")
    def get_order(number: Number) -> OfficeOrder:
        with connect(data_dir) as db:
            return _load(db, number)

    @api.post("/orders/{number}/shipped")
    def mark_shipped(number: Number) -> OfficeOrder:
        with connect(data_dir) as db:
            # Only a paid order changes, so a second click keeps the first time.
            db.execute(
                "UPDATE orders SET status = 'shipped', shipped_at = ?"
                " WHERE number = ? AND status = 'paid'",
                (now_utc(), number),
            )
            row = db.execute("SELECT status FROM orders WHERE number = ?", (number,)).fetchone()
            if row is not None and row["status"] != "shipped":
                raise HTTPException(status_code=409, detail="The order is not paid")
            return _load(db, number)

    api.include_router(office_products.router(data_dir))
    return api
