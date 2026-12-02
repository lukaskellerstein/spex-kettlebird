"""Spec 007: settings and secrets, the health check, the Kubernetes files and the guide."""

import os
import re
import shutil
import sqlite3
import subprocess
from pathlib import Path
from typing import Any

import kubernetes_validate  # type: ignore[import-untyped]
import pytest
import yaml
from fastapi.testclient import TestClient

from kettlebird.main import create_app

REPO = Path(__file__).resolve().parents[2]
K8S = REPO / "k8s"
SECRETS = ("KETTLEBIRD_OWNER_EMAILS", "KETTLEBIRD_SETUP_CODE")


def example_settings(path: Path) -> dict[str, str]:
    lines = path.read_text(encoding="utf-8").splitlines()
    return dict(line.split("=", 1) for line in lines if line and not line.startswith("#"))


# Secrets and settings (A3)


@pytest.mark.parametrize("name", SECRETS)
@pytest.mark.parametrize("value", [None, "", "   "])
def test_the_app_does_not_start_without_a_required_secret_and_says_which(
    data_dir: Path,
    web_dir: Path,
    monkeypatch: pytest.MonkeyPatch,
    name: str,
    value: str | None,
) -> None:
    if value is None:
        monkeypatch.delenv(name)
    else:
        monkeypatch.setenv(name, value)

    with pytest.raises(RuntimeError, match=f"Missing required settings: {name}"):
        create_app(data_dir=data_dir, web_dir=web_dir)

    assert not data_dir.exists()


