import type { PartyFormValues } from "../components/PartyDetails";
import type { ParsedLabelResult } from "../types";

export interface BusinessExportPayload {
  receiver: {
    name: string | null;
    phone: string | null;
    alternatePhones: string[];
    landlinePhone: string | null;
    address: string | null;
    city: string | null;
    pinCode: string | null;
    state: string | null;
    country: string | null;
    cityStateVerified: boolean;
  };
  sender: {
    name: string | null;
    phone: string | null;
    alternatePhones: string[];
    landlinePhone: string | null;
    address: string | null;
    city: string | null;
    pinCode: string | null;
    state: string | null;
    country: string | null;
  };
  shipment: {
    awbNumber: string | null;
    referenceNumber: string | null;
  };
  confidence: {
    ocrConfidence: number;
    receiverOwnershipConfidence: number;
    senderOwnershipConfidence: number;
  };
  reviewStatus: {
    needsReview: boolean;
    senderNeedsReview: boolean;
    reviewReasons: string[];
    manuallyEdited: boolean;
  };
}

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function hasManualCorrections(
  parsed: ParsedLabelResult,
  receiver: PartyFormValues,
  sender: PartyFormValues,
  awb: string,
  reference: string
): boolean {
  return (
    emptyToNull(receiver.name) !== parsed.receiverName ||
    emptyToNull(receiver.phone) !== parsed.receiverPhone ||
    emptyToNull(receiver.landline) !== parsed.landlinePhone ||
    emptyToNull(receiver.address) !== parsed.receiverAddress ||
    emptyToNull(receiver.city) !== parsed.city ||
    emptyToNull(receiver.pinCode) !== parsed.pinCode ||
    emptyToNull(receiver.state) !== parsed.state ||
    emptyToNull(receiver.country) !== parsed.country ||
    emptyToNull(sender.name) !== parsed.senderName ||
    emptyToNull(sender.phone) !== parsed.senderPhone ||
    emptyToNull(sender.landline) !== parsed.senderLandlinePhone ||
    emptyToNull(sender.address) !== parsed.senderAddress ||
    emptyToNull(sender.city) !== parsed.senderCity ||
    emptyToNull(sender.pinCode) !== parsed.senderPinCode ||
    emptyToNull(sender.state) !== parsed.senderState ||
    emptyToNull(sender.country) !== parsed.senderCountry ||
    emptyToNull(awb) !== parsed.awbNumber ||
    emptyToNull(reference) !== parsed.referenceNumber
  );
}

export function buildBusinessExport(
  parsed: ParsedLabelResult,
  receiver: PartyFormValues,
  sender: PartyFormValues,
  awb: string,
  reference: string
): BusinessExportPayload {
  const manuallyEdited = hasManualCorrections(parsed, receiver, sender, awb, reference);
  const geoEdited =
    emptyToNull(receiver.city) !== parsed.city ||
    emptyToNull(receiver.pinCode) !== parsed.pinCode ||
    emptyToNull(receiver.state) !== parsed.state;

  // Manually corrected fields are never treated as automatically verified.
  const cityStateVerified = geoEdited ? false : parsed.cityStateVerified;

  return {
    receiver: {
      name: emptyToNull(receiver.name),
      phone: emptyToNull(receiver.phone),
      alternatePhones: parsed.receiverPhones.slice(1),
      landlinePhone: emptyToNull(receiver.landline),
      address: emptyToNull(receiver.address),
      city: emptyToNull(receiver.city),
      pinCode: emptyToNull(receiver.pinCode),
      state: emptyToNull(receiver.state),
      country: emptyToNull(receiver.country),
      cityStateVerified,
    },
    sender: {
      name: emptyToNull(sender.name),
      phone: emptyToNull(sender.phone),
      alternatePhones: parsed.senderPhones.slice(1),
      landlinePhone: emptyToNull(sender.landline),
      address: emptyToNull(sender.address),
      city: emptyToNull(sender.city),
      pinCode: emptyToNull(sender.pinCode),
      state: emptyToNull(sender.state),
      country: emptyToNull(sender.country),
    },
    shipment: {
      awbNumber: emptyToNull(awb),
      referenceNumber: emptyToNull(reference),
    },
    confidence: {
      ocrConfidence: parsed.ocrConfidence,
      receiverOwnershipConfidence: parsed.receiverOwnershipConfidence,
      senderOwnershipConfidence: parsed.senderOwnershipConfidence,
    },
    reviewStatus: {
      needsReview: parsed.needsReview,
      senderNeedsReview: parsed.senderNeedsReview,
      reviewReasons: [...parsed.reviewReasons],
      manuallyEdited,
    },
  };
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildBusinessCsv(payload: BusinessExportPayload): string {
  const headers = [
    "receiver_name",
    "receiver_phone",
    "receiver_alternate_phones",
    "receiver_landline",
    "receiver_address",
    "receiver_city",
    "receiver_pin_code",
    "receiver_state",
    "receiver_country",
    "sender_name",
    "sender_phone",
    "sender_address",
    "sender_city",
    "sender_pin_code",
    "sender_state",
    "sender_country",
    "awb_number",
    "reference_number",
    "needs_review",
    "manually_edited",
  ];

  const row = [
    payload.receiver.name,
    payload.receiver.phone,
    payload.receiver.alternatePhones.join("; "),
    payload.receiver.landlinePhone,
    payload.receiver.address,
    payload.receiver.city,
    payload.receiver.pinCode,
    payload.receiver.state,
    payload.receiver.country,
    payload.sender.name,
    payload.sender.phone,
    payload.sender.address,
    payload.sender.city,
    payload.sender.pinCode,
    payload.sender.state,
    payload.sender.country,
    payload.shipment.awbNumber,
    payload.shipment.referenceNumber,
    payload.reviewStatus.needsReview,
    payload.reviewStatus.manuallyEdited,
  ];

  return [headers.join(","), row.map(sanitizeCsvCell).join(",")].join("\r\n");
}

export function formatPartyCopyText(values: PartyFormValues, alternatePhones: string[]): string {
  const lines = [
    values.name.trim() ? `Name: ${values.name.trim()}` : null,
    values.phone.trim() ? `Phone: ${values.phone.trim()}` : null,
    alternatePhones.length > 0 ? `Alternate Phones: ${alternatePhones.join(", ")}` : null,
    values.landline.trim() ? `Landline: ${values.landline.trim()}` : null,
    values.address.trim() ? `Address: ${values.address.trim()}` : null,
    [values.city.trim(), values.state.trim(), values.pinCode.trim()].filter(Boolean).join(", ") || null,
    values.country.trim() ? `Country: ${values.country.trim()}` : null,
  ].filter(Boolean);
  return lines.join("\n");
}
