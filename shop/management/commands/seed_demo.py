"""Create demo products for local checks only. Never run against the live shop."""

import io

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from PIL import Image

from shop.models import Product

DEMO = {
    "green": ["Sencha", "Gunpowder", "Jasmine pearls"],
    "black": ["Assam", "Darjeeling", "Earl Grey"],
    "oolong": ["Tieguanyin", "Milk oolong"],
    "herbal": ["Peppermint", "Chamomile"],
    "teapot": ["Clay teapot"],
    "cup": ["Porcelain cup"],
}
COLOURS = {
    "green": (90, 140, 80),
    "black": (80, 50, 40),
    "oolong": (170, 120, 60),
    "herbal": (120, 160, 120),
    "teapot": (150, 150, 160),
    "cup": (220, 220, 215),
}


class Command(BaseCommand):
    help = "Create a few demo products per kind with small generated photos (local use only)."

    def handle(self, *args, **options):
        created = 0
        for kind, names in DEMO.items():
            for i, name in enumerate(names):
                if Product.objects.filter(name=name).exists():
                    continue
                buf = io.BytesIO()
                Image.new("RGB", (600, 400), COLOURS[kind]).save(buf, "JPEG")
                product = Product(
                    kind=kind,
                    name=name,
                    short_text=f"Demo {kind} item: {name}.",
                    price=800 + 350 * i,
                    stock=5 + i,
                )
                product.photo.save(f"{kind}-{i}.jpg", ContentFile(buf.getvalue()), save=False)
                product.save()
                created += 1
        self.stdout.write(self.style.SUCCESS(f"Created {created} demo products."))
