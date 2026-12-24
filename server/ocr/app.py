import asyncio
import base64
import json
import logging
import os
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional

import cv2
from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from cache import compute_cache_key, load_cached_ocr, save_cached_ocr
from parser_bridge import ParserBridgeError, check_bun_available, run_ts_parser
from pipeline import ocr_engine, rotate_image_upright
from quality import MAX_FILE_BYTES, validate_and_preprocess_image

ROOT_DIR = Path(__file__).resolve().parents[2]
logger = logging.getLogger("labellens.api")
EVAL_AGGREGATE_PATH = ROOT_DIR / "data" / "private" / "evaluation" / "summary_aggregate.json"
EVAL_REFERENCE_PATH = ROOT_DIR / "data" / "evaluation" / "baseline_summary.json"
WEB_DIST_DIR = ROOT_DIR / "apps" / "web" / "dist"

OCR_TIMEOUT_SECONDS = 45.0
RATE_LIMIT_WINDOW_SECONDS = 60.0
SCAN_RATE_LIMIT = 20
TEST_LAB_RATE_LIMIT = 60

_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)


def _check_rate_limit(request: Request, bucket_name: str, limit: int) -> None:
    forwarded = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for")
    client_ip = (forwarded.split(",")[0].strip() if forwarded else None) or (
        request.client.host if request.client else "unknown"
    )
    key = f"{bucket_name}:{client_ip}"
    now = time.monotonic()
    q = _rate_buckets[key]
    while q and now - q[0] > RATE_LIMIT_WINDOW_SECONDS:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded. Please wait a minute before retrying.",
        )
    q.append(now)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if os.environ.get("LABELLENS_SKIP_MODEL_INIT") != "1":
        ocr_engine.initialize()
    yield


app = FastAPI(
    title="LabelLens OCR Service",
    version="0.1.0",
    description="Local CPU-only PaddleOCR 3.2.0 + ZXing-C++ + layout-aware TypeScript parser",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={
            "detail": {
                "error": "internal_server_error",
                "message": "An unexpected error occurred while processing the request.",
            }
        },
    )


class TestLabCaseRequest(BaseModel):
    lines: List[Dict[str, Any]]
    barcodes: List[Dict[str, Any]] = []


@app.get("/api/health")
def health():
    bun_ok = check_bun_available()
    ocr_ok = bool(ocr_engine.initialized)
    ready = ocr_ok and bun_ok
    payload = {
        "status": "ready" if ready else "degraded",
        "ocrInitialized": ocr_ok,
        "bunAvailable": bun_ok,
        "models": {
            "orientation": ocr_engine.ori_model,
            "detection": ocr_engine.det_model,
            "recognition": ocr_engine.rec_model,
            "barcode": "ZXing-C++ 2.3.0",
        },
    }
    return JSONResponse(status_code=200 if ready else 503, content=payload)


