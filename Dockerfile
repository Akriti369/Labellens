# Stage 1: Build React + Vite frontend
FROM node:20-slim AS web-builder
WORKDIR /app/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci
COPY apps/web/ ./
RUN npm run build

# Stage 2: Python 3.11 + PaddleOCR + Bun runtime
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    BUN_BIN=bun \
    PADDLE_PDX_CACHE_HOME=/opt/paddlex \
    HOME=/tmp

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    unzip \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Install Bun for the TypeScript domain parser
RUN curl -fsSL https://bun.sh/install | bash \
    && mv /root/.bun/bin/bun /usr/local/bin/bun \
    && chmod 755 /usr/local/bin/bun

WORKDIR /app

# Install Python OCR + FastAPI dependencies
COPY server/ocr/requirements.txt /app/server/ocr/requirements.txt
RUN pip install --no-cache-dir -r /app/server/ocr/requirements.txt

# Pre-download PaddleOCR 3.2.0 models into /opt/paddlex (world-readable for HF Spaces UID 1000)
RUN mkdir -p /opt/paddlex && python -c "from paddleocr import PaddleOCR; PaddleOCR(doc_orientation_classify_model_name='PP-LCNet_x1_0_doc_ori', text_detection_model_name='PP-OCRv5_mobile_det', text_recognition_model_name='en_PP-OCRv5_mobile_rec', use_doc_orientation_classify=True, use_doc_unwarping=False, use_textline_orientation=False, device='cpu')" \
    && chmod -R a+rX /opt/paddlex

# Copy server code and built frontend
COPY server/package.json /app/server/package.json
COPY server/src /app/server/src
COPY server/ocr /app/server/ocr
COPY data/synthetic /app/data/synthetic
COPY --from=web-builder /app/apps/web/dist /app/apps/web/dist

RUN mkdir -p /app/data/private/ocr_cache /app/data/private/evaluation && chmod -R 777 /app/data/private

WORKDIR /app/server/ocr
EXPOSE 7860

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-7860}"]
