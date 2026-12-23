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
  senderName: string | null;
  senderPhone: string | null;
  senderPhones: string[];
  senderLandlinePhone: string | null;
  senderAddress: string | null;
  senderPinCode: string | null;
  senderCity: string | null;
  senderState: string | null;
  senderCountry: string | null;
  senderExtractionCompleteness: number;
  senderOwnershipConfidence: number;
  senderNeedsReview: boolean;
  senderReviewReasons: string[];
  senderFieldConfidence: FieldConfidenceMap;
  senderFieldBoxes: FieldBoxesMap;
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
  cacheBypassed?: boolean;
  parserVersion?: string;
  preprocessingOperations?: string[];
  uprightImageDataUrl?: string | null;
  quality: {
    width: number;
    height: number;
    meanBrightness: number;
    glareRatio: number;
    laplacianVariance: number;
    warnings?: string[];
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
  recovery?: {
    attempted: boolean;
    used: boolean;
    recoveryTimeMs: number;
  };
  parserTimeMs?: number;
  processingTimeMs: number;
}

export interface EvaluationAggregate {
  available: boolean;
  source?: string;
  sourceLabel?: string;
  message?: string;
  generatedAt?: string;
  totalDiscovered?: number;
  successfulOcr?: number;
  failedOcr?: number;
  qualityGateWarnings?: number;
  improved?: {
    receiverNamesExtracted?: number;
    receiverPhonesExtracted: number;
    receiverAddressesExtracted?: number;
    receiverPinsExtracted?: number;
    missingPhoneOrReviewFlagged: number;
    senderPhonesExcluded: number;
    ambiguousCases: number;
    manualReviewRatePct: number;
  };
  sender?: {
    senderNamesExtracted: number;
    senderPhonesExtracted: number;
    senderAddressesExtracted: number;
    senderPinsExtracted: number;
    senderReviewFlagged: number;
    senderReviewRatePct: number;
    crossBlockAssignments: number;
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
  syntheticBenchmark?: {
    generatedAt: string;
    totalDocuments: number;
    ocrSuccess: number;
    fullyCorrectDocuments: number;
    fieldsPerDocument: number;
    senderLeakage: number;
    falsePositives: number;
  };
}
