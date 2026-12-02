"""The one door to sending mail. For now each message becomes a file in the outbox."""

import os
from email.message import EmailMessage
from email.policy import default
from pathlib import Path
from typing import Protocol


class Mailer(Protocol):
    def send(self, message: EmailMessage, key: str) -> None:
        """Sends one message. The same key never makes a second message."""


class OutboxMailer:
    def __init__(self, folder: Path) -> None:
        self.folder = folder
        folder.mkdir(parents=True, exist_ok=True)

    def send(self, message: EmailMessage, key: str) -> None:
        part = self.folder / f"{key}.part"
        part.write_bytes(message.as_bytes(policy=default.clone(utf8=True)))
        os.replace(part, self.folder / f"{key}.eml")
