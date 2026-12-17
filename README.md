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

### Document Intelligence Workspace
<p align="center">
  <img src="docs/assets/scanner-preview.png" alt="LabelLens Scanner Workspace (customer PII redacted for public preview)" width="100%" />
</p>

*Note: Customer name, phone numbers, address, AWB, and label image in the Scanner Workspace screenshot above have been redacted to protect customer privacy.*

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
  UI["React + TS + Vite UI"] -->|HTTP /api/scan| API["FastAPI Service (Python 3.11)"]
  API --> QG["Quality Gate & OpenCV Resize"]
  QG --> CACHE["Private SHA-256 OCR Cache"]
  QG --> ORI["PP-LCNet_x1_0_doc_ori (0/90/180/270 deg)"]
  ORI --> ROT["OpenCV Upright Rotation"]
  ROT --> OCR["PP-OCRv5_mobile_det + en_PP-OCRv5_mobile_rec"]
  ROT --> ZX["ZXing-C++ 2.3.0 Barcodes"]
  OCR --> BRIDGE["Python-to-Bun JSON Bridge (10s timeout, shell=False)"]
  ZX --> BRIDGE
  BRIDGE --> PARSER["Block-Aware TypeScript Parser (parseLabel)"]
  BRIDGE --> BASE["Reproduced Baseline (baseline-parser.ts)"]
  PARSER --> EVAL["scripts/evaluate_dataset.py (80 images)"]
  PARSER --> TESTS["Bun Regression Suite (17 tests)"]
  PARSER --> OUT["Structured JSON + Review Flags"]
```

---

## Technical Features

- **CPU-Only OCR Inference:** Runs `PaddleOCR 3.2.0` (`PaddlePaddle 3.0.0`) and `ZXing-C++ 2.3.0` on CPU, initialized once during FastAPI lifespan startup and reused across requests.
- **Orientation & BBox Alignment:** Detects `0°`, `90°`, `180°`, and `270°` orientation via `PP-LCNet_x1_0_doc_ori`, rotates the image upright in OpenCV before barcode decoding, and returns the upright image so bounding boxes align accurately.
- **Layout-Aware Block Segmentation:** Separates `receiver`, `sender`, `buyer`, `courier`, and `tracking` regions across vertical, reversed, and side-by-side column layouts, and infers unlabelled receiver blocks via spatial/PIN/address evidence rather than picking top branding headers.
- **Sender, Buyer, Courier & AWB Exclusion:** Explicitly rejects numbers owned by `From`, `Sender`, `Shipper`, `Return To`, `Buyer (Bill to)`, courier stickers, or tracking/AWB fields.
- **Multiple Receiver Phones & Landlines:** Extracts and deduplicates all valid receiver mobile numbers (`receiverPhones: string[]`, with `receiverPhone` as primary) alongside separate `landlinePhone` detection.
- **Address, PIN, City & State Cleaning:** Strips extracted phone numbers, contact captions, and invoice metadata (`Mode/Terms of Payment`, `Dated`, `GSTIN`) from addresses; extracts 6-digit Indian PINs, full Indian state names (never `"M"` or `"India"`), and keeps cities/states marked unverified without an authorized postal master.
- **Interactive OCR Workspace & Test Lab:** Supports zoom, 90° rotate, fullscreen, bounding-box toggles, click-to-highlight source regions, collapsible Advanced Diagnostics, and side-by-side baseline vs. improved Test Lab comparisons.
- **Local OCR Cache & Batch Evaluation:** SHA-256 + config-keyed cache under `data/private/ocr_cache/` ensures deterministic parser replay across all 80 dataset images.

---

## Evaluation Results

All metrics below are measured directly from the local test suites and `scripts/evaluate_dataset.py` (`v2-upright` cache).

### Automated Regression Suites

| Suite | Command | Result |
|---|---|---|
| **Domain Parser (Bun)** | `cd server && bun.cmd test src/modules/label-scan/domain` | **17 pass, 0 fail** (`71 expect()` calls, including all Page 8 acceptance tests) |
| **OCR API & Quality (Pytest)** | `server\ocr\.venv\Scripts\python.exe -m pytest server\ocr\test_ocr_api.py -v` | **6 pass, 0 fail** |
| **Frontend Build (Vite)** | `cd apps/web && npm.cmd run build` | `tsc -b && vite build` **succeeded (0 errors)** |

### 80-Image Local Dataset Evaluation (`scripts/evaluate_dataset.py`)

> **Ground-Truth Note:** `data/private/ground_truth/annotations.json` currently has **0 manually verified annotations** (`accuracyAvailable: false`). Therefore, **extraction counts** are reported below rather than claiming ground-truth accuracy.

| Metric (80 Local Dataset Images) | Reproduced Baseline (Approx.) | LabelLens Improved Parser |
|---|---|---|
| **Images Attempted / Successful OCR** | 80 / 80 (`0` failed) | **80 / 80** (`0` failed) |
| **Receiver Phones Extracted** | 73 *(71 marked `sure = true`)* | **59** |
| **Sender Phones Explicitly Excluded** | 0 | **9** |
| **Flagged for Manual Review** | 9 | **49** (`61.3%` review rate) |
| **Receiver Name / Address Extracted** | — | **75 / 73** |
| **PIN Code / City / State / Country** | — | **60 / 45 / 42 / 25** |
| **Verified Ground-Truth Accuracy** | `N/A` (`0` verified) | `N/A` (`0` verified) |
| **Processing Time (CPU)** | Avg `4189.63 ms` / Median `4005.11 ms` | Avg `4189.63 ms` / Median `4005.11 ms` |

---

## Installation and Usage (Windows)

### 1. Python 3.11 Virtual Environment & OCR Dependencies
```powershell
C:\Users\DELL\AppData\Local\Python\pythoncore-3.11-64\python.exe -m venv server\ocr\.venv
server\ocr\.venv\Scripts\python.exe -m pip install -r server\ocr\requirements.txt
```

### 2. Bun & Frontend Dependencies
```powershell
npm.cmd install -g --allow-scripts=bun bun
cd apps\web
npm.cmd install
```

### 3. Start FastAPI Backend (`:8000`)
```powershell
cd server\ocr
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

