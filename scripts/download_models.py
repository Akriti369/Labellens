"""
Pre-downloads and verifies the PaddleOCR 3.2.0 CPU models used by LabelLens:
- PP-LCNet_x1_0_doc_ori (document orientation)
- PP-OCRv5_mobile_det (text detection)
- en_PP-OCRv5_mobile_rec (English text recognition)
"""
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT_DIR / "server" / "ocr"))

from pipeline import ocr_engine  # noqa: E402


def main() -> None:
    print("Initializing and caching PaddleOCR 3.2.0 CPU models...")
    ocr_engine.initialize()
    print(
        f"Models ready: ori={ocr_engine.ori_model}, "
        f"det={ocr_engine.det_model}, rec={ocr_engine.rec_model}"
    )


if __name__ == "__main__":
    main()