def test_the_example_secrets_hold_no_secret_and_do_not_start_the_app(
    data_dir: Path, web_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    example = example_settings(K8S / "secrets.env.example")
    assert set(example) == set(SECRETS)
    assert example["KETTLEBIRD_SETUP_CODE"] == ""
    assert all(e.endswith("@example.com") for e in example["KETTLEBIRD_OWNER_EMAILS"].split(","))

    for name, value in example.items():
        monkeypatch.setenv(name, value)
    with pytest.raises(RuntimeError, match="KETTLEBIRD_SETUP_CODE"):
        create_app(data_dir=data_dir, web_dir=web_dir)


def test_real_secrets_stay_out_of_the_repo_and_the_image() -> None:
    for path in ("k8s/secrets.env", ".env", "backup-2026-12-02.tar"):
        assert subprocess.run(["git", "check-ignore", "-q", path], cwd=REPO).returncode == 0, path
    # Only what is listed goes into the build, so nothing else can reach the image.
    ignore = (REPO / ".dockerignore").read_text().split()
    assert ignore[0] == "*"
    assert [line for line in ignore if line.startswith("!")] == [
        "!backend/pyproject.toml",
        "!backend/uv.lock",
        "!backend/kettlebird",
        "!frontend",
    ]
    assert "**/.env*" in ignore
    dockerfile = (REPO / "Dockerfile").read_text()
    assert not any(name in dockerfile for name in SECRETS)


# Health check (A4)


def health(client: TestClient) -> tuple[int, dict[str, str]]:
    response = client.get("/api/health")
    return response.status_code, response.json()


def test_health_is_ok_when_the_app_and_database_work_and_changes_nothing(
    client: TestClient, db: sqlite3.Connection
) -> None:
    before = list(db.iterdump())

    assert health(client) == (200, {"app": "ok", "database": "ok"})

    assert list(db.iterdump()) == before


def break_missing(database: Path) -> None:
    database.unlink()


def break_garbage(database: Path) -> None:
    database.write_bytes(b"this is not a database" * 100)


def break_empty(database: Path) -> None:
    database.write_bytes(b"")


def break_read_only(database: Path) -> None:
    database.chmod(0o400)


@pytest.mark.parametrize("breaks", [break_missing, break_garbage, break_empty, break_read_only])
def test_health_fails_when_the_database_cannot_be_used(
    client: TestClient, data_dir: Path, breaks: Any
) -> None:
    database = data_dir / "kettlebird.db"
    breaks(database)

    assert health(client) == (503, {"app": "ok", "database": "failed"})

    if breaks is break_missing:
        assert not database.exists()


def test_health_fails_while_the_database_stays_locked(
    client: TestClient, db: sqlite3.Connection
) -> None:
    db.execute("BEGIN EXCLUSIVE")
    assert health(client)[0] == 503
    db.execute("ROLLBACK")
    assert health(client)[0] == 200


# Kubernetes files (A1, A2, A4)


@pytest.fixture(scope="module")
def objects() -> dict[str, Any]:
    """The rendered manifests by kind. kubectl renders them without any cluster."""
    assert shutil.which("kubectl"), "kubectl is needed to render the Kubernetes files"
    rendered = subprocess.run(
        ["kubectl", "kustomize", str(K8S)],
        env={**os.environ, "KUBECONFIG": os.devnull},
        capture_output=True,
        text=True,
        timeout=8,
        check=True,
    ).stdout
    found = list(yaml.safe_load_all(rendered))
    by_kind = {item["kind"]: item for item in found}
    assert len(by_kind) == len(found)
    return by_kind


def container(objects: dict[str, Any]) -> dict[str, Any]:
    (only,) = objects["Deployment"]["spec"]["template"]["spec"]["containers"]
    return dict(only)


def test_the_files_render_and_validate_without_a_cluster(objects: dict[str, Any]) -> None:
    assert set(objects) == {
        "ConfigMap",
        "Deployment",
        "Ingress",
        "PersistentVolumeClaim",
        "Service",
    }
    tool = yaml.safe_load((K8S / "tools" / "data-pod.yaml").read_text())
    for item in [*objects.values(), tool]:
        kubernetes_validate.validate(item, kubernetes_validate.latest_version(), strict=True)


def test_the_ingress_service_app_and_storage_are_joined(objects: dict[str, Any]) -> None:
    pod = objects["Deployment"]["spec"]["template"]
    service = objects["Service"]
    assert service["spec"]["selector"].items() <= pod["metadata"]["labels"].items()
    (port,) = service["spec"]["ports"]
    (app_port,) = container(objects)["ports"]
    assert port["targetPort"] == app_port["name"]
    assert app_port["containerPort"] == 8000
    (rule,) = objects["Ingress"]["spec"]["rules"]
    backend = rule["http"]["paths"][0]["backend"]["service"]
    assert backend == {"name": service["metadata"]["name"], "port": {"name": port["name"]}}
    assert objects["Ingress"]["spec"]["tls"][0]["hosts"] == [rule["host"]]


def test_the_app_runs_as_one_copy_and_stops_the_old_one_first(objects: dict[str, Any]) -> None:
    spec = objects["Deployment"]["spec"]
    assert spec["replicas"] == 1
    assert spec["strategy"] == {"type": "Recreate"}
    assert "HorizontalPodAutoscaler" not in objects


def test_database_and_photos_are_on_the_persistent_volume_claim(objects: dict[str, Any]) -> None:
    claim = objects["PersistentVolumeClaim"]
    assert claim["spec"]["accessModes"] == ["ReadWriteOnce"]
    pod = objects["Deployment"]["spec"]["template"]["spec"]
    (volume,) = [v for v in pod["volumes"] if "persistentVolumeClaim" in v]
    assert volume["persistentVolumeClaim"]["claimName"] == claim["metadata"]["name"]
    mounts = {m["name"]: m["mountPath"] for m in container(objects)["volumeMounts"]}
    # The image keeps the database and photos in /data, which its user 10001 must write.
    assert mounts[volume["name"]] == "/data"
    assert "KETTLEBIRD_DATA_DIR=/data" in (REPO / "Dockerfile").read_text()
    assert pod["securityContext"]["runAsUser"] == pod["securityContext"]["fsGroup"] == 10001


def test_settings_and_secrets_come_from_outside_the_image(objects: dict[str, Any]) -> None:
    config = objects["ConfigMap"]
    assert config["data"] == {"KETTLEBIRD_SHIPPING_CZK": "99", "FORWARDED_ALLOW_IPS": "*"}
    assert container(objects)["envFrom"] == [
        {"configMapRef": {"name": config["metadata"]["name"]}},
        {"secretRef": {"name": "kettlebird-secrets"}},
    ]
    assert "env" not in container(objects)


def test_kubernetes_checks_the_health_of_the_app(
    objects: dict[str, Any], client: TestClient
) -> None:
    for probe in ("startupProbe", "readinessProbe", "livenessProbe"):
        check = container(objects)[probe]
        assert check["httpGet"] == {"path": "/api/health", "port": "http"}, probe
        # Longer than the health check waits for a locked database.
        assert check["timeoutSeconds"] >= 5, probe
    assert client.get("/api/health").status_code == 200


# Guide (A5)


def guide() -> str:
    return (REPO / "DEPLOY.md").read_text(encoding="utf-8")


def test_the_guide_covers_deploy_update_backup_and_restore() -> None:
    headings = re.findall(r"^## (.+)$", guide(), re.MULTILINE)
    for wanted in ("Deploy", "Update", "Back up", "Restore"):
        assert any(wanted in heading for heading in headings), wanted
    for command in (
        "kubectl create secret generic kettlebird-secrets",
        "kubectl apply -k k8s",
        "kubectl scale deployment/kettlebird --replicas=0",
        "kubectl apply -f k8s/tools/data-pod.yaml",
        "tar",
        "reset_password",
    ):
        assert command in guide(), command


def test_the_guide_warns_of_fake_payment_and_email_and_draft_legal_pages() -> None:
    text = " ".join(guide().split())
    assert "Payment is fake" in text
    assert "Email is fake" in text
    assert "Do not open the store to the public until both are replaced" in text
    assert "legal pages are drafts" in text
    assert "(DEPLOY.md)" in (REPO / "README.md").read_text()
