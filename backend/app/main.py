"""One app: the API, the product photos and the built React pages."""

import os
import time
from collections.abc import Callable
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import admin, admin_orders, auth, catalogue, orders
from .db import Database
from .fake_payment import FakePaymentProvider
from .mail import OutboxMailer
from .payments import InvalidResult, PaymentProvider, Store
from .seed import seed
from .settlement import expire_unpaid, find_order, settle


def invalid_input(request: Request, error: Exception) -> JSONResponse:
    """One readable sentence instead of the list of validation errors."""
    assert isinstance(error, RequestValidationError)
    fields = sorted({str(e["loc"][-1]) for e in error.errors()})
    return JSONResponse({"detail": f"Please check: {', '.join(fields)}"}, status_code=422)


def release_expired(request: Request) -> None:
    """Runs before every route, so no one sees stock held by an expired order."""
    expire_unpaid(request.app.state.db, request.app.state.clock())


def create_app(
    data_dir: Path | None = None,
    static_dir: Path | None = None,
    clock: Callable[[], float] = time.time,
    payments: PaymentProvider | None = None,
    setup_code: str | None = None,
) -> FastAPI:
    data = data_dir or Path(os.environ.get("KETTLEBIRD_DATA_DIR", "data"))
    static = static_dir or Path(os.environ.get("KETTLEBIRD_STATIC_DIR", "../frontend/dist"))
    photos = data / "photos"
    db = Database(data / "kettlebird.db")
    seed(db, photos)
    mailer = OutboxMailer(data / "outbox")
    provider = payments or FakePaymentProvider()

    app = FastAPI(
        title="Kettlebird",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        dependencies=[Depends(release_expired)],
    )
    app.state.db = db
    app.state.data_dir = data
    app.state.clock = clock
    app.state.payments = provider
    app.state.setup_code = (
        os.environ.get("KETTLEBIRD_SETUP_CODE", "") if setup_code is None else setup_code
    )
    # Set this where the store is served over https.
    app.state.secure_cookies = os.environ.get("KETTLEBIRD_SECURE_COOKIES") == "1"
    app.add_exception_handler(RequestValidationError, invalid_input)

    def deliver(body: bytes, signature: str) -> None:
        settle(db, mailer, provider.read_result(body, signature))

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/api/payments/notify")
    async def notify(request: Request) -> dict[str, str]:
        body = await request.body()
        try:
            await run_in_threadpool(deliver, body, request.headers.get("x-payment-signature", ""))
        except InvalidResult:
            raise HTTPException(403, "Not a result from the payment provider") from None
        return {"status": "ok"}

    app.include_router(catalogue.router)
    app.include_router(orders.router)
    app.include_router(auth.router)
    app.include_router(admin.router)
    app.include_router(admin_orders.router)
    pages = provider.pages(Store(find_order=lambda t: find_order(db, t), deliver=deliver))
    if pages:
        app.include_router(pages)
    app.mount("/photos", StaticFiles(directory=photos), name="photos")

    @app.get("/{path:path}")
    def page(path: str) -> FileResponse:
        """A built file, else the React page, which does its own routing."""
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404, "Not found")
        root = static.resolve()
        wanted = (root / path).resolve()
        if wanted.is_relative_to(root) and wanted.is_file():
            return FileResponse(wanted)
        if not (root / "index.html").is_file():
            raise HTTPException(404, "The pages are not built")
        return FileResponse(root / "index.html")

    return app
