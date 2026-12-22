import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional


ROOT_DIR = Path(__file__).resolve().parents[2]
CLI_PARSE_PATH = ROOT_DIR / "server" / "src" / "modules" / "label-scan" / "domain" / "cli-parse.ts"


class ParserBridgeError(RuntimeError):
    def __init__(self, message: str, status_code: int = 500, detail: Optional[str] = None):
        super().__init__(message)
        self.status_code = status_code
        self.detail = detail


def _resolve_bun_executable() -> str:
    env_bin = os.environ.get("BUN_BIN")
    if env_bin:
        found = shutil.which(env_bin)
        if found:
            return found
    for candidate in ("bun.exe", "bun.cmd", "bun"):
        found = shutil.which(candidate)
        if found:
            return found
    raise ParserBridgeError("Bun runtime not found on PATH.", status_code=500)


def check_bun_available() -> bool:
    try:
        _resolve_bun_executable()
        return True
    except ParserBridgeError:
        return False


def run_ts_parser(
    lines: List[Dict[str, Any]],
    barcodes: Optional[List[Dict[str, Any]]] = None,
    mode: Literal["improved", "baseline", "both"] = "improved",
    timeout_seconds: float = 10.0,
) -> Dict[str, Any]:
    if not isinstance(lines, list):
        raise ParserBridgeError("OCR lines must be a list.", status_code=400)

    payload = {
        "mode": mode,
        "lines": lines,
        "barcodes": barcodes or [],
        "pastCorrections": [],
    }
    bun_exe = _resolve_bun_executable()

    try:
        proc = subprocess.run(
            [bun_exe, "run", str(CLI_PARSE_PATH)],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=timeout_seconds,
            shell=False,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise ParserBridgeError(
            f"TypeScript parser timed out after {timeout_seconds}s.",
            status_code=504,
            detail=str(exc),
        ) from exc
    except OSError as exc:
        raise ParserBridgeError(
            "Failed to invoke TypeScript parser process.",
            status_code=500,
            detail=str(exc),
        ) from exc

    if proc.returncode != 0:
        raise ParserBridgeError(
            "TypeScript parser returned a non-zero exit code.",
            status_code=500,
            detail=(proc.stderr or proc.stdout or "").strip(),
        )

    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise ParserBridgeError(
            "TypeScript parser returned invalid JSON.",
            status_code=502,
            detail=str(exc),
        ) from exc
