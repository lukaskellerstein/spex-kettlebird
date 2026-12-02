import sqlite3
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

CUSTOMER = {
    "name": "Jana Nováková",
    "email": "jana@example.com",
    "street": "Dlouhá 12",
    "city": "Praha",
    "postcode": "110 00",
}


def sql(data_dir: Path, query: str, *args: Any) -> list[Any]:
    conn = sqlite3.connect(data_dir / "kettlebird.db")
    try:
        with conn:
            return conn.execute(query, args).fetchall()
    finally:
        conn.close()


def variant_of(data_dir: Path, name: str, size: int | None = 100) -> int:
    rows = sql(
        data_dir,
        "SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id "
        "WHERE p.name = ? AND v.size IS ?",
        name,
        size,
    )
    return int(rows[0][0])


def stock(data_dir: Path, variant_id: int) -> int:
    return int(sql(data_dir, "SELECT stock FROM variants WHERE id = ?", variant_id)[0][0])


def order(client: TestClient, items: dict[int, int], **changes: Any) -> Any:
    lines = [{"variant_id": v, "quantity": q} for v, q in items.items()]
    return client.post("/api/orders", json={**CUSTOMER, "items": lines, **changes})
