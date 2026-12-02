"""Order emails. There is no mail server: each email becomes a file in the outbox.

The message is stored in the database in the same transaction that marks the order
paid, and written to disk afterwards. A failed write is retried, so no paid order
loses its email.
"""

import logging
import os
import sqlite3
from email.message import EmailMessage
from email.policy import SMTP
from email.utils import formatdate, make_msgid

from .config import Settings
from .db import Database, now
from .money import format_czk

log = logging.getLogger("kettlebird.mail")


def size_label(size_g: int | None) -> str:
    return f" ({size_g} g)" if size_g else ""


def confirmation(settings: Settings, order: sqlite3.Row, items: list[sqlite3.Row]) -> bytes:
    lines = [
        f"{i['quantity']}× {i['product_name']}{size_label(i['size_g'])}: "
        f"{format_czk(i['quantity'] * i['unit_price'])}"
        for i in items
    ]
    body = "\n".join(
        [
            f"Dobrý den, {order['name']},",
            "",
            f"děkujeme za objednávku č. {order['id']}. Platbu jsme přijali.",
            "",
            *lines,
            f"Doprava: {format_czk(order['shipping'])}",
            f"Celkem: {format_czk(order['total'])}",
            "",
            "Doručovací adresa:",
            order["name"],
            order["street"],
            f"{order['postcode']} {order['city']}",
            "Česká republika",
            "",
            f"Stav objednávky: {settings.public_url}/objednavka/{order['token']}",
            "",
            "Kettlebird",
        ]
    )
    msg = EmailMessage(policy=SMTP)
    msg["From"] = f"Kettlebird <{settings.shop_email}>"
    msg["To"] = order["email"]
    msg["Subject"] = f"Potvrzení objednávky č. {order['id']}"
    msg["Date"] = formatdate()
    msg["Message-ID"] = make_msgid(domain="kettlebird.example")
    msg.set_content(body)
    return msg.as_bytes()


def flush_outbox(settings: Settings, db: Database) -> None:
    with db.read() as conn:
        pending = conn.execute(
            "SELECT id, order_id, kind, content FROM emails WHERE written_at IS NULL"
        ).fetchall()
    for mail in pending:
        target = settings.outbox_dir / f"order-{mail['order_id']:06d}-{mail['kind']}.eml"
        try:
            settings.outbox_dir.mkdir(parents=True, exist_ok=True)
            tmp = target.with_suffix(f".{os.getpid()}.{os.urandom(4).hex()}.tmp")
            tmp.write_bytes(mail["content"])
            tmp.replace(target)
        except OSError:
            log.exception("Could not write %s; will retry", target)
            continue
        with db.write() as conn:
            conn.execute("UPDATE emails SET written_at = ? WHERE id = ?", (now(), mail["id"]))
