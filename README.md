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

> **Independent Engineering POC Notice:** LabelLens is an independent Proof of Concept developed from the Hisaab Sathi OCR engineering brief and the supplied 80-image dataset. It is **not** a verified patch to the original production repository (which was unavailable), and it does **not** claim that the original company's internal 125 tests were executed.

---

## Project Overview

**LabelLens** (*Read the label. Find the right details.*) is a local, CPU-only parcel label scanning and receiver extraction system. It solves a specific failure mode in courier label parsing: when a parcel label omits the receiver's phone number, a naive fallback (`salvageFromLines`) promotes the sender's phone number into `receiverPhone` with `sure = true` solely because the OCR character-recognition score is high.

**Core Principle:** OCR recognition confidence (e.g., `0.99`) measures how clearly characters were read—**not** which party owns the field. LabelLens separates **OCR confidence**, **field extraction confidence**, **extraction completeness**, and **block ownership confidence** so that sender, buyer, courier hub, and AWB numbers never leak into receiver fields.

---

## Preview

### Landing Page (Synthetic Waybill Illustration)
<p align="center">
  <img src="docs/assets/landing-preview.png" alt="LabelLens Landing Page" width="100%" />
</p>

### Document Intelligence Workspace (Synthetic Sample)
<p align="center">
  <img src="docs/assets/scanner-preview.png" alt="LabelLens 3-Column Scanner Workspace (synthetic label)" width="100%" />
</p>

*All preview screenshots use synthetic placeholder labels; no customer PII is exposed.*

---

## Problem and Solution

When a parcel label has a receiver block (`To:`, `Ship To:`, `Consignee:`) without a phone number and a sender block (`From:`, `Sender:`, `Return To:`) with a mobile number, the reproduced baseline leaks the sender's phone as `sure = true`.

```text
SYNTHETIC FIXTURE (OCR score = 0.99 on all lines)
──────────────────────────────────────────────────
To: Example Store
12 Sample Road
Mumbai 400001
From:
Demo Sender
Mobile: 9876543210
```

| Metric | Reproduced Faulty Baseline (Approx.) | LabelLens Layout-Aware Parser |
|---|---|---|
| `receiverPhone` | `"9876543210"` *(sender leaked)* | `null` |
| `senderPhoneExcluded` | `false` | `true` (`"9876543210"`) |
| `sure` | `true` *(false confidence)* | `false` |
| `needsReview` | `false` | `true` |
| `receiverOwnershipConfidence` | `0.99` | `0.00` |

---

## Architecture Diagram

<p align="center">
  <img src="docs/assets/architecture.svg" alt="LabelLens Implemented Architecture" width="100%" />
</p>

```mermaid
flowchart LR
  UI["React + TS + Vite UI (3-Column Light Workspace)"] -->|HTTP /api/scan| API["FastAPI Service (Python 3.11)"]
  API --> QG["Quality Gate & OpenCV Resize"]
  QG --> CACHE["Private SHA-256 OCR Cache"]
  QG --> ORI["PP-LCNet_x1_0_doc_ori (0/90/180/270 deg)"]
  ORI --> ROT["OpenCV Upright Rotation"]
  ROT --> OCR["PP-OCRv5_mobile_det + en_PP-OCRv5_mobile_rec"]
  ROT --> ZX["ZXing-C++ 2.3.0 Barcodes"]
  OCR --> REC["Selective Cropped-ROI Recovery (gated)"]
  REC --> BRIDGE["Python-to-Bun JSON Bridge (10s timeout, shell=False)"]
  ZX --> BRIDGE
  BRIDGE --> PARSER["Block-Aware Parser + Semantic Validator + PIN Ref"]
  BRIDGE --> BASE["Reproduced Baseline (baseline-parser.ts)"]
  PARSER --> AI["Optional Offline AI Hook (disabled by default)"]
  PARSER --> EVAL["scripts/evaluate_dataset.py (80 images)"]
  PARSER --> GT["scripts/evaluate_unseen_gt.py (8 synthetic GT)"]
  PARSER --> TESTS["Bun Regression Suite (35 tests / 196 assertions)"]
  PARSER --> OUT["Dual-Party JSON + Review Flags"]
```

