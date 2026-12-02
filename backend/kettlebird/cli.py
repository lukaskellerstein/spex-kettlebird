"""Commands the owners run: first setup, password reset, backup, sample goods."""

import argparse
import getpass
import sqlite3
import sys
import tarfile
import tempfile
from datetime import datetime
from pathlib import Path

from .auth import MAX_OWNERS, MIN_PASSWORD, Auth
from .catalog import Catalog
from .config import Settings
from .db import Database
from .errors import ShopError

MESSAGES = {
    "invalid_email": "That is not an email address.",
    "password_too_short": f"The password needs at least {MIN_PASSWORD} characters.",
    "owner_exists": "That owner already has an account.",
    "owners_full": "Both owner accounts already exist.",
    "not_found": "No owner has that email address.",
}


def _new_password() -> str:
    while True:
        first = getpass.getpass(f"  Password (at least {MIN_PASSWORD} characters): ")
        if len(first) < MIN_PASSWORD:
            print(" ", MESSAGES["password_too_short"])
        elif getpass.getpass("  The same password again: ") != first:
            print("  The two did not match.")
        else:
            return first


def setup_owners(auth: Auth) -> None:
    if len(auth.owner_emails()) >= MAX_OWNERS:
        print("Both owner accounts already exist:", ", ".join(auth.owner_emails()))
        print("To change a password, run: kettlebird set-password EMAIL")
        return
    while len(auth.owner_emails()) < MAX_OWNERS:
        print(f"Owner {len(auth.owner_emails()) + 1} of {MAX_OWNERS}")
        email = input("  Email: ").strip().lower()
        if "@" not in email or email in auth.owner_emails():
            print("  Enter an email address that is not used yet.")
            continue
        try:
            auth.add_owner(email, _new_password())
        except ShopError as error:
            print(" ", MESSAGES.get(error.code, error.code))
    print("Done. Sign in at /admin")


def backup(settings: Settings, target: Path) -> Path:
    """One archive with a consistent copy of the database and all photos."""
    target.mkdir(parents=True, exist_ok=True)
    archive = target / f"kettlebird-{datetime.now():%Y%m%d-%H%M%S}.tar.gz"
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "kettlebird.db"
        source = sqlite3.connect(settings.db_path)
        dest = sqlite3.connect(copy)
        try:
            source.backup(dest)  # safe while the store is running
        finally:
            dest.close()
            source.close()
        with tarfile.open(archive, "w:gz") as tar:
            tar.add(copy, "kettlebird.db")
            tar.add(settings.photo_dir, "photos")
    return archive


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="kettlebird")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("setup-owners", help="create the two owner accounts")
    reset = sub.add_parser("set-password", help="set a new password for an owner")
    reset.add_argument("email")
    save = sub.add_parser("backup", help="save the database and photos into one file")
    save.add_argument("directory", nargs="?", type=Path)
    sub.add_parser("seed-demo", help="add made-up sample goods to an empty store")
    args = parser.parse_args(argv)

    settings = Settings.from_env()
    db = Database(settings.db_path)
    db.migrate()
    settings.photo_dir.mkdir(parents=True, exist_ok=True)
    auth = Auth(db)
    try:
        if args.command == "setup-owners":
            setup_owners(auth)
        elif args.command == "set-password":
            if args.email.strip().lower() not in auth.owner_emails():
                raise ShopError("not_found")
            auth.set_password(args.email, _new_password())
            print("Password changed. Old sign-ins are closed.")
        elif args.command == "backup":
            print("Saved", backup(settings, args.directory or settings.data_dir / "backups"))
        elif args.command == "seed-demo":
            from .demo import seed

            count = seed(settings, Catalog(db))
            print(f"Added {count} sample goods." if count else "The store is not empty; nothing added.")
    except ShopError as error:
        sys.exit(MESSAGES.get(error.code, error.code))
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nStopped.")


if __name__ == "__main__":
    main()
