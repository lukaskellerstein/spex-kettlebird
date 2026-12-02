"""The SQLite database: its schema and the first fill."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from kettlebird.samples import SAMPLES, placeholder_svg

KINDS = ("green", "black", "oolong", "herbal", "teaware")
TEA_SIZES_G = (50, 100, 250)

SCHEMA_VERSION = 1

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
    """Create the database and the sample products, only if the store is new."""
    photos_dir(data_dir).mkdir(parents=True, exist_ok=True)
    with connect(data_dir) as db:
        db.execute("BEGIN IMMEDIATE")
        # The version is set in the same transaction as the samples, so a start that
        # stopped halfway leaves a store that still counts as new.
        if db.execute("PRAGMA user_version").fetchone()[0] == 0:
            for statement in SCHEMA:
                db.execute(statement)
            _add_samples(db, photos_dir(data_dir))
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
