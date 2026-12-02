import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from kettlebird.main import create_app

OWNERS = ("eva@example.com", "petr@example.com")
SETUP_CODE = "test-setup-code"


@pytest.fixture(autouse=True)
def owner_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    """Made-up settings, whatever the machine has set."""
    monkeypatch.setenv("KETTLEBIRD_OWNER_EMAILS", ",".join(OWNERS))
    monkeypatch.setenv("KETTLEBIRD_SETUP_CODE", SETUP_CODE)


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    return tmp_path / "data"


@pytest.fixture
def web_dir(tmp_path: Path) -> Path:
    """A stand-in for the built web UI."""
    web = tmp_path / "web"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text('<!doctype html><div id="root">Kettlebird UI</div>')
    (web / "assets" / "app.js").write_text("console.log('app')")
    return web


@pytest.fixture
def client(data_dir: Path, web_dir: Path) -> Iterator[TestClient]:
    with TestClient(create_app(data_dir=data_dir, web_dir=web_dir)) as test_client:
        yield test_client


@pytest.fixture
def db(client: TestClient, data_dir: Path) -> Iterator[sqlite3.Connection]:
    """A direct line to the store's database, to set up cases. Commits on each statement."""
    connection = sqlite3.connect(data_dir / "kettlebird.db", isolation_level=None)
    connection.execute("PRAGMA foreign_keys = ON")
    yield connection
    connection.close()
