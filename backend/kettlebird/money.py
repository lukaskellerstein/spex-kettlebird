def format_czk(halere: int) -> str:
    """1234550 -> '12 345,50 Kč' (non-breaking spaces)."""
    crowns, rest = divmod(halere, 100)
    text = f"{crowns:,}".replace(",", " ")
    if rest:
        text += f",{rest:02d}"
    return f"{text} Kč"
