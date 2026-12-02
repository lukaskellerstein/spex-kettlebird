"""Backup and restore of the database, photos and outbox as one .tar.gz stream.

python -m app.backup create  > file.tar.gz    (safe while the store runs)
python -m app.backup restore < file.tar.gz    (stop the store first)
"""

import os
import shutil
import sqlite3
import sys
import tarfile
import tempfile
from pathlib import Path
from typing import IO

DATABASE = "kettlebird.db"
FOLDERS = ("photos", "outbox")


def create(data: Path, out: IO[bytes]) -> None:
    if not (data / DATABASE).is_file():
        raise SystemExit(f"There is no store database in {data}")
    with tempfile.TemporaryDirectory() as temp:
        # A consistent copy, also while orders are being written.
        source = sqlite3.connect(data / DATABASE)
        copy = sqlite3.connect(Path(temp) / DATABASE)
        try:
            source.backup(copy)
        finally:
            copy.close()
            source.close()
        with tarfile.open(fileobj=out, mode="w|gz") as archive:
            archive.add(Path(temp) / DATABASE, DATABASE)
            # After the database: files are only ever added, so none it names is missing.
            for folder in FOLDERS:
                (data / folder).mkdir(exist_ok=True)
                archive.add(
                    data / folder,
                    folder,
                    filter=lambda item: None if item.name.endswith(".part") else item,
                )


def restore(data: Path, source: IO[bytes]) -> None:
    """Replaces the data with the backup. Nothing changes if the backup cannot be read."""
    data.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=data) as temp:
        unpacked = Path(temp)
        with tarfile.open(fileobj=source, mode="r|gz") as archive:
            archive.extractall(unpacked, filter="data")
        if not (unpacked / DATABASE).is_file():
            raise SystemExit("This is not a Kettlebird backup")
        for folder in FOLDERS:
            shutil.rmtree(data / folder, ignore_errors=True)
            if (unpacked / folder).is_dir():
                os.replace(unpacked / folder, data / folder)
            else:
                (data / folder).mkdir()
        (data / f"{DATABASE}-journal").unlink(missing_ok=True)
        os.replace(unpacked / DATABASE, data / DATABASE)


def main(arguments: list[str]) -> None:
    data = Path(os.environ.get("KETTLEBIRD_DATA_DIR", "data"))
    if arguments == ["create"]:
        create(data, sys.stdout.buffer)
    elif arguments == ["restore"]:
        restore(data, sys.stdin.buffer)
    else:
        raise SystemExit("usage: python -m app.backup create|restore")


if __name__ == "__main__":
    main(sys.argv[1:])
