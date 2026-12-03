from django.conf import settings

from shop.models import Product
from shop.services import basket


def shop_globals(request):
    if request.path.startswith("/office/"):
        return {}
    return {
        "basket_count": basket.count(request),
        "ship_to_country": settings.SHIP_TO_COUNTRY,
        "kinds": Product.KINDS,
    }