### 4. Start Vite Frontend (`:5173`)
```powershell
cd apps\web
npm.cmd run dev
```
Open `http://127.0.0.1:5173`.

### 5. Run Automated Tests & Dataset Evaluation
```powershell
# TypeScript parser regression suite
cd server
bun.cmd test src/modules/label-scan/domain

# Python quality-gate and FastAPI tests
server\ocr\.venv\Scripts\python.exe -m pytest server\ocr\test_ocr_api.py -v

# 80-image batch evaluation (requires local images in data/private/dataset/)
server\ocr\.venv\Scripts\python.exe scripts\evaluate_dataset.py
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
│   │   ├── parse-label.ts            # Layout-aware parser (parseLabel)
│   │   ├── baseline-parser.ts        # Locally reproduced faulty baseline approximation
│   │   ├── parse-label.spec.ts       # 17 Bun regression & Page 8 acceptance tests
│   │   └── cli-parse.ts              # Stdin/stdout JSON bridge
│   └── ocr/
│       ├── app.py                    # FastAPI routes (/api/scan, /api/test-lab/run, /api/evaluation)
│       ├── pipeline.py               # Startup PaddleOCR 3.2.0 singleton + ZXing-C++ + rotation
│       ├── quality.py                # Format, size, brightness, glare & blur validation
│       ├── cache.py                  # Private SHA-256 + config-keyed OCR cache
│       ├── parser_bridge.py          # Timeout-guarded Python-to-Bun subprocess bridge
│       └── test_ocr_api.py           # 6 pytest tests
├── scripts/
│   └── evaluate_dataset.py           # 80-image batch evaluator & anonymized summary generator
├── data/
│   ├── synthetic/fixtures.json       # Safe synthetic test fixtures
│   └── private/                      # Gitignored dataset, ocr_cache, ground_truth, evaluation
└── apps/web/                         # React + TypeScript + Vite UI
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
  - `3 / 80` dataset outputs still showed invoice tokens leaking into `receiverName` when invoice headers sat inside an inferred block.
  - `cityStateVerified` remains `false` because no authorized India Post PIN-master database is bundled in this local POC.
  - Ground-truth accuracy requires manual annotation in `data/private/ground_truth/annotations.json`.
- **Future Improvements:**
  - Integrate an authorized India Post PIN-master lookup for city/state verification and 1-digit PIN correction.
  - Complete manual ground-truth verification across all 80 dataset images to compute exact precision/recall and sender-leakage rates.
