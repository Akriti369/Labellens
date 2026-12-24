from dataclasses import dataclass, field
from typing import List, Optional
import cv2
import numpy as np

MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_LONGEST_SIDE = 2000
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}


@dataclass
class QualityCheckResult:
    accepted: bool
    reason: Optional[str]
    width: int
    height: int
    mean_brightness: float
    glare_ratio: float
    laplacian_variance: float
    image_bgr: Optional[np.ndarray] = None
    warnings: List[str] = field(default_factory=list)


def detect_image_format(data: bytes) -> Optional[str]:
    if len(data) < 12:
        return None
    if data[:3] == b"\xff\xd8\xff":
        return "JPEG"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "PNG"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "WEBP"
    return None


def resize_longest_side(image: np.ndarray, max_side: int = MAX_LONGEST_SIDE) -> np.ndarray:
    h, w = image.shape[:2]
    longest = max(h, w)
    if longest <= max_side:
        return image
    scale = max_side / float(longest)
    new_w = max(1, int(round(w * scale)))
    new_h = max(1, int(round(h * scale)))
    return cv2.resize(image, (new_w, new_h), interpolation=cv2.INTER_AREA)


def _has_readable_white_paper_contrast(gray: np.ndarray, laplacian_var: float) -> bool:
    """
    Distinguishes sharp white-paper labels (high background brightness/glare_ratio
    but crisp dark text) from genuinely washed-out or glare-obscured images.
    """
    dark_text_ratio = float(np.mean(gray < 180))
    p01, p95 = np.percentile(gray, [1, 95])
    contrast = float(p95 - p01)
    edges = cv2.Canny(gray, 60, 150)
    edge_density = float(np.mean(edges > 0))
    if (
        dark_text_ratio >= 0.004
        and contrast >= 60.0
        and laplacian_var >= 120.0
        and edge_density >= 0.005
    ):
        return True

    # High-resolution white labels with small sparse text can have low global dark-pixel
    # ratios; inspect 4x4 local tiles for at least one sharp, high-contrast text region.
    h, w = gray.shape[:2]
    if h >= 120 and w >= 120 and laplacian_var >= 40.0 and contrast >= 50.0:
        th, tw = max(1, h // 4), max(1, w // 4)
        for r in range(4):
            for c in range(4):
                tile = gray[r * th : (r + 1) * th, c * tw : (c + 1) * tw]
                if tile.size == 0:
                    continue
                t_dark = float(np.mean(tile < 180))
                t_p01, t_p95 = np.percentile(tile, [1, 95])
                t_lap = float(cv2.Laplacian(tile, cv2.CV_64F).var())
                if t_dark >= 0.008 and (t_p95 - t_p01) >= 60.0 and t_lap >= 90.0:
                    return True
    return False


def validate_and_preprocess_image(data: bytes, skip_quality_gate: bool = False) -> QualityCheckResult:
    if not data:
        return QualityCheckResult(False, "Empty file uploaded.", 0, 0, 0.0, 0.0, 0.0)
    if len(data) > MAX_FILE_BYTES:
        return QualityCheckResult(False, "File exceeds 10 MB limit.", 0, 0, 0.0, 0.0, 0.0)

    fmt = detect_image_format(data)
    if fmt not in ALLOWED_FORMATS:
        return QualityCheckResult(
            False,
            "Unsupported file format. Upload a JPEG, PNG, or WebP image.",
            0,
            0,
            0.0,
            0.0,
            0.0,
        )

    arr = np.frombuffer(data, dtype=np.uint8)
    decoded = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if decoded is None or decoded.size == 0:
        return QualityCheckResult(False, "Malformed or unreadable image file.", 0, 0, 0.0, 0.0, 0.0)

    resized = resize_longest_side(decoded, MAX_LONGEST_SIDE)
    h, w = resized.shape[:2]

    gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)
    mean_brightness = float(np.mean(gray))
    glare_ratio = float(np.mean(gray >= 252))
    laplacian_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    warnings: List[str] = []

    if not skip_quality_gate:
        if mean_brightness < 35.0:
            return QualityCheckResult(
                False,
                f"Image is too dark (mean brightness {mean_brightness:.1f} < 35). Retake in brighter lighting.",
                w,
                h,
                mean_brightness,
                glare_ratio,
                laplacian_var,
            )

        if laplacian_var < 40.0:
            return QualityCheckResult(
                False,
                f"Image is too blurry (Laplacian variance {laplacian_var:.1f} < 40). Hold steady and refocus.",
                w,
                h,
                mean_brightness,
                glare_ratio,
                laplacian_var,
            )

        if mean_brightness > 235.0 or glare_ratio >= 0.55:
            if _has_readable_white_paper_contrast(gray, laplacian_var):
                warnings.append(
                    "High-brightness white background detected; foreground text contrast is sufficient."
                )
            elif mean_brightness > 235.0:
                return QualityCheckResult(
                    False,
                    f"Image is overexposed with low text contrast (mean brightness {mean_brightness:.1f} > 235). Retake without direct flash.",
                    w,
                    h,
                    mean_brightness,
                    glare_ratio,
                    laplacian_var,
                )
            else:
                return QualityCheckResult(
                    False,
                    f"Excessive glare obscuring text ({glare_ratio * 100:.1f}% bright pixels >= 55%). Tilt camera to avoid reflection.",
                    w,
                    h,
                    mean_brightness,
                    glare_ratio,
                    laplacian_var,
                )

    return QualityCheckResult(
        True,
        None,
        w,
        h,
        mean_brightness,
        glare_ratio,
        laplacian_var,
        image_bgr=resized,
        warnings=warnings,
    )
