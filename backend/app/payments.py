"""The one door to a payment provider. A real provider implements PaymentProvider."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

from fastapi import APIRouter


@dataclass(frozen=True)
class PaymentResult:
    order_token: str
    paid: bool


class InvalidResult(Exception):
    """The message did not come from the provider."""


@dataclass(frozen=True)
class Payable:
    status: str
    total: int  # hellers


@dataclass(frozen=True)
class Store:
    """What a provider's own pages may ask of the store."""

    find_order: Callable[[str], Payable | None]
    deliver: Callable[[bytes, str], None]  # a signed result: body, signature


class PaymentProvider(Protocol):
    def start(self, order_token: str, amount: int) -> str:
        """Begins a payment and returns the address where the customer pays."""

    def read_result(self, body: bytes, signature: str) -> PaymentResult:
        """Checks a result message. Raises InvalidResult if it is not the provider's."""

    def pages(self, store: Store) -> APIRouter | None:
        """Pages the provider needs inside this app, if any."""
