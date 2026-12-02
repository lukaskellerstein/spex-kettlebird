"""A pretend payment gateway for test mode. It runs offline and moves no money."""

import html
import secrets
from urllib.parse import urlsplit

from fastapi import APIRouter, Form
from fastapi.responses import HTMLResponse, RedirectResponse, Response

from ..db import Database
from ..money import format_czk
from .base import PaymentProvider, PaymentRequest, PaymentSession, PaymentStatus

PAGE = """<!doctype html>
<html lang="cs"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Testovací platební brána</title><link rel="stylesheet" href="/fake-pay.css"></head>
<body><main><p class="badge">TESTOVACÍ REŽIM – žádné skutečné peníze</p>
<h1>Platební brána</h1>{body}</main></body></html>"""

CSS = """body{font-family:system-ui,sans-serif;background:#eef1f4;margin:0;padding:2rem}
main{max-width:26rem;margin:auto;background:#fff;padding:2rem;border-radius:12px}
.badge{background:#ffe08a;padding:.4rem .6rem;border-radius:6px;font-weight:600}
button{font-size:1rem;padding:.7rem 1.2rem;margin-right:.5rem;border-radius:8px;border:1px solid #999;cursor:pointer}
button[value=pay]{background:#1d6b45;color:#fff;border-color:#1d6b45}"""


class FakePaymentProvider(PaymentProvider):
    test_mode = True

    def __init__(self, db: Database):
        self.db = db

    def create_payment(self, request: PaymentRequest) -> PaymentSession:
        ref = "fake_" + secrets.token_urlsafe(24)
        with self.db.write() as conn:
            conn.execute(
                "INSERT INTO fake_payments (ref, order_id, amount, return_url, status)"
                " VALUES (?, ?, ?, ?, 'open')",
                (ref, request.order_id, request.amount, request.return_url),
            )
        return PaymentSession(reference=ref, redirect_url=f"/fake-pay/{ref}")

    def _row(self, ref: str):
        with self.db.read() as conn:
            return conn.execute("SELECT * FROM fake_payments WHERE ref = ?", (ref,)).fetchone()

    def get_status(self, reference: str) -> PaymentStatus:
        row = self._row(reference)
        if row is None:
            return PaymentStatus.FAILED
        return {"open": PaymentStatus.OPEN, "paid": PaymentStatus.PAID}.get(
            row["status"], PaymentStatus.FAILED
        )

    def _close(self, ref: str, status: str) -> None:
        # Only an open payment can change, so "paid" and "cancelled" cannot both happen.
        with self.db.write() as conn:
            conn.execute(
                "UPDATE fake_payments SET status = ? WHERE ref = ? AND status = 'open'",
                (status, ref),
            )

    def cancel_payment(self, reference: str) -> bool:
        self._close(reference, "cancelled")
        return self.get_status(reference) != PaymentStatus.PAID

    def reference_from_notification(self, params):
        return params.get("ref")

    def router(self, on_change):
        router = APIRouter(include_in_schema=False)

        @router.get("/fake-pay.css")
        def css():
            return Response(CSS, media_type="text/css")

        @router.get("/fake-pay/{ref}", response_class=HTMLResponse)
        def page(ref: str):
            row = self._row(ref)
            if row is None:
                return HTMLResponse(PAGE.format(body="<p>Platba nenalezena.</p>"), 404)
            if row["status"] != "open":
                url = html.escape(row["return_url"])
                body = f'<p>Tato platba už je uzavřená.</p><p><a href="{url}">Zpět do obchodu</a></p>'
                return PAGE.format(body=body)
            body = (
                f"<p>Objednávka č. {row['order_id']}</p>"
                f"<p><strong>{format_czk(row['amount'])}</strong></p>"
                f'<form method="post" action="/fake-pay/{html.escape(ref)}">'
                '<button name="action" value="pay">Zaplatit</button>'
                '<button name="action" value="decline">Zamítnout platbu</button></form>'
            )
            return PAGE.format(body=body)

        @router.post("/fake-pay/{ref}")
        def act(ref: str, action: str = Form(...)):
            row = self._row(ref)
            if row is None:
                return HTMLResponse(PAGE.format(body="<p>Platba nenalezena.</p>"), 404)
            self._close(ref, "paid" if action == "pay" else "declined")
            on_change(ref)
            # A path only, so the customer stays on the address they are using.
            path = urlsplit(row["return_url"]).path
            return RedirectResponse(path, status_code=303)

        return router
