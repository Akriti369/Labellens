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
- **3-Column Workspace, Test Lab & Evaluation:** Side-by-side Parcel Preview, Receiver Details, and Sender Details with bounding-box highlighting, canonical Test Lab fixtures, and anonymized evaluation reporting.

## Evaluation Summary

| Benchmark / Suite | Result | Notes |
|---|---|---|
| **Bun Parser Suite** (`bun.cmd test server/src/modules/label-scan/domain`) | **44 / 44 pass** (`222` assertions) | Includes Page 8 acceptance & canonical Test Lab fixtures |
| **Pytest OCR API Suite** (`pytest server/ocr/test_ocr_api.py`) | **10 / 10 pass** | Quality gate, health readiness, and API validation |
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

Run tests anytime with `bun test server/src/modules/label-scan/domain` and `server\ocr\.venv\Scripts\python.exe -m pytest server\ocr\test_ocr_api.py`.

## Limitations & Privacy

- All OCR processing runs locally on CPU; private dataset images, OCR caches, and evaluation outputs under `data/private/` are excluded via `.gitignore`.
- The private 80-image dataset has `0` manually verified ground-truth annotations (`accuracyAvailable: false`), so private dataset numbers reflect extraction coverage rather than verified accuracy.
- Multi-state (`32`) and multi-locality Indian PINs remain flagged for manual review when printed city/state evidence is missing or ambiguous.
