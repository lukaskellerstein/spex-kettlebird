FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
RUN pip install --no-cache-dir uv
WORKDIR /srv
COPY backend/pyproject.toml backend/uv.lock ./
ENV UV_PROJECT_ENVIRONMENT=/srv/.venv
RUN uv sync --frozen --no-dev --python /usr/local/bin/python3
COPY backend/app ./app
COPY --from=web /web/dist ./static
RUN useradd --uid 10001 --no-create-home kettlebird && mkdir /data && chown kettlebird /data
USER 10001
ENV KETTLEBIRD_DATA_DIR=/data KETTLEBIRD_STATIC_DIR=/srv/static PATH=/srv/.venv/bin:$PATH
EXPOSE 8000
CMD ["uvicorn", "--factory", "app.main:create_app", "--host", "0.0.0.0", "--port", "8000"]
