import type {
  BarcodeCandidate,
  OCRLine,
  ParsedLabelResult,
  PastCorrection,
  PhoneCandidateTrace,
} from "./types";

const MOBILE_RE = /(?:\+?91[\s-]*)?(?:0[\s-]*)?([6-9]\d{4}[\s-]?\d{5})\b/g;

function normalizeMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) return digits;
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0") && /^[6-9]/.test(digits.slice(1))) {
    return digits.slice(1);
  }
  return null;
}

/**
 * Locally reproduced approximation of the faulty baseline described in the
 * Hisaab Sathi engineering brief (Pages 4 and 8).
 *
 * NOTE: This is NOT the company's original production code (which is unavailable).
 * It reproduces the documented failure mode where `salvageFromLines` scans all
 * label lines when receiver phone is missing and favors lower mobile numbers
 * without verifying sender vs. receiver block ownership.
 */
export function parseLabelBaseline(
  lines: OCRLine[],
  barcodes: BarcodeCandidate[] = [],
  _pastCorrections: PastCorrection[] = []
): ParsedLabelResult {
  const validLines = lines.filter((l) => l.score >= 0.5);
  const trace: PhoneCandidateTrace[] = [];

  // Baseline naively collects all mobile candidates across the entire label
  // and ranks lower lines (higher y-coordinate) higher.
  const candidates: Array<{
    phone: string;
    raw: string;
    score: number;
    bottom: number;
    lineText: string;
  }> = [];

  for (const line of validLines) {
    MOBILE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = MOBILE_RE.exec(line.text)) !== null) {
      const normalized = normalizeMobile(match[0]);
      if (normalized) {
        candidates.push({
          phone: normalized,
          raw: match[0],
          score: line.score,
          bottom: line.box[3],
          lineText: line.text,
        });
      }
    }
  }

  // Faulty behavior: favors lower mobile numbers on the label regardless of block
  candidates.sort((a, b) => b.bottom - a.bottom || b.score - a.score);

  const chosen = candidates[0] ?? null;
  if (chosen) {
    trace.push({
      raw: chosen.raw,
      normalized: chosen.phone,
      lineText: chosen.lineText,
      ocrScore: chosen.score,
      blockRole: "unknown",
      decision: "accepted",
      reason: "Baseline salvageFromLines favored lowest mobile number on label without block ownership check",
    });
  }

  const sure = chosen ? chosen.score >= 0.85 : false;
  const awbNumber = barcodes[0]?.value ?? null;

  return {
    receiverName: validLines[0]?.text.replace(/^(to|ship\s*to|consignee)\s*[:,-]?\s*/i, "").trim() || null,
    receiverPhone: chosen?.phone ?? null,
    receiverPhones: chosen ? [chosen.phone] : [],
    landlinePhone: null,
    receiverAddress: null,
    pinCode: null,
    city: null,
    state: null,
    country: null,
    cityStateVerified: false,
    awbNumber,
    referenceNumber: null,
    senderPhoneDetected: null,
    senderPhoneExcluded: false,
    senderName: null,
    senderPhone: null,
    senderPhones: [],
    senderLandlinePhone: null,
    senderAddress: null,
    senderPinCode: null,
    senderCity: null,
    senderState: null,
    senderCountry: null,
    senderExtractionCompleteness: 0,
    senderOwnershipConfidence: 0,
    senderNeedsReview: true,
    senderReviewReasons: ["Baseline does not extract sender block"],
    senderFieldConfidence: {
      name: 0,
      phone: 0,
      landline: 0,
      address: 0,
      pinCode: 0,
      city: 0,
      state: 0,
      country: 0,
      awb: 0,
      reference: 0,
    },
    senderFieldBoxes: {
      name: null,
      phone: null,
      landline: null,
      address: null,
      pinCode: null,
      city: null,
      state: null,
      country: null,
      awb: null,
      reference: null,
    },
    ocrConfidence: chosen?.score ?? 0,
    extractionCompleteness: chosen ? 0.5 : 0.25,
    fieldConfidence: {
      name: validLines[0]?.score ?? 0,
      phone: chosen?.score ?? 0,
      landline: 0,
      address: 0,
      pinCode: 0,
      city: 0,
      state: 0,
      country: 0,
      awb: awbNumber ? 1 : 0,
      reference: 0,
    },
    fieldDiagnostics: {
      name: null,
      phone: null,
      landline: null,
      address: null,
      pinCode: null,
      city: null,
      state: null,
      country: null,
      awb: null,
      reference: null,
    },
    receiverOwnershipConfidence: chosen ? chosen.score : 0,
    fieldBoxes: {
      name: validLines[0]?.box ?? null,
      phone: null,
      landline: null,
      address: null,
      pinCode: null,
      city: null,
      state: null,
      country: null,
      awb: barcodes[0]?.box ?? null,
      reference: null,
    },
    sure,
    needsReview: !sure,
    reviewReasons: chosen ? [] : ["Receiver phone missing"],
    blocks: [],
    decisionTrace: trace,
  };
}
