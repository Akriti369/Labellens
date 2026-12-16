import logging
import os
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

try:
    import truststore

    truststore.inject_into_ssl()
except ImportError:
    pass

import cv2
import numpy as np
import zxingcpp
from paddleocr import PaddleOCR

logger = logging.getLogger("labellens.ocr")


def rotate_image_upright(image_bgr: np.ndarray, angle: int) -> np.ndarray:
    """
    Rotates an image to upright orientation matching PaddleX's doc_preprocessor_res.angle
    convention: angle=90 means image is rotated 90 deg CW and needs 90 deg CCW to be upright.
    """
    norm = angle % 360
    if norm == 90:
        return cv2.rotate(image_bgr, cv2.ROTATE_90_COUNTERCLOCKWISE)
    if norm == 180:
        return cv2.rotate(image_bgr, cv2.ROTATE_180)
    if norm == 270:
        return cv2.rotate(image_bgr, cv2.ROTATE_90_CLOCKWISE)
    return image_bgr


def _poly_to_bbox(poly: Any) -> List[int]:
    arr = np.array(poly, dtype=float)
    if arr.ndim == 2 and arr.shape[1] >= 2:
        xs = arr[:, 0]
        ys = arr[:, 1]
        return [int(round(xs.min())), int(round(ys.min())), int(round(xs.max())), int(round(ys.max()))]
    if arr.ndim == 1 and arr.size == 4:
        return [int(round(v)) for v in arr.tolist()]
    return [0, 0, 0, 0]


class LabelOCREngine:
    """
    Singleton wrapper around PaddleOCR 3.2.0 and ZXing-C++ 2.3.0.
    Models are initialized once during FastAPI startup and reused across requests.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._ocr: Optional[PaddleOCR] = None
        self.det_model = os.environ.get("OCR_DET_MODEL", "PP-OCRv5_mobile_det")
        self.rec_model = os.environ.get("OCR_REC_MODEL", "en_PP-OCRv5_mobile_rec")
        self.ori_model = os.environ.get("OCR_ORI_MODEL", "PP-LCNet_x1_0_doc_ori")
        self.initialized = False

    def initialize(self) -> None:
        if self.initialized and self._ocr is not None:
            return
        logger.info(
            "Initializing PaddleOCR 3.2.0 on CPU (ori=%s, det=%s, rec=%s)...",
            self.ori_model,
            self.det_model,
            self.rec_model,
        )
        self._ocr = PaddleOCR(
            doc_orientation_classify_model_name=self.ori_model,
            text_detection_model_name=self.det_model,
            text_recognition_model_name=self.rec_model,
            use_doc_orientation_classify=True,
            use_doc_unwarping=False,
            use_textline_orientation=False,
            device="cpu",
        )
        self.initialized = True
        logger.info("PaddleOCR 3.2.0 initialized successfully.")

    def _decode_barcodes(self, image_bgr: np.ndarray) -> List[Dict[str, Any]]:
        barcodes: List[Dict[str, Any]] = []
        seen = set()

        def try_read(img: np.ndarray) -> None:
            results = zxingcpp.read_barcodes(img)
            for r in results:
                val = (r.text or "").strip()
                if not val or val in seen:
                    continue
                seen.add(val)
                box = None
                if r.position is not None:
                    pts = [
                        (r.position.top_left.x, r.position.top_left.y),
                        (r.position.top_right.x, r.position.top_right.y),
                        (r.position.bottom_right.x, r.position.bottom_right.y),
                        (r.position.bottom_left.x, r.position.bottom_left.y),
                    ]
                    box = _poly_to_bbox(pts)
                barcodes.append({"value": val, "format": str(r.format), "box": box})

        try_read(image_bgr)
        if not barcodes:
            # Retry at 90/180/270 and upscaled for small barcodes
            h, w = image_bgr.shape[:2]
            if max(h, w) < 1400:
                scale = 1400.0 / float(max(h, w))
                upscaled = cv2.resize(
                    image_bgr,
                    (int(round(w * scale)), int(round(h * scale))),
                    interpolation=cv2.INTER_CUBIC,
                )
                try_read(upscaled)
        return barcodes

    def run_ocr(self, image_bgr: np.ndarray) -> Dict[str, Any]:
        if not self.initialized or self._ocr is None:
            self.initialize()

        t0 = time.perf_counter()
        with self._lock:
            raw_results = self._ocr.predict(image_bgr)

        lines: List[Dict[str, Any]] = []
        rotation_angle = 0
        upright_img = image_bgr

        for res in raw_results:
            # PaddleOCR 3.x returns Result objects supporting dict-like / .json access
            data = res.json.get("res", res.json) if hasattr(res, "json") else res
            if isinstance(data, dict):
                doc_pre = data.get("doc_preprocessor_res") or {}
                if isinstance(doc_pre, dict) and "angle" in doc_pre:
                    rotation_angle = int(doc_pre["angle"])
                rec_texts = data.get("rec_texts") or []
                rec_scores = data.get("rec_scores") or []
                rec_polys = data.get("rec_polys") or data.get("dt_polys") or []

                for idx, text in enumerate(rec_texts):
                    txt = str(text).strip()
                    if not txt:
                        continue
                    score = float(rec_scores[idx]) if idx < len(rec_scores) else 0.0
                    poly = rec_polys[idx] if idx < len(rec_polys) else [0, 0, 0, 0]
                    lines.append(
                        {
                            "text": txt,
                            "score": round(score, 4),
                            "box": _poly_to_bbox(poly),
                        }
                    )

        upright_img = rotate_image_upright(image_bgr, rotation_angle)
        barcodes = self._decode_barcodes(upright_img)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        h, w = upright_img.shape[:2]

        return {
            "width": w,
            "height": h,
            "rotationAngle": rotation_angle,
            "lines": lines,
            "barcodes": barcodes,
            "ocrTimeMs": elapsed_ms,
        }


ocr_engine = LabelOCREngine()
