# Stage 1: Build React + Vite frontend
FROM node:20-slim AS web-builder
WORKDIR /build/apps/web
COPY apps/web/package*.json ./
RUN npm ci
COPY apps/web/ ./
COPY data/synthetic/fixtures.json /build/data/synthetic/fixtures.json
RUN npm run build

# Stage 2: Python 3.11 + PaddleOCR + Bun runtime (Hugging Face Spaces, port 7860)
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    BUN_INSTALL=/usr/local \
    BUN_BIN=bun \
    HOME=/home/user \
    PADDLEX_HOME=/home/user/.paddlex \
    PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    curl \
    unzip \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://bun.sh/install | bash

RUN useradd -m -u 1000 user
WORKDIR /app

COPY server/ocr/requirements.txt /app/server/ocr/requirements.txt
RUN pip install --no-cache-dir -r /app/server/ocr/requirements.txt

COPY server/ /app/server/
COPY scripts/ /app/scripts/
COPY data/evaluation/ /app/data/evaluation/
COPY data/postal/ /app/data/postal/
COPY data/synthetic/ /app/data/synthetic/
COPY --from=web-builder /build/apps/web/dist /app/apps/web/dist

RUN mkdir -p /app/data/private/ocr_cache /app/data/private/evaluation /home/user/.paddlex \
    && python /app/scripts/download_models.py \
    && chown -R user:user /app /home/user

USER user
WORKDIR /app/server/ocr
EXPOSE 7860

CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860"]
