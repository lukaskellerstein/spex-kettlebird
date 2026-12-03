"""SC-006: nothing in the back office is reachable without an owner sign-in."""

import re

import pytest
from django.urls import URLResolver, get_resolver

from office.middleware import is_open_path


def _office_paths():
    """Every /office/ route in the URLconf, with converters filled with sample values."""
    samples = {"uidb64": "abc", "token": "tok", "pk": "1"}
    found = []

    def walk(patterns, prefix):
        for p in patterns:
            route = prefix + str(p.pattern)
            if isinstance(p, URLResolver):
                walk(p.url_patterns, route)
            else:
                path = re.sub(r"<(?:\w+:)?(\w+)>", lambda m: samples.get(m.group(1), "1"), route)
                found.append("/" + path)

    walk(get_resolver().url_patterns, "")
    return sorted(p for p in found if p.startswith("/office/"))


OFFICE_PATHS = _office_paths()
OPEN = [p for p in OFFICE_PATHS if is_open_path(p)]
CLOSED = [p for p in OFFICE_PATHS if not is_open_path(p)]


def test_only_login_and_reset_routes_are_open():
    assert sorted(OPEN) == sorted(
        [
            "/office/login/",
            "/office/password-reset/",
            "/office/password-reset/done/",
            "/office/password-reset/complete/",
            "/office/password-reset/abc/tok/",
        ]
    )
    assert "/office/" in CLOSED
    assert "/office/products/" in CLOSED


@pytest.mark.django_db
@pytest.mark.parametrize("path", CLOSED + ["/office/does-not-exist/", "/office"])
def test_signed_out_get_redirects_to_login(client, path):
    response = client.get(path)
    assert response.status_code == 302
    assert response["Location"] == "/office/login/"


@pytest.mark.django_db
@pytest.mark.parametrize("path", CLOSED + ["/office/does-not-exist/"])
def test_signed_out_post_is_refused(client, path):
    response = client.post(path, {"x": "1"})
    assert response.status_code == 403
    assert b"Sign in" in response.content or response.content == b"Sign in required."


@pytest.mark.django_db
@pytest.mark.parametrize("path", ["/office/login/", "/office/password-reset/"])
def test_open_routes_render(client, path):
    assert client.get(path).status_code == 200


@pytest.mark.django_db
def test_inactive_owner_is_refused(client, owner):
    client.force_login(owner)
    owner.is_active = False
    owner.save()
    assert client.get("/office/").status_code == 302


@pytest.mark.django_db
def test_signed_in_owner_reaches_back_office(owner_client):
    assert owner_client.get("/office/").status_code == 200


@pytest.mark.django_db
def test_sign_in_and_out(client, owner):
    response = client.post(
        "/office/login/", {"username": "owner@example.com", "password": "correct-horse-battery"}
    )
    assert response.status_code == 302
    assert response["Location"] == "/office/"  # lands on the back office, not a 404
    assert client.get("/office/").status_code == 200
    client.post("/office/logout/")
    assert client.get("/office/").status_code == 302


@pytest.mark.django_db
def test_repeated_wrong_sign_ins_stay_refused(client, owner, settings):
    settings.LOGIN_MAX_FAILURES = 3
    for _ in range(3):
        r = client.post("/office/login/", {"username": "owner@example.com", "password": "nope"})
        assert r.status_code == 200
    # Now even the right password is refused.
    r = client.post(
        "/office/login/", {"username": "owner@example.com", "password": "correct-horse-battery"}
    )
    assert r.status_code == 429
    assert client.get("/office/").status_code == 302
