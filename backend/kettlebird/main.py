"""One app that serves the API, the product photos and the built web UI."""

import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from kettlebird import catalogue, orders
from kettlebird.db import init_store, photos_dir

_REPO = Path(__file__).resolve().parents[2]


def create_app(data_dir: Path | None = None, web_dir: Path | None = None) -> FastAPI:
    data = data_dir or Path(os.environ.get("KETTLEBIRD_DATA_DIR", _REPO / "data"))
    web = web_dir or Path(os.environ.get("KETTLEBIRD_WEB_DIR", _REPO / "frontend" / "dist"))
    index = web / "index.html"
    if not index.is_file():
        raise RuntimeError(f"No built web UI in {web}. Run: npm --prefix frontend run build")

    shipping_czk = orders.shipping_from_settings()

    init_store(data)

    app = FastAPI(title="Kettlebird")
    app.include_router(catalogue.router(data))
    app.include_router(orders.router(data, shipping_czk))
    app.mount("/photos", StaticFiles(directory=photos_dir(data)), name="photos")
    app.mount("/assets", StaticFiles(directory=web / "assets"), name="assets")

    # Last: every other path is a page of the web UI, which shows its own not-found page.
    @app.get("/{path:path}", include_in_schema=False)
    def web_ui(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        return FileResponse(index)

    return app
