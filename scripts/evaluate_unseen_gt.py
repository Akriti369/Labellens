"""
Ground-truth field-level evaluator for the 8 unseen synthetic parcel labels.
Compares live OCR + parser output against data/synthetic/unseen_ground_truth.json.
"""

import json
import os
import re
import sys
import time
from pathlib import Path
import requests


def norm(val):
    if val is None:
        return None
    s = re.sub(r"\s+", " ", str(val).strip().lower())
    s = re.sub(r"\s*,\s*", ", ", s)
    return s or None


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    gt_path = repo_root / "data" / "synthetic" / "unseen_ground_truth.json"
    img_dir = Path(
        os.environ.get("UNSEEN_IMG_DIR")
        or str(repo_root.parent / "LabelLens_unseen_test_images")
    )
    api_url = os.environ.get("LABELLENS_API_URL", "http://127.0.0.1:8001/api/scan")

    gt_items = json.loads(gt_path.read_text(encoding="utf-8"))
    total = len(gt_items)
    ocr_ok = 0
    full_doc_ok = 0
    sender_leakage = 0
    false_positives = 0

    field_stats = {
        "receiverName": [0, 0],
        "receiverPhone": [0, 0],
        "receiverAddress": [0, 0],
        "pinCode": [0, 0],
        "city": [0, 0],
        "state": [0, 0],
        "awbNumber": [0, 0],
        "referenceNumber": [0, 0],
        "senderName": [0, 0],
        "senderPhone": [0, 0],
        "senderAddress": [0, 0],
        "senderCity": [0, 0],
        "senderState": [0, 0],
        "senderPinCode": [0, 0],
    }

    for idx, item in enumerate(gt_items):
        if idx > 0:
            time.sleep(2.2)
        fname = item["file"]
        img_path = img_dir / fname
        with open(img_path, "rb") as f:
            resp = requests.post(api_url, files={"file": (fname, f, "image/jpeg")}, timeout=45)
        if resp.status_code != 200:
            print(f"[FAIL] {fname}: HTTP {resp.status_code}")
            continue
        ocr_ok += 1
        parsed = resp.json()["parsed"]

        if parsed.get("receiverPhone") and item.get("receiverPhone") is None and parsed.get("receiverPhone") == item.get("senderPhone"):
            sender_leakage += 1

        doc_mismatches = []
        for field in field_stats:
            exp = item.get(field)
            act = parsed.get(field)
            field_stats[field][1] += 1
            if norm(exp) == norm(act):
                field_stats[field][0] += 1
            else:
                if exp is None and act is not None:
                    false_positives += 1
                doc_mismatches.append((field, exp, act))

        if not doc_mismatches:
            full_doc_ok += 1
            print(f"[PASS] {fname}: all fields matched")
        else:
            print(f"[DIFF] {fname}: {len(doc_mismatches)} mismatch(es)")
            for field, exp, act in doc_mismatches:
                print(f"       - {field}: expected={exp!r}, actual={act!r}")

    print("\n=== Ground-Truth Summary ===")
    print(f"OCR processing success: {ocr_ok}/{total}")
    print(f"Fully correct documents: {full_doc_ok}/{total}")
    print(f"Sender-to-receiver leakage: {sender_leakage}")
    print(f"Missing-field false positives: {false_positives}")
    for field, (hits, cnt) in field_stats.items():
        print(f"  {field:18s}: {hits}/{cnt}")

    report_path = repo_root / "data" / "evaluation" / "unseen_gt_summary.json"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(
        json.dumps(
            {
                "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "totalDocuments": total,
                "ocrSuccess": ocr_ok,
                "fullyCorrectDocuments": full_doc_ok,
                "fieldsPerDocument": len(field_stats),
                "senderLeakage": sender_leakage,
                "falsePositives": false_positives,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    return 0 if full_doc_ok == total else 1


if __name__ == "__main__":
    sys.exit(main())
