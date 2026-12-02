"""The two owner accounts: first setup, sign-in, sign-out."""

import hashlib
import hmac
import secrets
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, StringConstraints

from .db import Database

COOKIE = "kettlebird_owner"
SESSION_SECONDS = 12 * 60 * 60

router = APIRouter(prefix="/api/auth")

Username = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=2, max_length=50)
]
Password = Annotated[str, Field(min_length=10, max_length=200)]


class Account(BaseModel):
    username: Username
    password: Password


class Setup(BaseModel):
    code: str
    accounts: list[Account] = Field(min_length=2, max_length=2)


class Login(BaseModel):
    username: str = Field(max_length=50)
    password: str = Field(max_length=200)


class Status(BaseModel):
    setup_needed: bool
    username: str | None


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}${digest.hex()}"


def password_matches(password: str, stored: str) -> bool:
    salt = bytes.fromhex(stored.split("$")[0])
    return hmac.compare_digest(hash_password(password, salt), stored)


# Checked for unknown names too, so the answer takes the same time.
_NOBODY = hash_password(secrets.token_hex())


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _owner(request: Request) -> str | None:
    db: Database = request.app.state.db
    with db.connect() as conn:
        row = conn.execute(
            "SELECT o.username FROM sessions s JOIN owners o ON o.id = s.owner_id "
            "WHERE s.token_hash = ? AND s.expires_at > ?",
            (_token_hash(request.cookies.get(COOKIE, "")), request.app.state.clock()),
        ).fetchone()
    return str(row["username"]) if row else None


def require_owner(request: Request) -> None:
    if _owner(request) is None:
        raise HTTPException(401, "Please sign in")


@router.get("/status")
def status(request: Request) -> Status:
    db: Database = request.app.state.db
    with db.connect() as conn:
        count = conn.execute("SELECT count(*) FROM owners").fetchone()[0]
    return Status(setup_needed=count == 0, username=_owner(request))


@router.post("/setup", status_code=201)
def setup(body: Setup, request: Request) -> dict[str, str]:
    db: Database = request.app.state.db
    code: str = request.app.state.setup_code
    if body.accounts[0].username == body.accounts[1].username:
        raise HTTPException(422, "The two user names must differ")
    # Hashed before taking the write lock, because hashing is slow on purpose.
    accounts = [(a.username, hash_password(a.password)) for a in body.accounts]
    with db.connect(write=True) as conn:
        if conn.execute("SELECT 1 FROM owners").fetchone():
            raise HTTPException(409, "Setup is already done")
        if not code:
            raise HTTPException(403, "No setup code is configured on the server")
        if not hmac.compare_digest(body.code.encode(), code.encode()):
            raise HTTPException(403, "Wrong setup code")
        conn.executemany("INSERT INTO owners (username, password_hash) VALUES (?, ?)", accounts)
    return {"status": "ok"}


@router.post("/login")
def login(body: Login, request: Request, response: Response) -> dict[str, str]:
    db: Database = request.app.state.db
    with db.connect() as conn:
        row = conn.execute(
            "SELECT id, password_hash FROM owners WHERE username = ?",
            (body.username.strip().lower(),),
        ).fetchone()
    if not password_matches(body.password, row["password_hash"] if row else _NOBODY) or not row:
        raise HTTPException(401, "Wrong user name or password")
    token = secrets.token_urlsafe(32)
    now = request.app.state.clock()
    with db.connect(write=True) as conn:
        conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        conn.execute(
            "INSERT INTO sessions (token_hash, owner_id, expires_at) VALUES (?, ?, ?)",
            (_token_hash(token), row["id"], now + SESSION_SECONDS),
        )
    response.set_cookie(
        COOKIE,
        token,
        max_age=SESSION_SECONDS,
        path="/api",
        httponly=True,
        samesite="strict",
        secure=request.app.state.secure_cookies,
    )
    return {"status": "ok"}


@router.post("/logout")
def logout(request: Request, response: Response) -> dict[str, str]:
    db: Database = request.app.state.db
    with db.connect(write=True) as conn:
        conn.execute(
            "DELETE FROM sessions WHERE token_hash = ?",
            (_token_hash(request.cookies.get(COOKIE, "")),),
        )
    response.delete_cookie(COOKIE, path="/api")
    return {"status": "ok"}
