import hashlib
import json
from pathlib import Path
from typing import Any, Dict, Optional

ROOT_DIR = Path(__file__).resolve().parents[2]
CACHE_DIR = ROOT_DIR / "data" / "private" / "ocr_cache"
PIPELINE_CONFIG_SIGNATURE = (
    "PP-LCNet_x1_0_doc_ori|PP-OCRv5_mobile_det|en_PP-OCRv5_mobile_rec|zxing-2.3.0|max2000|v2-upright"
)


def compute_cache_key(image_bytes: bytes, config_sig: str = PIPELINE_CONFIG_SIGNATURE) -> str:
    h = hashlib.sha256()
    h.update(config_sig.encode("utf-8"))
    h.update(b"::")
    h.update(image_bytes)
    return h.hexdigest()


def load_cached_ocr(cache_key: str) -> Optional[Dict[str, Any]]:
    path = CACHE_DIR / f"{cache_key}.json"
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def save_cached_ocr(cache_key: str, data: Dict[str, Any]) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / f"{cache_key}.json"
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
