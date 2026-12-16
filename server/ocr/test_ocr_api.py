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
        assert h.status_code == 200
        assert h.json()["status"] == "ok"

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
