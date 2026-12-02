"""One app: the API, the product photos and the built React pages."""

import os
import time
from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import catalogue, orders
from .db import Database
from .seed import seed


def invalid_input(request: Request, error: Exception) -> JSONResponse:
    """One readable sentence instead of the list of validation errors."""
    assert isinstance(error, RequestValidationError)
    fields = sorted({str(e["loc"][-1]) for e in error.errors()})
    return JSONResponse({"detail": f"Please check: {', '.join(fields)}"}, status_code=422)


def create_app(
    data_dir: Path | None = None,
    static_dir: Path | None = None,
    clock: Callable[[], float] = time.time,
) -> FastAPI:
    data = data_dir or Path(os.environ.get("KETTLEBIRD_DATA_DIR", "data"))
    static = static_dir or Path(os.environ.get("KETTLEBIRD_STATIC_DIR", "../frontend/dist"))
    photos = data / "photos"
    db = Database(data / "kettlebird.db")
    seed(db, photos)

    app = FastAPI(title="Kettlebird", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.db = db
    app.state.data_dir = data
    app.state.clock = clock
    app.add_exception_handler(RequestValidationError, invalid_input)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    app.include_router(catalogue.router)
    app.include_router(orders.router)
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
