export interface OCRLine {
  text: string;
  score: number;
  box: [number, number, number, number]; // [left, top, right, bottom]
}

export interface BarcodeCandidate {
  value: string;
  format?: string;
  box?: [number, number, number, number] | null;
}

export interface PastCorrection {
  originalText: string;
  correctedField: "name" | "phone" | "address";
  correctedValue: string;
  examples?: number;
  points?: number;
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
