"""SQLite storage. Money is stored as whole hellers (1 CZK = 100)."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

KINDS = ("green", "black", "oolong", "herbal", "teaware")
TEA_SIZES = (50, 100, 250)

SCHEMA = """
CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('green', 'black', 'oolong', 'herbal', 'teaware')),
    description TEXT NOT NULL,
    photo TEXT NOT NULL DEFAULT '',
    hidden INTEGER NOT NULL DEFAULT 0
);
-- A tea has one row for each size; teaware has one row with no size.
CREATE TABLE IF NOT EXISTS variants (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products (id),
    size INTEGER CHECK (size IN (50, 100, 250)),
    price INTEGER CHECK (price > 0),
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS variants_size ON variants (product_id, ifnull(size, 0));
"""


class Database:
    def __init__(self, path: Path) -> None:
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(path)
        try:
            conn.executescript(SCHEMA)
        finally:
            conn.close()

    @contextmanager
    def connect(self, write: bool = False) -> Iterator[sqlite3.Connection]:
        """One transaction. A write takes the write lock at once, so checks stay true."""
        conn = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys = ON")
            conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            try:
                yield conn
            except BaseException:
                conn.execute("ROLLBACK")
                raise
            conn.execute("COMMIT")
        finally:
            conn.close()
