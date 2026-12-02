"""The two owners of the store: first setup, sign-in, sign-out and who is signed in.

Only the emails in the settings can ever have an account.
"""

import hashlib
import os
import re
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import Field

from kettlebird.db import connect
from kettlebird.orders import EMAIL_PATTERN, Strict, now_utc

COOKIE = "kettlebird_office"
SIGNED_IN_FOR = timedelta(hours=12)
PASSWORD_MIN = 12
PASSWORD_MAX = 200

# scrypt, with the cost that OWASP gives for 16 MiB of memory.
_N, _R, _P = 2**14, 8, 5


@dataclass(frozen=True)
class Settings:
    emails: frozenset[str]
    setup_code: str


def settings_from_env() -> Settings:
    listed = os.environ.get("KETTLEBIRD_OWNER_EMAILS", "")
    emails = [email.strip().lower() for email in listed.split(",") if email.strip()]
    setup_code = os.environ.get("KETTLEBIRD_SETUP_CODE", "").strip()
    required = {"KETTLEBIRD_OWNER_EMAILS": emails, "KETTLEBIRD_SETUP_CODE": setup_code}
    missing = [name for name, value in required.items() if not value]
    if missing:
        raise RuntimeError(
            f"Missing required settings: {', '.join(missing)}. See README.md, or DEPLOY.md."
        )
    if not (
        len(emails) == len(set(emails)) == 2
        and all(re.fullmatch(EMAIL_PATTERN, email) for email in emails)
    ):
        raise RuntimeError(
            "KETTLEBIRD_OWNER_EMAILS must be two different email addresses with a comma between"
        )
    return Settings(frozenset(emails), setup_code)


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${_N}${_R}${_P}${salt.hex()}${_scrypt(password, salt, _N, _R, _P).hex()}"


def _matches(password: str, stored: str) -> bool:
    _, n, r, p, salt, digest = stored.split("$")
    found = _scrypt(password, bytes.fromhex(salt), int(n), int(r), int(p))
    return secrets.compare_digest(found, bytes.fromhex(digest))


# Checked when there is no account, so that the answer takes as long as for a wrong password.
_NOBODY = hash_password(secrets.token_urlsafe(32))


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _oldest_session() -> str:
    return (datetime.now(UTC) - SIGNED_IN_FOR).isoformat(timespec="seconds")


def signed_in(data_dir: Path, settings: Settings, request: Request) -> str | None:
    """The email of the owner who made the request, or None."""
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    with connect(data_dir) as db:
        row = db.execute(
            "SELECT email FROM sessions WHERE token_hash = ? AND created_at > ?",
            (_token_hash(token), _oldest_session()),
        ).fetchone()
    # An email taken out of the settings is no longer an owner.
    if row is None or row["email"] not in settings.emails:
        return None
    return str(row["email"])


def forget_session(data_dir: Path, request: Request) -> None:
    with connect(data_dir) as db:
        db.execute(
            "DELETE FROM sessions WHERE token_hash = ?",
            (_token_hash(request.cookies.get(COOKIE, "")),),
        )


def _sign_in(data_dir: Path, email: str, request: Request, response: Response) -> None:
    token = secrets.token_urlsafe(32)
    with connect(data_dir) as db:
        db.execute("DELETE FROM sessions WHERE created_at <= ?", (_oldest_session(),))
        db.execute(
            "INSERT INTO sessions (token_hash, email, created_at) VALUES (?, ?, ?)",
            (_token_hash(token), email, now_utc()),
        )
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(SIGNED_IN_FOR.total_seconds()),
        httponly=True,
        samesite="strict",
        secure=request.url.scheme == "https",
    )


Address = Annotated[str, Field(max_length=254)]


class SetupIn(Strict):
    email: Address
    code: Annotated[str, Field(max_length=200)]
    password: Annotated[str, Field(min_length=PASSWORD_MIN, max_length=PASSWORD_MAX)]


class SignInIn(Strict):
    email: Address
    password: Annotated[str, Field(max_length=PASSWORD_MAX)]


def router(data_dir: Path, settings: Settings) -> APIRouter:
    """The only back office calls that need no signed-in owner: the ways in."""
    api = APIRouter(prefix="/api/office")

    @api.post("/setup", status_code=204)
    def set_up(setup: SetupIn, request: Request, response: Response) -> None:
        email = setup.email.strip().lower()
        right_code = secrets.compare_digest(
            setup.code.strip().encode(), settings.setup_code.encode()
        )
        # One answer for both, so that it tells nobody which emails are the owners'.
        if not right_code or email not in settings.emails:
            raise HTTPException(status_code=403, detail="Setup refused")
        password_hash = hash_password(setup.password)
        with connect(data_dir) as db:
            # The email is the key, so of two setups at once only one gets in.
            created = db.execute(
                "INSERT INTO owners (email, password_hash, created_at) VALUES (?, ?, ?)"
                " ON CONFLICT (email) DO NOTHING",
                (email, password_hash, now_utc()),
            ).rowcount
        if not created:
            raise HTTPException(status_code=409, detail="This owner is already set up")
        _sign_in(data_dir, email, request, response)

    @api.post("/sign-in", status_code=204)
    def sign_in(credentials: SignInIn, request: Request, response: Response) -> None:
        email = credentials.email.strip().lower()
        with connect(data_dir) as db:
            row = db.execute(
                "SELECT password_hash FROM owners WHERE email = ?",
                (email if email in settings.emails else None,),
            ).fetchone()
        right = _matches(credentials.password, row["password_hash"] if row else _NOBODY)
        if row is None or not right:
            raise HTTPException(status_code=401, detail="Wrong email or password")
        _sign_in(data_dir, email, request, response)

    return api
