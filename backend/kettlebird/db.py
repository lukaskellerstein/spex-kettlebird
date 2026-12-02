"""The SQLite database: its schema and the first fill."""

import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from kettlebird.samples import SAMPLES, placeholder_svg

KINDS = ("green", "black", "oolong", "herbal", "teaware")
TEA_SIZES_G = (50, 100, 250)

SCHEMA_VERSION = 4

# "payment_failed" also stands for an order that expired unpaid.
ORDER_STATUSES = ("awaiting_payment", "paid", "payment_failed", "shipped")
FIRST_ORDER_NUMBER = 1001

SCHEMA = (
    f"""
    CREATE TABLE products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN {KINDS}),
        text TEXT NOT NULL,
        photo TEXT NOT NULL,
        hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1))
    ) STRICT
    """,
    f"""
    CREATE TABLE variants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL REFERENCES products (id),
        size_g INTEGER CHECK (size_g IN {TEA_SIZES_G}),
        price_czk INTEGER CHECK (price_czk > 0),
        stock INTEGER NOT NULL CHECK (stock >= 0)
    ) STRICT
    """,
    # NULL (no size) counts as a size of its own, so teaware gets one variant only.
    "CREATE UNIQUE INDEX one_variant_per_size ON variants (product_id, ifnull(size_g, 0))",
)


# Version 2. An order keeps its own copy of names and prices, as they were when it was placed.
# Times are UTC in ISO 8601.
ORDER_SCHEMA = (
    f"""
    CREATE TABLE orders (
        number INTEGER PRIMARY KEY AUTOINCREMENT,
        token TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN {ORDER_STATUSES}),
        name TEXT NOT NULL,
        street TEXT NOT NULL,
        city TEXT NOT NULL,
        postcode TEXT NOT NULL,
        email TEXT NOT NULL,
        shipping_czk INTEGER NOT NULL CHECK (shipping_czk >= 0),
        total_czk INTEGER NOT NULL CHECK (total_czk >= 0),
        created_at TEXT NOT NULL,
        terms_accepted_at TEXT NOT NULL,
        paid_at TEXT,
        ended_at TEXT,
        shipped_at TEXT
    ) STRICT
    """,
    """
    CREATE TABLE order_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_number INTEGER NOT NULL REFERENCES orders (number),
        product_id INTEGER NOT NULL REFERENCES products (id),
        variant_id INTEGER NOT NULL REFERENCES variants (id),
        name TEXT NOT NULL,
        size_g INTEGER,
        unit_price_czk INTEGER NOT NULL CHECK (unit_price_czk > 0),
        quantity INTEGER NOT NULL CHECK (quantity > 0)
    ) STRICT
    """,
    f"INSERT INTO sqlite_sequence (name, seq) VALUES ('orders', {FIRST_ORDER_NUMBER - 1})",
)


# Version 3. Where the customer pays an order.
PAYMENT_SCHEMA = ("ALTER TABLE orders ADD COLUMN payment_url TEXT",)


# Version 4. The two owner accounts and who is signed in. A session is kept as a hash of the
# cookie's value, so a copy of the database does not sign anyone in.
OWNER_SCHEMA = (
    """
    CREATE TABLE owners (
        email TEXT PRIMARY KEY,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
    ) STRICT
    """,
    """
    CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        email TEXT NOT NULL REFERENCES owners (email),
        created_at TEXT NOT NULL
    ) STRICT
    """,
)


def data_dir_from_settings() -> Path:
    default = Path(__file__).resolve().parents[2] / "data"
    return Path(os.environ.get("KETTLEBIRD_DATA_DIR", default))


def database_path(data_dir: Path) -> Path:
    return data_dir / "kettlebird.db"


def photos_dir(data_dir: Path) -> Path:
    return data_dir / "photos"


@contextmanager
def connect(data_dir: Path) -> Iterator[sqlite3.Connection]:
    connection = sqlite3.connect(database_path(data_dir), isolation_level=None)
    try:
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        yield connection
    finally:
        connection.close()


def init_store(data_dir: Path) -> None:
    """Bring the database up to date. Sample products go only into a new store."""
    photos_dir(data_dir).mkdir(parents=True, exist_ok=True)
    with connect(data_dir) as db:
        db.execute("BEGIN IMMEDIATE")
        # The version is set in the same transaction as the samples, so a start that
        # stopped halfway leaves a store that still counts as new.
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if version == 0:
            for statement in SCHEMA:
                db.execute(statement)
            _add_samples(db, photos_dir(data_dir))
        if version < 2:
            for statement in ORDER_SCHEMA:
                db.execute(statement)
        if version < 3:
            for statement in PAYMENT_SCHEMA:
                db.execute(statement)
        if version < 4:
            for statement in OWNER_SCHEMA:
                db.execute(statement)
            db.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        db.execute("COMMIT")


def _add_samples(db: sqlite3.Connection, photos: Path) -> None:
    for sample in SAMPLES:
        (photos / sample.photo).write_text(placeholder_svg(sample), encoding="utf-8")
        product_id = db.execute(
            "INSERT INTO products (name, kind, text, photo) VALUES (?, ?, ?, ?)",
            (sample.name, sample.kind, sample.text, sample.photo),
        ).lastrowid
        db.executemany(
            "INSERT INTO variants (product_id, size_g, price_czk, stock) VALUES (?, ?, ?, ?)",
            [(product_id, v.size_g, v.price_czk, v.stock) for v in sample.variants],
        )