@app.post("/api/scan")
async def scan_label(
    request: Request,
    file: UploadFile = File(...),
    skip_quality_gate: bool = Query(default=False),
    rotation_override: Optional[int] = Query(default=None),
    bypass_cache: bool = Query(default=False),
) -> Dict[str, Any]:
    _check_rate_limit(request, "scan", SCAN_RATE_LIMIT)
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

    env_bypass = os.environ.get("LABELLENS_BYPASS_CACHE", "0").strip().lower() in {"1", "true", "yes"}
    use_cache = not (bypass_cache or env_bypass)
    cache_key = (
        compute_cache_key(data, f"rot={rotation_override or 'auto'}")
        if rotation_override
        else compute_cache_key(data)
    )
    cached = load_cached_ocr(cache_key) if use_cache else None
    cache_hit = cached is not None

    if cached is not None:
        ocr_output = cached
    else:
        try:
            ocr_output = await asyncio.wait_for(
                asyncio.to_thread(ocr_engine.run_ocr, input_bgr),
                timeout=OCR_TIMEOUT_SECONDS,
            )
        except asyncio.TimeoutError as exc:
            raise HTTPException(
                status_code=504,
                detail={"error": "ocr_timeout", "message": f"OCR inference exceeded {OCR_TIMEOUT_SECONDS}s."},
            ) from exc
        except Exception as exc:
            logger.exception("OCR inference failed")
            raise HTTPException(
                status_code=500,
                detail={"error": "ocr_inference_error", "message": "OCR engine failed to process this image."},
            ) from exc
        save_cached_ocr(cache_key, ocr_output)

    upright_bgr = rotate_image_upright(input_bgr, int(ocr_output.get("rotationAngle", 0)))
    ok_enc, enc_buf = cv2.imencode(".jpg", upright_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    upright_data_url = (
        "data:image/jpeg;base64," + base64.b64encode(enc_buf.tobytes()).decode("ascii")
        if ok_enc
        else None
    )

    try:
        parser_start = time.perf_counter()
        parsed_both = await asyncio.to_thread(
            run_ts_parser,
            lines=ocr_output["lines"],
            barcodes=ocr_output.get("barcodes", []),
            mode="both",
        )
        parser_ms = round((time.perf_counter() - parser_start) * 1000.0, 2)
    except ParserBridgeError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"error": "parser_error", "message": str(exc), "detail": exc.detail},
        ) from exc

    recovery_info: Dict[str, Any] = {"attempted": False, "used": False, "recoveryTimeMs": 0.0}
    if ocr_engine.initialized:
        try:
            rec = await asyncio.to_thread(
                ocr_engine.run_selective_recovery,
                upright_bgr,
                ocr_output["lines"],
                parsed_both["improved"],
            )
            recovery_info = {
                "attempted": rec["attempted"],
                "used": rec["used"],
                "recoveryTimeMs": rec["recoveryTimeMs"],
            }
            if rec["used"]:
                reparsed = await asyncio.to_thread(
                    run_ts_parser,
                    lines=rec["lines"],
                    barcodes=ocr_output.get("barcodes", []),
                    mode="both",
                )
                orig_imp = parsed_both["improved"]
                new_imp = reparsed["improved"]
                orig_count = sum(1 for k in ("receiverName", "receiverAddress", "pinCode", "state") if orig_imp.get(k))
                new_count = sum(1 for k in ("receiverName", "receiverAddress", "pinCode", "state") if new_imp.get(k))
                if new_count > orig_count or (new_count == orig_count and new_imp.get("ocrConfidence", 0) > orig_imp.get("ocrConfidence", 0)):
                    ocr_output = {**ocr_output, "lines": rec["lines"]}
                    parsed_both = reparsed
                else:
                    recovery_info["used"] = False
        except Exception:
            logger.exception("Selective OCR recovery failed; keeping primary OCR output")
            recovery_info = {"attempted": True, "used": False, "recoveryTimeMs": 0.0}

    total_ms = round((time.perf_counter() - total_start) * 1000.0, 2)
    preprocessing_ops = [
        "quality_gate_validated",
        f"doc_orientation_{int(ocr_output.get('rotationAngle', 0))}deg",
    ]
    if rotation_override in (90, 180, 270):
        preprocessing_ops.append(f"manual_rotation_override_{rotation_override}deg")
    if recovery_info["used"]:
        preprocessing_ops.append("selective_roi_recovery_applied")
    elif recovery_info["attempted"]:
        preprocessing_ops.append("selective_roi_recovery_retained_original")

    return {
        "cacheHit": cache_hit,
        "cacheBypassed": not use_cache,
        "parserVersion": "2.1.0",
        "preprocessingOperations": preprocessing_ops,
        "uprightImageDataUrl": upright_data_url,
        "quality": {
            "width": quality.width,
            "height": quality.height,
            "meanBrightness": round(quality.mean_brightness, 2),
            "glareRatio": round(quality.glare_ratio, 4),
            "laplacianVariance": round(quality.laplacian_variance, 2),
            "warnings": quality.warnings,
        },
        "ocr": ocr_output,
        "parsed": parsed_both["improved"],
        "baseline": parsed_both["baseline"],
        "recovery": recovery_info,
        "parserTimeMs": parser_ms,
        "processingTimeMs": total_ms,
    }


