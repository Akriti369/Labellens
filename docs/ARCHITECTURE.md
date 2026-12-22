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
5. **Offline Postal Validation:** `pin-reference.ts` loads `data/postal/in_postal_directory.json` (`19,238` Indian PIN codes, GeoNames CC BY 4.0) to validate extracted city/state pairs without fabricating missing fields.

## Folder Structure

```text
labellens/
├── README.md
├── .env.example
├── docs/
│   ├── ARCHITECTURE.md
│   ├── ROOT_CAUSE_ANALYSIS.md
│   └── assets/
├── server/
│   ├── src/modules/label-scan/domain/
│   │   ├── parse-label.ts            # Layout-aware dual-party parser (parseLabel)
│   │   ├── semantic-validator.ts     # Contact caption & shipment metadata classification
│   │   ├── pin-reference.ts          # Offline Indian postal directory validator
│   │   ├── baseline-parser.ts        # Locally reproduced faulty baseline approximation
│   │   ├── parse-label.spec.ts       # 44 Bun regression & canonical Test Lab tests
│   │   ├── types.ts
│   │   └── cli-parse.ts              # Stdin/stdout JSON bridge
│   └── ocr/
│       ├── app.py                    # FastAPI routes (/api/health, /api/scan, /api/test-lab/run, /api/evaluation)
│       ├── pipeline.py               # PaddleOCR 3.2.0 singleton + ZXing-C++ + selective ROI recovery
│       ├── quality.py                # Format, size, brightness, glare & blur validation
│       ├── cache.py                  # Private SHA-256 + config-keyed OCR cache
│       ├── parser_bridge.py          # Timeout-guarded Python-to-Bun subprocess bridge
│       └── test_ocr_api.py           # 10 pytest tests
├── scripts/
│   ├── download_models.py            # Pre-download PaddleOCR models
│   ├── evaluate_dataset.py           # 80-image batch evaluator
│   └── evaluate_unseen_gt.py         # 8-image verified synthetic ground-truth evaluator
├── data/
│   ├── postal/in_postal_directory.json
│   ├── evaluation/baseline_summary.json
│   ├── synthetic/
│   │   ├── fixtures.json
│   │   └── unseen_ground_truth.json
│   └── private/                      # Gitignored dataset, ocr_cache, ground_truth, evaluation
└── apps/web/                         # React + TypeScript + Vite 3-column light-mode UI
```

## Parser Decision Workflow

1. **Line Normalization:** Discard OCR lines below `0.50` (preserving low-score heading boundaries down to `0.25`), cluster horizontal rows by center-Y, merge same-row fragments, and repair numeric lookalikes (`O`→`0`, `I`/`l`→`1`).
2. **Spatial Block Segmentation:** Group lines into `receiver`, `sender`, `buyer`, `courier`, `tracking`, and `unknown` blocks while keeping side-by-side columns separate and filtering payment/hub/sample metadata.
3. **Unlabelled Inference:** When no explicit receiver anchor exists, score `unknown` clusters by PIN, mobile, address, and state evidence instead of selecting top branding headers.
4. **Ownership-First Extraction:** Extract receiver and sender fields independently (`receiverPhones`, `senderPhones`), exclude `sender`/`buyer`/`courier`/`tracking`/AWB numbers from receiver fields, validate locations against the offline postal directory, and flag missing or conflicting fields for manual review.
