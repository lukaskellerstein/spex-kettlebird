import tarfile

import pytest
from conftest import HEADERS, PASSWORD, checkout, cup, pay, picture, publish, stock_of, tea
from fastapi.testclient import TestClient

from kettlebird.cli import backup
from kettlebird.errors import ShopError


def test_every_back_office_address_needs_sign_in(app):
    anonymous = TestClient(app, headers=HEADERS)
    checked = 0
    for path, operations in _admin_routes(app):
        for method in operations:
            response = anonymous.request(method, path.replace("{product_id}", "1").replace("{order_id}", "1"), json={})
            assert response.status_code == 401, (method, path, response.status_code)
            checked += 1
    assert checked >= 9


def _admin_routes(app):
    from kettlebird.api import admin

    return [(r.path, r.methods) for r in admin.private.routes]


def test_changes_need_the_custom_header(app, admin):
    forged = TestClient(app, cookies=admin.cookies)
    assert forged.post("/api/admin/products", json=tea()).status_code == 403


def test_only_two_owners_and_decent_passwords(app):
    auth = app.state.auth
    with pytest.raises(ShopError, match="password_too_short"):
        auth.add_owner("a@example.cz", "short")
    auth.add_owner("a@example.cz", PASSWORD)
    auth.add_owner("b@example.cz", PASSWORD)
    with pytest.raises(ShopError, match="owners_full"):
        auth.add_owner("c@example.cz", PASSWORD)


def test_cookie_flags_logout_and_password_reset(app, admin):
    response = TestClient(app, headers=HEADERS).post(
        "/api/admin/login", json={"email": "EVA@example.cz", "password": PASSWORD}
    )
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert admin.get("/api/admin/me").json() == {"email": "eva@example.cz"}
    app.state.auth.set_password("eva@example.cz", "another long password")
    assert admin.get("/api/admin/me").status_code == 401
    admin.post("/api/admin/login", json={"email": "eva@example.cz", "password": "another long password"})
    stolen = dict(admin.cookies)
    admin.post("/api/admin/logout")
    assert TestClient(app, cookies=stolen).get("/api/admin/me").status_code == 401


def test_password_guessing_is_slowed(app):
    app.state.auth.add_owner("eva@example.cz", PASSWORD)
    client = TestClient(app, headers=HEADERS)
    codes = [
        client.post("/api/admin/login", json={"email": "eva@example.cz", "password": "wrong-guess"}).status_code
        for _ in range(11)
    ]
    assert codes == [401] * 10 + [429]


def test_new_product_is_hidden_until_it_has_a_photo(admin):
    product_id = admin.post("/api/admin/products", json=tea()).json()["id"]
    assert admin.get(f"/api/admin/products/{product_id}").json()["hidden"] is True
    response = admin.post(f"/api/admin/products/{product_id}/visibility", json={"hidden": False})
    assert response.json() == {"error": "photo_required"}


def test_sizes_follow_the_kind(admin):
    wrong = {**cup(), "kind": "green"}
    assert admin.post("/api/admin/products", json=wrong).json() == {"error": "wrong_sizes"}
    wrong = {**tea(), "kind": "teapot"}
    assert admin.post("/api/admin/products", json=wrong).json() == {"error": "wrong_sizes"}
    product = publish(admin, tea())
    response = admin.put(f"/api/admin/products/{product['id']}", json=cup())
    assert response.json() == {"error": "kind_change_not_allowed"}


def test_photo_must_be_a_real_image_and_old_file_goes(admin, settings):
    product = publish(admin, tea())
    url = f"/api/admin/products/{product['id']}/photo"
    bad = admin.post(url, files={"file": ("x.jpg", b"<svg onload=alert(1)>", "image/jpeg")})
    assert bad.json() == {"error": "photo_invalid"}
    assert admin.post(url, files={"file": ("b.webp", picture("WEBP", (3000, 2000)), "image/webp")}).status_code == 200
    assert len(list(settings.photo_dir.iterdir())) == 1


def edit(product, stock, was, price=9500):
    body = tea(price=price)
    for variant in body["variants"]:
        variant["stock"], variant["stock_was"] = stock, was
    return body


def test_old_edit_form_cannot_overwrite_stock(client, admin):
    product = publish(admin, tea(stock=5))
    url = f"/api/admin/products/{product['id']}"
    checkout(client, [(product["variants"][0]["id"], 2)])  # sold while the form is open

    # Price change only: the stock field was not touched, so the live number stays.
    assert admin.put(url, json=edit(product, stock=5, was=5)).status_code == 200
    assert stock_of(admin, product["id"]) == 3
    # Stock typed over a number that is no longer true: refused, nothing saved.
    response = admin.put(url, json=edit(product, stock=9, was=5, price=100))
    assert response.json() == {"error": "stock_changed"}
    assert admin.get(url).json()["variants"][0]["price"] == 9500


def test_orders_are_listed_and_shipped(client, admin):
    product = publish(admin, tea())
    unpaid = checkout(client, [(product["variants"][0]["id"], 1)]).json()
    assert admin.get("/api/admin/orders").json() == []
    placed = checkout(client, [(product["variants"][1]["id"], 1)]).json()
    pay(client, placed)
    [order] = admin.get("/api/admin/orders").json()
    assert (order["name"], order["postcode"], order["items"][0]["size_g"]) == ("Jana Nováková", "602 00", 100)

    # Later edits do not rewrite what was ordered.
    admin.put(f"/api/admin/products/{product['id']}", json=tea(name="Nové jméno", price=1))
    assert admin.get("/api/admin/orders").json()[0]["items"][0]["unit_price"] == 17800

    assert admin.post(f"/api/admin/orders/{order['id']}/ship").status_code == 200
    assert admin.post(f"/api/admin/orders/{order['id']}/ship").status_code == 200
    assert admin.get("/api/admin/orders").json() == []
    assert admin.get("/api/admin/orders?status=shipped").json()[0]["id"] == order["id"]
    unpaid_id = client.get(f"/api/orders/{unpaid['order_token']}").json()["number"]
    assert admin.post(f"/api/admin/orders/{unpaid_id}/ship").json() == {"error": "order_not_paid"}


def test_backup_holds_database_and_photos(admin, settings, tmp_path):
    publish(admin, tea())
    with tarfile.open(backup(settings, tmp_path / "backups")) as tar:
        names = tar.getnames()
    assert "kettlebird.db" in names and any(n.startswith("photos/") and n.endswith(".jpg") for n in names)
