import pytest

from shop.services.money import (
    format_money,
    line_total,
    order_total,
    parse_money,
    to_decimal_string,
)


def test_format_money():
    assert format_money(0, "eur") == "€0.00"
    assert format_money(1999, "eur") == "€19.99"
    assert format_money(5, "usd") == "$0.05"
    assert format_money(12345, "czk") == "123.45 Kč"
    assert format_money(100, "chf") == "1.00 CHF"


def test_totals_are_exact_integers():
    assert line_total(1999, 3) == 5997
    items, total = order_total([(1999, 3), (333, 1)], 500)
    assert (items, total) == (6330, 6830)
    assert isinstance(total, int)
    # 0.1 + 0.2 style float traps do not exist with minor units
    assert order_total([(10, 1), (20, 1)], 0) == (30, 30)


@pytest.mark.parametrize(
    "text,expected",
    [("12.50", 1250), ("0", 0), ("5", 500), ("5,5", 550), (" 19.99 ", 1999), ("0.07", 7)],
)
def test_parse_money(text, expected):
    assert parse_money(text) == expected


@pytest.mark.parametrize("text", ["abc", "", "1.234", "NaN", "inf"])
def test_parse_money_rejects(text):
    with pytest.raises(ValueError):
        parse_money(text)


def test_round_trip():
    assert to_decimal_string(1250) == "12.50"
    assert parse_money(to_decimal_string(7)) == 7
