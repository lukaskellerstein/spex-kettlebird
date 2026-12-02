from ..config import Settings
from ..db import Database
from .base import PaymentProvider, PaymentRequest, PaymentSession, PaymentStatus
from .fake import FakePaymentProvider

__all__ = [
    "PaymentProvider",
    "PaymentRequest",
    "PaymentSession",
    "PaymentStatus",
    "create_provider",
]


def create_provider(settings: Settings, db: Database) -> PaymentProvider:
    """The one place that chooses the provider. A real one is added here."""
    if settings.payment_provider == "fake":
        return FakePaymentProvider(db)
    raise RuntimeError(f"Unknown payment provider: {settings.payment_provider!r}")
