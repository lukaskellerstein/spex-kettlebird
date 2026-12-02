"""Spec 003."""

import email
from collections.abc import Iterator
from email.policy import default
from pathlib import Path
from typing import Any

import pytest
from fastapi import APIRouter
from fastapi.testclient import TestClient
from helpers import order, sql, stock, variant_of

from app.fake_payment import FakePaymentProvider
from app.main import create_app
from app.payments import PaymentResult, Store

APP = Path(__file__).resolve().parents[1] / "app"


class Clock:
    now = 1_000_000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def fake() -> FakePaymentProvider:
    return FakePaymentProvider()


@pytest.fixture
def shop(
    data_dir: Path, static_dir: Path, clock: Clock, fake: FakePaymentProvider
) -> Iterator[TestClient]:
    app = create_app(data_dir, static_dir, clock=clock, payments=fake)
    with TestClient(app) as client:
        yield client


def place(shop: TestClient, data_dir: Path, quantity: int = 2) -> tuple[str, int]:
    variant = variant_of(data_dir, "Misty Hill Sencha")
    token = order(shop, {variant: quantity}).json()["token"]
    return token, variant


def report(shop: TestClient, message: tuple[bytes, str]) -> Any:
    body, signature = message
    return shop.post(
        "/api/payments/notify", content=body, headers={"x-payment-signature": signature}
    )


def status(shop: TestClient, token: str) -> str:
    return str(shop.get(f"/api/orders/{token}").json()["status"])


def outbox(data_dir: Path) -> list[Path]:
    return sorted((data_dir / "outbox").iterdir())


def test_a1_order_leads_to_a_test_mode_payment_page(shop: TestClient, data_dir: Path) -> None:
    variant = variant_of(data_dir, "Misty Hill Sencha")
    placed = order(shop, {variant: 1}).json()
    page = shop.get(placed["payment_url"]).text
    assert "TEST MODE" in page
    assert f"/fake-pay/{placed['token']}/pay" in page
    assert f"/fake-pay/{placed['token']}/fail" in page
    done = shop.post(f"/fake-pay/{placed['token']}/pay", follow_redirects=False)
    assert done.headers["location"] == f"/order/{placed['token']}"
    assert status(shop, placed["token"]) == "paid"


def test_a2_the_app_uses_only_the_provider_interface(data_dir: Path, static_dir: Path) -> None:
    class Other:
        def start(self, order_token: str, amount: int) -> str:
            return f"https://pay.example/{order_token}?amount={amount}"

        def read_result(self, body: bytes, signature: str) -> PaymentResult:
            return PaymentResult(body.decode(), True)

        def pages(self, store: Store) -> APIRouter | None:
            return None

    client = TestClient(create_app(data_dir, static_dir, payments=Other()))
    placed = order(client, {variant_of(data_dir, "Misty Hill Sencha"): 1}).json()
    assert placed["payment_url"] == f"https://pay.example/{placed['token']}?amount=25800"
    client.post("/api/payments/notify", content=placed["token"])
    assert status(client, placed["token"]) == "paid"
    users = [p.name for p in APP.glob("*.py") if "fake_payment" in p.read_text()]
    assert users == ["main.py"]  # only where the app is put together


def test_a3_success_pays_once_and_forged_results_are_refused(
    shop: TestClient, data_dir: Path, fake: FakePaymentProvider
) -> None:
    token, variant = place(shop, data_dir)
    body, _ = fake.message(token, True)
    assert report(shop, (body, "forged")).status_code == 403
    assert report(shop, FakePaymentProvider().message(token, True)).status_code == 403
    assert status(shop, token) == "awaiting_payment"
    for _attempt in range(2):
        assert report(shop, fake.message(token, True)).status_code == 200
    report(shop, fake.message(token, False))
    assert status(shop, token) == "paid"
    assert stock(data_dir, variant) == 18
    assert len(outbox(data_dir)) == 1


def test_a4_failed_payment_returns_stock_once(
    shop: TestClient, data_dir: Path, fake: FakePaymentProvider
) -> None:
    token, variant = place(shop, data_dir)
    for _attempt in range(2):
        report(shop, fake.message(token, False))
    report(shop, fake.message(token, True))
    assert status(shop, token) == "failed"
    assert stock(data_dir, variant) == 20
    assert outbox(data_dir) == []


def test_a5_one_email_file_with_items_total_and_address(
    shop: TestClient, data_dir: Path, fake: FakePaymentProvider
) -> None:
    token, _ = place(shop, data_dir)
    assert outbox(data_dir) == []
    report(shop, fake.message(token, True))
    report(shop, fake.message(token, True))
    [file] = outbox(data_dir)
    message = email.message_from_bytes(file.read_bytes(), policy=default)
    assert message["To"] == "jana@example.com"
    text = message.get_content()
    for expected in (
        "2 x Misty Hill Sencha, 100 g: 318.00 CZK",
        "Shipping: 99.00 CZK",
        "Total: 417.00 CZK",
        "Jana Nováková",
        "Dlouhá 12",
        "11000 Praha",
    ):
        assert expected in text
    assert "smtplib" not in "".join(p.read_text() for p in APP.glob("*.py"))


def test_a6_unpaid_order_expires_after_30_minutes(
    shop: TestClient, data_dir: Path, clock: Clock, fake: FakePaymentProvider
) -> None:
    paid, variant = place(shop, data_dir, 1)
    report(shop, fake.message(paid, True))
    token, _ = place(shop, data_dir)
    clock.now += 30 * 60 - 1
    assert status(shop, token) == "awaiting_payment"
    assert stock(data_dir, variant) == 17
    clock.now += 1
    assert status(shop, token) == "expired"
    assert "can no longer be paid" in shop.get(f"/fake-pay/{token}").text
    shop.post(f"/fake-pay/{token}/pay")
    report(shop, fake.message(token, True))
    assert status(shop, token) == "expired"
    assert status(shop, paid) == "paid"
    assert stock(data_dir, variant) == 19
    assert sql(data_dir, "SELECT count(*) FROM orders WHERE status = 'expired'") == [(1,)]
    assert len(outbox(data_dir)) == 1
