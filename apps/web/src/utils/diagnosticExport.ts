import type { ScanResponse } from "../types";

const BASE64_IMAGE_RE = /^data:image\/[a-zA-Z0-9+.-]+;base64,/i;

function stripBase64Values<T>(value: T): T {
  if (typeof value === "string") {
    return (BASE64_IMAGE_RE.test(value) ? "[excluded-base64-image]" : value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripBase64Values(item)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "uprightImageDataUrl" || k.toLowerCase().includes("imagedataurl")) {
        continue;
      }
      out[k] = stripBase64Values(v);
    }
    return out as T;
  }
  return value;
}

export function buildDiagnosticExport(scanData: ScanResponse) {
  const { parsed } = scanData;
  const rejectedCandidates = parsed.decisionTrace.filter((t) => t.decision !== "accepted");

  return stripBase64Values({
    parserVersion: scanData.parserVersion ?? "unknown",
    cacheStatus: {
      cacheHit: scanData.cacheHit,
      cacheBypassed: Boolean(scanData.cacheBypassed),
    },
    preprocessingOperations: scanData.preprocessingOperations ?? [
      `doc_orientation_${scanData.ocr.rotationAngle}deg`,
    ],
    timings: {
      ocrTimeMs: scanData.ocr.ocrTimeMs,
      parserTimeMs: scanData.parserTimeMs ?? null,
      recoveryTimeMs: scanData.recovery?.recoveryTimeMs ?? 0,
      totalProcessingTimeMs: scanData.processingTimeMs,
    },
    rawOcrLines: scanData.ocr.lines,
    barcodes: scanData.ocr.barcodes,
    detectedAddressBlocks: parsed.blocks,
    receiverDetails: {
      name: parsed.receiverName,
      phone: parsed.receiverPhone,
      phones: parsed.receiverPhones,
      landlinePhone: parsed.landlinePhone,
      address: parsed.receiverAddress,
      pinCode: parsed.pinCode,
      city: parsed.city,
      state: parsed.state,
      country: parsed.country,
      cityStateVerified: parsed.cityStateVerified,
      ownershipConfidence: parsed.receiverOwnershipConfidence,
      extractionCompleteness: parsed.extractionCompleteness,
      fieldConfidence: parsed.fieldConfidence,
      fieldBoxes: parsed.fieldBoxes,
      needsReview: parsed.needsReview,
    },
    senderDetails: {
      name: parsed.senderName,
      phone: parsed.senderPhone,
      phones: parsed.senderPhones,
      landlinePhone: parsed.senderLandlinePhone,
      address: parsed.senderAddress,
      pinCode: parsed.senderPinCode,
      city: parsed.senderCity,
      state: parsed.senderState,
      country: parsed.senderCountry,
      ownershipConfidence: parsed.senderOwnershipConfidence,
      extractionCompleteness: parsed.senderExtractionCompleteness,
      fieldConfidence: parsed.senderFieldConfidence,
      fieldBoxes: parsed.senderFieldBoxes,
      needsReview: parsed.senderNeedsReview,
    },
    shipmentInformation: {
      awbNumber: parsed.awbNumber,
      referenceNumber: parsed.referenceNumber,
      senderPhoneDetected: parsed.senderPhoneDetected,
      senderPhoneExcluded: parsed.senderPhoneExcluded,
      ocrConfidence: parsed.ocrConfidence,
    },
    rejectedCandidates,
    validationWarnings: {
      qualityWarnings: scanData.quality.warnings ?? [],
      receiverReviewReasons: parsed.reviewReasons,
      senderReviewReasons: parsed.senderReviewReasons,
      fieldDiagnostics: parsed.fieldDiagnostics,
    },
    finalStructuredOutput: parsed,
  });
}
