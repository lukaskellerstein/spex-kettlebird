"""The only contract between the shop and a payment provider.

The flow is the one of a redirect gateway:
1. the shop calls create_payment and sends the customer to the returned URL;
2. the provider sends the customer back to return_url and/or calls
   /api/payments/notify;
3. the shop then asks get_status. It never trusts what the browser says.
"""

from abc import ABC, abstractmethod
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from enum import StrEnum

from fastapi import APIRouter


class PaymentStatus(StrEnum):
    OPEN = "open"
    PAID = "paid"
    FAILED = "failed"


@dataclass(frozen=True)
class PaymentRequest:
    order_id: int
    amount: int  # haléře
    currency: str
    email: str
    return_url: str
    notify_url: str


@dataclass(frozen=True)
class PaymentSession:
    reference: str
    redirect_url: str


class PaymentProvider(ABC):
    #: True when no real money moves. The store then shows a test-mode banner.
    test_mode: bool = False

    @abstractmethod
    def create_payment(self, request: PaymentRequest) -> PaymentSession: ...

    @abstractmethod
    def get_status(self, reference: str) -> PaymentStatus: ...

    @abstractmethod
    def cancel_payment(self, reference: str) -> bool:
        """Close an unpaid payment.

        Return True only if this payment can never succeed afterwards: the shop
        then puts the goods back on sale. Return False if it is already paid.
        """

    @abstractmethod
    def reference_from_notification(self, params: Mapping[str, str]) -> str | None:
        """Read the payment reference from a call to /api/payments/notify."""

    def router(self, on_change: Callable[[str], None]) -> APIRouter | None:
        """Extra pages the provider needs inside the app (the fake one has some)."""
        return None
