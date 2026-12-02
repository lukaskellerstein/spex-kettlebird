"""SQLite access. One connection per unit of work; writes use BEGIN IMMEDIATE."""

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

SCHEMA_VERSION = 1

SCHEMA = """
CREATE TABLE products (
    id          INTEGER PRIMARY KEY,
    kind        TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT NOT NULL,
    photo       TEXT,
    hidden      INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL
);
-- A tea has three variants (50, 100, 250 g). A teapot or cup has one, with size_g NULL.
CREATE TABLE variants (
    id         INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id),
    size_g     INTEGER,
    price      INTEGER NOT NULL CHECK (price > 0),
    stock      INTEGER NOT NULL CHECK (stock >= 0),
    UNIQUE (product_id, size_g)
);
CREATE TABLE orders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    token        TEXT NOT NULL UNIQUE,
    checkout_key TEXT NOT NULL UNIQUE,
    status       TEXT NOT NULL CHECK (status IN ('pending_payment','paid','shipped','cancelled')),
    name         TEXT NOT NULL,
    email        TEXT NOT NULL,
    street       TEXT NOT NULL,
    city         TEXT NOT NULL,
    postcode     TEXT NOT NULL,
    shipping     INTEGER NOT NULL,
    total        INTEGER NOT NULL,
    payment_ref  TEXT UNIQUE,
    payment_url  TEXT,
    created_at   TEXT NOT NULL,
    expires_at   TEXT NOT NULL,
    paid_at      TEXT,
    shipped_at   TEXT
);
CREATE INDEX orders_status ON orders(status);
-- Name, size and price are copied so that later edits never change a past order.
CREATE TABLE order_items (
    id           INTEGER PRIMARY KEY,
    order_id     INTEGER NOT NULL REFERENCES orders(id),
    variant_id   INTEGER NOT NULL REFERENCES variants(id),
    product_name TEXT NOT NULL,
    size_g       INTEGER,
    unit_price   INTEGER NOT NULL,
    quantity     INTEGER NOT NULL CHECK (quantity > 0)
);
CREATE TABLE emails (
    id         INTEGER PRIMARY KEY,
    order_id   INTEGER NOT NULL REFERENCES orders(id),
    kind       TEXT NOT NULL,
    content    BLOB NOT NULL,
    created_at TEXT NOT NULL,
    written_at TEXT,
    UNIQUE (order_id, kind)
);
CREATE TABLE owners (
    id            INTEGER PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
);
CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    owner_id   INTEGER NOT NULL REFERENCES owners(id),
    expires_at TEXT NOT NULL
);
CREATE TABLE login_failures (
    key TEXT NOT NULL,
    at  TEXT NOT NULL
);
CREATE TABLE fake_payments (
    ref        TEXT PRIMARY KEY,
    order_id   INTEGER NOT NULL,
    amount     INTEGER NOT NULL,
    return_url TEXT NOT NULL,
    status     TEXT NOT NULL CHECK (status IN ('open','paid','declined','cancelled'))
);
"""


def now(offset: timedelta = timedelta()) -> str:
    """UTC time as a fixed-width string, so that string order is time order."""
    return (datetime.now(timezone.utc) + offset).strftime("%Y-%m-%dT%H:%M:%SZ")


class Database:
    def __init__(self, path: Path):
        self.path = path

    def _open(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    @contextmanager
    def read(self):
        conn = self._open()
        try:
            conn.execute("BEGIN")
            yield conn
        finally:
            conn.close()  # closing rolls back the read transaction

    @contextmanager
    def write(self):
        conn = self._open()
        try:
            conn.execute("BEGIN IMMEDIATE")
            yield conn
            conn.execute("COMMIT")
        finally:
            conn.close()  # anything not committed is rolled back

    def migrate(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        conn = self._open()
        try:
            conn.execute("PRAGMA journal_mode = WAL")
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            if version == 0:
                conn.executescript(
                    f"BEGIN IMMEDIATE;{SCHEMA}PRAGMA user_version = {SCHEMA_VERSION};COMMIT;"
                )
            elif version != SCHEMA_VERSION:
                raise RuntimeError(f"Database schema {version} is not supported by this version")
        finally:
            conn.close()
