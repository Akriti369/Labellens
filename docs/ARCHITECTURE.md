# LabelLens — System Architecture

> **Disclaimer:** LabelLens is an independent Proof of Concept (POC) built from the engineering specification and the supplied 80-image dataset. It is **not** a verified modification of the company's original production repository, which was unavailable.

## High-Level Pipeline

```text
+-----------------------------------------------------------------------+
|  Frontend (React + TypeScript + Vite) — Calm Teal Editorial UI        |
|  • Landing Page  • Scanner Workspace  • Test Lab  • Evaluation Tab    |
+-----------------------------------+-----------------------------------+
                                    | HTTP (localhost:5173 -> :8000)
+-----------------------------------v-----------------------------------+
|  FastAPI OCR Service (Python 3.11, CPU-only, Singleton Lifespan)      |
|  1. File & Quality Gate (JPEG/PNG/WebP <=10MB, brightness/glare/blur) |
|  2. Document Orientation: PP-LCNet_x1_0_doc_ori + OpenCV upright      |
|  3. Text Detection & Rec: PP-OCRv5_mobile_det + en_PP-OCRv5_mobile_rec|
|  4. Barcode Decoding: ZXing-C++ 2.3.0 (+ upscaled retry)              |
|  5. Private SHA-256 + Config-Keyed OCR Cache (data/private/ocr_cache) |
+-----------------------------------+-----------------------------------+
                                    | Subprocess JSON Bridge (no shell)
+-----------------------------------v-----------------------------------+
|  Domain Parser (TypeScript + Bun)                                     |
|  • parseLabel(lines, barcodes, pastCorrections)                       |
|  • Spatial block segmentation (Receiver / Sender / Buyer / Tracking)  |
|  • Block-owned phone selection & candidate decision trace             |
|  • Locally reproduced baseline approximation (baseline-parser.ts)     |
+-----------------------------------------------------------------------+
```

## Key Design Decisions

1. **Startup Model Singleton:** `LabelOCREngine.initialize()` runs once in FastAPI's `lifespan` context and is reused across all `/api/scan` requests under a thread lock.
2. **Separation of Concerns:** OCR recognition confidence (`score`) is tracked separately from `receiverOwnershipConfidence`. A `0.99` OCR score on a sender line never overrides block ownership.
3. **Safe Subprocess Bridge:** Python invokes `bun run cli-parse.ts` via `subprocess.run(..., shell=False, timeout=10.0)` with JSON over stdin/stdout—never interpolating user input into shell strings.
4. **Privacy Boundary:** All private dataset images, OCR caches, ground-truth annotations, and per-image evaluation results live under `data/private/` (gitignored). The `/api/evaluation` endpoint serves only anonymized aggregate counts.