---

## Technical Features

- **CPU-Only OCR Inference:** Runs `PaddleOCR 3.2.0` (`PaddlePaddle 3.0.0`) and `ZXing-C++ 2.3.0` on CPU, initialized once during FastAPI lifespan startup and reused across requests.
- **Orientation & BBox Alignment:** Detects `0°`, `90°`, `180°`, and `270°` orientation via `PP-LCNet_x1_0_doc_ori`, rotates the image upright in OpenCV before barcode decoding, and returns the upright image so bounding boxes align accurately.
- **Structural Semantic Classification:** Separates branding/document banners (`PACKING LABEL | SAMPLE`, `SYNTHETIC QA LABEL`), payment metadata (`COD: INR ...`, `PREPAID`), hub/routing codes (`HUB: BPL-02`), and disclaimers from person/organization names and addresses without corrupting legitimate words (`Model Road`, `Near Model School`, `Sample Distribution Office`).
- **Dual-Party Block Segmentation & Ownership:** Extracts receiver and sender fields independently (`receiverName`/`receiverPhones`/`receiverAddress` and `senderName`/`senderPhones`/`senderAddress`) across vertical, reversed, and side-by-side layouts while excluding `buyer`, `courier`, and `tracking` numbers from both parties.
- **Evidence-Based Geography & PIN Validation:** Reconstructs tilted/fragmented multi-word states (`Madhya Pradesh`, `Uttar Pradesh`, `West Bengal`, `New Delhi`), rejects non-city descriptors (`Pradesh`, `Distribution Office`), and validates against a local Indian PIN reference (`pin-reference.ts`).
- **Selective OCR Recovery & Optional AI Hook:** Supports targeted cropped-ROI CLAHE/upscale recovery when essential receiver fields are missing or low-confidence (`< 0.72`). Includes an optional offline local-LLM audit hook (`semantic_ai.py`), **disabled by default** (`LABELLENS_ENABLE_AI_VALIDATOR=0`).
- **Interactive 3-Column Workspace & Test Lab:** Displays Parcel Preview, Receiver Details, and Sender Details side-by-side in a consistent warm-ivory light theme with zoom, rotate, fullscreen, bounding-box toggles, click-to-highlight source regions, shared Shipment Information, Test Lab, and Evaluation Dashboard.

---

## Evaluation Results

All metrics below are measured directly from the local test suites, `scripts/evaluate_unseen_gt.py`, and `scripts/evaluate_dataset.py`.

### Automated Regression Suites

| Suite | Command | Result |
|---|---|---|
| **Domain Parser (Bun)** | `bun.cmd test server/src/modules/label-scan/domain` | **35 pass, 0 fail** (`196 expect()` calls, including Page 8, Cases A/B/C, and Samples 05/06/07/08) |
| **OCR API & Quality (Pytest)** | `server\ocr\.venv\Scripts\python.exe -m pytest server\ocr\test_ocr_api.py` | **10 pass, 0 fail** |
| **Frontend Build (Vite)** | `cd apps/web && npm.cmd run build` | `tsc -b && vite build` **succeeded (0 errors)** |

### Verified Synthetic Ground-Truth Evaluation (`scripts/evaluate_unseen_gt.py`)

Evaluated against manually verified annotations in `data/synthetic/unseen_ground_truth.json` across all 8 unseen synthetic labels:

| Metric (8 Unseen Synthetic Labels) | Result |
|---|---|
| **OCR Processing Success** | **8 / 8** |
| **Fully Correct Documents (All 14 Fields)** | **8 / 8** |
| **Receiver Fields (`name`, `phone`, `address`, `pinCode`, `city`, `state`)** | **8 / 8 each** |
| **Sender Fields (`name`, `phone`, `address`, `pinCode`, `city`, `state`)** | **8 / 8 each** |
| **Tracking (`awbNumber`, `referenceNumber`)** | **8 / 8 each** |
| **Sender-to-Receiver Phone Leakage** | **0** |
| **Missing-Field False Positives** | **0** |

