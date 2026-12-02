"""The one way the store sends email, and the local fake that saves it to a folder."""

from email import policy
from email.message import EmailMessage
from pathlib import Path
from typing import Protocol
from uuid import uuid4


class Mailer(Protocol):
    def send(self, message: EmailMessage) -> None:
        """Send the message, or raise."""
        ...


class FolderMailer:
    """Sends nothing: each message becomes an .eml file in the folder."""

    def __init__(self, folder: Path) -> None:
        self._folder = folder

    def send(self, message: EmailMessage) -> None:
        self._folder.mkdir(parents=True, exist_ok=True)
        name = uuid4().hex
        part = self._folder / f"{name}.part"
        part.write_bytes(message.as_bytes(policy=policy.default.clone(utf8=True)))
        # The file appears whole or not at all.
        part.rename(self._folder / f"{name}.eml")
