"""Exact money helpers. Amounts are integers in minor units; no floats (FR-022)."""

from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

_SYMBOLS = {"eur": "€", "usd": "$", "gbp": "£", "czk": "Kč"}


def format_money(minor, currency="eur"):
    sign = "-" if minor < 0 else ""
    major, cents = divmod(abs(int(minor)), 100)
    amount = f"{sign}{major}.{cents:02d}"
    symbol = _SYMBOLS.get(str(currency).lower())
    if symbol is None:
        return f"{amount} {str(currency).upper()}"
    if symbol == "Kč":
        return f"{amount} {symbol}"
    return f"{symbol}{amount}"


def line_total(unit_price, quantity):
    return int(unit_price) * int(quantity)


def order_total(lines, shipping):
    """lines: iterable of (unit_price, quantity). Returns (items_total, total)."""
    items_total = sum(line_total(price, qty) for price, qty in lines)
    return items_total, items_total + int(shipping)


def parse_money(text):
    """Convert a decimal entered by a person ('12.50') to minor units, exactly.

    Raises ValueError for anything that is not a plain decimal with at most
    two fractional digits.
    """
    try:
        value = Decimal(str(text).strip().replace(",", "."))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError("Enter an amount such as 12.50") from exc
    if not value.is_finite():
        raise ValueError("Enter an amount such as 12.50")
    if value != value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP):
        raise ValueError("Use at most two decimal places")
    return int((value * 100).to_integral_value())


def to_decimal_string(minor):
    major, cents = divmod(int(minor), 100)
    return f"{major}.{cents:02d}"
