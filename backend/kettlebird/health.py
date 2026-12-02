"""Whether the app and its database work. Needs no sign-in and tells nothing else."""

import logging
import sqlite3
from pathlib import Path

from fastapi import APIRouter, Response

from kettlebird.db import SCHEMA_VERSION, database_path

# Shorter than the time the Kubernetes probes give an answer.
LOCKED_FOR_SECONDS = 2

_log = logging.getLogger(__name__)


def _check_database(data_dir: Path) -> None:
    """Raise unless the store's database can be read and written. Changes nothing."""
    # mode=rw: a missing database is an error, not a new empty one.
    uri = f"{database_path(data_dir).resolve().as_uri()}?mode=rw"
    db = sqlite3.connect(uri, uri=True, isolation_level=None, timeout=LOCKED_FOR_SECONDS)
    try:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("PRAGMA user_version").fetchone()[0] != SCHEMA_VERSION:
            raise sqlite3.DatabaseError("not the store's database")
        # A real write, so that a read-only file or disk fails here; then taken back.
        db.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        db.execute("ROLLBACK")
    finally:
        db.close()


def router(data_dir: Path) -> APIRouter:
    api = APIRouter()

    @api.get("/api/health")
    def health(response: Response) -> dict[str, str]:
        try:
            _check_database(data_dir)
        except sqlite3.Error:
            _log.exception("Health check: the database cannot be used")
            response.status_code = 503
            return {"app": "ok", "database": "failed"}
        return {"app": "ok", "database": "ok"}

    return api
