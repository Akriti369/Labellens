import { parseLabelBaseline } from "./baseline-parser";
import { parseLabel } from "./parse-label";
import type { BarcodeCandidate, OCRLine, PastCorrection } from "./types";

interface BridgePayload {
  mode?: "improved" | "baseline" | "both";
  lines: OCRLine[];
  barcodes?: BarcodeCandidate[];
  pastCorrections?: PastCorrection[];
}

async function main() {
  const raw = await new Response(Bun.stdin.stream()).text();
  if (!raw.trim()) {
    console.error(JSON.stringify({ error: "Empty stdin payload" }));
    process.exit(1);
  }

  let payload: BridgePayload;
  try {
    payload = JSON.parse(raw) as BridgePayload;
  } catch (err) {
    console.error(
      JSON.stringify({
        error: "Invalid JSON payload",
        detail: err instanceof Error ? err.message : String(err),
      })
    );
    process.exit(1);
  }

  if (!Array.isArray(payload.lines)) {
    console.error(JSON.stringify({ error: "Payload 'lines' must be an array" }));
    process.exit(1);
  }

  const barcodes = Array.isArray(payload.barcodes) ? payload.barcodes : [];
  const corrections = Array.isArray(payload.pastCorrections) ? payload.pastCorrections : [];
  const mode = payload.mode ?? "improved";

  if (mode === "baseline") {
    console.log(JSON.stringify(parseLabelBaseline(payload.lines, barcodes, corrections)));
    return;
  }

  if (mode === "both") {
    console.log(
      JSON.stringify({
        improved: parseLabel(payload.lines, barcodes, corrections),
        baseline: parseLabelBaseline(payload.lines, barcodes, corrections),
      })
    );
    return;
  }

  console.log(JSON.stringify(parseLabel(payload.lines, barcodes, corrections)));
}

main();
