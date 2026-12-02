"""The one way the store takes payment. A provider implements this and nothing else."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, Protocol

from fastapi import APIRouter

Outcome = Literal["paid", "failed", "cancelled"]

# How a provider tells the store what happened to the payment of an order. It may be called
# more than once for one order.
Report = Callable[[int, Outcome], None]


@dataclass(frozen=True)
class PaymentRequest:
    order_number: int
    amount_czk: int
    # The store's page that the customer comes back to.
    return_url: str


class PaymentProvider(Protocol):
    def start(self, request: PaymentRequest) -> str:
        """Open a payment and give the address where the customer pays it."""
        ...

    def router(self, report: Report) -> APIRouter:
        """The provider's own routes. Only the provider calls `report`."""
        ...
