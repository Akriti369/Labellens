---
title: LabelLens
sdk: docker
app_port: 7860
---

<p align="center">
  <img src="docs/assets/banner.svg" alt="LabelLens — Read the label. Find the right details." width="100%" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.11-0F766E?style=flat-square&logo=python&logoColor=white" alt="Python 3.11" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-0F766E?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/PaddleOCR-3.2.0-134E4A?style=flat-square" alt="PaddleOCR 3.2.0" />
  <img src="https://img.shields.io/badge/FastAPI-0.115-0F766E?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/React-18-0F766E?style=flat-square&logo=react&logoColor=white" alt="React 18" />
  <img src="https://img.shields.io/badge/Bun-1.4-134E4A?style=flat-square&logo=bun&logoColor=white" alt="Bun" />
</p>

**LabelLens** (*Read the label. Find the right details.*) is a local, CPU-only courier parcel label scanner and dual-party field extractor. It solves a common OCR parsing failure where a missing receiver phone causes a fallback to promote the sender's phone into `receiverPhone` with false confidence.

> **Independent POC Notice:** LabelLens is an independent Proof of Concept built from the Hisaab Sathi OCR brief and the supplied 80-image dataset. It is not a patch to the original production repository, which was unavailable.

## Preview

<p align="center">
  <img src="docs/assets/landing-preview.png" alt="LabelLens Landing Page" width="100%" />
</p>

<p align="center">
  <img src="docs/assets/scanner-preview.png" alt="LabelLens 3-Column Scanner Workspace (synthetic label)" width="100%" />
</p>

*All screenshots use synthetic placeholder labels; no customer PII is exposed.*

## Architecture

```mermaid
flowchart LR
  UI["React + Vite UI"] -->|"/api/scan"| API["FastAPI (Python 3.11)"]
  API --> QG["Quality Gate & Upright Rotation"]
  QG --> OCR["PaddleOCR 3.2.0 + ZXing-C++"]
  OCR --> BRIDGE["Python-to-Bun Bridge"]
  BRIDGE --> PARSER["Layout-Aware Parser + Offline Postal Directory"]
  PARSER --> OUT["Dual-Party JSON & Review Flags"]
```

For detailed design decisions, folder structure, and root-cause notes, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ROOT_CAUSE_ANALYSIS.md](docs/ROOT_CAUSE_ANALYSIS.md).

## Key Capabilities

- **CPU-Only OCR & Barcodes:** Runs `PP-LCNet_x1_0_doc_ori`, `PP-OCRv5_mobile_det`, `en_PP-OCRv5_mobile_rec`, and `ZXing-C++ 2.3.0` on CPU, initialized once at FastAPI startup.
- **Ownership-First Dual-Party Parsing:** Separates `receiver`, `sender`, `buyer`, `courier`, and `tracking` blocks across vertical, reversed, and side-by-side layouts so sender/buyer/AWB numbers never leak into receiver fields.
- **Semantic & Postal Validation:** Filters payment (`COD`), hub (`HUB:`), and sample banners without corrupting words like `Model` or `Pharmacy`, and validates locations offline against `19,238` Indian PIN codes (`data/postal/in_postal_directory.json`, GeoNames CC BY 4.0) without fabricating missing fields.
- **3-Column Workspace, Exports & Test Lab:** Side-by-side Parcel Preview, Receiver Details, and Sender Details with bounding-box highlighting, `Copy Receiver/Sender Details`, and a compact `Export` menu (`Copy JSON`, `Download JSON`, `Download CSV` with formula-injection protection) reflecting manual edits.
- **OMS API Integration:** `POST /api/extract` returns a minimal business JSON schema without raw OCR, bounding boxes, or Base64 images.

## Evaluation Summary

