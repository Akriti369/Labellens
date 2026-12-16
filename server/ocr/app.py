import base64
import json
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

import cv2
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from cache import compute_cache_key, load_cached_ocr, save_cached_ocr
from parser_bridge import ParserBridgeError, run_ts_parser
from pipeline import ocr_engine, rotate_image_upright
from quality import MAX_FILE_BYTES, validate_and_preprocess_image

ROOT_DIR = Path(__file__).resolve().parents[2]
EVAL_AGGREGATE_PATH = ROOT_DIR / "data" / "private" / "evaluation" / "summary_aggregate.json"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Initialize PaddleOCR models once at startup unless explicitly skipped in unit tests
    if os.environ.get("LABELLENS_SKIP_MODEL_INIT") != "1":
        ocr_engine.initialize()
    yield


app = FastAPI(
    title="LabelLens OCR Service",
    version="0.1.0",
    description="Local CPU-only PaddleOCR 3.2.0 + ZXing-C++ + layout-aware TypeScript parser",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class TestLabCaseRequest(BaseModel):
    lines: List[Dict[str, Any]]
    barcodes: List[Dict[str, Any]] = []


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "ocrInitialized": ocr_engine.initialized,
        "models": {
            "orientation": ocr_engine.ori_model,
            "detection": ocr_engine.det_model,
            "recognition": ocr_engine.rec_model,
            "barcode": "ZXing-C++ 2.3.0",
        },
    }


@app.post("/api/scan")
async def scan_label(
    file: UploadFile = File(...),
    skip_quality_gate: bool = Query(default=False),
    rotation_override: Optional[int] = Query(default=None),
) -> Dict[str, Any]:
    total_start = time.perf_counter()
    data = await file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 10 MB limit.")

    quality = validate_and_preprocess_image(data, skip_quality_gate=skip_quality_gate)
    if not quality.accepted or quality.image_bgr is None:
        raise HTTPException(
            status_code=422,
            detail={
                "error": "quality_check_failed",
                "message": quality.reason,
                "metrics": {
                    "width": quality.width,
                    "height": quality.height,
                    "meanBrightness": round(quality.mean_brightness, 2),
                    "glareRatio": round(quality.glare_ratio, 4),
                    "laplacianVariance": round(quality.laplacian_variance, 2),
                },
            },
        )

    input_bgr = quality.image_bgr
    if rotation_override in (90, 180, 270):
        input_bgr = rotate_image_upright(input_bgr, rotation_override)

    cache_key = compute_cache_key(data, f"rot={rotation_override or 'auto'}") if rotation_override else compute_cache_key(data)
    cached = load_cached_ocr(cache_key)
    cache_hit = cached is not None

    if cached is not None:
        ocr_output = cached
    else:
        ocr_output = ocr_engine.run_ocr(input_bgr)
        save_cached_ocr(cache_key, ocr_output)

    upright_bgr = rotate_image_upright(input_bgr, int(ocr_output.get("rotationAngle", 0)))
    ok_enc, enc_buf = cv2.imencode(".jpg", upright_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    upright_data_url = (
        "data:image/jpeg;base64," + base64.b64encode(enc_buf.tobytes()).decode("ascii")
        if ok_enc
        else None
    )

    try:
        parsed_both = run_ts_parser(
            lines=ocr_output["lines"],
            barcodes=ocr_output.get("barcodes", []),
            mode="both",
        )
    except ParserBridgeError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"error": "parser_error", "message": str(exc), "detail": exc.detail},
        ) from exc

    total_ms = round((time.perf_counter() - total_start) * 1000.0, 2)

    return {
        "cacheHit": cache_hit,
        "uprightImageDataUrl": upright_data_url,
        "quality": {
            "width": quality.width,
            "height": quality.height,
            "meanBrightness": round(quality.mean_brightness, 2),
            "glareRatio": round(quality.glare_ratio, 4),
            "laplacianVariance": round(quality.laplacian_variance, 2),
        },
        "ocr": ocr_output,
        "parsed": parsed_both["improved"],
        "baseline": parsed_both["baseline"],
        "processingTimeMs": total_ms,
    }


@app.post("/api/test-lab/run")
def run_test_lab_case(req: TestLabCaseRequest) -> Dict[str, Any]:
    try:
        return run_ts_parser(lines=req.lines, barcodes=req.barcodes, mode="both")
    except ParserBridgeError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"error": "parser_error", "message": str(exc), "detail": exc.detail},
        ) from exc


@app.get("/api/evaluation")
def get_evaluation_summary() -> Dict[str, Any]:
    """
    Exposes ONLY anonymized aggregate evaluation metrics.
    Never exposes raw customer names, phones, addresses, or images.
    """
    if not EVAL_AGGREGATE_PATH.exists():
        return {
            "available": False,
            "message": "Batch evaluation has not been run yet. Run scripts/evaluate_dataset.py first.",
        }
    try:
        data = json.loads(EVAL_AGGREGATE_PATH.read_text(encoding="utf-8"))
        data["available"] = True
        return data
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=500, detail=f"Failed to read evaluation summary: {exc}") from exc
