import sqlite3
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from conftest import OWNERS, SETUP_CODE
from fastapi.testclient import TestClient
from test_orders import CUSTOMER, line, order, product, ware
from test_payment import finish, mails, place

from kettlebird import reset_password
from kettlebird.main import create_app

EVA, PETR = OWNERS
PASSWORD = "a long green password"


def set_up(
    client: TestClient, email: str = EVA, code: str = SETUP_CODE, password: str = PASSWORD
) -> int:
    body = {"email": email, "code": code, "password": password}
    return int(client.post("/api/office/setup", json=body).status_code)


def sign_in(client: TestClient, email: str = EVA, password: str = PASSWORD) -> int:
    body = {"email": email, "password": password}
    return int(client.post("/api/office/sign-in", json=body).status_code)


def accounts(db: sqlite3.Connection) -> list[str]:
    return [email for (email,) in db.execute("SELECT email FROM owners ORDER BY email")]


@pytest.fixture
def owner(client: TestClient) -> Iterator[TestClient]:
    """The store's client, signed in."""
    assert set_up(client) == 204
    yield client


def test_each_of_the_two_owners_sets_a_password_once(
    client: TestClient, db: sqlite3.Connection
) -> None:
    assert set_up(client, EVA) == 204
    assert set_up(client, f"  {PETR.upper()} ", password="petr's own password") == 204
    assert accounts(db) == sorted(OWNERS)

    assert set_up(client, EVA, password="another long password") == 409
    client.cookies.clear()
    assert sign_in(client, EVA, "another long password") == 401
    assert sign_in(client, EVA) == 204
    assert sign_in(client, PETR, "petr's own password") == 204


@pytest.mark.parametrize(
    "email, code",
    [("stranger@example.com", SETUP_CODE), (EVA, "wrong-code"), (EVA, "")],
)
def test_setup_is_refused_for_another_email_or_a_wrong_code(
    client: TestClient, db: sqlite3.Connection, email: str, code: str
) -> None:
    assert set_up(client, email, code) == 403
    assert accounts(db) == []
    assert not client.cookies


@pytest.mark.parametrize("name", ["KETTLEBIRD_SETUP_CODE", "KETTLEBIRD_OWNER_EMAILS"])
def test_setup_is_refused_when_a_setting_is_missing(
    data_dir: Path, web_dir: Path, monkeypatch: pytest.MonkeyPatch, name: str
) -> None:
    monkeypatch.delenv(name)
    with TestClient(create_app(data_dir=data_dir, web_dir=web_dir)) as client:
        for code in ("", "   ", SETUP_CODE):
            assert set_up(client, code=code) == 403


@pytest.mark.parametrize("emails", [EVA, f"{EVA},{EVA}", f"{EVA},{PETR},x@example.com", "a,b"])
def test_the_store_does_not_start_unless_the_settings_name_two_owners(
    data_dir: Path, web_dir: Path, monkeypatch: pytest.MonkeyPatch, emails: str
) -> None:
    monkeypatch.setenv("KETTLEBIRD_OWNER_EMAILS", emails)
    with pytest.raises(RuntimeError, match="KETTLEBIRD_OWNER_EMAILS"):
        create_app(data_dir=data_dir, web_dir=web_dir)


def test_a_short_password_is_refused(client: TestClient, db: sqlite3.Connection) -> None:
    assert set_up(client, password="elevenchars") == 422
    assert accounts(db) == []