### 80-Image Private Dataset Evaluation (`scripts/evaluate_dataset.py`)

> **Ground-Truth Note:** `data/private/ground_truth/annotations.json` currently has **0 manually verified annotations** (`accuracyAvailable: false`). Therefore, **extraction coverage counts** are reported below rather than verified accuracy.

| Metric (80 Local Dataset Images) | Reproduced Baseline (Approx.) | LabelLens Improved Parser |
|---|---|---|
| **Images Attempted / Successful OCR** | 80 / 80 (`0` failed) | **80 / 80** (`0` failed) |
| **Receiver Phones Extracted** | 73 *(71 marked `sure = true`)* | **64** |
| **Sender Phones Explicitly Excluded** | 0 | **9** |
| **Receiver Flagged for Manual Review** | 9 | **48** (`60.0%` review rate) |
| **Receiver Name / Address / PIN Extracted** | — | **78 / 77 / 69** |
| **Sender Name / Phone / Address / PIN Extracted** | — | **20 / 9 / 15 / 7** (`0` cross-block assignments) |
| **Sender Flagged for Manual Review** | — | **76** (`95.0%` review rate) |
| **Verified Ground-Truth Accuracy** | `N/A` (`0` verified) | `N/A` (`0` verified) |
| **Processing Time (CPU)** | Fresh OCR: Avg `4189.63 ms` / Median `4005.11 ms` | Cached replay: Avg `194.81 ms` / Median `167.00 ms` |

---

## Installation and Usage

### 1. Python 3.11 Virtual Environment & OCR Dependencies

**Windows (PowerShell):**
```powershell
py -3.11 -m venv server\ocr\.venv
server\ocr\.venv\Scripts\python.exe -m pip install -r server\ocr\requirements.txt
server\ocr\.venv\Scripts\python.exe scripts\download_models.py
```

**Linux / macOS:**
```bash
python3.11 -m venv server/ocr/.venv
server/ocr/.venv/bin/python -m pip install -r server/ocr/requirements.txt
server/ocr/.venv/bin/python scripts/download_models.py
```

### 2. Bun & Frontend Dependencies
```bash
# Install Bun (https://bun.sh) and build the React frontend
cd apps/web
npm install
npm run build
```

### 3. Start Backend & Frontend (Single Origin)

**Windows (PowerShell):**
```powershell
cd server\ocr
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

**Linux / macOS:**
```bash
cd server/ocr
./.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8000
```
Open `http://127.0.0.1:8000` (FastAPI serves both the built React UI and `/api/*` endpoints).

### 4. Run Automated Tests & Dataset Evaluation
```bash
# TypeScript parser regression suite
cd server && bun test src/modules/label-scan/domain

# Python quality-gate and FastAPI tests
server/ocr/.venv/bin/python -m pytest server/ocr/test_ocr_api.py -v   # (or .venv\Scripts\python.exe on Windows)

# 80-image batch evaluation (requires local images in data/private/dataset/)
server/ocr/.venv/bin/python scripts/evaluate_dataset.py
```

---

## Technology Stack & Folder Structure

- **Backend:** Python 3.11, FastAPI `0.115.14`, Uvicorn `0.34.3`, PaddlePaddle `3.0.0`, PaddleOCR `3.2.0`, OpenCV, ZXing-C++ `2.3.0`, Pytest
- **Domain Parser:** TypeScript, Bun `1.4.5`
- **Frontend:** React 18, TypeScript, Vite, Lucide Icons

