"""One app that serves the API, the product photos and the built web UI."""

import os
from functools import partial
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from kettlebird import catalogue, health, office, orders, owners
from kettlebird.db import data_dir_from_settings, init_store, photos_dir
from kettlebird.fake_payments import FakePayments
from kettlebird.mail import FolderMailer, Mailer
from kettlebird.payments import PaymentProvider

_REPO = Path(__file__).resolve().parents[2]


def create_app(
    data_dir: Path | None = None,
    web_dir: Path | None = None,
    payments: PaymentProvider | None = None,
    mailer: Mailer | None = None,
) -> FastAPI:
    data = data_dir or data_dir_from_settings()
    web = web_dir or Path(os.environ.get("KETTLEBIRD_WEB_DIR", _REPO / "frontend" / "dist"))
    index = web / "index.html"
    if not index.is_file():
        raise RuntimeError(f"No built web UI in {web}. Run: npm --prefix frontend run build")

    shipping_czk = orders.shipping_from_settings()
    settings = owners.settings_from_env()

    init_store(data)
    # The fakes, until a real provider and real mail replace them here.
    payments = payments or FakePayments(data / "fake-payments")
    mailer = mailer or FolderMailer(data / "mail")

    app = FastAPI(title="Kettlebird")
    # Orders not paid in time are closed before anything reads the stock or an order.
    expire = [Depends(partial(orders.expire_unpaid, data))]
    # No expiry here: the health check must change nothing.
    app.include_router(health.router(data))
    app.include_router(catalogue.router(data), dependencies=expire)
    app.include_router(orders.router(data, shipping_czk, payments), dependencies=expire)
    app.include_router(payments.router(partial(orders.settle, data, mailer)))
    app.include_router(owners.router(data, settings))
    app.include_router(office.router(data, settings), dependencies=expire)
    app.mount("/photos", StaticFiles(directory=photos_dir(data)), name="photos")
    app.mount("/assets", StaticFiles(directory=web / "assets"), name="assets")

    # Last: every other path is a page of the web UI, which shows its own not-found page.
    @app.get("/{path:path}", include_in_schema=False)
    def web_ui(path: str, request: Request) -> Response:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        # The back office pages, except the two that lead into it.
        if (path == "office" or path.startswith("office/")) and path.rstrip("/") not in (
            "office/sign-in",
            "office/setup",
        ):
            if owners.signed_in(data, settings, request) is None:
                return RedirectResponse("/office/sign-in", status_code=303)
        return FileResponse(index)

    return app
