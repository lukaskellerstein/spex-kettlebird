"""Request bodies and their limits."""

import re
import uuid
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field

from ..config import KINDS


def _clean_line(value: str) -> str:
    value = value.strip()
    if not value or any(ord(c) < 32 or ord(c) == 127 or c in "  " for c in value):
        raise ValueError("must be one non-empty line")
    return value


def _email(value: str) -> str:
    value = value.strip()
    if not re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+", value):
        raise ValueError("not an email address")
    return value


def _postcode(value: str) -> str:
    digits = value.replace(" ", "")
    if not re.fullmatch(r"[1-7]\d{4}", digits):  # Czech PSČ start with 1 to 7
        raise ValueError("not a Czech postcode")
    return f"{digits[:3]} {digits[3:]}"


Line = Annotated[str, Field(max_length=200), AfterValidator(_clean_line)]


class BasketLine(BaseModel):
    variant_id: int = Field(ge=1, le=2**62)
    quantity: int = Field(ge=1, le=50)

    def pair(self) -> tuple[int, int]:
        return self.variant_id, self.quantity


class Basket(BaseModel):
    lines: list[BasketLine] = Field(max_length=50)


class Customer(BaseModel):
    """No country field: the store ships only inside Czechia."""

    name: Line
    email: Annotated[str, Field(max_length=200), AfterValidator(_email)]
    street: Line
    city: Line
    postcode: Annotated[str, Field(max_length=10), AfterValidator(_postcode)]


class Checkout(Basket):
    lines: list[BasketLine] = Field(min_length=1, max_length=50)
    customer: Customer
    checkout_key: uuid.UUID
    expected_total: int


class Login(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)


class VariantIn(BaseModel):
    size_g: int | None = None
    price: int = Field(gt=0, le=100_000_000)
    stock: int = Field(ge=0, le=1_000_000)
    stock_was: int | None = None


class ProductIn(BaseModel):
    kind: Literal[KINDS]
    name: Line
    description: str = Field(min_length=1, max_length=2000)
    variants: list[VariantIn] = Field(min_length=1, max_length=3)


class Visibility(BaseModel):
    hidden: bool
