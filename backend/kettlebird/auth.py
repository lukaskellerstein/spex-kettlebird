"""The two owner accounts, passwords and sign-in sessions."""

import base64
import hashlib
import hmac
import secrets
from datetime import timedelta

from .db import Database, now
from .errors import ShopError

MAX_OWNERS = 2
MIN_PASSWORD = 10
SESSION_LIFETIME = timedelta(hours=12)
FAILURE_WINDOW = timedelta(minutes=15)
MAX_FAILURES = 10
_SCRYPT = {"n": 2**15, "r": 8, "p": 1, "maxmem": 64 * 1024 * 1024}


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return base64.b64encode(salt).decode() + "$" + base64.b64encode(digest).decode()


def verify_password(password: str, stored: str) -> bool:
    salt, digest = (base64.b64decode(part) for part in stored.split("$"))
    return hmac.compare_digest(hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT), digest)


# Compared against when the email is unknown, so both cases take the same time.
_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Auth:
    def __init__(self, db: Database):
        self.db = db

    def owner_emails(self) -> list[str]:
        with self.db.read() as conn:
            return [r["email"] for r in conn.execute("SELECT email FROM owners ORDER BY id")]

    def add_owner(self, email: str, password: str) -> None:
        email = email.strip().lower()
        if "@" not in email:
            raise ShopError("invalid_email")
        if len(password) < MIN_PASSWORD:
            raise ShopError("password_too_short")
        hashed = hash_password(password)
        with self.db.write() as conn:
            if conn.execute("SELECT COUNT(*) FROM owners").fetchone()[0] >= MAX_OWNERS:
                raise ShopError("owners_full")
            if conn.execute("SELECT 1 FROM owners WHERE email = ?", (email,)).fetchone():
                raise ShopError("owner_exists")
            conn.execute("INSERT INTO owners (email, password_hash) VALUES (?, ?)", (email, hashed))

    def set_password(self, email: str, password: str) -> None:
        email = email.strip().lower()
        if len(password) < MIN_PASSWORD:
            raise ShopError("password_too_short")
        hashed = hash_password(password)
        with self.db.write() as conn:
            row = conn.execute("SELECT id FROM owners WHERE email = ?", (email,)).fetchone()
            if row is None:
                raise ShopError("not_found", 404)
            conn.execute("UPDATE owners SET password_hash = ? WHERE id = ?", (hashed, row["id"]))
            conn.execute("DELETE FROM sessions WHERE owner_id = ?", (row["id"],))
            conn.execute("DELETE FROM login_failures")

    def login(self, email: str, password: str, client: str) -> str:
        email = email.strip().lower()
        key = f"{client}|{email}"
        since = now(-FAILURE_WINDOW)
        with self.db.write() as conn:
            conn.execute("DELETE FROM login_failures WHERE at < ?", (since,))
            failures = conn.execute(
                "SELECT COUNT(*) FROM login_failures WHERE key = ?", (key,)
            ).fetchone()[0]
            if failures >= MAX_FAILURES:
                raise ShopError("too_many_attempts", 429)
            owner = conn.execute("SELECT * FROM owners WHERE email = ?", (email,)).fetchone()
            # Counted before the slow check, so parallel guesses cannot slip past.
            conn.execute("INSERT INTO login_failures (key, at) VALUES (?, ?)", (key, now()))
        stored = owner["password_hash"] if owner else _DUMMY_HASH
        if not verify_password(password, stored) or owner is None:
            raise ShopError("wrong_login", 401)
        token = secrets.token_urlsafe(32)
        with self.db.write() as conn:
            conn.execute("DELETE FROM login_failures WHERE key = ?", (key,))
            conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now(),))
            conn.execute(
                "INSERT INTO sessions (token_hash, owner_id, expires_at) VALUES (?, ?, ?)",
                (_token_hash(token), owner["id"], now(SESSION_LIFETIME)),
            )
        return token

    def owner_for(self, token: str | None) -> str | None:
        if not token:
            return None
        with self.db.read() as conn:
            row = conn.execute(
                "SELECT o.email FROM sessions s JOIN owners o ON o.id = s.owner_id"
                " WHERE s.token_hash = ? AND s.expires_at > ?",
                (_token_hash(token), now()),
            ).fetchone()
        return row["email"] if row else None

    def logout(self, token: str | None) -> None:
        if token:
            with self.db.write() as conn:
                conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_hash(token),))
