"""One app: the API, the product photos and the built React pages."""

import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import catalogue
from .db import Database
from .seed import seed


def create_app(data_dir: Path | None = None, static_dir: Path | None = None) -> FastAPI:
    data = data_dir or Path(os.environ.get("KETTLEBIRD_DATA_DIR", "data"))
    static = static_dir or Path(os.environ.get("KETTLEBIRD_STATIC_DIR", "../frontend/dist"))
    photos = data / "photos"
    db = Database(data / "kettlebird.db")
    seed(db, photos)

    app = FastAPI(title="Kettlebird", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.db = db
    app.state.data_dir = data

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    app.include_router(catalogue.router)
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
