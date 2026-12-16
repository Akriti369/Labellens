export interface OCRLine {
  text: string;
  score: number;
  box: [number, number, number, number];
}

export interface BarcodeCandidate {
  value: string;
  format?: string;
  box?: [number, number, number, number] | null;
}

export type BlockRole =
  | "receiver"
  | "sender"
  | "buyer"
  | "courier"
  | "tracking"
  | "unknown";

export interface AddressBlock {
  role: BlockRole;
  heading: string | null;
  box: [number, number, number, number];
  lines: OCRLine[];
}

export interface PhoneCandidateTrace {
  raw: string;
  normalized: string;
  lineText: string;
  ocrScore: number;
  blockRole: BlockRole;
  decision: "accepted" | "excluded" | "rejected";
  reason: string;
}

export interface FieldConfidenceMap {
  name: number;
  phone: number;
  landline: number;
  address: number;
  pinCode: number;
  city: number;
  state: number;
  country: number;
  awb: number;
  reference: number;
}

export type FieldBoxKey =
  | "name"
  | "phone"
  | "landline"
  | "address"
  | "pinCode"
  | "city"
  | "state"
  | "country"
  | "awb"
  | "reference";

export type FieldBoxesMap = Record<FieldBoxKey, [number, number, number, number] | null>;

export interface ParsedLabelResult {
  receiverName: string | null;
  receiverPhone: string | null;
  receiverPhones: string[];
  landlinePhone: string | null;
  receiverAddress: string | null;
  pinCode: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  cityStateVerified: boolean;
  awbNumber: string | null;
  referenceNumber: string | null;
  senderPhoneDetected: string | null;
  senderPhoneExcluded: boolean;
  ocrConfidence: number;
  extractionCompleteness: number;
  fieldConfidence: FieldConfidenceMap;
  fieldDiagnostics: Record<FieldBoxKey, string | null>;
  receiverOwnershipConfidence: number;
  fieldBoxes: FieldBoxesMap;
  sure: boolean;
  needsReview: boolean;
  reviewReasons: string[];
  blocks: AddressBlock[];
  decisionTrace: PhoneCandidateTrace[];
}

export interface ScanResponse {
  cacheHit: boolean;
  uprightImageDataUrl?: string | null;
  quality: {
    width: number;
    height: number;
    meanBrightness: number;
    glareRatio: number;
    laplacianVariance: number;
  };
  ocr: {
    width: number;
    height: number;
    rotationAngle: number;
    lines: OCRLine[];
    barcodes: BarcodeCandidate[];
    ocrTimeMs: number;
  };
  parsed: ParsedLabelResult;
  baseline: ParsedLabelResult;
  processingTimeMs: number;
}

export interface EvaluationAggregate {
  available: boolean;
  message?: string;
  generatedAt?: string;
  totalDiscovered?: number;
  successfulOcr?: number;
  failedOcr?: number;
  qualityGateWarnings?: number;
  improved?: {
    receiverPhonesExtracted: number;
    missingPhoneOrReviewFlagged: number;
    senderPhonesExcluded: number;
    ambiguousCases: number;
    manualReviewRatePct: number;
  };
  baseline?: {
    receiverPhonesExtracted: number;
    markedSureCount: number;
  };
  groundTruth?: {
    verifiedSampleCount: number;
    accuracyAvailable: boolean;
    improvedAccuracyPct: number | null;
    senderOnlyVerifiedCount: number;
    senderOnlyExcludedCount: number;
    improvedSenderLeakageRatePct: number | null;
    baselineSenderLeakageRatePct: number | null;
  };
  timing?: {
    averageMs: number;
    medianMs: number;
    sampleCount: number;
  };
}