@app.post("/api/extract")
async def extract_order_details(
    request: Request,
    file: UploadFile = File(...),
    skip_quality_gate: bool = Query(default=False),
    rotation_override: Optional[int] = Query(default=None),
    bypass_cache: bool = Query(default=False),
) -> Dict[str, Any]:
    """
    Clean, minimal extraction endpoint for Order Management System (OMS) integration.
    Returns only business-relevant receiver, sender, shipment, confidence, and review fields.
    """
    scan_res = await scan_label(
        request=request,
        file=file,
        skip_quality_gate=skip_quality_gate,
        rotation_override=rotation_override,
        bypass_cache=bypass_cache,
    )
    p = scan_res["parsed"]
    return {
        "receiver": {
            "name": p.get("receiverName"),
            "phone": p.get("receiverPhone"),
            "alternatePhones": (p.get("receiverPhones") or [])[1:],
            "landlinePhone": p.get("landlinePhone"),
            "address": p.get("receiverAddress"),
            "city": p.get("city"),
            "pinCode": p.get("pinCode"),
            "state": p.get("state"),
            "country": p.get("country"),
            "cityStateVerified": bool(p.get("cityStateVerified", False)),
        },
        "sender": {
            "name": p.get("senderName"),
            "phone": p.get("senderPhone"),
            "alternatePhones": (p.get("senderPhones") or [])[1:],
            "landlinePhone": p.get("senderLandlinePhone"),
            "address": p.get("senderAddress"),
            "city": p.get("senderCity"),
            "pinCode": p.get("senderPinCode"),
            "state": p.get("senderState"),
            "country": p.get("senderCountry"),
        },
        "shipment": {
            "awbNumber": p.get("awbNumber"),
            "referenceNumber": p.get("referenceNumber"),
        },
        "confidence": {
            "ocrConfidence": p.get("ocrConfidence", 0),
            "receiverOwnershipConfidence": p.get("receiverOwnershipConfidence", 0),
            "senderOwnershipConfidence": p.get("senderOwnershipConfidence", 0),
        },
        "reviewStatus": {
            "needsReview": bool(p.get("needsReview", True)),
            "senderNeedsReview": bool(p.get("senderNeedsReview", True)),
            "reviewReasons": p.get("reviewReasons") or [],
        },
    }


@app.post("/api/test-lab/run")
def run_test_lab_case(request: Request, req: TestLabCaseRequest) -> Dict[str, Any]:
    _check_rate_limit(request, "test_lab", TEST_LAB_RATE_LIMIT)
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
    Prefers a newly generated local run if present; falls back to the
    committed sanitized reference summary on fresh clones.
    """
    target_path = None
    default_source = "local_live_run"
    default_label = "Live Local Evaluation Run (80-image dataset)"

    if EVAL_AGGREGATE_PATH.exists():
        target_path = EVAL_AGGREGATE_PATH
    elif EVAL_REFERENCE_PATH.exists():
        target_path = EVAL_REFERENCE_PATH
        default_source = "reference_snapshot"
        default_label = "Previously Measured Reference Summary (80-image local dataset)"

    if target_path is None:
        return {
            "available": False,
            "message": "Batch evaluation report has not been generated yet.",
        }
    try:
        data = json.loads(target_path.read_text(encoding="utf-8"))
        data["available"] = True
        data.setdefault("source", default_source)
        data.setdefault("sourceLabel", default_label)
        synthetic_gt_path = EVAL_REFERENCE_PATH.parent / "unseen_gt_summary.json"
        if synthetic_gt_path.exists():
            data["syntheticBenchmark"] = json.loads(synthetic_gt_path.read_text(encoding="utf-8"))
        return data
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=500, detail=f"Failed to read evaluation summary: {exc}") from exc


# Serve built React frontend through FastAPI (no access to data/private, server/, or dotfiles)
if (WEB_DIST_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(WEB_DIST_DIR / "assets")), name="assets")


@app.get("/", include_in_schema=False)
def serve_index():
    index_file = WEB_DIST_DIR / "index.html"
    if not index_file.is_file():
        raise HTTPException(status_code=404, detail="Frontend build not found.")
    return FileResponse(str(index_file))