| Benchmark / Suite | Result | Notes |
|---|---|---|
| **Bun Parser & Export Suites** | **51 / 51** parser + **3 / 3** export pass | `255` + `18` assertions (`parse-label.spec.ts`, `businessExport.test.ts`) |
| **Pytest OCR API Suite** | **12 / 12 pass** | Quality gate, health readiness, `/api/scan`, and `/api/extract` |
| **Frontend Build** (`cd apps/web && npm.cmd run build`) | **0 errors** | `tsc -b && vite build` |
| **Verified Synthetic Ground Truth** (`8` unseen labels, `14` fields each) | **8 / 8 fully correct** | `0` sender-phone leakage, `0` missing-field false positives |
| **Private 80-Image Dataset** (`scripts/evaluate_dataset.py`) | **80 / 80 OCR ok** (`0` failed) | **Extraction coverage** (not accuracy; `0` verified annotations): `78` receiver names, `64` phones, `77` addresses, `69` PINs, `9` sender phones excluded, `0` cross-block assignments, `60.0%` (`48/80`) receiver review rate, `95.0%` (`76/80`) sender review rate |

## Quick Start

```powershell
# 1. Python 3.11 OCR environment & models
py -3.11 -m venv server\ocr\.venv
server\ocr\.venv\Scripts\python.exe -m pip install -r server\ocr\requirements.txt
server\ocr\.venv\Scripts\python.exe scripts\download_models.py

# 2. Build React frontend (requires Node.js & Bun)
cd apps\web
npm install
npm run build

# 3. Start backend + UI on http://127.0.0.1:8000
cd ..\..\server\ocr
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Run tests anytime with `bun test server/src/modules/label-scan/domain`, `bun test apps/web/src/utils/businessExport.test.ts`, and `server\ocr\.venv\Scripts\python.exe -m pytest server\ocr\test_ocr_api.py`.

## Docker Compose Deployment (Linux Server)

Minimum recommended server specs: **2 vCPU, 4 GB RAM** (for CPU-only PaddleOCR + Bun), **4 GB free disk**.

```bash
# Build and start on default port 7860 (or override with LABELLENS_PORT=8080)
docker compose up -d --build

# Verify readiness
docker compose ps
curl -fsS http://127.0.0.1:7860/api/health
```

- **Troubleshooting:** Allow up to `60s` (`start_period: 60s`) for initial PaddleOCR model loading. View logs with `docker compose logs -f labellens`.

## OMS API Integration (`POST /api/extract`)

External order management systems can extract clean receiver, sender, and shipment fields without receiving raw OCR lines, bounding boxes, or Base64 image strings:

```bash
curl -X POST http://127.0.0.1:7860/api/extract -F "file=@synthetic_label.jpg"
```

```json
{
  "receiver": {
    "name": "Example Buyer",
    "phone": null,
    "alternatePhones": [],
    "landlinePhone": null,
    "address": "12 Sample Road, Pune, Maharashtra",
    "city": "Pune",
    "pinCode": "411045",
    "state": "Maharashtra",
    "country": null,
    "cityStateVerified": true
  },
  "sender": {
    "name": "Demo Dispatch Hub",
    "phone": "9876543210",
    "alternatePhones": [],
    "landlinePhone": null,
    "address": "Plot 5, Indore, Madhya Pradesh",
    "city": "Indore",
    "pinCode": "452010",
    "state": "Madhya Pradesh",
    "country": null
  },
  "shipment": { "awbNumber": "LLTEST000001", "referenceNumber": null },
  "confidence": { "ocrConfidence": 0.99, "receiverOwnershipConfidence": 0, "senderOwnershipConfidence": 1 },
  "reviewStatus": { "needsReview": true, "senderNeedsReview": false, "reviewReasons": ["Receiver phone missing — sender phone excluded"] }
}
```

## Limitations & Privacy

- All OCR processing runs locally on CPU; private dataset images, OCR caches, and evaluation outputs under `data/private/` are excluded via `.gitignore`.
- The private 80-image dataset has `0` manually verified ground-truth annotations (`accuracyAvailable: false`), so private dataset numbers reflect extraction coverage rather than verified accuracy.
- Multi-state (`32`) and multi-locality Indian PINs remain flagged for manual review when printed city/state evidence is missing or ambiguous.
