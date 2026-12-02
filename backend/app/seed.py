"""Made-up sample products for an empty database, for the owners to replace."""

from pathlib import Path

from .db import TEA_SIZES, Database

# name, kind, text, prices in CZK for 50 g / 100 g / 250 g
TEAS = [
    ("Misty Hill Sencha", "green", "Fresh and grassy, with a sweet finish.", (89, 159, 349)),
    ("Jasmine Pearls", "green", "Hand-rolled green tea scented with jasmine.", (129, 229, 499)),
    ("Golden Assam", "black", "A strong, malty breakfast tea.", (79, 139, 299)),
    ("Smoky Pine", "black", "Black tea dried over pine wood.", (99, 179, 389)),
    ("High Mountain Oolong", "oolong", "Light, floral, good for many infusions.", (149, 269, 599)),
    ("Meadow Mint", "herbal", "Peppermint and lemon balm, no caffeine.", (69, 119, 259)),
    ("Evening Chamomile", "herbal", "Whole chamomile flowers for a calm evening.", (65, 109, 239)),
]
# name, text, price in CZK, stock
TEAWARE = [
    ("Clay Teapot", "A 400 ml unglazed clay pot.", 690, 5),
    ("Porcelain Cup", "A thin white cup, 150 ml.", 190, 12),
]
COLOURS = {
    "green": "#6b8f4e",
    "black": "#6b3f2a",
    "oolong": "#b0813a",
    "herbal": "#7d6a99",
    "teaware": "#5c7480",
}


def _placeholder(photo_dir: Path, file_name: str, label: str, kind: str) -> str:
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">'
        f'<rect width="400" height="300" fill="{COLOURS[kind]}"/>'
        '<text x="200" y="155" fill="#fff" font-size="26" font-family="sans-serif" '
        f'text-anchor="middle">{label}</text></svg>'
    )
    (photo_dir / file_name).write_text(svg, encoding="utf-8")
    return file_name


def seed(db: Database, photo_dir: Path) -> None:
    photo_dir.mkdir(parents=True, exist_ok=True)
    with db.connect(write=True) as conn:
        if conn.execute("SELECT 1 FROM products LIMIT 1").fetchone():
            return

        def add(name: str, kind: str, text: str) -> int:
            number = conn.execute("SELECT count(*) FROM products").fetchone()[0] + 1
            photo = _placeholder(photo_dir, f"sample-{number}.svg", name, kind)
            cursor = conn.execute(
                "INSERT INTO products (name, kind, description, photo) VALUES (?, ?, ?, ?)",
                (name, kind, text, photo),
            )
            assert cursor.lastrowid is not None
            return cursor.lastrowid

        for name, kind, text, prices in TEAS:
            product_id = add(name, kind, text)
            for size, price in zip(TEA_SIZES, prices, strict=True):
                conn.execute(
                    "INSERT INTO variants (product_id, size, price, stock) VALUES (?, ?, ?, ?)",
                    (product_id, size, price * 100, 20),
                )
        for name, text, price, stock in TEAWARE:
            conn.execute(
                "INSERT INTO variants (product_id, size, price, stock) VALUES (?, NULL, ?, ?)",
                (add(name, "teaware", text), price * 100, stock),
            )
