"""Spec 005."""

import os
import shutil
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from helpers import SETUP_CODE, order, sign_in, sql, variant_of

from app.fake_payment import FakePaymentProvider
from app.main import create_app

ROOT = Path(__file__).resolve().parents[2]


class Clock:
    now = 1_000_000.0

    def __call__(self) -> float:
        self.now += 1
        return self.now


@pytest.fixture
def shop(data_dir: Path, static_dir: Path) -> Iterator[TestClient]:
    app = create_app(
        data_dir, static_dir, clock=Clock(), payments=FakePaymentProvider(), setup_code=SETUP_CODE
    )
    with TestClient(app) as client:
        yield client


def place(shop: TestClient, data_dir: Path, outcome: str | None, **changes: Any) -> str:
    variant = variant_of(data_dir, "Misty Hill Sencha")
    token = str(order(shop, {variant: 1}, **changes).json()["token"])
    if outcome:
        shop.post(f"/fake-pay/{token}/{outcome}")
    return token


def test_a1_owner_sees_paid_unshipped_orders_newest_first(
    shop: TestClient, data_dir: Path
) -> None:
    place(shop, data_dir, "pay", name="First")
    place(shop, data_dir, None, name="Unpaid")
    place(shop, data_dir, "fail", name="Failed")
    place(shop, data_dir, "pay", name="Second")
    assert shop.get("/api/admin/orders").status_code == 401
    sign_in(shop)
    orders = shop.get("/api/admin/orders").json()
    assert [o["name"] for o in orders] == ["Second", "First"]
    newest = orders[0]
    assert (newest["email"], newest["street"], newest["city"], newest["postcode"]) == (
        "jana@example.com",
        "Dlouhá 12",
        "Praha",
        "11000",
    )
    assert newest["lines"] == [
        {"name": "Misty Hill Sencha", "size": 100, "unit_price": 15900, "quantity": 1}
    ]
    assert (newest["shipping"], newest["total"]) == (9900, 25800)


def test_a2_only_a_paid_order_can_be_marked_shipped(shop: TestClient, data_dir: Path) -> None:
    for outcome in ("pay", None, "fail"):
        place(shop, data_dir, outcome)
    paid, unpaid, failed = [row[0] for row in sql(data_dir, "SELECT id FROM orders ORDER BY id")]
    assert shop.post(f"/api/admin/orders/{paid}/shipped").status_code == 401
    sign_in(shop)
    for other in (unpaid, failed, 999):
        assert shop.post(f"/api/admin/orders/{other}/shipped").status_code == 409
    assert shop.post(f"/api/admin/orders/{paid}/shipped").status_code == 200
    assert shop.get("/api/admin/orders").json() == []
    assert shop.post(f"/api/admin/orders/{paid}/shipped").status_code == 409


def run_backup(action: str, data: Path, file: Path) -> None:
    with file.open("rb" if action == "restore" else "wb") as stream:
        subprocess.run(
            [sys.executable, "-m", "app.backup", action],
            cwd=ROOT / "backend",
            env={**os.environ, "KETTLEBIRD_DATA_DIR": str(data)},
            stdin=stream if action == "restore" else None,
            stdout=stream if action == "create" else None,
            check=True,
            timeout=20,
        )


def test_a3_backup_and_restore_bring_everything_back(
    shop: TestClient, data_dir: Path, static_dir: Path, tmp_path: Path
) -> None:
    sign_in(shop)
    place(shop, data_dir, "pay")
    photo = b"\x89PNG\r\n\x1a\n photo"
    url = shop.put("/api/admin/products/1/photo", content=photo).json()["photo_url"]
    file = tmp_path / "backup.tar.gz"
    run_backup("create", data_dir, file)  # while the store is up

    other = tmp_path / "other"
    run_backup("restore", other, file)
    restored = TestClient(create_app(other, static_dir))
    assert restored.get(url).content == photo
    for query in ("SELECT * FROM products", "SELECT * FROM orders", "SELECT * FROM owners"):
        assert sql(other, query) == sql(data_dir, query)
    [email] = (data_dir / "outbox").iterdir()
    assert (other / "outbox" / email.name).read_bytes() == email.read_bytes()
    for script, action in (("backup.sh", "create"), ("restore.sh", "restore")):
        assert f"python -m app.backup {action}" in (ROOT / script).read_text()
        assert os.access(ROOT / script, os.X_OK)


def test_a4_guide_covers_running_and_what_is_missing() -> None:
    guide = (ROOT / "docs" / "running.md").read_text()
    for heading in (
        "## Start and stop",
        "## First setup",
        "## Daily use",
        "## Backup",
        "## Restore",
        "## Before real sales",
    ):
        assert heading in guide
    missing = guide.split("## Before real sales")[1].lower()
    for need in ("hosting", "domain", "real payment", "real mail", "legal review"):
        assert need in missing
    assert "docs/running.md" in (ROOT / "README.md").read_text()


@pytest.mark.skipif(shutil.which("kubectl") is None, reason="kubectl is not installed")
def test_a5_kubernetes_files_render_offline() -> None:
    rendered = subprocess.run(
        ["kubectl", "kustomize", str(ROOT / "k8s")],
        env={"PATH": os.environ["PATH"], "KUBECONFIG": os.devnull},  # no cluster to talk to
        capture_output=True,
        text=True,
        check=True,
        timeout=20,
    ).stdout
    objects = {o["kind"]: o for o in yaml.safe_load_all(rendered)}
    assert set(objects) == {"Deployment", "Service", "PersistentVolumeClaim"}  # no Secret
    spec = objects["Deployment"]["spec"]
    assert spec["replicas"] == 1 and spec["strategy"]["type"] == "Recreate"
    pod = spec["template"]["spec"]
    assert pod["volumes"][0]["persistentVolumeClaim"]["claimName"] == "kettlebird-data"
    [container] = pod["containers"]
    assert container["volumeMounts"][0]["mountPath"] == "/data"
    code = next(e for e in container["env"] if e["name"] == "KETTLEBIRD_SETUP_CODE")
    assert "value" not in code and code["valueFrom"]["secretKeyRef"]
