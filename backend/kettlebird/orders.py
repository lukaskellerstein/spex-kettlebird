"""Basket pricing, checkout, payment settlement and shipping.

Stock is reserved when the order is placed, so two people cannot buy the last
item. It returns to the shelf if the payment fails or is not made in time.
"""

import logging
import secrets
import sqlite3
from datetime import timedelta

from .config import CURRENCY, SHIPPING_HALERE, Settings
from .db import Database, now
from .errors import ShopError
from .mail import confirmation, flush_outbox
from .payments import PaymentProvider, PaymentRequest, PaymentStatus

log = logging.getLogger("kettlebird.orders")


def _merge(lines: list[tuple[int, int]]) -> dict[int, int]:
    merged: dict[int, int] = {}
    for variant_id, quantity in lines:
        merged[variant_id] = merged.get(variant_id, 0) + quantity
    return merged


def _price(conn: sqlite3.Connection, lines: list[tuple[int, int]]) -> dict:
    priced = []
    for variant_id, quantity in _merge(lines).items():
        row = conn.execute(
            "SELECT v.id, v.size_g, v.price, v.stock, p.id AS product_id, p.name, p.hidden, p.photo"
            " FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?",
            (variant_id,),
        ).fetchone()
        if row is None or row["hidden"]:
            priced.append({"variant_id": variant_id, "quantity": quantity, "problem": "gone"})
            continue
        problem = None
        if row["stock"] == 0:
            problem = "sold_out"
        elif row["stock"] < quantity:
            problem = "not_enough"
        priced.append(
            {
                "variant_id": variant_id,
                "product_id": row["product_id"],
                "name": row["name"],
                "size_g": row["size_g"],
                "unit_price": row["price"],
                "quantity": quantity,
                "line_total": row["price"] * quantity,
                "photo_url": f"/photos/{row['photo']}" if row["photo"] else None,
                "problem": problem,
                # Shown only when the customer asked for more than there is.
                "available": row["stock"] if problem == "not_enough" else None,
            }
        )
    subtotal = sum(line.get("line_total", 0) for line in priced if line["problem"] != "gone")
    shipping = SHIPPING_HALERE if priced else 0
    return {"lines": priced, "subtotal": subtotal, "shipping": shipping, "total": subtotal + shipping}


