from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    return tmp_path / "data"


@pytest.fixture
def static_dir(tmp_path: Path) -> Path:
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<title>Kettlebird</title>", encoding="utf-8")
    return static


@pytest.fixture
def client(data_dir: Path, static_dir: Path) -> Iterator[TestClient]:
    with TestClient(create_app(data_dir, static_dir)) as test_client:
        yield test_client
