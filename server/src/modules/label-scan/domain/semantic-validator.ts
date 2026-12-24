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
  /\b(?:ph(?:one)?|mob(?:ile)?|mo|tel|contact|call|m)\s*(?:no\.?|number)?\s*(?:[:.\-]+\s*|(?=\s+(?:\+?91[\s\-]*\d|\d{5,}|no\.?\b)|$))/gi;

const STANDALONE_PHONE_CAPTION_RE =
  /^\s*(?:ph(?:one)?|mob(?:ile)?|mo|tel|contact|call|m)\s*(?:no\.?|number)?\s*[:.\-]*\s*$/i;

export const NON_INDIAN_INTL_PHONE_RE =
  /(?:^|[\s:(])(\+(?!91\b)\d{1,3}[\s\-]?\(?\d{2,5}\)?[\s\-]?\d{3,5}[\s\-]?\d{3,5})\b/g;

export const TOLL_FREE_RE = /\b1800[\s\-]?\d{3,4}[\s\-]?\d{3,4}\b/g;

const PAYMENT_METADATA_RE =
  /^\s*(?:cod|cash\s+on\s+delivery|prepaid|ppd|collect\s+amount|amount\s+due|total\s+amount|declared\s+value|bill\s+value|check\s+(?:the\s+)?payable\s+amount(?:\s+on\s+(?:the\s+)?app)?)\b(?:\s*[:.\-\/]|\s+(?:inr|rs\.?|₹|\d)|$)/i;

const CURRENCY_ONLY_RE = /^\s*(?:inr|rs\.?|₹)\s*\d[\d,.]*\s*$/i;

const HUB_ROUTING_RE =
  /^\s*(?:hub|origin\s*hub|dest(?:ination)?\s*hub|sort(?:ing)?\s*code|rout(?:e|ing)(?:\s*code)?|station(?:\s*code)?|bag\s*(?:no|id)|manifest\s*(?:no|id)|run\s*(?:no|id))\s*[:.\-#]?\s*[A-Z0-9\-/]+\s*$|^\s*[A-Z0-9]{1,5}\/[A-Z0-9]{2,5}(?:\/[A-Z0-9]{2,5}){0,2}\s*$|^\s*[A-Z]{2,4}-[A-Z0-9]{2,4}\s*$/i;

const TRACKING_METADATA_RE =
  /\b(?:awb|waybill|air\s*waybill|e[\s-]*way\s*bill|tracking(?:\s*(?:no|number|id))?|docket(?:\s*(?:no|number))?|consignment\s*(?:no|number)|lr\s*(?:no|number)|dispatch\s*doc|other\s*references?|reference\s*(?:no|number)|ref\.?\s*(?:no|number)|order\s*(?:no|number)|serial\s*(?:no|number)|invoice\s*(?:no|number)|gst(?:in)?|pan\s*no)\b/i;

const INVOICE_METADATA_RE =
  /^(?:mode\s*\/?\s*terms\s*of\s*payment|.*terms\s*of\s*pay\w*|invoice\s*no|dated|delivery\s*note(?:\s*no|\s*date)?|buyer'?s?\s*order\s*no|dispatch\s*doc\s*no|dispatched\s*through|destination|other\s*references?|terms\s*of\s*delivery|terms\s*&\s*conditions|tax\s*invoice|original\s*for\s*consignee|advance|30\s*days|sl\.?\s*no|hsn\/sac|gst\s*rate|amount|quantity)\b/i;

const WEIGHT_OR_DATE_METADATA_RE =
  /^\s*(?:(?:gross\s+|net\s+|vol\.?\s*)?(?:weight|wt\.?)|dimensions?|dims?|pieces|pcs|qty|ship\s*date|pickup(?:\s*date)?|invoice\s*date|order\s*date|delivery\s*(?:date|slot|window|time)|expected\s*delivery|ship\s*by|dispatch\s*by|time\s*slot|slot|eta|date)\s*[:.\-]\s*.+$|^\s*(?:pickup|ship|dispatch|order)\s*(?:date)?\s+\d{1,2}[\/\-](?:\d{1,2}|[A-Za-z]{3})[\/\-]\d{2,4}\s*$/i;

const PRODUCT_TABLE_OR_PRICE_RE =
  /^\s*(?:sku|product(?:\s+name)?|item(?:\s+name|\s+description)?|unit\s*price|mrp|discount|cgst|sgst|igst|subtotal|sub\s*total|grand\s*total|net\s*amount|total\s*amount)\b|^\s*\d+\s*x\s+[A-Za-z]|^\s*(?:mrp|price|rate|total|subtotal|grand\s*total|cod\s*amount|amt)\s*[:.\-]?\s*(?:inr|rs\.?|₹)?\s*\d[\d,.]*\s*$/i;

const SCHEDULE_OR_ROUTING_RE =
  /^\s*\d{1,2}:\d{2}\s*(?:am|pm)\s*[-–]\s*\d{1,2}:\d{2}\s*(?:am|pm)\s*$|^\s*(?:zone|cluster|facility|fc|dc|shipment\s*id|package\s*id|order\s*id)\s*[:.\-#]\s*[A-Z0-9\-/]+\s*$|^\s*\d+(?:\.\d+)?\s*(?:kg|gm|g|lbs)\s*$/i;

const CUSTOMER_CARE_OR_FOOTER_RE =
  /^\s*(?:customer\s*care|helpline|support\s*(?:no|number|email|hours)|toll\s*free|thank\s*you\s+for\s+shopping)\b/i;

const SHIPPING_INSTRUCTION_RE =
  /^\s*(?:handle\s+with\s+care|fragile|this\s+side\s+up|keep\s+dry|do\s+not\s+(?:bend|crush|drop)|perishable)\s*$/i;

const SAMPLE_OR_DISCLAIMER_RE =
  /\b(?:sample\s*[/\-|]?\s*not\s+for\s+ship(?:ment|ping)|test\s+sample\s*[/\-|:]?\s*(?:not\s+for\s+ship(?:ment|ping))?|not\s+for\s+ship(?:ment|ping)|do\s+not\s+ship|packing\s+label\s*[/\-|:]?\s*sample|synthetic\s+qa\s+label|no\s+real\s+customer\s+data|no\s+contact\s+number\s+printed|computer\s+generated\s+(?:invoice|label)|powered\s+by|please\s+quote\s+the\s+above)\b/i;

const DOCUMENT_HEADER_BANNER_RE =
  /^\s*\(?\s*(?:shipment\s+label|parcel\s+shipping|express\s+parcel|standard\s+delivery|delivery\s+consignment|waybill|courier\s+hub|packing\s+label|site\s+contact\s+person|contact\s+details|most\s+urgent|original\s+for\s+consignee|by\s+air|infinite\s+possibilities(?:\s*[-–—]?\s*since\s*\d{4})?|movin\s+express\s+private\s+limited|shree\s+maruti(?:\s+courier)?)\s*\)?\s*[:\-]*$/i;

const ROUTING_CODE_TOKEN_RE =
  /^\s*(?:del|bom|blr|ccu|maa|hyd|pnq|amd|cok|goi|obc|tcs|b2c|d\.?b2c\.?|cod|ppd)\s*$/i;

export const LEGACY_STATE_MAP: Record<string, string> = {
  orissa: "Odisha",
  uttaranchal: "Uttarakhand",
  pondicherry: "Puducherry",
};

export const STATE_ABBR_MAP: Record<string, string> = {
  AP: "Andhra Pradesh",
  AR: "Arunachal Pradesh",
  AS: "Assam",
  BR: "Bihar",
  CG: "Chhattisgarh",
  DL: "Delhi",
  GA: "Goa",
  GJ: "Gujarat",
  HR: "Haryana",
  HP: "Himachal Pradesh",
  JH: "Jharkhand",
  KA: "Karnataka",
  KL: "Kerala",
  MP: "Madhya Pradesh",
  MH: "Maharashtra",
  MN: "Manipur",
  ML: "Meghalaya",
  MZ: "Mizoram",
  NL: "Nagaland",
  OD: "Odisha",
  OR: "Odisha",
  PB: "Punjab",
  RJ: "Rajasthan",
  SK: "Sikkim",
  TN: "Tamil Nadu",
  TS: "Telangana",
  TR: "Tripura",
  UP: "Uttar Pradesh",
  UK: "Uttarakhand",
  WB: "West Bengal",
};

export interface InlineCaptionResult {
  name: string | null;
  city: string | null;
  state: string | null;
  pinCode: string | null;
  landmark: string | null;
  cleanedRemainder: string;
}

export function extractInlineCaptionedFields(text: string): InlineCaptionResult {
  let name: string | null = null;
  let city: string | null = null;
  let state: string | null = null;
  let pinCode: string | null = null;
  let landmark: string | null = null;
  let remainder = text.trim();

  // Match inline captions like "NAME: X", "NAME. X", "Name-X", "CITY: Y", "STATE: Z", "PIN: 123456", "LANDMARK: L"
  const captionRe =
    /\b(name|city|state(?:\s*name)?|pin(?:\s*code)?|pincode|landmark)\s*[:.\-—–]+\s*([^,;|]+?)(?=\s*(?:[,;|]|\b(?:name|city|state(?:\s*name)?|pin(?:\s*code)?|pincode|landmark|mob(?:ile)?|ph(?:one)?|contact)\s*[:.\-—–]|$))/gi;

  let m: RegExpExecArray | null;
  const spansToStrip: string[] = [];
  while ((m = captionRe.exec(text)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (!val) continue;
    if (key === "name" && !name) {
      name = val;
      spansToStrip.push(m[0]);
    } else if (key === "city" && !city) {
      city = val;
      spansToStrip.push(m[0]);
    } else if ((key === "state" || key === "state name") && !state) {
      state = val.replace(/\bcode\s*[:.\-]?\s*\d{1,2}\b/gi, "").trim();
      spansToStrip.push(m[0]);
    } else if ((key === "pin" || key === "pin code" || key === "pincode") && !pinCode) {
      const pm = val.match(/\b([1-9]\d{5})\b/);
      if (pm) {
        pinCode = pm[1];
        spansToStrip.push(m[0]);
      }
    } else if (key === "landmark" && !landmark) {
      landmark = val;
    }
  }

  for (const span of spansToStrip) {
    remainder = remainder.replace(span, " ");
  }
  remainder = remainder
    .replace(/^\s*(?:address|addr|landmark)\s*[:.\-—–]+\s*/i, "")
    .replace(/^[,.\-—–:\s]+|[,.\-—–:\s]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return { name, city, state, pinCode, landmark, cleanedRemainder: remainder };
}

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
  "contact details",
  "contact person",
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

  if (SAMPLE_OR_DISCLAIMER_RE.test(trimmed) || DOCUMENT_HEADER_BANNER_RE.test(trimmed) || ROUTING_CODE_TOKEN_RE.test(trimmed)) {
    return {
      isMetadata: true,
      category: "sample_disclaimer",
      reason: "Excluded sample/disclaimer/document banner or routing code",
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
      reason: "Excluded weight/date/schedule shipment metadata",
    };
  }

  if (PRODUCT_TABLE_OR_PRICE_RE.test(trimmed) || SCHEDULE_OR_ROUTING_RE.test(trimmed) || CUSTOMER_CARE_OR_FOOTER_RE.test(trimmed)) {
    return {
      isMetadata: true,
      category: "invoice",
      reason: "Excluded product table, price, schedule, or support metadata",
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
  if (ROUTING_CODE_TOKEN_RE.test(norm)) return true;
  if (STATE_ABBR_MAP[candidate.trim().toUpperCase()]) return true;
  if (/^\d+$/.test(norm)) return true;
  if (NON_CITY_DESCRIPTOR_RE.test(norm)) return true;
  if (indianStates.some((s) => s.toLowerCase() === norm)) return true;
  return false;
}
