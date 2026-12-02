# The whole store in one image: the API serves the built web UI.

FROM node:24-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim AS api
COPY --from=ghcr.io/astral-sh/uv:0.13.5 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_PROJECT_ENVIRONMENT=/app/venv UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=never
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY backend/kettlebird ./kettlebird
RUN uv sync --locked --no-dev --no-editable

FROM python:3.13-slim
RUN useradd --uid 10001 --user-group --no-create-home kettlebird \
    && mkdir /data && chown kettlebird:kettlebird /data
COPY --from=api /app/venv /app/venv
COPY --from=web /web/dist /app/web
ENV KETTLEBIRD_DATA_DIR=/data KETTLEBIRD_WEB_DIR=/app/web PYTHONUNBUFFERED=1
USER 10001
VOLUME /data
EXPOSE 8000
CMD ["/app/venv/bin/uvicorn", "kettlebird.main:create_app", "--factory", \
     "--host", "0.0.0.0", "--port", "8000"]
