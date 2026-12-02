"""The email that tells a customer their order is paid."""

import sqlite3
from email.message import EmailMessage

SENDER = "Kettlebird <orders@kettlebird.example>"


def confirmation(db: sqlite3.Connection, number: int) -> EmailMessage:
    order = db.execute(
        "SELECT name, street, city, postcode, email, shipping_czk, total_czk"
        " FROM orders WHERE number = ?",
        (number,),
    ).fetchone()
    lines = db.execute(
        "SELECT name, size_g, unit_price_czk, quantity FROM order_lines"
        " WHERE order_number = ? ORDER BY id",
        (number,),
    ).fetchall()
    items = "\n".join(
        f"- {line['name']}{'' if line['size_g'] is None else f', {line['size_g']} g'}: "
        f"{line['quantity']} x {line['unit_price_czk']:,} CZK = "
        f"{line['quantity'] * line['unit_price_czk']:,} CZK"
        for line in lines
    )
    message = EmailMessage()
    message["From"] = SENDER
    message["To"] = order["email"]
    message["Subject"] = f"Kettlebird order {number}: payment received"
    message.set_content(
        f"""Hello {order['name']},

thank you. We have received the payment for your order {number}.

{items}

Shipping: {order['shipping_czk']:,} CZK
Total: {order['total_czk']:,} CZK

We ship to:
{order['name']}
{order['street']}
{order['postcode'][:3]} {order['postcode'][3:]} {order['city']}
Czechia

Kettlebird
"""
    )
    return message
