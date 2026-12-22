"""
Optional local offline AI-assisted semantic validation interface.
Disabled by default (LABELLENS_ENABLE_AI_VALIDATOR=1 to enable) so the CPU-only
deterministic pipeline runs with zero extra model overhead.
"""

import json
import os
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional


def is_ai_validator_enabled() -> bool:
    return os.environ.get("LABELLENS_ENABLE_AI_VALIDATOR", "0").strip().lower() in {
        "1",
        "true",
        "yes",
    }


def validate_unresolved_with_local_ai(
    ocr_lines: List[Dict[str, Any]],
    parsed: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Runs optional offline local-LLM validation ONLY when `needsReview` is True and
    LABELLENS_ENABLE_AI_VALIDATOR=1. Never invents values or transfers fields between parties.
    """
    if not is_ai_validator_enabled():
        return {"enabled": False, "attempted": False, "reason": "Disabled (deterministic mode)"}

    if not parsed.get("needsReview"):
        return {"enabled": True, "attempted": False, "reason": "Skipped (no unresolved review flags)"}

    endpoint = os.environ.get("LABELLENS_LOCAL_LLM_URL", "http://127.0.0.1:11434/api/generate")
    model = os.environ.get("LABELLENS_LOCAL_LLM_MODEL", "qwen2.5:3b")

    prompt = (
        "You are a strict courier-label audit assistant. Using ONLY the provided OCR lines and "
        "block ownership, return JSON with keys: reviewNotes (string[]), suspectedPartyLeak (boolean). "
        "Never invent names, phones, PINs, or addresses, and never copy sender fields to receiver.\n"
        f"OCR_LINES: {json.dumps(ocr_lines[:40])}\n"
        f"PARSED_SUMMARY: {json.dumps({'receiverName': parsed.get('receiverName'), 'receiverPhone': parsed.get('receiverPhone'), 'city': parsed.get('city'), 'state': parsed.get('state'), 'pinCode': parsed.get('pinCode'), 'reviewReasons': parsed.get('reviewReasons')})}"
    )

    payload = json.dumps(
        {
            "model": model,
            "prompt": prompt,
            "format": "json",
            "stream": False,
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=8.0) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            raw_json = body.get("response", "{}")
            structured = json.loads(raw_json) if isinstance(raw_json, str) else raw_json
            return {
                "enabled": True,
                "attempted": True,
                "model": model,
                "preservedOriginal": True,
                "requiresManualReview": True,
                "result": structured,
            }
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        return {
            "enabled": True,
            "attempted": True,
            "model": model,
            "preservedOriginal": True,
            "requiresManualReview": True,
            "error": str(exc),
        }
