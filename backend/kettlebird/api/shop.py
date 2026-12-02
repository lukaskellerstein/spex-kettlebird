"""Public endpoints. No account is needed."""

from fastapi import APIRouter, Request

from ..config import SHIPPING_HALERE
from .models import Basket, Checkout

router = APIRouter(prefix="/api")


@router.get("/info")
def info(request: Request):
    return {
        "test_payments": request.app.state.provider.test_mode,
        "shipping": SHIPPING_HALERE,
    }


@router.get("/products")
def products(request: Request):
    return request.app.state.catalog.list()


@router.get("/products/{product_id}")
def product(product_id: int, request: Request):
    return request.app.state.catalog.get(product_id)


@router.post("/basket/quote")
def quote(basket: Basket, request: Request):
    return request.app.state.orders.quote([line.pair() for line in basket.lines])


@router.post("/checkout")
def checkout(body: Checkout, request: Request):
    return request.app.state.orders.checkout(
        [line.pair() for line in body.lines],
        body.customer.model_dump(),
        str(body.checkout_key),
        body.expected_total,
    )


@router.get("/orders/{token}")
def order(token: str, request: Request):
    return request.app.state.orders.by_token(token)


@router.api_route("/payments/notify", methods=["GET", "POST"])
def notify(request: Request):
    """A provider says something changed. We ask it what; we do not take its word."""
    reference = request.app.state.provider.reference_from_notification(request.query_params)
    if reference:
        request.app.state.orders.settle(reference)
    return {"ok": True}
