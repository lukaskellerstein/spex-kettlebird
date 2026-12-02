"""The test-mode payment provider: no money, no account and no network.

Its page stands in for the page of a real provider, where the customer pays.
"""

import json
import re
import secrets
from dataclasses import asdict
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse, RedirectResponse

from kettlebird.payments import Outcome, PaymentRequest, Report

PREFIX = "/fake-pay"
_ID = re.compile(r"[\w-]{20,100}", re.ASCII)

_PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Test payment</title>
<style>
body {{ font-family: sans-serif; max-width: 30rem; margin: 2rem auto; padding: 0 1rem; }}
.test {{ background: #ffe08a; border: 2px dashed #8a6100; padding: 1rem; }}
form {{ display: inline-block; margin: 0 0.5rem 0.5rem 0; }}
button {{ font-size: 1rem; padding: 0.5rem 1rem; }}
</style>
</head>
<body>
<p class="test"><strong>TEST MODE</strong> — this is not a real payment. No money is taken.</p>
<h1>Order {number}</h1>
<p>To pay: <strong>{amount} CZK</strong></p>
<form method="post" action="{url}/paid"><button>Pay</button></form>
<form method="post" action="{url}/failed"><button>Fail the payment</button></form>
<form method="post" action="{url}/cancelled"><button>Cancel</button></form>
</body>
</html>
"""


class FakePayments:
    def __init__(self, folder: Path) -> None:
        # One small file for each payment, so that open payments survive a restart.
        self._folder = folder

    def start(self, request: PaymentRequest) -> str:
        payment_id = secrets.token_urlsafe(32)
        self._folder.mkdir(parents=True, exist_ok=True)
        (self._folder / f"{payment_id}.json").write_text(
            json.dumps(asdict(request)), encoding="utf-8"
        )
        return f"{PREFIX}/{payment_id}"

    def _find(self, payment_id: str) -> PaymentRequest:
        path = self._folder / f"{payment_id}.json"
        if not _ID.fullmatch(payment_id) or not path.is_file():
            raise HTTPException(status_code=404, detail="Payment not found")
        return PaymentRequest(**json.loads(path.read_text(encoding="utf-8")))

    def router(self, report: Report) -> APIRouter:
        routes = APIRouter(prefix=PREFIX)

        @routes.get("/{payment_id}", response_class=HTMLResponse)
        def page(payment_id: str) -> str:
            payment = self._find(payment_id)
            return _PAGE.format(
                number=payment.order_number,
                amount=f"{payment.amount_czk:,}",
                url=f"{PREFIX}/{payment_id}",
            )

        @routes.post("/{payment_id}/{outcome}")
        def finish(payment_id: str, outcome: Outcome) -> RedirectResponse:
            payment = self._find(payment_id)
            report(payment.order_number, outcome)
            return RedirectResponse(payment.return_url, status_code=303)

        return routes
