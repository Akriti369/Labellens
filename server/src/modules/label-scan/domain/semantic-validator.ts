/**
 * Semantic metadata classification, contact-caption cleaning, and geographic
 * validation utilities shared by receiver and sender extraction.
 */

export type MetadataCategory =
  | "payment"
  | "hub_routing"
  | "tracking"
  | "invoice"
  | "weight_date"
  | "shipping_instruction"
  | "sample_disclaimer";

export interface MetadataClassification {
  isMetadata: boolean;
  category: MetadataCategory | null;
  reason: string | null;
}

/**
 * Contact captions are matched ONLY as complete tokens with an explicit separator
 * (`:`, `.`, `-`) or when immediately followed by a phone number / `no.` / end-of-line.
 * This prevents stripping prefixes from words like "Model", "Pharmacy", or "Telecom".
 */
const EXPLICIT_PHONE_CAPTION_RE =
  /\b(?:ph(?:one)?|mob(?:ile)?|mo|tel|contact|call)\s*(?:no\.?|number)?\s*(?:[:.\-]+\s*|(?=\s+(?:\+?91[\s\-]*\d|\d{5,}|no\.?\b)|$))/gi;

const STANDALONE_PHONE_CAPTION_RE =
  /^\s*(?:ph(?:one)?|mob(?:ile)?|mo|tel|contact|call)\s*(?:no\.?|number)?\s*[:.\-]*\s*$/i;

const PAYMENT_METADATA_RE =
  /^\s*(?:cod|cash\s+on\s+delivery|prepaid|ppd|collect\s+amount|amount\s+due|total\s+amount|declared\s+value|bill\s+value)\b(?:\s*[:.\-\/]|\s+(?:inr|rs\.?|₹|\d)|$)/i;

const CURRENCY_ONLY_RE = /^\s*(?:inr|rs\.?|₹)\s*\d[\d,.]*\s*$/i;

