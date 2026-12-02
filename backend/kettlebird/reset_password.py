"""Set a new password for an owner who forgot theirs. Run it on the server:

    python -m kettlebird.reset_password owner@example.com
"""

import sys
from getpass import getpass

from kettlebird.db import connect, data_dir_from_settings, database_path
from kettlebird.owners import PASSWORD_MAX, PASSWORD_MIN, hash_password


def main(arguments: list[str]) -> str | None:
    """None when done, else what went wrong."""
    if len(arguments) != 1:
        return "Usage: python -m kettlebird.reset_password <owner email>"
    email = arguments[0].strip().lower()
    data = data_dir_from_settings()
    if not database_path(data).is_file():
        return f"No store database in {data}"
    with connect(data) as db:
        if db.execute("SELECT 1 FROM owners WHERE email = ?", (email,)).fetchone() is None:
            return f"No account for {email}. An owner without one uses the first setup."
        password = getpass("New password: ")
        if not PASSWORD_MIN <= len(password) <= PASSWORD_MAX:
            return f"The password must have {PASSWORD_MIN} to {PASSWORD_MAX} characters"
        if getpass("The same again: ") != password:
            return "The two passwords differ"
        password_hash = hash_password(password)
        db.execute("BEGIN IMMEDIATE")
        db.execute("UPDATE owners SET password_hash = ? WHERE email = ?", (password_hash, email))
        # Whoever was signed in with the old password is signed out.
        db.execute("DELETE FROM sessions WHERE email = ?", (email,))
        db.execute("COMMIT")
    print(f"New password set for {email}")
    return None


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
