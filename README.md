# LabelLens — Intelligent Parcel Scanner

> **Tagline:** *Read the label. Find the right details.*  
> **Disclaimer:** LabelLens is an independent Proof of Concept (POC) built from the engineering specification and the supplied 80-image dataset. It is **not** a verified modification of the company's original production repository, and it does **not** claim that the company's internal 125 tests were executed.

## 1. Problem & Root Cause

When a courier parcel label has a receiver block (`To:`, `Ship To:`, `Consignee:`) **without** a receiver phone number, and a sender block (`From:`, `Sender:`, `Return To:`) **with** a mobile number, a naive fallback (`salvageFromLines`) scans all lines on the label, favors lower mobile numbers, and marks `sure = true` whenever OCR confidence exceeds `0.85`.

LabelLens separates **OCR recognition confidence** from **receiver block ownership confidence**:
- Explicit spatial block segmentation (`receiver`, `sender`, `buyer`, `courier`, `tracking`, `unknown`)
- Side-by-side column awareness
- Strict exclusion of `sender`, `buyer`, `courier`, and `tracking`/AWB numbers from `receiverPhone`
- Explicit manual review flagging (`receiverPhone: null`, `needsReview: true`) when receiver ownership cannot be established

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ROOT_CAUSE_ANALYSIS.md](docs/ROOT_CAUSE_ANALYSIS.md).

---

## 2. Technology Stack (CPU-Only, Local)

- **OCR Backend:** Python 3.11, FastAPI `0.115.14`, Uvicorn `0.34.3`, PaddlePaddle `3.0.0`, PaddleOCR `3.2.0` (`PP-LCNet_x1_0_doc_ori`, `PP-OCRv5_mobile_det`, `en_PP-OCRv5_mobile_rec`), OpenCV, ZXing-C++ `2.3.0`
- **Domain Parser & Tests:** TypeScript + Bun `1.4.5` (`server/src/modules/label-scan/domain/`)
- **Frontend:** React 18, TypeScript, Vite (`apps/web`)

---

## 3. Local Setup & Running

### 3.1 Domain Parser Tests (Bun)
```powershell
cd C:\Users\DELL\Downloads\labellens\server
bun.cmd test src/modules/label-scan/domain
```

### 3.2 Python OCR API Tests (pytest)
```powershell
C:\Users\DELL\Downloads\labellens\server\ocr\.venv\Scripts\python.exe -m pytest C:\Users\DELL\Downloads\labellens\server\ocr\test_ocr_api.py -v
```

### 3.3 Start Backend (FastAPI on `:8000`)
```powershell
cd C:\Users\DELL\Downloads\labellens\server\ocr
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

### 3.4 Start Frontend (Vite on `:5173`)
```powershell
cd C:\Users\DELL\Downloads\labellens\apps\web
npm.cmd run dev
```
Open `http://127.0.0.1:5173` in your browser.

### 3.5 Run 80-Image Batch Evaluation
```powershell
C:\Users\DELL\Downloads\labellens\server\ocr\.venv\Scripts\python.exe C:\Users\DELL\Downloads\labellens\scripts\evaluate_dataset.py
```
To add manually verified ground-truth annotations, copy `data/private/ground_truth/annotations.template.json` to `data/private/ground_truth/annotations.json`, set `"verified": true` and `"expectedReceiverPhone"` / `"hasSenderPhoneOnly"` per sample, and re-run `evaluate_dataset.py` (uses the private OCR cache so re-evaluation is fast).

---

## 4. Actual Measured Results

### Automated Tests
- **Bun Domain Parser (`bun.cmd test src/modules/label-scan/domain`):** `17 pass`, `0 fail` (`71 expect()` calls), including Page 8 synthetic reproduction, multi-phone extraction, unlabelled blocks, and address/state cleaning.
- **Python OCR API (`pytest server/ocr/test_ocr_api.py`):** `6 pass`, `0 fail`.
- **Frontend Build (`npm.cmd run build` in `apps/web`):** `tsc -b && vite build` succeeded with 0 errors.

### 80-Image Dataset Batch Evaluation (`scripts/evaluate_dataset.py`)
- **Total images discovered / processed:** `80` / `80` (`0` failed OCR)
- **Improved parser:** `59` receiver phones extracted, `9` sender phones explicitly excluded, `49` flagged for review (`61.3%` manual review rate), `27` ambiguous cases, `60` PIN codes, `45` cities, `42` states, `25` countries
- **Reproduced baseline (approx.):** `73` receiver phones extracted (`71` marked `sure = true`)
- **Processing time (CPU):** Average `4189.63 ms`, Median `4005.11 ms`
- **Ground truth:** `0` manually verified annotations (`accuracyAvailable: false` — extraction counts reported without claiming accuracy)

---

## 5. Known Limitations

1. **Postal Master Validation:** City and state are extracted from label text and marked `cityStateVerified: false` because no authorized postal master PIN database is bundled in this local POC.
2. **Ground-Truth Coverage:** Ground-truth accuracy and leakage rates require manual verification in `data/private/ground_truth/annotations.json`.
3. **CPU Latency:** Full-label PaddleOCR 3.2.0 inference takes ~3.9–4.1 s median on CPU; cached images return immediately.
