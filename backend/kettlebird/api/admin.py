"""The back office. Everything except sign-in needs a signed-in owner."""

from typing import Literal

from fastapi import APIRouter, Depends, Request, Response, UploadFile

from ..auth import SESSION_LIFETIME
from ..errors import ShopError
from ..images import MAX_UPLOAD_BYTES, save_photo
from .models import Login, ProductIn, Visibility

COOKIE = "kettlebird_session"


def require_header(request: Request) -> None:
    """Another website cannot add a custom header, so it cannot forge a change."""
    if request.method not in ("GET", "HEAD") and request.headers.get("x-kettlebird") != "1":
        raise ShopError("forbidden", 403)


def require_owner(request: Request) -> str:
    email = request.app.state.auth.owner_for(request.cookies.get(COOKIE))
    if email is None:
        raise ShopError("not_signed_in", 401)
    return email


public = APIRouter(prefix="/api/admin", dependencies=[Depends(require_header)])
private = APIRouter(
    prefix="/api/admin", dependencies=[Depends(require_header), Depends(require_owner)]
)


@public.post("/login")
def login(body: Login, request: Request, response: Response):
    client = request.client.host if request.client else "unknown"
    token = request.app.state.auth.login(body.email, body.password, client)
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        httponly=True,
        samesite="strict",
        secure=request.app.state.settings.secure_cookies,
        path="/api/admin",
    )
    return {"ok": True}


@public.post("/logout")
def logout(request: Request, response: Response):
    request.app.state.auth.logout(request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE, path="/api/admin")
    return {"ok": True}


@private.get("/me")
def me(email: str = Depends(require_owner)):
    return {"email": email}


@private.get("/products")
def products(request: Request):
    return request.app.state.catalog.list(admin=True)


@private.get("/products/{product_id}")
def product(product_id: int, request: Request):
    return request.app.state.catalog.get(product_id, admin=True)


@private.post("/products", status_code=201)
def create(body: ProductIn, request: Request):
    data = body.model_dump()
    return {"id": request.app.state.catalog.create(**data)}


@private.put("/products/{product_id}")
def update(product_id: int, body: ProductIn, request: Request):
    request.app.state.catalog.update(product_id, **body.model_dump())
    return {"ok": True}


@private.post("/products/{product_id}/visibility")
def visibility(product_id: int, body: Visibility, request: Request):
    request.app.state.catalog.set_hidden(product_id, body.hidden)
    return {"ok": True}


@private.post("/products/{product_id}/photo")
def photo(product_id: int, file: UploadFile, request: Request):
    state = request.app.state
    state.catalog.get(product_id, admin=True)  # 404 before any file is written
    name = save_photo(file.file.read(MAX_UPLOAD_BYTES + 1), state.settings.photo_dir)
    old = state.catalog.set_photo(product_id, name)
    if old:
        (state.settings.photo_dir / old).unlink(missing_ok=True)
    return {"ok": True}


@private.get("/orders")
def orders(request: Request, status: Literal["paid", "shipped", "pending_payment", "cancelled"] = "paid"):
    return request.app.state.orders.list_orders(status)


@private.post("/orders/{order_id}/ship")
def ship(order_id: int, request: Request):
    request.app.state.orders.ship(order_id)
    return {"ok": True}
