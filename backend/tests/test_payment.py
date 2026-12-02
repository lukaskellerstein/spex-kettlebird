import ast
import re
import socket
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from email import message_from_bytes, policy
from email.message import EmailMessage
from pathlib import Path
from threading import Barrier
from typing import Any

import pytest
from fastapi import APIRouter
from fastapi.testclient import TestClient
from test_orders import line, order, product, stock, ware

from kettlebird import orders
from kettlebird.main import create_app
from kettlebird.payments import PaymentRequest, Report


def place(
    client: TestClient, db: sqlite3.Connection, quantity: int = 2
) -> tuple[dict[str, Any], int]:
    tea = product(db, "Sencha", price=110, stock=5)
    response = client.post("/api/orders", json=order([line(tea, quantity)], 110 * quantity + 99))
    assert response.status_code == 201
    return response.json(), tea


def finish(client: TestClient, placed: dict[str, Any], outcome: str) -> str:
    response = client.post(f"{placed['payment_url']}/{outcome}", follow_redirects=False)
    assert response.status_code == 303
    return str(response.headers["location"])


def seen(client: TestClient, placed: dict[str, Any]) -> dict[str, Any]:
    shown: dict[str, Any] = client.get(f"/api/orders/{placed['token']}").json()
    return shown


def age(db: sqlite3.Connection, minutes: float) -> None:
    then = (datetime.now(UTC) - timedelta(minutes=minutes)).isoformat(timespec="seconds")
    db.execute("UPDATE orders SET created_at = ?", (then,))


def mails(data_dir: Path) -> list[EmailMessage]:
    return [
        message_from_bytes(path.read_bytes(), policy=policy.default)
        for path in sorted((data_dir / "mail").glob("*"))
    ]


def test_the_payment_page_is_marked_test_mode_and_offers_pay_fail_and_cancel(
    client: TestClient, db: sqlite3.Connection
) -> None:
    placed, _ = place(client, db)

    page = client.get(placed["payment_url"])

    assert page.status_code == 200
    assert "TEST MODE" in page.text and "319 CZK" in page.text
    actions = re.findall(r'action="([^"]+)"', page.text)
    assert actions == [f"{placed['payment_url']}/{o}" for o in ("paid", "failed", "cancelled")]
    for button in ("Pay", "Fail the payment", "Cancel"):
        assert f"<button>{button}</button>" in page.text
    # Nothing is loaded from anywhere else.
    assert not re.search(r"https?:|//|<script|<link|url\(", page.text)
    assert seen(client, placed)["payment_url"] == placed["payment_url"]


def test_ordering_and_paying_open_no_network_connection(
    client: TestClient, db: sqlite3.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(*args: object, **kwargs: object) -> None:
        raise AssertionError("the store tried to reach the network")

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket, "getaddrinfo", refuse)
    placed, _ = place(client, db)
    client.get(placed["payment_url"])
    finish(client, placed, "paid")
    assert seen(client, placed)["status"] == "paid"


@pytest.mark.parametrize("payment", ["nothing", "x" * 43, "..%2F..%2Fkettlebird"])
def test_an_unknown_payment_is_not_found(client: TestClient, payment: str) -> None:
    assert client.post(f"/fake-pay/{payment}/paid").status_code in (404, 405)


class OtherProvider:
    """A second implementation of the interface, with its own address and way to report."""

    def __init__(self) -> None:
        self.started: list[PaymentRequest] = []
        self.report: Report | None = None
        self.broken = False

    def start(self, request: PaymentRequest) -> str:
        if self.broken:
            raise ConnectionError("provider down")
        self.started.append(request)
        return "https://pay.invalid/1"

    def router(self, report: Report) -> APIRouter:
        self.report = report
        return APIRouter()


def test_another_provider_replaces_the_fake_without_changing_order_code(
    data_dir: Path, web_dir: Path
) -> None:
    other = OtherProvider()
    with TestClient(create_app(data_dir, web_dir, payments=other)) as client:
        quote = client.post("/api/basket", json={"lines": [line(1)]}).json()
        body = order([line(1)], quote["total_czk"])
        placed = client.post("/api/orders", json=body).json()

        assert placed["payment_url"] == "https://pay.invalid/1"
        assert other.started == [
            PaymentRequest(placed["number"], placed["total_czk"], f"/orders/{placed['token']}")
        ]
        assert other.report is not None
        other.report(placed["number"], "paid")
        assert seen(client, placed)["status"] == "paid"
    assert not (data_dir / "fake-payments").exists()


