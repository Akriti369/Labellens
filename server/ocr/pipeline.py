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
        if not barcodes:
            # Retry with CLAHE contrast enhancement for faded/low-contrast barcodes
            gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY) if image_bgr.ndim == 3 else image_bgr
            clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8))
            try_read(clahe.apply(gray))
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

    def _enhance_region_for_ocr(self, crop_bgr: np.ndarray) -> np.ndarray:
        """
        Applies adaptive illumination normalization, CLAHE contrast enhancement,
        and mild sharpening for faded, shadowed, or small-text label crops.
        """
        if crop_bgr.ndim == 2:
            crop_bgr = cv2.cvtColor(crop_bgr, cv2.COLOR_GRAY2BGR)
        elif crop_bgr.ndim == 3 and crop_bgr.shape[2] == 4:
            crop_bgr = cv2.cvtColor(crop_bgr, cv2.COLOR_BGRA2BGR)

        scale = 1.5 if max(crop_bgr.shape[:2]) < 900 else 1.0
        if scale != 1.0:
            crop_bgr = cv2.resize(
                crop_bgr,
                (int(round(crop_bgr.shape[1] * scale)), int(round(crop_bgr.shape[0] * scale))),
                interpolation=cv2.INTER_CUBIC,
            )

        lab = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        # Flatten uneven lighting / shadow gradients before CLAHE
        bg = cv2.GaussianBlur(l_ch, (0, 0), sigmaX=25, sigmaY=25)
        norm_l = cv2.divide(l_ch, np.maximum(bg, 1), scale=220)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        enhanced_l = clahe.apply(norm_l)
        enhanced = cv2.cvtColor(cv2.merge((enhanced_l, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
        blurred = cv2.GaussianBlur(enhanced, (0, 0), 1.0)
        return cv2.addWeighted(enhanced, 1.25, blurred, -0.25, 0)

    def run_selective_recovery(
        self,
        upright_bgr: np.ndarray,
        lines: List[Dict[str, Any]],
        parsed: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Targeted second OCR pass ONLY on the affected region when essential receiver/sender
        fields are missing or have low OCR confidence (< 0.72). Benchmarks latency and
        retains original lines unless stronger evidence is recovered.
        """
        missing_receiver = any(
            not parsed.get(k) for k in ("receiverName", "receiverAddress", "pinCode", "state")
        )
        has_sender_block = any(blk.get("role") == "sender" for blk in parsed.get("blocks", []))
        missing_sender = has_sender_block and any(
            not parsed.get(k) for k in ("senderName", "senderAddress")
        )
        low_conf_lines = [l for l in lines if float(l.get("score", 0)) < 0.72]
        if not missing_receiver and not missing_sender and not low_conf_lines:
            return {"attempted": False, "used": False, "recoveryTimeMs": 0.0, "lines": lines}

        h, w = upright_bgr.shape[:2]
        target_box: Optional[List[int]] = None
        target_role = "sender" if (missing_sender and not missing_receiver) else "receiver"
        for blk in parsed.get("blocks", []):
            if blk.get("role") == target_role and blk.get("box"):
                target_box = blk["box"]
                break

        if target_box is None and low_conf_lines:
            xs1 = [int(l["box"][0]) for l in low_conf_lines]
            ys1 = [int(l["box"][1]) for l in low_conf_lines]
            xs2 = [int(l["box"][2]) for l in low_conf_lines]
            ys2 = [int(l["box"][3]) for l in low_conf_lines]
            target_box = [min(xs1), min(ys1), max(xs2), max(ys2)]

        if target_box is None:
            return {"attempted": False, "used": False, "recoveryTimeMs": 0.0, "lines": lines}

        pad = 36
        x1 = max(0, int(target_box[0]) - pad)
        y1 = max(0, int(target_box[1]) - pad)
        x2 = min(w, int(target_box[2]) + pad)
        y2 = min(h, int(target_box[3]) + pad)
        if x2 - x1 < 40 or y2 - y1 < 30:
            return {"attempted": False, "used": False, "recoveryTimeMs": 0.0, "lines": lines}

        t0 = time.perf_counter()
        crop = upright_bgr[y1:y2, x1:x2]
        scale = 1.5 if max(crop.shape[:2]) < 900 else 1.0
        enhanced = self._enhance_region_for_ocr(crop)

        with self._lock:
            raw_results = self._ocr.predict(enhanced)

        recovered: List[Dict[str, Any]] = []
        for res in raw_results:
            data = res.json.get("res", res.json) if hasattr(res, "json") else res
            if not isinstance(data, dict):
                continue
            rec_texts = data.get("rec_texts") or []
            rec_scores = data.get("rec_scores") or []
            rec_polys = data.get("rec_polys") or data.get("dt_polys") or []
            for idx, text in enumerate(rec_texts):
                txt = str(text).strip()
                if not txt:
                    continue
                score = float(rec_scores[idx]) if idx < len(rec_scores) else 0.0
                poly = rec_polys[idx] if idx < len(rec_polys) else [0, 0, 0, 0]
                bx1, by1, bx2, by2 = _poly_to_bbox(poly)
                mapped_box = [
                    int(round(bx1 / scale)) + x1,
                    int(round(by1 / scale)) + y1,
                    int(round(bx2 / scale)) + x1,
                    int(round(by2 / scale)) + y1,
                ]
                recovered.append({"text": txt, "score": round(score, 4), "box": mapped_box})

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        if not recovered:
            return {"attempted": True, "used": False, "recoveryTimeMs": elapsed_ms, "lines": lines}

        orig_in_roi = [
            l for l in lines
            if l["box"][0] >= x1 - 10 and l["box"][1] >= y1 - 10 and l["box"][2] <= x2 + 10 and l["box"][3] <= y2 + 10
        ]
        orig_avg = sum(float(l["score"]) for l in orig_in_roi) / len(orig_in_roi) if orig_in_roi else 0.0
        rec_avg = sum(float(l["score"]) for l in recovered) / len(recovered)

        if rec_avg > orig_avg + 0.03 or (len(recovered) > len(orig_in_roi) and rec_avg >= orig_avg - 0.02):
            outside = [l for l in lines if l not in orig_in_roi]
            return {
                "attempted": True,
                "used": True,
                "recoveryTimeMs": elapsed_ms,
                "lines": outside + recovered,
            }

        return {"attempted": True, "used": False, "recoveryTimeMs": elapsed_ms, "lines": lines}


ocr_engine = LabelOCREngine()
