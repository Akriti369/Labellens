import os
import sys
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

os.environ["LABELLENS_SKIP_MODEL_INIT"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import app  # noqa: E402
from pipeline import rotate_image_upright  # noqa: E402
from quality import validate_and_preprocess_image  # noqa: E402


def _make_jpeg_bytes(brightness: int = 160, with_text: bool = True) -> bytes:
    img = np.full((300, 500, 3), brightness, dtype=np.uint8)
    if with_text:
        cv2.putText(img, "To: Example Store", (20, 60), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (20, 20, 20), 2)
        cv2.putText(img, "Mumbai 400001", (20, 120), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (20, 20, 20), 2)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return buf.tobytes()


def test_rejects_unsupported_file_format():
    res = validate_and_preprocess_image(b"not an image at all")
    assert not res.accepted
    assert "Unsupported file format" in (res.reason or "")


def test_rejects_dark_and_blurry_images():
    dark = _make_jpeg_bytes(brightness=15, with_text=False)
    res_dark = validate_and_preprocess_image(dark)
    assert not res_dark.accepted
    assert "too dark" in (res_dark.reason or "")

    blurry = _make_jpeg_bytes(brightness=150, with_text=False)
    res_blur = validate_and_preprocess_image(blurry)
    assert not res_blur.accepted
    assert "blurry" in (res_blur.reason or "")


def test_accepts_sharp_well_lit_jpeg():
    good = _make_jpeg_bytes(brightness=170, with_text=True)
    res = validate_and_preprocess_image(good)
    assert res.accepted
    assert res.width == 500
    assert res.height == 300


def test_api_health_and_test_lab_bridge():
    with TestClient(app) as client:
        h = client.get("/api/health")
        assert h.status_code == 503
        assert h.json()["status"] == "degraded"
        assert h.json()["bunAvailable"] is True

        tl = client.post(
            "/api/test-lab/run",
            json={
                "lines": [
                    {"text": "To: Example Store", "score": 0.99, "box": [10, 10, 330, 40]},
                    {"text": "From:", "score": 0.99, "box": [10, 55, 330, 85]},
                    {"text": "Mobile: 9876543210", "score": 0.99, "box": [10, 100, 330, 130]},
                ],
                "barcodes": [],
            },
        )
        assert tl.status_code == 200
        body = tl.json()
        assert body["baseline"]["receiverPhone"] == "9876543210"
        assert body["improved"]["receiverPhone"] is None
        assert body["improved"]["senderPhoneExcluded"] is True


def test_api_scan_rejects_invalid_upload():
    with TestClient(app) as client:
        resp = client.post("/api/scan", files={"file": ("bad.txt", b"hello", "text/plain")})
        assert resp.status_code == 422


def test_rotate_image_upright_dimensions_for_all_angles():
    img = np.zeros((200, 100, 3), dtype=np.uint8)
    assert rotate_image_upright(img, 0).shape[:2] == (200, 100)
    assert rotate_image_upright(img, 90).shape[:2] == (100, 200)
    assert rotate_image_upright(img, 180).shape[:2] == (200, 100)
    assert rotate_image_upright(img, 270).shape[:2] == (100, 200)


def test_accepts_sharp_white_background_label():
    # Reproduces sharp white-paper label (high mean brightness > 235 and glare_ratio > 0.55,
    # but crisp dark foreground text and high Laplacian variance).
    img = np.full((380, 560, 3), 255, dtype=np.uint8)
    for i, txt in enumerate([
        "To: Example Store",
        "12 Sample Road",
        "Mumbai 400001",
        "From: Demo Sender",
        "Mobile: 9876543210",
    ]):
        cv2.putText(img, txt, (24, 55 + 60 * i), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (15, 15, 15), 2)
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    assert ok
    res = validate_and_preprocess_image(buf.tobytes())
    assert res.accepted, f"Sharp white-paper label should be accepted, got: {res.reason}"


def test_rejects_washed_out_glare_and_blank_overexposed():
    # Washed-out glare / blank white frame with no readable dark text contrast
    glare = np.full((300, 500, 3), 254, dtype=np.uint8)
    cv2.putText(glare, "faint", (40, 120), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (242, 242, 242), 2)
    ok, buf = cv2.imencode(".jpg", glare)
    assert ok
    res = validate_and_preprocess_image(buf.tobytes())
    assert not res.accepted


def test_health_reports_degraded_when_ocr_not_initialized():
    with TestClient(app) as client:
        resp = client.get("/api/health")
        # LABELLENS_SKIP_MODEL_INIT=1 is set in tests, so ocrInitialized=False -> 503 degraded
        assert resp.status_code == 503
        assert resp.json()["ocrInitialized"] is False


def test_evaluation_endpoint_returns_sanitized_reference_on_fresh_clone():
    with TestClient(app) as client:
        resp = client.get("/api/evaluation")
        assert resp.status_code == 200
        body = resp.json()
        assert body["available"] is True
        assert "totalDiscovered" in body


def test_scan_returns_structured_json_on_ocr_runtime_error(monkeypatch):
    def fake_run_ocr(_img):
        raise RuntimeError("Simulated PaddleOCR failure")

    monkeypatch.setattr("app.ocr_engine.run_ocr", fake_run_ocr)
    with TestClient(app) as client:
        resp = client.post(
            "/api/scan?bypass_cache=true",
            files={"file": ("white.jpg", _make_jpeg_bytes(brightness=245, with_text=True), "image/jpeg")},
        )
        assert resp.status_code == 500
        assert "application/json" in resp.headers.get("content-type", "")
        body = resp.json()
        assert body["detail"]["error"] == "ocr_inference_error"


def test_extract_oms_endpoint_returns_minimal_business_schema(monkeypatch):
    def fake_run_ocr(_img):
        return {
            "width": 500,
            "height": 300,
            "rotationAngle": 0,
            "lines": [
                {"text": "To: Demo Buyer", "score": 0.99, "box": [10, 10, 220, 35]},
                {"text": "12 Sample Road, Pune, Maharashtra 411045", "score": 0.99, "box": [10, 45, 380, 70]},
                {"text": "From: Demo Seller", "score": 0.99, "box": [10, 100, 220, 125]},
                {"text": "Mobile: 9876543210", "score": 0.99, "box": [10, 135, 220, 160]},
            ],
            "barcodes": [],
            "ocrTimeMs": 12.0,
        }

    monkeypatch.setattr("app.ocr_engine.run_ocr", fake_run_ocr)
    with TestClient(app) as client:
        resp = client.post(
            "/api/extract?bypass_cache=true",
            files={"file": ("oms.jpg", _make_jpeg_bytes(brightness=245, with_text=True), "image/jpeg")},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert set(body.keys()) == {"receiver", "sender", "shipment", "confidence", "reviewStatus"}
        assert body["receiver"]["name"] == "Demo Buyer"
        assert body["receiver"]["phone"] is None
        assert body["sender"]["phone"] == "9876543210"
        assert body["reviewStatus"]["needsReview"] is True
        assert "uprightImageDataUrl" not in body
        assert "ocr" not in body
