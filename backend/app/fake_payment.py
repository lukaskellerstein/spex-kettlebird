"""A pretend provider in test mode. It moves no money and uses no network or account."""

import hashlib
import hmac
import json
import secrets

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse, RedirectResponse

from .payments import InvalidResult, PaymentResult, Store


class FakePaymentProvider:
    def __init__(self) -> None:
        self._key = secrets.token_bytes(32)  # only this process can sign a result

    def start(self, order_token: str, amount: int) -> str:
        return f"/fake-pay/{order_token}"

    def message(self, order_token: str, paid: bool) -> tuple[bytes, str]:
        body = json.dumps({"order": order_token, "result": "paid" if paid else "failed"}).encode()
        return body, self._sign(body)

    def _sign(self, body: bytes) -> str:
        return hmac.new(self._key, body, hashlib.sha256).hexdigest()

    def read_result(self, body: bytes, signature: str) -> PaymentResult:
        if not hmac.compare_digest(self._sign(body).encode(), signature.encode()):
            raise InvalidResult
        data = json.loads(body)
        return PaymentResult(order_token=data["order"], paid=data["result"] == "paid")

    def pages(self, store: Store) -> APIRouter:
        router = APIRouter(prefix="/fake-pay")

        @router.get("/{token}", response_class=HTMLResponse)
        def page(token: str) -> str:
            order = store.find_order(token)
            if order is None:
                raise HTTPException(404, "Order not found")
            if order.status == "awaiting_payment":
                action = (
                    f'<form method="post" action="/fake-pay/{token}/pay">'
                    "<button>Pay</button></form>"
                    f'<form method="post" action="/fake-pay/{token}/fail">'
                    "<button>Make the payment fail</button></form>"
                )
            else:
                action = (
                    "<p>This order can no longer be paid.</p>"
                    f'<p><a href="/order/{token}">See the order</a></p>'
                )
            return (
                '<!doctype html><html lang="en"><meta charset="utf-8">'
                "<title>Test payment</title><h1>TEST MODE: no real money</h1>"
                f"<p>Amount: {order.total / 100:.2f} CZK</p>{action}</html>"
            )

        def finish(token: str, paid: bool) -> RedirectResponse:
            if store.find_order(token) is None:
                raise HTTPException(404, "Order not found")
            store.deliver(*self.message(token, paid))
            return RedirectResponse(f"/order/{token}", status_code=303)

        @router.post("/{token}/pay")
        def pay(token: str) -> RedirectResponse:
            return finish(token, True)

        @router.post("/{token}/fail")
        def fail(token: str) -> RedirectResponse:
            return finish(token, False)

        return router