def test_order_code_depends_only_on_the_payment_interface() -> None:
    tree = ast.parse(Path(orders.__file__).read_text())
    imported = {n.module for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
    assert "kettlebird.payments" in imported
    assert "kettlebird.fake_payments" not in imported


def test_a_payment_that_cannot_start_closes_the_order_and_releases_the_stock(
    data_dir: Path, web_dir: Path
) -> None:
    other = OtherProvider()
    other.broken = True
    with TestClient(create_app(data_dir, web_dir, payments=other)) as client:
        db = sqlite3.connect(data_dir / "kettlebird.db", isolation_level=None)
        tea = product(db)
        response = client.post("/api/orders", json=order([line(tea)], 209))
        assert response.status_code == 502
        assert stock(db, tea) == 5
        assert db.execute("SELECT status FROM orders").fetchone() == ("payment_failed",)
        db.close()


def test_a_successful_payment_marks_the_order_paid(
    client: TestClient, db: sqlite3.Connection
) -> None:
    placed, tea = place(client, db)

    assert finish(client, placed, "paid") == f"/orders/{placed['token']}"

    shown = seen(client, placed)
    assert (shown["status"], shown["number"], shown["payment_url"]) == ("paid", 1001, None)
    assert db.execute("SELECT paid_at IS NOT NULL, ended_at FROM orders").fetchone() == (1, None)
    assert stock(db, tea) == 3


@pytest.mark.parametrize("later", ["paid", "failed", "cancelled"])
def test_a_repeated_or_late_result_changes_nothing_after_payment(
    client: TestClient, db: sqlite3.Connection, data_dir: Path, later: str
) -> None:
    placed, tea = place(client, db)
    finish(client, placed, "paid")
    db.execute("UPDATE orders SET paid_at = 'first'")
    before = list(db.iterdump())

    finish(client, placed, later)

    assert list(db.iterdump()) == before
    assert stock(db, tea) == 3
    assert len(mails(data_dir)) == 1


def test_only_the_provider_can_mark_an_order_paid(
    client: TestClient, db: sqlite3.Connection
) -> None:
    placed, _ = place(client, db)
    url = f"/api/orders/{placed['token']}"
    client.post(url, json={"status": "paid"})
    client.put(url, json={"status": "paid"})
    client.patch(url, json={"status": "paid"})
    client.post(f"{url}/paid")
    client.get(f"/orders/{placed['token']}?status=paid")
    client.get(f"/orders/{placed['token']}/paid")
    # Opening a payment address does not pay: only sending the provider's form does.
    client.get(f"{placed['payment_url']}/paid")
    assert seen(client, placed)["status"] == "awaiting_payment"


@pytest.mark.parametrize("outcome", ["failed", "cancelled"])
def test_a_failed_or_cancelled_payment_releases_the_stock_once(
    client: TestClient, db: sqlite3.Connection, data_dir: Path, outcome: str
) -> None:
    placed, tea = place(client, db)
    assert stock(db, tea) == 3

    assert finish(client, placed, outcome) == f"/orders/{placed['token']}"
    finish(client, placed, outcome)
    finish(client, placed, "paid")

    assert stock(db, tea) == 5
    shown = seen(client, placed)
    assert (shown["status"], shown["payment_url"]) == ("payment_failed", None)
    assert mails(data_dir) == []


@pytest.mark.parametrize(
    "url",
    ["/api/products", "/api/products/{tea}", "/api/basket", "/api/orders/{token}"],
)
def test_an_order_unpaid_for_30_minutes_expires_and_releases_its_stock(
    client: TestClient, db: sqlite3.Connection, url: str
) -> None:
    placed, tea = place(client, db)
    url = url.format(tea=tea, token=placed["token"])

    def visit() -> None:
        if url == "/api/basket":
            client.post(url, json={"lines": []})
        else:
            client.get(url)

    age(db, 29)
    visit()
    assert stock(db, tea) == 3
    age(db, 30)
    visit()
    visit()
    assert stock(db, tea) == 5
    assert db.execute("SELECT status FROM orders").fetchone() == ("payment_failed",)


def test_the_last_item_of_an_expired_order_can_be_ordered_again(
    client: TestClient, db: sqlite3.Connection
) -> None:
    tea = product(db, stock=1)
    assert client.post("/api/orders", json=order([line(tea)], 209)).status_code == 201
    age(db, 31)
    assert client.post("/api/orders", json=order([line(tea)], 209)).status_code == 201


def test_an_expired_order_cannot_be_paid(
    client: TestClient,
    db: sqlite3.Connection,
    data_dir: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    placed, tea = place(client, db)
    age(db, 31)

    # No other request in between: the payment itself finds that the time is over.
    finish(client, placed, "paid")

    assert db.execute("SELECT status, paid_at FROM orders").fetchone() == ("payment_failed", None)
    assert stock(db, tea) == 5
    assert mails(data_dir) == []
    assert "paid after it was closed" in caplog.text


def test_the_confirmation_email_is_saved_with_everything(
    client: TestClient, db: sqlite3.Connection, data_dir: Path
) -> None:
    tea = product(db, "Sencha", price=110)
    pot = product(db, "Pot", price=900, kind="teaware")
    placed = client.post("/api/orders", json=order([line(tea, 2), ware(pot)], 1219)).json()
    assert mails(data_dir) == []

    finish(client, placed, "paid")

    [mail] = mails(data_dir)
    assert mail["To"] == "jana@example.com"
    assert "1001" in mail["Subject"]
    body = mail.get_content()
    for part in (
        "order 1001",
        "- Sencha, 100 g: 2 x 110 CZK = 220 CZK",
        "- Pot: 1 x 900 CZK = 900 CZK",
        "Shipping: 99 CZK",
        "Total: 1,219 CZK",
        "Jana Nováková\nDlouhá 12\n602 00 Brno\nCzechia",
    ):
        assert part in body
    assert [p.suffix for p in (data_dir / "mail").iterdir()] == [".eml"]


def test_results_arriving_at_once_send_exactly_one_email(
    client: TestClient, db: sqlite3.Connection, data_dir: Path
) -> None:
    placed, _ = place(client, db)
    together = Barrier(6, timeout=5)

    def pay(_: int) -> str:
        together.wait()
        return finish(client, placed, "paid")

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(pay, range(6)))

    assert len(mails(data_dir)) == 1


class BrokenMailer:
    def send(self, message: EmailMessage) -> None:
        raise OSError("disk full")


def test_a_failed_email_leaves_the_order_paid_and_is_logged(
    data_dir: Path, web_dir: Path, caplog: pytest.LogCaptureFixture
) -> None:
    with TestClient(create_app(data_dir, web_dir, mailer=BrokenMailer())) as client:
        db = sqlite3.connect(data_dir / "kettlebird.db", isolation_level=None)
        placed, _ = place(client, db)
        finish(client, placed, "paid")
        assert seen(client, placed)["status"] == "paid"
        db.close()
    assert "The confirmation email of order 1001 was not sent" in caplog.text
    assert "disk full" in caplog.text


def test_a_store_made_before_payment_keeps_its_orders(data_dir: Path, web_dir: Path) -> None:
    from kettlebird.db import ORDER_SCHEMA, SCHEMA, SCHEMA_VERSION

    data_dir.mkdir()
    old = sqlite3.connect(data_dir / "kettlebird.db", isolation_level=None)
    for statement in (*SCHEMA, *ORDER_SCHEMA):
        old.execute(statement)
    old.execute(
        "INSERT INTO orders (token, status, name, street, city, postcode, email, shipping_czk,"
        " total_czk, created_at, terms_accepted_at)"
        " VALUES ('t', 'paid', 'n', 's', 'c', '60200', 'a@b.cz', 99, 99, 'x', 'x')"
    )
    old.execute("PRAGMA user_version = 2")

    with TestClient(create_app(data_dir, web_dir)) as client:
        assert client.get("/api/orders/t").json()["status"] == "paid"
    assert old.execute("PRAGMA user_version").fetchone() == (SCHEMA_VERSION,)
    old.close()


def test_a_result_other_than_the_three_is_refused(
    client: TestClient, db: sqlite3.Connection
) -> None:
    placed, _ = place(client, db)
    assert client.post(f"{placed['payment_url']}/refunded").status_code == 422
    assert seen(client, placed)["status"] == "awaiting_payment"
