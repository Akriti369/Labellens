import json
import statistics
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT_DIR = Path(__file__).resolve().parents[1]
OCR_DIR = ROOT_DIR / "server" / "ocr"
sys.path.insert(0, str(OCR_DIR))

from cache import compute_cache_key, load_cached_ocr, save_cached_ocr  # noqa: E402
from parser_bridge import ParserBridgeError, run_ts_parser  # noqa: E402
from pipeline import ocr_engine  # noqa: E402
from quality import validate_and_preprocess_image  # noqa: E402

DATASET_DIR = ROOT_DIR / "data" / "private" / "dataset"
GROUND_TRUTH_PATH = ROOT_DIR / "data" / "private" / "ground_truth" / "annotations.json"
GROUND_TRUTH_TEMPLATE_PATH = ROOT_DIR / "data" / "private" / "ground_truth" / "annotations.template.json"
EVAL_DIR = ROOT_DIR / "data" / "private" / "evaluation"


def load_ground_truth() -> Dict[str, Dict[str, Any]]:
    if not GROUND_TRUTH_PATH.exists():
        return {}
    try:
        raw = json.loads(GROUND_TRUTH_PATH.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            return raw
    except (OSError, json.JSONDecodeError):
        pass
    return {}


def main() -> None:
    EVAL_DIR.mkdir(parents=True, exist_ok=True)
    GROUND_TRUTH_PATH.parent.mkdir(parents=True, exist_ok=True)

    image_paths = sorted(
        [
            p
            for p in DATASET_DIR.iterdir()
            if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
        ]
    )

    if not image_paths:
        print(f"No dataset images found in {DATASET_DIR}")
        sys.exit(1)

    # Create a ground-truth annotation template if not yet present
    if not GROUND_TRUTH_TEMPLATE_PATH.exists():
        template = {
            p.name: {
                "verified": False,
                "expectedReceiverPhone": None,
                "hasSenderPhoneOnly": None,
                "notes": "",
            }
            for p in image_paths
        }
        GROUND_TRUTH_TEMPLATE_PATH.write_text(
            json.dumps(template, indent=2), encoding="utf-8"
        )

    ground_truth = load_ground_truth()
    ocr_engine.initialize()

    detailed_results: List[Dict[str, Any]] = []
    processing_times_ms: List[float] = []

    total_discovered = len(image_paths)
    successful_ocr = 0
    failed_ocr = 0
    quality_rejected = 0

    improved_names_extracted = 0
    improved_phones_extracted = 0
    improved_addresses_extracted = 0
    improved_pins_extracted = 0
    improved_flagged_review = 0
    improved_sender_excluded = 0
    improved_ambiguous = 0

    sender_names_extracted = 0
    sender_phones_extracted = 0
    sender_addresses_extracted = 0
    sender_pins_extracted = 0
    sender_flagged_review = 0
    cross_block_assignments = 0

    baseline_phones_extracted = 0
    baseline_sure_count = 0

    verified_count = 0
    verified_improved_correct = 0
    verified_sender_only_total = 0
    verified_sender_only_excluded = 0
    verified_baseline_leaked = 0
    verified_improved_leaked = 0

    for idx, img_path in enumerate(image_paths, start=1):
        t0 = time.perf_counter()
        entry: Dict[str, Any] = {
            "filename": img_path.name,
            "status": "ok",
            "cacheHit": False,
        }

        try:
            data = img_path.read_bytes()
            # Run quality check; for dataset evaluation we also record if quality gate would reject
            q = validate_and_preprocess_image(data, skip_quality_gate=False)
            if not q.accepted:
                quality_rejected += 1
                entry["qualityGateWarning"] = q.reason
                q = validate_and_preprocess_image(data, skip_quality_gate=True)

            if q.image_bgr is None:
                failed_ocr += 1
                entry["status"] = "failed_decode"
                entry["error"] = q.reason
                detailed_results.append(entry)
                continue

            cache_key = compute_cache_key(data)
            cached = load_cached_ocr(cache_key)
            if cached is not None:
                ocr_out = cached
                entry["cacheHit"] = True
            else:
                ocr_out = ocr_engine.run_ocr(q.image_bgr)
                save_cached_ocr(cache_key, ocr_out)

            successful_ocr += 1
            both = run_ts_parser(
                lines=ocr_out["lines"],
                barcodes=ocr_out.get("barcodes", []),
                mode="both",
            )
            imp = both["improved"]
            base = both["baseline"]

            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            processing_times_ms.append(elapsed_ms)

            if imp.get("receiverName"):
                improved_names_extracted += 1
            if imp.get("receiverPhone"):
                improved_phones_extracted += 1
            if imp.get("receiverAddress"):
                improved_addresses_extracted += 1
            if imp.get("pinCode"):
                improved_pins_extracted += 1
            if imp.get("needsReview"):
                improved_flagged_review += 1
            if imp.get("senderPhoneExcluded"):
                improved_sender_excluded += 1
            if imp.get("receiverPhone") and not imp.get("sure"):
                improved_ambiguous += 1

            if imp.get("senderName"):
                sender_names_extracted += 1
            if imp.get("senderPhone"):
                sender_phones_extracted += 1
            if imp.get("senderAddress"):
                sender_addresses_extracted += 1
            if imp.get("senderPinCode"):
                sender_pins_extracted += 1
            if imp.get("senderNeedsReview"):
                sender_flagged_review += 1

            r_phones = set(imp.get("receiverPhones") or [])
            s_phones = set(imp.get("senderPhones") or [])
            if r_phones & s_phones:
                cross_block_assignments += 1

            if base.get("receiverPhone"):
                baseline_phones_extracted += 1
            if base.get("sure"):
                baseline_sure_count += 1

            gt = ground_truth.get(img_path.name)
            if gt and gt.get("verified") is True:
                verified_count += 1
                expected = gt.get("expectedReceiverPhone")
                if imp.get("receiverPhone") == expected:
                    verified_improved_correct += 1
                if gt.get("hasSenderPhoneOnly") is True:
                    verified_sender_only_total += 1
                    if imp.get("receiverPhone") is None:
                        verified_sender_only_excluded += 1
                    else:
                        verified_improved_leaked += 1
                    if base.get("receiverPhone") is not None:
                        verified_baseline_leaked += 1

            entry.update(
                {
                    "processingTimeMs": elapsed_ms,
                    "ocrTimeMs": ocr_out.get("ocrTimeMs"),
                    "lineCount": len(ocr_out.get("lines", [])),
                    "barcodeCount": len(ocr_out.get("barcodes", [])),
                    "improved": imp,
                    "baseline": base,
                }
            )
        except (OSError, ParserBridgeError, Exception) as exc:
            failed_ocr += 1
            entry["status"] = "error"
            entry["error"] = str(exc)

        detailed_results.append(entry)
        print(f"[{idx}/{total_discovered}] {img_path.name} -> {entry['status']}")

    avg_ms = round(statistics.mean(processing_times_ms), 2) if processing_times_ms else 0.0
    median_ms = round(statistics.median(processing_times_ms), 2) if processing_times_ms else 0.0

    # Anonymized aggregate summary (safe for Evaluation API & UI)
    summary_aggregate: Dict[str, Any] = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "totalDiscovered": total_discovered,
        "successfulOcr": successful_ocr,
        "failedOcr": failed_ocr,
        "qualityGateWarnings": quality_rejected,
        "improved": {
            "receiverNamesExtracted": improved_names_extracted,
            "receiverPhonesExtracted": improved_phones_extracted,
            "receiverAddressesExtracted": improved_addresses_extracted,
            "receiverPinsExtracted": improved_pins_extracted,
            "missingPhoneOrReviewFlagged": improved_flagged_review,
            "senderPhonesExcluded": improved_sender_excluded,
            "ambiguousCases": improved_ambiguous,
            "manualReviewRatePct": round((improved_flagged_review / successful_ocr) * 100, 1)
            if successful_ocr
            else 0.0,
        },
        "sender": {
            "senderNamesExtracted": sender_names_extracted,
            "senderPhonesExtracted": sender_phones_extracted,
            "senderAddressesExtracted": sender_addresses_extracted,
            "senderPinsExtracted": sender_pins_extracted,
            "senderReviewFlagged": sender_flagged_review,
            "senderReviewRatePct": round((sender_flagged_review / successful_ocr) * 100, 1)
            if successful_ocr
            else 0.0,
            "crossBlockAssignments": cross_block_assignments,
        },
        "baseline": {
            "receiverPhonesExtracted": baseline_phones_extracted,
            "markedSureCount": baseline_sure_count,
        },
        "groundTruth": {
            "verifiedSampleCount": verified_count,
            "accuracyAvailable": verified_count > 0,
            "improvedAccuracyPct": round((verified_improved_correct / verified_count) * 100, 1)
            if verified_count > 0
            else None,
            "senderOnlyVerifiedCount": verified_sender_only_total,
            "senderOnlyExcludedCount": verified_sender_only_excluded,
            "improvedSenderLeakageRatePct": round(
                (verified_improved_leaked / verified_sender_only_total) * 100, 1
            )
            if verified_sender_only_total > 0
            else None,
            "baselineSenderLeakageRatePct": round(
                (verified_baseline_leaked / verified_sender_only_total) * 100, 1
            )
            if verified_sender_only_total > 0
            else None,
        },
        "timing": {
            "averageMs": avg_ms,
            "medianMs": median_ms,
            "sampleCount": len(processing_times_ms),
        },
    }

    (EVAL_DIR / "detailed_results.json").write_text(
        json.dumps(detailed_results, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (EVAL_DIR / "summary_aggregate.json").write_text(
        json.dumps(summary_aggregate, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print("\n=== Evaluation Complete ===")
    print(json.dumps(summary_aggregate, indent=2))


if __name__ == "__main__":
    main()
