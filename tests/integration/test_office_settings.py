import pytest

from shop.models import Order, ShopSettings

PASSWORD = "correct-horse-battery"


@pytest.mark.django_db
def test_shipping_charge_change_applies_to_next_checkout(
    owner_client, client, make_product, fake_stripe
):
    assert ShopSettings.load().shipping_charge == 500  # placeholder default
    r = owner_client.post(
        "/office/settings/", {"shipping_charge": "7.25", "terms_text": "", "privacy_text": ""}
    )
    assert r.status_code == 302
    assert ShopSettings.load().shipping_charge == 725

    tea = make_product(price=1000)
    client.post("/basket/add/", {"product_id": tea.pk, "quantity": 1})
    page = client.get("/checkout/")
    assert page.context["shipping"] == 725 and page.context["total"] == 1725
    client.post(
        "/checkout/pay/",
        {
            "name": "A B",
            "address": "Some street 1, Town",
            "country": "Czechia",
            "email": "a@example.com",
            "expected_total": 1725,
        },
    )
    order = Order.objects.get()
    assert (order.shipping, order.total) == (725, 1725)


@pytest.mark.django_db
@pytest.mark.parametrize("value", ["-1", "-0.01", "abc", "1.999", ""])
def test_invalid_shipping_charge_is_refused(owner_client, value):
    r = owner_client.post(
        "/office/settings/", {"shipping_charge": value, "terms_text": "", "privacy_text": ""}
    )
    assert r.status_code == 200
    assert ShopSettings.load().shipping_charge == 500


@pytest.mark.django_db
def test_zero_shipping_is_allowed(owner_client):
    owner_client.post("/office/settings/", {"shipping_charge": "0", "terms_text": "", "privacy_text": ""})
    assert ShopSettings.load().shipping_charge == 0


@pytest.mark.django_db
def test_legal_texts_are_editable_and_shown(owner_client, client):
    owner_client.post(
        "/office/settings/",
        {"shipping_charge": "5.00", "terms_text": "Terms v2", "privacy_text": "Privacy v2"},
    )
    assert b"Terms v2" in client.get("/legal/terms/").content
    assert b"Privacy v2" in client.get("/legal/privacy/").content
    assert "Terms v2" in owner_client.get("/office/settings/").content.decode()


@pytest.mark.django_db
def test_owner_changes_own_email_and_password(client, owner):
    client.force_login(owner)
    r = client.post(
        "/office/account/",
        {
            "email": "NEW@example.com",
            "current_password": PASSWORD,
            "new_password": "an-even-better-passphrase",
            "new_password_again": "an-even-better-passphrase",
        },
    )
    assert r.status_code == 302
    owner.refresh_from_db()
    assert owner.email == "new@example.com"
    assert client.get("/office/").status_code == 200  # still signed in here

    # the old password stops working, the new one works
    from django.test import Client

    other = Client()
    assert other.post("/office/login/", {"username": "new@example.com", "password": PASSWORD}).status_code == 200
    assert other.get("/office/").status_code == 302
    ok = other.post(
        "/office/login/", {"username": "new@example.com", "password": "an-even-better-passphrase"}
    )
    assert ok.status_code == 302 and other.get("/office/").status_code == 200


@pytest.mark.django_db
def test_account_changes_need_the_current_password(client, owner):
    client.force_login(owner)
    r = client.post(
        "/office/account/",
        {"email": "owner@example.com", "current_password": "wrong", "new_password": "an-even-better-passphrase",
         "new_password_again": "an-even-better-passphrase"},
    )
    assert r.status_code == 200 and "current password" in r.content.decode()
    owner.refresh_from_db()
    assert owner.check_password(PASSWORD)


@pytest.mark.django_db
def test_account_rejects_mismatch_weak_and_duplicate(client, owner, make_owner):
    make_owner("taken@example.com")
    client.force_login(owner)
    base = {"email": "owner@example.com", "current_password": PASSWORD}
    assert "do not match" in client.post(
        "/office/account/", {**base, "new_password": "an-even-better-passphrase", "new_password_again": "other"}
    ).content.decode()
    assert "too short" in client.post(
        "/office/account/", {**base, "new_password": "short", "new_password_again": "short"}
    ).content.decode()
    assert "already used" in client.post(
        "/office/account/", {**base, "email": "taken@example.com"}
    ).content.decode()
    owner.refresh_from_db()
    assert owner.email == "owner@example.com" and owner.check_password(PASSWORD)


@pytest.mark.django_db
def test_password_reset_email_is_sent(client, owner):
    from django.core import mail

    r = client.post("/office/password-reset/", {"email": "owner@example.com"})
    assert r.status_code == 302
    assert len(mail.outbox) == 1 and "/office/password-reset/" in mail.outbox[0].body
    # an unknown address reveals nothing and sends nothing
    client.post("/office/password-reset/", {"email": "nobody@example.com"})
    assert len(mail.outbox) == 1


@pytest.mark.django_db
def test_password_reset_link_works_end_to_end(client, owner):
    from django.core import mail

    client.post("/office/password-reset/", {"email": "owner@example.com"})
    link = [w for w in mail.outbox[0].body.split() if "/office/password-reset/" in w][0]
    path = "/" + link.split("://", 1)[1].split("/", 1)[1]
    page = client.get(path, follow=True)
    assert page.status_code == 200 and "Choose a new password" in page.content.decode()
    done = client.post(
        page.request["PATH_INFO"],
        {"new_password1": "fresh-passphrase-123", "new_password2": "fresh-passphrase-123"},
    )
    assert done.status_code == 302
    owner.refresh_from_db()
    assert owner.check_password("fresh-passphrase-123")