class OrderService:
    def __init__(self, settings: Settings, db: Database, provider: PaymentProvider):
        self.settings = settings
        self.db = db
        self.provider = provider

    def quote(self, lines: list[tuple[int, int]]) -> dict:
        with self.db.read() as conn:
            return _price(conn, lines)

    def checkout(
        self,
        lines: list[tuple[int, int]],
        customer: dict,
        checkout_key: str,
        expected_total: int,
    ) -> dict:
        """Place an order and open its payment. Safe to repeat with the same key."""
        with self.db.write() as conn:
            existing = conn.execute(
                "SELECT * FROM orders WHERE checkout_key = ?", (checkout_key,)
            ).fetchone()
            if existing:
                if existing["status"] == "pending_payment" and existing["payment_url"]:
                    return {"order_token": existing["token"], "redirect_url": existing["payment_url"]}
                raise ShopError("checkout_already_used", 409)

            quote = _price(conn, lines)
            problems = [line for line in quote["lines"] if line["problem"]]
            if problems:
                raise ShopError("basket_changed", 409)
            if quote["total"] != expected_total:
                raise ShopError("price_changed", 409)

            token = secrets.token_urlsafe(24)
            order_id = conn.execute(
                "INSERT INTO orders (token, checkout_key, status, name, email, street, city,"
                " postcode, shipping, total, created_at, expires_at)"
                " VALUES (?, ?, 'pending_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    token,
                    checkout_key,
                    customer["name"],
                    customer["email"],
                    customer["street"],
                    customer["city"],
                    customer["postcode"],
                    quote["shipping"],
                    quote["total"],
                    now(),
                    now(timedelta(minutes=self.settings.reservation_minutes)),
                ),
            ).lastrowid
            for line in quote["lines"]:
                conn.execute(
                    "INSERT INTO order_items (order_id, variant_id, product_name, size_g,"
                    " unit_price, quantity) VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        order_id,
                        line["variant_id"],
                        line["name"],
                        line["size_g"],
                        line["unit_price"],
                        line["quantity"],
                    ),
                )
                conn.execute(
                    "UPDATE variants SET stock = stock - ? WHERE id = ?",
                    (line["quantity"], line["variant_id"]),
                )

        # The provider is called outside the transaction: a slow gateway must not
        # block the database.
        try:
            session = self.provider.create_payment(
                PaymentRequest(
                    order_id=order_id,
                    amount=quote["total"],
                    currency=CURRENCY,
                    email=customer["email"],
                    return_url=f"{self.settings.public_url}/objednavka/{token}",
                    notify_url=f"{self.settings.public_url}/api/payments/notify",
                )
            )
        except Exception:
            log.exception("Could not open a payment for order %s", order_id)
            with self.db.write() as conn:
                self._release(conn, order_id)
            raise ShopError("payment_unavailable", 502) from None

        with self.db.write() as conn:
            conn.execute(
                "UPDATE orders SET payment_ref = ?, payment_url = ? WHERE id = ?",
                (session.reference, session.redirect_url, order_id),
            )
        return {"order_token": token, "redirect_url": session.redirect_url}

    def _release(self, conn: sqlite3.Connection, order_id: int) -> None:
        changed = conn.execute(
            "UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'pending_payment'",
            (order_id,),
        ).rowcount
        if changed:
            conn.execute(
                "UPDATE variants SET stock = stock + (SELECT SUM(quantity) FROM order_items i"
                " WHERE i.order_id = ?1 AND i.variant_id = variants.id)"
                " WHERE id IN (SELECT variant_id FROM order_items WHERE order_id = ?1)",
                (order_id,),
            )

    def settle(self, reference: str) -> None:
        """Bring an order in line with what the provider says. Safe to repeat."""
        with self.db.read() as conn:
            order = conn.execute(
                "SELECT id, status FROM orders WHERE payment_ref = ?", (reference,)
            ).fetchone()
        if order is None or order["status"] in ("paid", "shipped"):
            return
        status = self.provider.get_status(reference)
        if status == PaymentStatus.OPEN:
            return
        if status == PaymentStatus.FAILED:
            with self.db.write() as conn:
                self._release(conn, order["id"])
            return
        if order["status"] == "cancelled":
            # A provider that keeps the cancel_payment promise never gets here.
            log.error("Order %s was cancelled but is paid: refund it by hand", order["id"])
            return
        with self.db.write() as conn:
            changed = conn.execute(
                "UPDATE orders SET status = 'paid', paid_at = ?"
                " WHERE id = ? AND status = 'pending_payment'",
                (now(), order["id"]),
            ).rowcount
            if changed:
                row = conn.execute("SELECT * FROM orders WHERE id = ?", (order["id"],)).fetchone()
                items = conn.execute(
                    "SELECT * FROM order_items WHERE order_id = ? ORDER BY id", (order["id"],)
                ).fetchall()
                conn.execute(
                    "INSERT INTO emails (order_id, kind, content, created_at)"
                    " VALUES (?, 'confirmation', ?, ?)",
                    (order["id"], confirmation(self.settings, row, items), now()),
                )
        flush_outbox(self.settings, self.db)

    def expire_unpaid(self) -> None:
        """Free the stock of orders that were not paid in time."""
        with self.db.read() as conn:
            due = conn.execute(
                "SELECT id, payment_ref FROM orders"
                " WHERE status = 'pending_payment' AND expires_at <= ?",
                (now(),),
            ).fetchall()
        for order in due:
            try:
                ref = order["payment_ref"]
                if ref is None or self.provider.cancel_payment(ref):
                    with self.db.write() as conn:
                        self._release(conn, order["id"])
                else:
                    self.settle(ref)
            except Exception:
                log.exception("Could not expire order %s; will retry", order["id"])

    def maintain(self) -> None:
        self.expire_unpaid()
        flush_outbox(self.settings, self.db)

    def by_token(self, token: str) -> dict:
        with self.db.read() as conn:
            order = conn.execute("SELECT * FROM orders WHERE token = ?", (token,)).fetchone()
        if order is None:
            raise ShopError("not_found", 404)
        if order["status"] == "pending_payment" and order["payment_ref"]:
            self.settle(order["payment_ref"])
        with self.db.read() as conn:
            order = conn.execute("SELECT * FROM orders WHERE token = ?", (token,)).fetchone()
            items = _items(conn, order["id"])
        # No name or address here: whoever holds the link sees only the basics.
        return {
            "number": order["id"],
            "status": order["status"],
            "items": items,
            "shipping": order["shipping"],
            "total": order["total"],
            "payment_url": order["payment_url"] if order["status"] == "pending_payment" else None,
        }

    def list_orders(self, status: str) -> list[dict]:
        # Oldest first for orders waiting to be shipped, newest first otherwise.
        direction = "ASC" if status == "paid" else "DESC"
        with self.db.read() as conn:
            rows = conn.execute(
                f"SELECT * FROM orders WHERE status = ? ORDER BY id {direction}", (status,)
            ).fetchall()
            return [
                {
                    **{
                        k: row[k]
                        for k in (
                            "id", "status", "name", "email", "street", "city", "postcode",
                            "shipping", "total", "created_at", "paid_at", "shipped_at",
                        )
                    },
                    "items": _items(conn, row["id"]),
                }
                for row in rows
            ]

    def ship(self, order_id: int) -> None:
        with self.db.write() as conn:
            changed = conn.execute(
                "UPDATE orders SET status = 'shipped', shipped_at = ?"
                " WHERE id = ? AND status = 'paid'",
                (now(), order_id),
            ).rowcount
            if changed:
                return
            row = conn.execute("SELECT status FROM orders WHERE id = ?", (order_id,)).fetchone()
        if row is None:
            raise ShopError("not_found", 404)
        if row["status"] != "shipped":  # the other owner may have clicked first
            raise ShopError("order_not_paid", 409)


def _items(conn: sqlite3.Connection, order_id: int) -> list[dict]:
    return [
        dict(row)
        for row in conn.execute(
            "SELECT product_name, size_g, unit_price, quantity FROM order_items"
            " WHERE order_id = ? ORDER BY id",
            (order_id,),
        )
    ]
