"""Made-up sample products with placeholder photos (spec 001, D8)."""

from dataclasses import dataclass
from html import escape


@dataclass(frozen=True)
class Variant:
    size_g: int | None
    price_czk: int | None
    stock: int


@dataclass(frozen=True)
class Sample:
    name: str
    kind: str
    text: str
    photo: str
    variants: tuple[Variant, ...]


def _tea(
    name: str, kind: str, photo: str, text: str, prices: tuple[int, int, int], stock: int
) -> Sample:
    sizes = zip((50, 100, 250), prices, strict=True)
    variants = tuple(Variant(size, price, stock) for size, price in sizes)
    return Sample(name, kind, text, photo, variants)


def _ware(name: str, photo: str, text: str, price: int, stock: int) -> Sample:
    return Sample(name, "teaware", text, photo, (Variant(None, price, stock),))


SAMPLES = (
    _tea("Misty Hill Sencha", "green", "misty-hill-sencha.svg",
         "A fresh, grassy green tea with a clean finish.", (95, 170, 390), 12),
    _tea("Jade Needle", "green", "jade-needle.svg",
         "Fine, slender leaves with a soft, sweet taste.", (130, 240, 560), 0),
    _tea("Harbour Breakfast", "black", "harbour-breakfast.svg",
         "A strong, malty black tea that takes milk well.", (80, 140, 320), 20),
    _tea("Amber Valley", "black", "amber-valley.svg",
         "A smooth black tea with a hint of honey.", (110, 200, 460), 8),
    _tea("Cloud Gate Oolong", "oolong", "cloud-gate-oolong.svg",
         "Rolled leaves with a creamy, floral cup.", (150, 280, 650), 6),
    _tea("Meadow Mint", "herbal", "meadow-mint.svg",
         "Peppermint and lemon balm, free of caffeine.", (70, 120, 270), 15),
    _tea("Orchard Evening", "herbal", "orchard-evening.svg",
         "Apple, rosehip and chamomile for the end of the day.", (75, 130, 300), 10),
    _ware("Clay Teapot 600 ml", "clay-teapot.svg",
          "A plain clay teapot with a built-in strainer.", 890, 4),
    _ware("White Porcelain Cup", "porcelain-cup.svg",
          "A thin porcelain cup that shows the colour of the tea.", 220, 0),
)

_COLOURS = {
    "green": "#7a9a5b",
    "black": "#7b4a32",
    "oolong": "#b0813f",
    "herbal": "#8a6f9e",
    "teaware": "#6b7b86",
}


def placeholder_svg(sample: Sample) -> str:
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450" viewBox="0 0 600 450">'
        f'<rect width="600" height="450" fill="{_COLOURS[sample.kind]}"/>'
        '<g fill="#fff" font-family="sans-serif" text-anchor="middle">'
        f'<text x="300" y="225" font-size="36">{escape(sample.name)}</text>'
        '<text x="300" y="275" font-size="22" opacity="0.8">placeholder photo</text>'
        "</g></svg>"
    )
