# Stage 1: build the web UI.
FROM node:24-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: install the Python application into a virtual environment.
FROM python:3.13-slim AS api
COPY --from=ghcr.io/astral-sh/uv:0.13.5 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=0
WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend/kettlebird ./kettlebird
RUN uv sync --frozen --no-dev --no-editable

# Stage 3: the image that runs.
FROM python:3.13-slim
RUN useradd --uid 10001 --user-group --no-create-home kettlebird \
 && mkdir -p /data /outbox && chown kettlebird:kettlebird /data /outbox
COPY --from=api /app/.venv /app/.venv
COPY --from=web /web/dist /app/static
ENV PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    KETTLEBIRD_DATA_DIR=/data \
    KETTLEBIRD_STATIC_DIR=/app/static
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/readyz', timeout=3)"]
# One process: SQLite has one writer, and this is plenty for a small shop.
# No access log: it would record the secret order links.
CMD ["uvicorn", "kettlebird.app:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--no-access-log"]
