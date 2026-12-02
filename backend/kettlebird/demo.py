"""Made-up sample goods, for trying the store out. Never added on its own."""

import io

from PIL import Image, ImageDraw

from .catalog import Catalog
from .config import Settings
from .images import save_photo

TEAS = [
    ("green", "Sencha", "Svěží japonský zelený čaj s travnatou chutí.", "#7a9e52", 89),
    ("green", "Long Jing", "Ploché lístky, oříšková a jemně nasládlá chuť.", "#94ab5c", 119),
    ("black", "Assam", "Silný a sladový černý čaj, snese i mléko.", "#6b3a22", 79),
    ("oolong", "Tie Guan Yin", "Květinový oolong, který vydrží několik nálevů.", "#a8823c", 139),
    ("herbal", "Máta peprná", "Čistá máta bez kofeinu, dobrá po jídle.", "#3f8f74", 59),
]
WARES = [
    ("teapot", "Litinová konvička 0,8 l", "Drží teplo dlouho. S nerezovým sítkem.", "#33383d", 890),
    ("cup", "Porcelánový šálek 150 ml", "Tenkostěnný bílý šálek.", "#8d9aa8", 190),
]


def _picture(colour: str, ware: bool) -> bytes:
    img = Image.new("RGB", (800, 600), "#f4efe6")
    draw = ImageDraw.Draw(img)
    if ware:
        draw.rounded_rectangle((250, 190, 550, 450), radius=90, fill=colour)
    else:
        for i in range(36):
            x, y = 220 + (i % 9) * 40, 180 + (i // 9) * 65 + (i % 3) * 8
            draw.ellipse((x, y, x + 55, y + 28), fill=colour, outline="#f4efe6")
    out = io.BytesIO()
    img.save(out, "PNG")
    return out.getvalue()


def seed(settings: Settings, catalog: Catalog) -> int:
    if catalog.list(admin=True):
        return 0
    goods = TEAS + WARES
    for kind, name, text, colour, crowns in goods:
        ware = (kind, name, text, colour, crowns) in WARES
        if ware:
            variants = [{"size_g": None, "price": crowns * 100, "stock": 8}]
        else:
            variants = [
                {"size_g": 50, "price": crowns * 100, "stock": 20},
                {"size_g": 100, "price": round(crowns * 1.8) * 100, "stock": 12},
                {"size_g": 250, "price": round(crowns * 4) * 100, "stock": 0 if name == "Assam" else 6},
            ]
        product_id = catalog.create(kind, name, text, variants)
        catalog.set_photo(product_id, save_photo(_picture(colour, ware), settings.photo_dir))
        catalog.set_hidden(product_id, False)
    return len(goods)
