"""What happens to an order after it is placed: paid, failed or expired. Each happens once."""

import sqlite3
from email.message import EmailMessage

from .db import Database
from .mail import Mailer
from .payments import Payable, PaymentResult

UNPAID_LIMIT = 30 * 60  # seconds


def _release_stock(conn: sqlite3.Connection, order_id: int) -> None:
    for line in conn.execute(
        "SELECT variant_id, quantity FROM order_lines WHERE order_id = ?", (order_id,)
    ).fetchall():
        conn.execute(
            "UPDATE variants SET stock = stock + ? WHERE id = ?",
            (line["quantity"], line["variant_id"]),
        )


def expire_unpaid(db: Database, now: float) -> None:
    query = "SELECT id FROM orders WHERE status = 'awaiting_payment' AND created_at <= ?"
    limit = (now - UNPAID_LIMIT,)
    with db.connect() as conn:  # look first, so most requests take no write lock
        if conn.execute(query, limit).fetchone() is None:
            return
    with db.connect(write=True) as conn:
        for order in conn.execute(query, limit).fetchall():
            conn.execute("UPDATE orders SET status = 'expired' WHERE id = ?", (order["id"],))
            _release_stock(conn, order["id"])


def find_order(db: Database, token: str) -> Payable | None:
    with db.connect() as conn:
        row = conn.execute("SELECT status, total FROM orders WHERE token = ?", (token,)).fetchone()
    return Payable(row["status"], row["total"]) if row else None


def _money(hellers: int) -> str:
    return f"{hellers / 100:.2f} CZK"


def confirmation(conn: sqlite3.Connection, order: sqlite3.Row) -> EmailMessage:
    lines = conn.execute(
        "SELECT * FROM order_lines WHERE order_id = ? ORDER BY id", (order["id"],)
    ).fetchall()
    items = "\n".join(
        f"{line['quantity']} x {line['name']}"
        + (f", {line['size']} g" if line["size"] else "")
        + f": {_money(line['unit_price'] * line['quantity'])}"
        for line in lines
    )
    message = EmailMessage()
    message["From"] = "Kettlebird <orders@kettlebird.example>"
    message["To"] = order["email"]
    message["Subject"] = f"Your Kettlebird order {order['id']}"
    message.set_content(
        f"Hello {order['name']},\n\n"
        f"we received your payment for order {order['id']}.\n\n"
        f"{items}\n"
        f"Shipping: {_money(order['shipping'])}\n"
        f"Total: {_money(order['total'])}\n\n"
        f"We will send it to:\n{order['name']}\n{order['street']}\n"
        f"{order['postcode']} {order['city']}\nCzechia\n",
        cte="8bit",
    )
    return message


def settle(db: Database, mailer: Mailer, result: PaymentResult) -> None:
    """Applies a result to an order that still awaits payment; otherwise changes nothing."""
    with db.connect(write=True) as conn:
        order = conn.execute(
            "SELECT * FROM orders WHERE token = ?", (result.order_token,)
        ).fetchone()
        if order is None or order["status"] != "awaiting_payment":
            return
        status = "paid" if result.paid else "failed"
        conn.execute("UPDATE orders SET status = ? WHERE id = ?", (status, order["id"]))
        if result.paid:
            # Before the commit: if the email cannot be written, the order stays unpaid and
            # the result can be reported again.
            mailer.send(confirmation(conn, order), f"order-{order['id']}")
        else:
            _release_stock(conn, order["id"])