def test_passwords_and_sessions_are_stored_only_as_hashes(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    assert set_up(owner, PETR) == 204
    dump = "\n".join(db.iterdump())
    assert PASSWORD not in dump
    assert owner.cookies["kettlebird_office"] not in dump
    first, second = [h for (h,) in db.execute("SELECT password_hash FROM owners")]
    # Salted: the same password gives two different hashes.
    assert first.startswith("scrypt$") and first != second


def test_an_owner_signs_in_and_out(client: TestClient) -> None:
    assert set_up(client) == 204
    client.cookies.clear()

    response = client.post("/api/office/sign-in", json={"email": EVA, "password": PASSWORD})
    cookie = response.headers["set-cookie"].lower()
    assert response.status_code == 204
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert client.get("/api/office/orders").status_code == 200
    token = client.cookies["kettlebird_office"]

    assert client.post("/api/office/sign-out").status_code == 204
    assert client.get("/api/office/orders").status_code == 401
    # The old cookie is dead, not only dropped by the browser.
    client.cookies.set("kettlebird_office", token)
    assert client.get("/api/office/orders").status_code == 401


def test_a_wrong_email_and_a_wrong_password_get_the_same_refusal(client: TestClient) -> None:
    assert set_up(client) == 204
    client.cookies.clear()
    answers = [
        client.post("/api/office/sign-in", json={"email": email, "password": password})
        for email, password in [
            (EVA, "not the password"),
            (PETR, PASSWORD),
            ("stranger@example.com", PASSWORD),
        ]
    ]
    assert {(a.status_code, a.text) for a in answers} == {
        (401, '{"detail":"Wrong email or password"}')
    }
    assert not client.cookies


def office_calls(client: TestClient) -> list[tuple[str, str]]:
    paths = client.app.openapi()["paths"]  # type: ignore[attr-defined]
    return [
        (method, path.replace("{number}", "1001").replace("{product_id}", "1"))
        for path, methods in paths.items()
        if path.startswith("/api/office/")
        and path not in ("/api/office/setup", "/api/office/sign-in")
        for method in methods
    ]


@pytest.mark.parametrize("cookie", [None, "made-up-session"])
def test_every_back_office_call_is_refused_without_a_session(
    client: TestClient, db: sqlite3.Connection, cookie: str | None
) -> None:
    placed, _ = place(client, db)
    finish(client, placed, "paid")
    if cookie:
        client.cookies.set("kettlebird_office", cookie)

    calls = office_calls(client)

    assert len(calls) == 10
    for method, path in calls:
        response = client.request(method, path)
        assert response.status_code == 401, path
        assert CUSTOMER["email"] not in response.text
    assert db.execute("SELECT status FROM orders").fetchone() == ("paid",)


@pytest.mark.parametrize("path", ["/office", "/office/", "/office/orders/1001", "/office/other"])
def test_back_office_pages_send_a_visitor_to_sign_in(client: TestClient, path: str) -> None:
    response = client.get(path, follow_redirects=False)
    assert (response.status_code, response.headers["location"]) == (303, "/office/sign-in")
    assert set_up(client) == 204
    assert client.get(path, follow_redirects=False).status_code == 200


@pytest.mark.parametrize("path", ["/office/sign-in", "/office/setup"])
def test_sign_in_and_setup_pages_are_open(client: TestClient, path: str) -> None:
    assert client.get(path, follow_redirects=False).status_code == 200


def test_there_is_no_sign_up(client: TestClient) -> None:
    paths = client.app.openapi()["paths"]  # type: ignore[attr-defined]
    assert not [p for p in paths if "sign-up" in p or "register" in p or "signup" in p]


def test_a_session_ends_after_12_hours(owner: TestClient, db: sqlite3.Connection) -> None:
    db.execute("UPDATE sessions SET created_at = '2020-01-01T00:00:00+00:00'")
    assert owner.get("/api/office/orders").status_code == 401


def test_an_email_taken_out_of_the_settings_loses_access(
    owner: TestClient, data_dir: Path, web_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("KETTLEBIRD_OWNER_EMAILS", f"{PETR},new@example.com")
    with TestClient(create_app(data_dir=data_dir, web_dir=web_dir)) as later:
        later.cookies.set("kettlebird_office", owner.cookies["kettlebird_office"])
        assert later.get("/api/office/orders").status_code == 401
        assert sign_in(later) == 401


def reset(
    monkeypatch: pytest.MonkeyPatch, data_dir: Path, email: str, *typed: str
) -> str | None:
    answers = iter(typed)
    monkeypatch.setenv("KETTLEBIRD_DATA_DIR", str(data_dir))
    monkeypatch.setattr(reset_password, "getpass", lambda prompt: next(answers))
    return reset_password.main([email])


def test_the_command_resets_a_password_and_signs_the_owner_out(
    owner: TestClient, db: sqlite3.Connection, data_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    new = "a brand new password"

    assert reset(monkeypatch, data_dir, EVA.upper(), new, new) is None

    assert owner.get("/api/office/orders").status_code == 401
    assert sign_in(owner) == 401
    assert sign_in(owner, password=new) == 204
    assert new not in "\n".join(db.iterdump())


@pytest.mark.parametrize(
    "email, typed",
    [
        (PETR, ()),
        ("stranger@example.com", ()),
        (EVA, ("short",)),
        (EVA, ("a brand new password", "a different password")),
    ],
)
def test_the_reset_command_creates_no_account_and_refuses_bad_input(
    owner: TestClient,
    db: sqlite3.Connection,
    data_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
    email: str,
    typed: tuple[str, ...],
) -> None:
    assert reset(monkeypatch, data_dir, email, *typed)
    assert accounts(db) == [EVA]
    assert sign_in(owner) == 204


def test_the_reset_command_does_not_make_a_new_database(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert reset(monkeypatch, tmp_path, EVA)
    assert list(tmp_path.iterdir()) == []


def new_orders(client: TestClient) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = client.get("/api/office/orders").json()["orders"]
    return found


def test_the_new_list_has_paid_unshipped_orders_only(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    placed = [place(owner, db)[0] for _ in range(4)]
    paid, unpaid, failed, shipped = placed
    finish(owner, paid, "paid")
    finish(owner, failed, "failed")
    finish(owner, shipped, "paid")
    assert owner.post(f"/api/office/orders/{shipped['number']}/shipped").status_code == 200

    [only] = new_orders(owner)

    assert (only["number"], only["name"], only["total_czk"]) == (
        paid["number"], CUSTOMER["name"], 319,
    )
    assert owner.get(f"/api/office/orders/{unpaid['number']}").status_code == 404
    assert owner.get(f"/api/office/orders/{failed['number']}").status_code == 404


def test_an_order_shows_customer_lines_shipping_and_total(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    placed, _ = place(owner, db)
    finish(owner, placed, "paid")

    response = owner.get(f"/api/office/orders/{placed['number']}")

    shown = response.json()
    assert response.headers["cache-control"] == "no-store"
    assert [shown[k] for k in ("name", "street", "city", "postcode", "email")] == [
        CUSTOMER["name"], CUSTOMER["street"], CUSTOMER["city"], "60200", CUSTOMER["email"],
    ]
    assert shown["lines"] == [
        {"name": "Sencha", "size_g": 100, "unit_price_czk": 110, "quantity": 2}
    ]
    assert (shown["shipping_czk"], shown["total_czk"], shown["shipped_at"]) == (99, 319, None)
    assert owner.get("/api/office/orders/999999").status_code == 404


def test_marking_shipped_records_the_time_once_and_clears_the_new_list(
    owner: TestClient, db: sqlite3.Connection
) -> None:
    placed, _ = place(owner, db)
    finish(owner, placed, "paid")
    url = f"/api/office/orders/{placed['number']}/shipped"

    shipped = owner.post(url).json()

    assert shipped["status"] == "shipped"
    assert datetime.fromisoformat(shipped["shipped_at"]).tzinfo
    assert new_orders(owner) == []
    assert owner.get(f"/api/orders/{placed['token']}").json()["status"] == "shipped"
    db.execute("UPDATE orders SET shipped_at = '2020-01-01T00:00:00+00:00'")
    assert owner.post(url).json()["shipped_at"] == "2020-01-01T00:00:00+00:00"


@pytest.mark.parametrize("outcome", [None, "failed"])
def test_an_unpaid_order_cannot_be_marked_shipped(
    owner: TestClient, db: sqlite3.Connection, outcome: str | None
) -> None:
    placed, _ = place(owner, db)
    if outcome:
        finish(owner, placed, outcome)
    before = db.execute("SELECT status, shipped_at FROM orders").fetchone()

    assert owner.post(f"/api/office/orders/{placed['number']}/shipped").status_code == 409
    assert db.execute("SELECT status, shipped_at FROM orders").fetchone() == before
    assert owner.post("/api/office/orders/999999/shipped").status_code == 404


def test_back_office_and_email_show_the_size_of_a_tea_and_none_for_teaware(
    client: TestClient, db: sqlite3.Connection, data_dir: Path
) -> None:
    tea = product(db, "Sencha", price=110)
    db.execute(
        "INSERT INTO variants (product_id, size_g, price_czk, stock) VALUES (?, 250, 250, 2)",
        (tea,),
    )
    pot = product(db, "Pot", price=900, kind="teaware")
    lines = [line(tea), line(tea, size=250), ware(pot)]
    placed = client.post("/api/orders", json=order(lines, 1359)).json()
    finish(client, placed, "paid")

    [mail] = mails(data_dir)
    text = mail.get_content()
    assert "- Sencha, 100 g: 1 x 110 CZK" in text
    assert "- Sencha, 250 g: 1 x 250 CZK" in text
    assert "- Pot: 1 x 900 CZK" in text
    assert set_up(client) == 204
    shown = client.get(f"/api/office/orders/{placed['number']}").json()
    assert [(x["name"], x["size_g"]) for x in shown["lines"]] == [
        ("Sencha", 100),
        ("Sencha", 250),
        ("Pot", None),
    ]
