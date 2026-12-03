"""Basket held in the signed session cookie as {product_id: quantity}.

Every read re-validates visibility, availability and the current price, so a
stale cookie can never buy a hidden, sold-out or re-priced product unseen.
Public messages never reveal stock counts (Constitution IV).
"""

from dataclasses import dataclass

from shop.models import Order, Product
from shop.services.availability import available_units

SESSION_KEY = "basket"
MAX_QUANTITY = 99


class BasketError(Exception):
    pass


@dataclass
class BasketLine:
    product: Product
    quantity: int
    unit_price: int
    problem: str = ""

    @property
    def line_total(self):
        return self.unit_price * self.quantity

    @property
    def ok(self):
        return not self.problem


def _raw(request):
    data = request.session.get(SESSION_KEY) or {}
    clean = {}
    for key, qty in data.items():
        try:
            clean[str(int(key))] = max(1, min(int(qty), MAX_QUANTITY))
        except (TypeError, ValueError):
            continue
    return clean


def _save(request, data):
    request.session[SESSION_KEY] = data
    request.session.modified = True


def count(request):
    return sum(_raw(request).values())


def clear(request):
    request.session.pop(SESSION_KEY, None)
    request.session.modified = True


def _parse_quantity(quantity):
    try:
        quantity = int(quantity)
    except (TypeError, ValueError) as exc:
        raise BasketError("Enter a whole number of items.") from exc
    if quantity < 1:
        raise BasketError("The quantity must be at least 1.")
    if quantity > MAX_QUANTITY:
        raise BasketError("That quantity is too large.")
    return quantity


def _own_pending_order(request):
    """The visitor's own unpaid order, if any: its hold must not count against them."""
    token = request.session.get("pending_order")
    if not token:
        return None
    return Order.objects.filter(token=token, payment_status="pending").first()


def _purchasable(request, product_id):
    try:
        product = Product.objects.get(pk=product_id)
    except (Product.DoesNotExist, ValueError, TypeError):
        raise BasketError("That product is not available.") from None
    if not product.visible:
        raise BasketError("That product is not available.")
    if available_units(product, _own_pending_order(request)) < 1:
        raise BasketError("That product is out of stock.")
    return product


def add(request, product_id, quantity=1):
    quantity = _parse_quantity(quantity)
    product = _purchasable(request, product_id)
    data = _raw(request)
    key = str(product.pk)
    new_quantity = data.get(key, 0) + quantity
    if new_quantity > available_units(product, _own_pending_order(request)):
        raise BasketError("There is not enough of that product in stock for that quantity.")
    data[key] = new_quantity
    _save(request, data)


def update(request, product_id, quantity):
    quantity = _parse_quantity(quantity)
    data = _raw(request)
    key = str(int(product_id))
    if key not in data:
        raise BasketError("That product is not in your basket.")
    data[key] = quantity
    _save(request, data)


def remove(request, product_id):
    data = _raw(request)
    data.pop(str(int(product_id)), None)
    _save(request, data)


def lines(request):
    """Current basket lines, priced from the current catalogue, with problems flagged."""
    data = _raw(request)
    products = Product.objects.in_bulk([int(k) for k in data])
    own = _own_pending_order(request)
    result = []
    for key, quantity in data.items():
        product = products.get(int(key))
        if product is None or not product.visible:
            if product is not None:
                result.append(BasketLine(product, quantity, product.price, "No longer available"))
            continue
        problem = ""
        avail = available_units(product, own)
        if avail < 1:
            problem = "Out of stock"
        elif quantity > avail:
            problem = "Not enough in stock for this quantity"
        result.append(BasketLine(product, quantity, product.price, problem))
    return result