```text
labellens/
├── README.md
├── .gitignore                        # Excludes data/private/, .env, .venv/, node_modules/, dist/
├── .env.example
├── docs/
│   ├── ARCHITECTURE.md
│   ├── ROOT_CAUSE_ANALYSIS.md
│   └── assets/                       # banner.svg, architecture.svg, landing-preview.png, scanner-preview.png
├── server/
│   ├── src/modules/label-scan/domain/
│   │   ├── types.ts                  # OCRLine, ParsedLabelResult, FieldConfidenceMap, diagnostics
│   │   ├── parse-label.ts            # Layout-aware dual-party parser (parseLabel)
│   │   ├── semantic-validator.ts     # Contact caption & shipment metadata classification
│   │   ├── pin-reference.ts          # Optional local Indian PIN-code reference validator
│   │   ├── baseline-parser.ts        # Locally reproduced faulty baseline approximation
│   │   ├── parse-label.spec.ts       # 35 Bun regression & Page 8 acceptance tests
│   │   └── cli-parse.ts              # Stdin/stdout JSON bridge
│   └── ocr/
│       ├── app.py                    # FastAPI routes (/api/health, /api/scan, /api/test-lab/run, /api/evaluation)
│       ├── pipeline.py               # PaddleOCR 3.2.0 singleton + ZXing-C++ + selective ROI recovery
│       ├── quality.py                # Format, size, brightness, glare & blur validation
│       ├── cache.py                  # Private SHA-256 + config-keyed OCR cache
│       ├── parser_bridge.py          # Timeout-guarded Python-to-Bun subprocess bridge
│       ├── semantic_ai.py            # Optional offline AI validator (disabled by default)
│       └── test_ocr_api.py           # 10 pytest tests
├── scripts/
│   ├── download_models.py            # Pre-download PaddleOCR models
│   ├── evaluate_dataset.py           # 80-image batch evaluator & anonymized summary generator
│   └── evaluate_unseen_gt.py         # 8-image verified synthetic ground-truth evaluator
├── data/
│   ├── evaluation/baseline_summary.json  # Sanitized aggregate reference metrics
│   ├── synthetic/
│   │   ├── fixtures.json             # Safe synthetic test fixtures
│   │   └── unseen_ground_truth.json  # Verified ground truth for 8 synthetic test labels
│   └── private/                      # Gitignored dataset, ocr_cache, ground_truth, evaluation
└── apps/web/                         # React + TypeScript + Vite 3-column light-mode UI
```

---

## Parser Decision Workflow & Root Cause

1. **Line Normalization:** Discard OCR lines below `0.50`, merge close same-row fragments, and repair numeric lookalikes (`O`→`0`, `I`/`l`→`1`).
2. **Spatial Block Segmentation:** Group lines into `receiver`, `sender`, `buyer`, `courier`, `tracking`, and `unknown` blocks while keeping side-by-side columns separate.
3. **Unlabelled Inference:** When no explicit receiver anchor exists, score `unknown` clusters by PIN, mobile, address, and state evidence instead of selecting top branding headers.
4. **Ownership-First Phone Selection:** Extract all receiver mobile numbers (`receiverPhones`), exclude all `sender`/`buyer`/`courier`/`tracking`/AWB numbers, and flag missing or unlabelled phones for manual review.

For the full root-cause write-up, see [docs/ROOT_CAUSE_ANALYSIS.md](docs/ROOT_CAUSE_ANALYSIS.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Privacy, Known Limitations & Future Improvements

- **Privacy & Data Handling:** All processing runs locally on CPU. Customer images (`data/private/dataset/`), OCR caches (`data/private/ocr_cache/`), ground-truth annotations (`data/private/ground_truth/`), and per-image evaluation files (`data/private/evaluation/`) are excluded from Git via `.gitignore`. The `/api/evaluation` endpoint serves only anonymized aggregate counts.
- **Known Limitations:**
  - The built-in `pin-reference.ts` covers a small set of major Indian PIN codes; unknown PINs remain marked `cityStateVerified: false` until backed by a full India Post postal directory.
  - Private 80-image dataset ground-truth annotations remain `0` (`accuracyAvailable: false`), so private dataset figures reflect extraction coverage and `0` observed cross-block assignments rather than verified accuracy.
  - The optional offline AI validator (`semantic_ai.py`) is disabled by default (`LABELLENS_ENABLE_AI_VALIDATOR=0`); all reported results use deterministic layout/semantic parsing on CPU.
- **Future Improvements:**
  - Integrate an authorized full India Post PIN-master lookup for city/state verification.
  - Complete manual ground-truth verification across all 80 private dataset images to compute exact precision/recall and sender-leakage rates.
