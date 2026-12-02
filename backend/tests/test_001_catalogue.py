"""Spec 001. A5 and A6 are also checked on the page in frontend/src/test/001.test.tsx."""

import sqlite3
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.main import create_app

ROOT = Path(__file__).resolve().parents[2]


def sql(data_dir: Path, query: str, *args: Any) -> list[Any]:
    conn = sqlite3.connect(data_dir / "kettlebird.db")
    try:
        with conn:
            return conn.execute(query, args).fetchall()
    finally:
        conn.close()


def test_a1_one_command_starts_front_page_and_api(client: TestClient) -> None:
    assert client.get("/api/health").json() == {"status": "ok"}
    assert "Kettlebird" in client.get("/").text
    assert "Kettlebird" in client.get("/products/1").text
    assert client.get("/api/nothing").status_code == 404
    assert "docker compose up --build" in (ROOT / "README.md").read_text()
    assert (ROOT / "Dockerfile").is_file() and (ROOT / "compose.yaml").is_file()


def test_a2_one_command_runs_all_checks() -> None:
    script = (ROOT / "check.sh").read_text()
    commands = ("pytest", "mypy", "ruff check", "npm test", "npm run typecheck", "npm run lint")
    for command in commands:
        assert command in script
    assert "./check.sh" in (ROOT / "README.md").read_text()


def test_a3_data_is_stored_as_described_and_survives_restart(
    data_dir: Path, static_dir: Path
) -> None:
    create_app(data_dir, static_dir)
    teas = sql(
        data_dir,
        "SELECT p.id, group_concat(v.size) FROM products p JOIN variants v ON v.product_id = p.id "
        "WHERE p.kind != 'teaware' GROUP BY p.id",
    )
    assert all(sorted(sizes.split(",")) == ["100", "250", "50"] for _, sizes in teas)
    ware = sql(
        data_dir,
        "SELECT count(*), count(v.size) FROM products p JOIN variants v ON v.product_id = p.id "
        "WHERE p.kind = 'teaware' GROUP BY p.id",
    )
    assert ware and all(row == (1, 0) for row in ware)
    types = sql(data_dir, "SELECT DISTINCT typeof(price), typeof(stock) FROM variants")
    assert types == [("integer", "integer")]
    sql(data_dir, "UPDATE variants SET price = NULL WHERE product_id = 1 AND size = 50")
    sql(data_dir, "UPDATE variants SET stock = 3 WHERE product_id = 1 AND size = 100")
    sql(data_dir, "UPDATE products SET hidden = 1 WHERE id = 2")

    create_app(data_dir, static_dir)
    assert sql(data_dir, "SELECT price FROM variants WHERE product_id = 1 AND size = 50") == [
        (None,)
    ]
    assert sql(data_dir, "SELECT stock FROM variants WHERE product_id = 1 AND size = 100") == [(3,)]
    assert sql(data_dir, "SELECT hidden FROM products WHERE id = 2") == [(1,)]


def test_a4_empty_database_gets_samples_once(data_dir: Path, static_dir: Path) -> None:
    create_app(data_dir, static_dir)
    first = sql(data_dir, "SELECT kind, count(*) FROM products GROUP BY kind")
    assert {kind for kind, _ in first} == {"green", "black", "oolong", "herbal", "teaware"}
    unpriced = sql(data_dir, "SELECT count(*) FROM variants WHERE price IS NULL")
    assert unpriced == [(0,)]
    client = TestClient(create_app(data_dir, static_dir))
    assert sql(data_dir, "SELECT kind, count(*) FROM products GROUP BY kind") == first
    assert client.get("/photos/sample-1.svg").status_code == 200


def test_a5_front_page_data_is_grouped_and_hides_hidden(
    client: TestClient, data_dir: Path
) -> None:
    sql(data_dir, "UPDATE products SET hidden = 1 WHERE name = 'Golden Assam'")
    groups = client.get("/api/products").json()
    assert [g["kind"] for g in groups] == ["green", "black", "oolong", "herbal", "teaware"]
    for group in groups:
        assert {p["kind"] for p in group["products"]} == {group["kind"]}
    assert "Golden Assam" not in [p["name"] for g in groups for p in g["products"]]


def test_a6_product_data_and_hidden_not_found(client: TestClient, data_dir: Path) -> None:
    tea = client.get("/api/products/1").json()
    assert tea["description"] and tea["photo_url"]
    assert [(v["size"], v["price"], v["in_stock"]) for v in tea["variants"]] == [(100, 15900, True)]
    sql(data_dir, "UPDATE variants SET stock = 0 WHERE product_id = 1")
    assert client.get("/api/products/1").json()["variants"][0]["in_stock"] is False
    sql(data_dir, "UPDATE products SET hidden = 1 WHERE id = 1")
    assert client.get("/api/products/1").status_code == 404
    assert client.get("/api/products/999").status_code == 404