const HUB_ROUTING_RE =
  /^\s*(?:hub|origin\s*hub|dest(?:ination)?\s*hub|sort(?:ing)?\s*code|route(?:\s*code)?|station(?:\s*code)?|bag\s*(?:no|id)|manifest\s*(?:no|id)|run\s*(?:no|id))\s*[:.\-#]?\s*[A-Z0-9\-/]+\s*$/i;

const TRACKING_METADATA_RE =
  /\b(?:awb|waybill|air\s*waybill|e[\s-]*way\s*bill|tracking(?:\s*(?:no|number|id))?|docket(?:\s*(?:no|number))?|consignment\s*(?:no|number)|lr\s*(?:no|number)|dispatch\s*doc|other\s*references?|reference\s*(?:no|number)|ref\.?\s*(?:no|number)|order\s*(?:no|number)|serial\s*(?:no|number)|invoice\s*(?:no|number)|gst(?:in)?|pan\s*no)\b/i;

const INVOICE_METADATA_RE =
  /^(?:mode\s*\/?\s*terms\s*of\s*payment|invoice\s*no|dated|delivery\s*note(?:\s*no|\s*date)?|buyer'?s?\s*order\s*no|dispatch\s*doc\s*no|dispatched\s*through|destination|other\s*references?|terms\s*of\s*delivery|terms\s*&\s*conditions|tax\s*invoice|original\s*for\s*consignee|advance|30\s*days|sl\.?\s*no|hsn\/sac|gst\s*rate|amount|quantity)\b/i;

const WEIGHT_OR_DATE_METADATA_RE =
  /^\s*(?:(?:gross\s+|net\s+|vol\.?\s*)?(?:weight|wt\.?)|dimensions?|dims?|pieces|pcs|qty|ship\s*date|pickup\s*date|invoice\s*date|order\s*date|date)\s*[:.\-]\s*.+$/i;

const SHIPPING_INSTRUCTION_RE =
  /^\s*(?:handle\s+with\s+care|fragile|this\s+side\s+up|keep\s+dry|do\s+not\s+(?:bend|crush|drop)|perishable)\s*$/i;

const SAMPLE_OR_DISCLAIMER_RE =
  /\b(?:sample\s*[/\-|]?\s*not\s+for\s+ship(?:ment|ping)|test\s+sample\s*[/\-|:]?\s*(?:not\s+for\s+ship(?:ment|ping))?|not\s+for\s+ship(?:ment|ping)|do\s+not\s+ship|packing\s+label\s*[/\-|:]?\s*sample|synthetic\s+qa\s+label|no\s+real\s+customer\s+data|no\s+contact\s+number\s+printed|computer\s+generated\s+(?:invoice|label)|powered\s+by)\b/i;

const DOCUMENT_HEADER_BANNER_RE =
  /^\s*(?:shipment\s+label|parcel\s+shipping|express\s+parcel|standard\s+delivery|delivery\s+consignment|waybill|courier\s+hub|packing\s+label)\s*$/i;

const NON_CITY_DESCRIPTOR_RE =
  /\b(?:office|distribution|warehouse|depot|hub|center|centre|logistics|express|company|pvt|ltd|llp|residency|apartments|colony|garden|park|market|street|road|lane|floor|building|block|sector|phase|industrial|estate|avenue|layout|complex)\b/i;

export const INVALID_CITY_FRAGMENTS = new Set([
  "pradesh",
  "nadu",
  "bengal",
  "kashmir",
  "madhya",
  "uttar",
  "andhra",
  "arunachal",
  "himachal",
  "tamil",
  "west",
  "jammu",
  "pin",
  "pincode",
  "india",
  "dist",
  "district",
  "state",
  "code",
  "hub",
  "cod",
  "prepaid",
  "weight",
  "date",
]);

export const STATE_PREFIX_CONTINUATIONS: Record<string, string[]> = {
  madhya: ["pradesh"],
  uttar: ["pradesh"],
  andhra: ["pradesh"],
  arunachal: ["pradesh"],
  himachal: ["pradesh"],
  west: ["bengal"],
  tamil: ["nadu"],
  jammu: ["and kashmir", "kashmir"],
  "jammu and": ["kashmir"],
};

export function stripContactCaptions(text: string): string {
  if (STANDALONE_PHONE_CAPTION_RE.test(text)) {
    return "";
  }
  return text.replace(EXPLICIT_PHONE_CAPTION_RE, " ");
}

export function classifyMetadataLine(text: string): MetadataClassification {
  const trimmed = text.trim();
  if (!trimmed) {
    return { isMetadata: false, category: null, reason: null };
  }

  if (PAYMENT_METADATA_RE.test(trimmed) || CURRENCY_ONLY_RE.test(trimmed)) {
    return {
      isMetadata: true,
      category: "payment",
      reason: "Excluded payment/COD/prepaid metadata",
    };
  }

  if (HUB_ROUTING_RE.test(trimmed)) {
    return {
      isMetadata: true,
      category: "hub_routing",
      reason: "Excluded hub/routing code metadata",
    };
  }

  if (SAMPLE_OR_DISCLAIMER_RE.test(trimmed) || DOCUMENT_HEADER_BANNER_RE.test(trimmed)) {
    return {
      isMetadata: true,
      category: "sample_disclaimer",
      reason: "Excluded sample/disclaimer/document banner",
    };
  }

  if (SHIPPING_INSTRUCTION_RE.test(trimmed)) {
    return {
      isMetadata: true,
      category: "shipping_instruction",
      reason: "Excluded shipping instruction notice",
    };
  }

  if (WEIGHT_OR_DATE_METADATA_RE.test(trimmed)) {
    return {
      isMetadata: true,
      category: "weight_date",
      reason: "Excluded weight/date shipment metadata",
    };
  }

  if (INVOICE_METADATA_RE.test(trimmed)) {
    return {
      isMetadata: true,
      category: "invoice",
      reason: "Excluded invoice metadata",
    };
  }

  if (TRACKING_METADATA_RE.test(trimmed) && !/^state\s*name\s*:/i.test(trimmed)) {
    return {
      isMetadata: true,
      category: "tracking",
      reason: "Excluded tracking/reference metadata",
    };
  }

  return { isMetadata: false, category: null, reason: null };
}

export function isInvalidCityCandidate(candidate: string, indianStates: string[]): boolean {
  const norm = candidate.trim().toLowerCase();
  if (!norm || norm.length < 2) return true;
  if (INVALID_CITY_FRAGMENTS.has(norm)) return true;
  if (/^\d+$/.test(norm)) return true;
  if (NON_CITY_DESCRIPTOR_RE.test(norm)) return true;
  if (indianStates.some((s) => s.toLowerCase() === norm)) return true;
  return false;
}
