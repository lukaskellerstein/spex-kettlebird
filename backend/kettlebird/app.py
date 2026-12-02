"""Builds the web application: API, photos, fake payment pages and the web UI."""

import asyncio
import contextlib
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .api import admin, shop
from .auth import Auth
from .catalog import Catalog
from .config import Settings
from .db import Database
from .errors import ShopError
from .images import MAX_UPLOAD_BYTES
from .orders import OrderService
from .payments import create_provider

log = logging.getLogger("kettlebird")

SECURITY_HEADERS = {
    "Content-Security-Policy": "default-src 'self'; img-src 'self' blob:; object-src 'none';"
    " base-uri 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    # Order links are secrets; do not send them to other sites.
    "Referrer-Policy": "same-origin",
}


async def _maintenance(orders: OrderService) -> None:
    while True:
        try:
            await asyncio.to_thread(orders.maintain)
        except Exception:
            log.exception("Maintenance failed; will retry")
        await asyncio.sleep(60)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    db = Database(settings.db_path)
    db.migrate()
    settings.photo_dir.mkdir(parents=True, exist_ok=True)
    settings.outbox_dir.mkdir(parents=True, exist_ok=True)
    provider = create_provider(settings, db)
    orders = OrderService(settings, db, provider)

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        task = asyncio.create_task(_maintenance(orders))
        yield
        task.cancel()

    app = FastAPI(title="Kettlebird", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.settings = settings
    app.state.db = db
    app.state.provider = provider
    app.state.orders = orders
    app.state.catalog = Catalog(db)
    app.state.auth = Auth(db)

    @app.exception_handler(ShopError)
    def shop_error(_: Request, error: ShopError):
        return JSONResponse({"error": error.code, **error.extra}, error.status)

    @app.exception_handler(RequestValidationError)
    def invalid(_: Request, error: RequestValidationError):
        fields = sorted({str(e["loc"][-1]) for e in error.errors()})
        return JSONResponse({"error": "invalid", "fields": fields}, 422)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        length = request.headers.get("content-length")
        if request.method in ("POST", "PUT"):
            # A body without a stated length could be endless.
            if "chunked" in request.headers.get("transfer-encoding", "").lower():
                return JSONResponse({"error": "length_required"}, 411)
            if length and int(length) > MAX_UPLOAD_BYTES + 64 * 1024:
                return JSONResponse({"error": "photo_too_big"}, 413)
        response = await call_next(request)
        response.headers.update(SECURITY_HEADERS)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/healthz", include_in_schema=False)
    def healthz():
        return {"ok": True}

    @app.get("/readyz", include_in_schema=False)
    def readyz():
        with db.read() as conn:
            conn.execute("SELECT 1 FROM products LIMIT 1")
        return {"ok": True}

    app.include_router(shop.router)
    app.include_router(admin.public)
    app.include_router(admin.private)
    extra = provider.router(orders.settle)
    if extra:
        app.include_router(extra)
    app.mount("/photos", StaticFiles(directory=settings.photo_dir), name="photos")

    if settings.static_dir:
        static = settings.static_dir
        app.mount("/assets", StaticFiles(directory=static / "assets"), name="assets")

        @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
        def web_ui(path: str):
            if path == "api" or path.startswith("api/"):
                raise ShopError("not_found", 404)
            file = (static / path).resolve()
            if path and file.is_relative_to(static) and file.is_file():
                return FileResponse(file)
            # Every other address is a page of the single-page app.
            return FileResponse(static / "index.html", headers={"Cache-Control": "no-cache"})

    return app
