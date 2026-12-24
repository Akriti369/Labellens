import type {
  AddressBlock,
  BarcodeCandidate,
  BlockRole,
  FieldBoxesMap,
  FieldBoxKey,
  FieldConfidenceMap,
  OCRLine,
  ParsedLabelResult,
  PastCorrection,
  PhoneCandidateTrace,
} from "./types";
import { validateLocationWithPinReference } from "./pin-reference";
import {
  classifyMetadataLine,
  extractInlineCaptionedFields,
  isInvalidCityCandidate,
  LEGACY_STATE_MAP,
  NON_INDIAN_INTL_PHONE_RE,
  STATE_ABBR_MAP,
  STATE_PREFIX_CONTINUATIONS,
  stripContactCaptions,
  TOLL_FREE_RE,
} from "./semantic-validator";

const RECEIVER_HEADING_RE =
  /^\s*(?:to|ship\s*to|shipping\s*(?:to|address)|shiping\s*(?:to|address)|consignee(?:\s*\(\s*ship\s*to\s*\))?|consigne|rec(?:ei|ie)ver|recevier|rec[ei]pient(?:\s*address)?|cus[tl1]omer\s*(?:address|details)|deliver\s*to|deliv[ae]ry\s*address|drop[\s\-]*off\s*address|drop[\s\-]*off(?=\s*[:,-]|$)|destination\s*address)(?:\s*\/\s*(?:ship\s*to|shipping\s*address|delivery\s*address|drop[\s\-]*off(?:\s*address)?))?\b\s*[:,-]?\s*(.*)$/i;

const PURE_RECEIVER_ANCHOR_RE =
  /^(?:to|ship\s*to|shipping\s*(?:to|address)|shiping\s*(?:to|address)|consignee(?:\s*\(\s*ship\s*to\s*\))?|consigne|rec(?:ei|ie)ver|recevier|rec[ei]pient(?:\s*address)?|cus[tl1]omer\s*(?:address|details)|deliver\s*to|deliv[ae]ry\s*address|drop[\s\-]*off(?:\s*address)?|destination\s*address)(?:\s*\/\s*(?:ship\s*to|shipping\s*address|delivery\s*address|drop[\s\-]*off(?:\s*address)?))?\s*[:,-]*$/i;

const SENDER_HEADING_RE =
  /^\s*(?:from|send[ae]r|shipp?[ae]r|if\s+(?:not\s+delivered|undelivered)(?:\s*,?\s*please)?\s*,?\s*return\s*to|in\s+case\s+of\s+non[\s\-]*delivery(?:\s*,?\s*please)?\s*,?\s*return\s*to|undelivered\s*,?\s*return\s*to|return\s+if\s+undelivered\s*to|return\s*to|dispatch\s*address|shipped\s*(?:from|by)|return\s*address|pick[\s\-]*up\s*address|pick[\s\-]*up(?=\s*[:,-]|$)|origin\s*address|seller\s*address|seller(?=\s*[:,-]|$)|sold\s*by)\b\s*[:,-]?\s*(.*)$/i;

const PURE_SENDER_ANCHOR_RE =
  /^(?:from|send[ae]r|shipp?[ae]r|if\s+(?:not\s+delivered|undelivered)(?:\s*,?\s*please)?\s*,?\s*return\s*to|in\s+case\s+of\s+non[\s\-]*delivery(?:\s*,?\s*please)?\s*,?\s*return\s*to|undelivered\s*,?\s*return\s*to|return\s+if\s+undelivered\s*to|return\s*to|dispatch\s*address|shipped\s*(?:from|by)|return\s*address|pick[\s\-]*up(?:\s*address)?|origin\s*address|seller(?:\s*address)?|sold\s*by)\s*[:,-]*$/i;

const BUYER_HEADING_RE =
  /^\s*(?:buyer(?:\s*\(\s*bill\s*to\s*\))?|bill\s*to|billing\s*address)\b\s*[:,-]?\s*(.*)$/i;

const COURIER_NOISE_RE =
  /\b(?:tirupati|shree\s*maruti|delhivery|bluedart|dtdc|ecom\s*express|xpressbees|shadowfax|kolkata\s*tollygunge\s*hub|narendrapur|gstin|fssai|msme|hsn\/sac|description\s*of\s*goods|terms\s*of\s*delivery|tax\s*invoice|delivery\s*note|original\s*for\s*consignee|mode\s*\/?\s*terms\s*of\s*payment|buyer'?s?\s*order\s*no|dispatched\s*through)\b/i;

const INVOICE_METADATA_LINE_RE =
  /^(?:mode\s*\/?\s*terms\s*of\s*payment|invoice\s*no|dated|delivery\s*note(?:\s*no|\s*date)?|buyer'?s?\s*order\s*no|dispatch\s*doc\s*no|dispatched\s*through|destination|other\s*references?|terms\s*of\s*delivery|terms\s*&\s*conditions|tax\s*invoice|original\s*for\s*consignee|advance|30\s*days|sl\.?\s*no|hsn\/sac|gst\s*rate|amount|quantity)\b/i;

const TRACKING_OR_REF_LINE_RE =
  /\b(?:awb|waybill|e[\s-]*way\s*bill|tracking|dispatch\s*doc|other\s*references?|reference\s*(?:no|number)|ref\.?\s*(?:no|number)|order\s*(?:no|number)|serial\s*(?:no|number)|invoice\s*(?:no|number)|gst(?:in)?|pan\s*no)\b/i;

const COMPANY_SUFFIX_RE =
  /\b(?:pvt\.?\s*ltd\.?|private\s+limited|limited|ltd\.?|llp|inc\.?|corp\.?|enterprises|solutions|industries|traders|services|logistics|overseas|industrial(?!\s+(?:park|estate|area|zone|phase|road)))\b/i;

const ADDRESS_EVIDENCE_RE =
  /\b(?:road|rd|street|st|lane|ln|plot|sector|nagar|park|floor|flr|flat|apt|house|building|bldg|dist|district|pin|pincode|colony|village|market|bazar|bazaar|chowk|marg|phase|block|industrial|estate|highway|near|opp|opposite|behind|c\/o|p\.?o\.?|india)\b/i;

const BRANDING_HEADER_RE =
  /\b(?:tax\s*invoice|delivery\s*note|original\s*for\s*consignee|solutions|kettle|express|courier|www\.|http|e-?mail|paper\s*co\.?|packing\s*label)\b/i;

const MOBILE_RE = /(?:\+?91[\s\-]*)?(?:0[\s\-]*)?([6-9]\d{4}[\s\-]?\d{5})\b/g;
const LANDLINE_RE = /\b(0[1-9]\d{1,3}[\s\-]?\d{6,8})\b/g;
const PIN_RE = /\b([1-9]\d{5})\b/;

const CITY_STATES = new Set(["new delhi", "delhi", "chandigarh", "puducherry"]);

const INDIAN_STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "New Delhi",
  "Delhi",
  "Chandigarh",
  "Puducherry",
  "Jammu and Kashmir",
  "Ladakh",
];

function lineHeight(line: OCRLine): number {
  return Math.max(1, line.box[3] - line.box[1]);
}

function lineCenterY(line: OCRLine): number {
  return (line.box[1] + line.box[3]) / 2;
}

function unionBoxes(boxes: Array<[number, number, number, number]>): [number, number, number, number] | null {
  if (boxes.length === 0) return null;
  return [
    Math.min(...boxes.map((b) => b[0])),
    Math.min(...boxes.map((b) => b[1])),
    Math.max(...boxes.map((b) => b[2])),
    Math.max(...boxes.map((b) => b[3])),
  ];
}

function repairNumericLookalikes(text: string): string {
  return text.replace(/(?<=\d)[OIl](?=\d)|[OIl](?=\d{4,})/g, (ch) =>
    ch === "O" ? "0" : "1"
  );
}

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

function isLongNumericRunAtMatch(text: string, matchStart: number, matchEnd: number): boolean {
  const before = matchStart > 0 ? text[matchStart - 1] : "";
  const after = matchEnd < text.length ? text[matchEnd] : "";
  return /\d/.test(before) || /\d/.test(after);
}

function maskUnsupportedPhones(text: string): string {
  let masked = text.replace(NON_INDIAN_INTL_PHONE_RE, (full, phonePart: string) =>
    full.replace(phonePart, " ".repeat(phonePart.length))
  );
  NON_INDIAN_INTL_PHONE_RE.lastIndex = 0;
  masked = masked.replace(TOLL_FREE_RE, (m) => " ".repeat(m.length));
  TOLL_FREE_RE.lastIndex = 0;
  return masked;
}

function extractMobilesFromLine(line: OCRLine, barcodeSet: Set<string>): Array<{ raw: string; normalized: string }> {
  const repaired = maskUnsupportedPhones(repairNumericLookalikes(line.text));
  const results: Array<{ raw: string; normalized: string }> = [];
  MOBILE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MOBILE_RE.exec(repaired)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (isLongNumericRunAtMatch(repaired, start, end)) continue;
    const normalized = normalizeMobile(match[0]);
    if (!normalized) continue;
    if (barcodeSet.has(normalized)) continue;
    results.push({ raw: match[0], normalized });
  }
  return results;
}

function mergeSameRowPieces(lines: OCRLine[]): OCRLine[] {
  if (lines.length <= 1) return lines;

  // Cluster into horizontal rows by center-Y first so slightly tilted rows
  // (e.g. "Indore," + "Madhya" + "Pradesh 452010") sort strictly left-to-right.
  const byY = [...lines].sort((a, b) => lineCenterY(a) - lineCenterY(b) || a.box[0] - b.box[0]);
  const rows: OCRLine[][] = [];
  for (const line of byY) {
    const lastRow = rows[rows.length - 1];
    if (lastRow) {
      const refLine = lastRow[0];
      const avgH = (lineHeight(refLine) + lineHeight(line)) / 2;
      if (Math.abs(lineCenterY(refLine) - lineCenterY(line)) <= avgH * 0.55) {
        lastRow.push(line);
        continue;
      }
    }
    rows.push([line]);
  }

  const ordered: OCRLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.box[0] - b.box[0] || a.box[1] - b.box[1]);
    ordered.push(...row);
  }

  const merged: OCRLine[] = [];

  for (const line of ordered) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const avgH = (lineHeight(prev) + lineHeight(line)) / 2;
      const sameRow = Math.abs(lineCenterY(prev) - lineCenterY(line)) <= avgH * 0.55;
      const horizontalGap = line.box[0] - prev.box[2];
      const nextHasHeading = classifyHeading(line.text) !== null;
      const prevHasHeading = classifyHeading(prev.text) !== null;
      const prevMeta = classifyMetadataLine(prev.text).isMetadata;
      const nextMeta = classifyMetadataLine(line.text).isMetadata;
      const nextStartsPhoneCaption = /^\s*(?:ph(?:one)?|mob(?:ile)?|mo|tel|contact|call)\s*[:.\-]/i.test(
        line.text
      );
      const prevEndsWithCaption = /[:\-]\s*$/.test(prev.text.trim());
      const maxGap = prevEndsWithCaption
        ? avgH * 0.9
        : !prevHasHeading && !nextHasHeading && !nextStartsPhoneCaption
        ? avgH * 0.95
        : avgH * 0.45;
      const isSplitHeadingPair =
        /^(?:ship|return|deliver|bill|sold|dispatch|pickup|origin)$/i.test(prev.text.trim()) &&
        /^(?:to|from|by|address)\s*[:,-]*$/i.test(line.text.trim());
      const crossesAddressColumn =
        prev.text.trim().split(/\s+/).length >= 4 &&
        ADDRESS_EVIDENCE_RE.test(prev.text) &&
        horizontalGap > avgH * 0.4;
      const crossesBoundary =
        (!isSplitHeadingPair && nextHasHeading) ||
        nextStartsPhoneCaption ||
        prevMeta !== nextMeta ||
        crossesAddressColumn ||
        (prevHasHeading && horizontalGap > avgH * 0.45);

      // Join only close same-row pieces; never merge across semantic block headings, metadata, or columns
      if (!crossesBoundary && sameRow && horizontalGap >= -avgH * 0.55 && horizontalGap <= maxGap) {
        prev.text = `${prev.text.trim()} ${line.text.trim()}`.trim();
        prev.score = Math.min(prev.score, line.score);
        prev.box = [
          Math.min(prev.box[0], line.box[0]),
          Math.min(prev.box[1], line.box[1]),
          Math.max(prev.box[2], line.box[2]),
          Math.max(prev.box[3], line.box[3]),
        ];
        continue;
      }
    }
    merged.push({ ...line, box: [...line.box] as [number, number, number, number] });
  }
  return merged;
}

function classifyHeading(text: string): { role: BlockRole; heading: string; remainder: string } | null {
  let m = RECEIVER_HEADING_RE.exec(text);
  if (m) return { role: "receiver", heading: text.slice(0, text.length - m[1].length).trim(), remainder: m[1].trim() };

  m = SENDER_HEADING_RE.exec(text);
  if (m) return { role: "sender", heading: text.slice(0, text.length - m[1].length).trim(), remainder: m[1].trim() };

  m = BUYER_HEADING_RE.exec(text);
  if (m) return { role: "buyer", heading: text.slice(0, text.length - m[1].length).trim(), remainder: m[1].trim() };

  return null;
}

function horizontalOverlapRatio(a: [number, number, number, number], b: [number, number, number, number]): number {
  const overlap = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const minW = Math.max(1, Math.min(a[2] - a[0], b[2] - b[0]));
  return overlap / minW;
}

function boxDistance(a: [number, number, number, number], b: [number, number, number, number]): number {
  const dx = Math.max(0, Math.max(a[0] - b[2], b[0] - a[2]));
  const dy = Math.max(0, Math.max(a[1] - b[3], b[1] - a[3]));
  return Math.hypot(dx, dy);
}

/**
 * Segments OCR lines into spatial address blocks while keeping side-by-side
 * columns separate and preserving explicit Receiver / Sender / Buyer ownership.
 */
export function segmentBlocks(lines: OCRLine[]): { blocks: AddressBlock[]; lineToBlock: Map<OCRLine, AddressBlock> } {
  const blocks: AddressBlock[] = [];
  const lineToBlock = new Map<OCRLine, AddressBlock>();

  const ordered = [...lines].sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
  const activeColumns: AddressBlock[] = [];

  const createBlock = (role: BlockRole, heading: string | null, firstLine: OCRLine): AddressBlock => {
    const block: AddressBlock = {
      role,
      heading,
      box: [...firstLine.box] as [number, number, number, number],
      lines: [firstLine],
    };
    blocks.push(block);
    lineToBlock.set(firstLine, block);
    return block;
  };

  for (const line of ordered) {
    const headingMatch = classifyHeading(line.text);
    const meta = classifyMetadataLine(line.text);
    const isNoise = COURIER_NOISE_RE.test(line.text) || INVOICE_METADATA_LINE_RE.test(line.text);
    const isTrackingOrRef = TRACKING_OR_REF_LINE_RE.test(line.text);

    if (headingMatch) {
      const newBlock = createBlock(headingMatch.role, headingMatch.heading, line);
      for (let i = activeColumns.length - 1; i >= 0; i--) {
        if (horizontalOverlapRatio(activeColumns[i].box, line.box) > 0.25) {
          activeColumns.splice(i, 1);
        }
      }
      activeColumns.push(newBlock);
      continue;
    }

    if (meta.isMetadata || isNoise || isTrackingOrRef) {
      // Only treat as standalone noise/tracking block if it is NOT a receiver address line containing a PIN or State Name
      const isReceiverStateLine = /^state\s*name\s*:/i.test(line.text);
      if (!isReceiverStateLine) {
        const role: BlockRole = meta.category === "tracking" || isTrackingOrRef ? "tracking" : "courier";
        createBlock(role, null, line);
        continue;
      }
    }

    let bestCol: AddressBlock | null = null;
    let bestDist = Infinity;
    const h = lineHeight(line);

    for (const col of activeColumns) {
      const lastLine = col.lines[col.lines.length - 1];
      const vGap = line.box[1] - lastLine.box[3];
      const leftDrift = Math.abs(line.box[0] - col.box[0]);
      const hOverlap = horizontalOverlapRatio(col.box, line.box);

      // Keep side-by-side columns separate while tolerating mild vertical gaps under Consignee/To
      const maxGap = col.role === "receiver" && hOverlap > 0.25 ? h * 4.2 : h * 3.0;
      if (vGap >= -h * 0.5 && vGap <= maxGap && (hOverlap > 0.15 || leftDrift <= h * 5.0)) {
        if (vGap < bestDist) {
          bestDist = vGap;
          bestCol = col;
        }
      }
    }

    if (bestCol) {
      bestCol.lines.push(line);
      bestCol.box = [
        Math.min(bestCol.box[0], line.box[0]),
        Math.min(bestCol.box[1], line.box[1]),
        Math.max(bestCol.box[2], line.box[2]),
        Math.max(bestCol.box[3], line.box[3]),
      ];
      lineToBlock.set(line, bestCol);
    } else {
      const unknownBlock = createBlock("unknown", null, line);
      activeColumns.push(unknownBlock);
    }
  }

  return { blocks, lineToBlock };
}

/**
 * Associates nearby UNKNOWN address/location blocks with an explicit target party
 * ("receiver" or "sender") only when spatially contiguous and strictly closer to
 * that party than to any conflicting party block.
 */
function attachAdjacentUnknownBlocks(
  blocks: AddressBlock[],
  lineToBlock: Map<OCRLine, AddressBlock>,
  targetRole: "receiver" | "sender"
): void {
  const targetBlocks = blocks.filter((b) => b.role === targetRole);
  if (targetBlocks.length === 0) return;
  const conflictBlocks = blocks.filter(
    (b) => (b.role === "receiver" || b.role === "sender" || b.role === "buyer") && b.role !== targetRole
  );

  for (const unk of blocks) {
    if (unk.role !== "unknown" || unk.lines.length === 0) continue;
    if (unk.lines.some((l) => classifyMetadataLine(l.text).isMetadata)) continue;
    const joined = unk.lines.map((l) => l.text).join(" ");
    const hasSemanticEvidence =
      ADDRESS_EVIDENCE_RE.test(joined) ||
      PIN_RE.test(joined) ||
      INDIAN_STATES.some((s) => new RegExp(`\\b${s}\\b`, "i").test(joined)) ||
      unk.lines.some((l) => /,/.test(l.text) || /\d/.test(l.text));
    if (!hasSemanticEvidence || BRANDING_HEADER_RE.test(joined)) continue;

    const avgH = unk.lines.reduce((s, l) => s + lineHeight(l), 0) / unk.lines.length;
    let bestTarget: AddressBlock | null = null;
    let bestDist = Infinity;
    for (const tb of targetBlocks) {
      // Never pull unknown lines that sit strictly above an explicit party heading,
      // EXCEPT a standalone destination PIN / State-PIN line directly above the receiver block.
      const headingTop = tb.lines[0]?.box[1] ?? tb.box[1];
      const isPinLineAboveReceiver = targetRole === "receiver" && PIN_RE.test(joined) && unk.lines.length <= 2;
      if (tb.heading && unk.box[3] <= headingTop + avgH * 0.25 && !isPinLineAboveReceiver) continue;
      const xGap = Math.max(0, tb.box[0] - unk.box[2], unk.box[0] - tb.box[2]);
      const hOverlap = horizontalOverlapRatio(tb.box, unk.box);
      if (hOverlap <= 0.1 && xGap > avgH * 1.2) continue;

      const d = boxDistance(tb.box, unk.box);
      if (d < bestDist) {
        bestDist = d;
        bestTarget = tb;
      }
    }
    if (!bestTarget || bestDist > avgH * 3.5) continue;

    const conflictDist =
      conflictBlocks.length > 0
        ? Math.min(...conflictBlocks.map((c) => boxDistance(c.box, unk.box)))
        : Infinity;
    if (bestDist >= conflictDist) continue;

    unk.role = targetRole;
    for (const l of unk.lines) {
      bestTarget.lines.push(l);
      lineToBlock.set(l, bestTarget);
    }
    bestTarget.lines.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
    bestTarget.box = [
      Math.min(bestTarget.box[0], unk.box[0]),
      Math.min(bestTarget.box[1], unk.box[1]),
      Math.max(bestTarget.box[2], unk.box[2]),
      Math.max(bestTarget.box[3], unk.box[3]),
    ];
    unk.lines = [];
  }
}

/**
 * When no explicit To/Consignee/Ship To heading is detected, score spatial clusters
 * of `unknown` lines using PIN, phone, and address evidence instead of blindly
 * assuming the top branding header is the receiver.
 */
function inferUnlabelledReceiverBlock(blocks: AddressBlock[]): AddressBlock | null {
  const unknownBlocks = blocks.filter((b) => b.role === "unknown");
  if (unknownBlocks.length === 0) return null;

  let bestBlock: AddressBlock | null = null;
  let bestScore = -Infinity;

  for (const blk of unknownBlocks) {
    const joined = blk.lines.map((l) => l.text).join(" ");
    let score = 0;
    if (PIN_RE.test(joined)) score += 3;
    MOBILE_RE.lastIndex = 0;
    if (MOBILE_RE.test(joined)) score += 3;
    MOBILE_RE.lastIndex = 0;
    if (ADDRESS_EVIDENCE_RE.test(joined)) score += 2;
    if (blk.lines.length >= 3) score += 2;
    if (INDIAN_STATES.some((s) => new RegExp(`\\b${s}\\b`, "i").test(joined))) score += 2;
    if (BRANDING_HEADER_RE.test(joined) && !PIN_RE.test(joined)) score -= 4;

    if (score > bestScore && score >= 2) {
      bestScore = score;
      bestBlock = blk;
    }
  }

  return bestBlock;
}

function extractLandlineFromLines(
  lines: OCRLine[],
  barcodeSet: Set<string>
): { number: string; score: number; box: [number, number, number, number] } | null {
  for (const line of lines) {
    const repaired = repairNumericLookalikes(line.text);
    LANDLINE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = LANDLINE_RE.exec(repaired)) !== null) {
      const digits = match[1].replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 11) continue;
      if (digits.length === 11 && /^[6-9]/.test(digits.slice(1))) continue;
      if (barcodeSet.has(digits)) continue;
      return { number: digits, score: line.score, box: line.box };
    }
  }
  return null;
}

function collectPhonesFromBlocks(
  partyBlocks: AddressBlock[],
  role: "receiver" | "sender",
  barcodeSet: Set<string>,
  trace?: PhoneCandidateTrace[]
): Array<{ phone: string; score: number; lineText: string; box: [number, number, number, number] }> {
  const found: Array<{ phone: string; score: number; lineText: string; box: [number, number, number, number] }> = [];
  const seen = new Set<string>();

  for (const block of partyBlocks) {
    for (const line of block.lines) {
      if (line.score < 0.5) continue;
      const mobiles = extractMobilesFromLine(line, barcodeSet);
      for (const m of mobiles) {
        if (seen.has(m.normalized)) {
          trace?.push({
            raw: m.raw,
            normalized: m.normalized,
            lineText: line.text,
            ocrScore: line.score,
            blockRole: role,
            decision: "accepted",
            reason: `Duplicate ${role} mobile deduplicated`,
          });
          continue;
        }
        seen.add(m.normalized);
        trace?.push({
          raw: m.raw,
          normalized: m.normalized,
          lineText: line.text,
          ocrScore: line.score,
          blockRole: role,
          decision: "accepted",
          reason: `Owned by explicit ${role} block`,
        });
        found.push({ phone: m.normalized, score: line.score, lineText: line.text, box: line.box });
      }
    }
  }
  return found;
}

function salvageFromLines(
  lines: OCRLine[],
  lineToBlock: Map<OCRLine, AddressBlock>,
  receiverBlocks: AddressBlock[],
  senderBlocks: AddressBlock[],
  barcodeSet: Set<string>,
  existingPhones: Set<string>,
  trace: PhoneCandidateTrace[]
): Array<{ phone: string; score: number; box: [number, number, number, number]; proximityOwned: boolean }> {
  const salvaged: Array<{ phone: string; score: number; box: [number, number, number, number]; proximityOwned: boolean }> = [];
  const hasExplicitReceiverBlock = receiverBlocks.length > 0;

  for (const line of lines) {
    if (line.score < 0.5) continue;
    const block = lineToBlock.get(line);
    const role: BlockRole = block?.role ?? "unknown";
    const mobiles = extractMobilesFromLine(line, barcodeSet);
    if (mobiles.length === 0) continue;

    for (const m of mobiles) {
      if (role === "receiver" || existingPhones.has(m.normalized)) continue;

      if (role === "sender") {
        trace.push({
          raw: m.raw,
          normalized: m.normalized,
          lineText: line.text,
          ocrScore: line.score,
          blockRole: "sender",
          decision: "excluded",
          reason: "Excluded: phone belongs to Sender/From/Return-To block",
        });
        continue;
      }

      if (role === "buyer" || role === "courier" || role === "tracking") {
        trace.push({
          raw: m.raw,
          normalized: m.normalized,
          lineText: line.text,
          ocrScore: line.score,
          blockRole: role,
          decision: "excluded",
          reason: `Excluded: phone belongs to ${role} region`,
        });
        continue;
      }

      if (hasExplicitReceiverBlock) {
        const recvDist = Math.min(...receiverBlocks.map((b) => boxDistance(b.box, line.box)));
        const senderDist =
          senderBlocks.length > 0
            ? Math.min(...senderBlocks.map((b) => boxDistance(b.box, line.box)))
            : Infinity;
        const avgH = lineHeight(line);
        const nearReceiver = recvDist <= avgH * 3.0 && recvDist < senderDist;

        if (!nearReceiver) {
          trace.push({
            raw: m.raw,
            normalized: m.normalized,
            lineText: line.text,
            ocrScore: line.score,
            blockRole: "unknown",
            decision: "rejected",
            reason: "Rejected: unowned phone candidate not spatially attached to receiver block",
          });
          continue;
        }

        if (line.score >= 0.6) {
          existingPhones.add(m.normalized);
          trace.push({
            raw: m.raw,
            normalized: m.normalized,
            lineText: line.text,
            ocrScore: line.score,
            blockRole: "unknown",
            decision: "accepted",
            reason: "Associated with receiver block by spatial proximity (no sender conflict)",
          });
          salvaged.push({ phone: m.normalized, score: line.score, box: line.box, proximityOwned: true });
        }
        continue;
      }

      if (line.score >= 0.6 && senderBlocks.length === 0) {
        existingPhones.add(m.normalized);
        trace.push({
          raw: m.raw,
          normalized: m.normalized,
          lineText: line.text,
          ocrScore: line.score,
          blockRole: "unknown",
          decision: "accepted",
          reason: "Salvaged from unlabelled block (no explicit sender conflict)",
        });
        salvaged.push({ phone: m.normalized, score: line.score, box: line.box, proximityOwned: false });
      }
    }
  }

  return salvaged;
}

function cleanAddressLine(text: string): string {
  let cleaned = repairNumericLookalikes(text);
  cleaned = cleaned.replace(NON_INDIAN_INTL_PHONE_RE, " ");
  NON_INDIAN_INTL_PHONE_RE.lastIndex = 0;
  cleaned = cleaned.replace(TOLL_FREE_RE, " ");
  TOLL_FREE_RE.lastIndex = 0;
  cleaned = cleaned.replace(MOBILE_RE, " ");
  MOBILE_RE.lastIndex = 0;
  cleaned = cleaned.replace(LANDLINE_RE, " ");
  LANDLINE_RE.lastIndex = 0;
  cleaned = stripContactCaptions(cleaned);
  cleaned = cleaned.replace(/\b(?:pin(?:\s*code)?|pincode)\b\s*[:.\-—–]*\s*(?:[1-9]\d{5})?/gi, " ");
  cleaned = cleaned.replace(PIN_RE, " ");
  cleaned = cleaned.replace(/\bstate\s*name\s*[:.\-—–]*/gi, " ");
  cleaned = cleaned.replace(/\bcode\s*[:.\-—–]?\s*\d{1,2}\b/gi, " ");
  cleaned = cleaned.replace(/^\s*(?:address|addr|landmark)\s*[:.\-—–]+\s*/i, "");
  cleaned = cleaned.replace(/\(\s*\)|\[\s*\]/g, " ");
  // Remove leftover punctuation/separators after stripping numbers
  cleaned = cleaned.replace(/[\/;|]+/g, " ");
  cleaned = cleaned.replace(/\s{2,}/g, " ");
  cleaned = cleaned.replace(/^[,\-—–:\s]+|[,\-—–:\s]+$/g, "").trim();
  return cleaned;
}

function normalizeStateName(rawState: string | null): string | null {
  if (!rawState) return null;
  const trimmed = rawState.trim();
  const lower = trimmed.toLowerCase();
  if (LEGACY_STATE_MAP[lower]) return LEGACY_STATE_MAP[lower];
  const abbr = STATE_ABBR_MAP[trimmed.toUpperCase()];
  if (abbr) return abbr;
  const matched = INDIAN_STATES.find((s) => s.toLowerCase() === lower);
  return matched ?? null;
}

function extractPartyDetails(targetLines: OCRLine[]): {
  name: string | null;
  address: string | null;
  pinCode: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  confidences: { name: number; address: number; pinCode: number; city: number; state: number; country: number };
  boxes: {
    name: [number, number, number, number] | null;
    address: [number, number, number, number] | null;
    pinCode: [number, number, number, number] | null;
    city: [number, number, number, number] | null;
    state: [number, number, number, number] | null;
    country: [number, number, number, number] | null;
  };
} {
  let name: string | null = null;
  let nameScore = 0;
  const nameBoxes: Array<[number, number, number, number]> = [];
  let pinCode: string | null = null;
  let pinScore = 0;
  let pinBox: [number, number, number, number] | null = null;
  let city: string | null = null;
  let cityScore = 0;
  let cityBox: [number, number, number, number] | null = null;
  let state: string | null = null;
  let stateScore = 0;
  let stateBox: [number, number, number, number] | null = null;
  let country: string | null = null;
  let countryScore = 0;
  let countryBox: [number, number, number, number] | null = null;

  const addressParts: string[] = [];
  const addressScores: number[] = [];
  const addressBoxes: Array<[number, number, number, number]> = [];

  // Reconstruct fragmented multiword state lines (e.g., "Indore, Madhya" + "Pradesh 452010")
  const reconstructedLines: OCRLine[] = [];
  for (let i = 0; i < targetLines.length; i++) {
    const cur = targetLines[i];
    const next = targetLines[i + 1];
    if (next && cur.score >= 0.5 && next.score >= 0.5) {
      const curTrim = cur.text.trim();
      const nextTrim = next.text.trim();
      const lastWordMatch = curTrim.match(/([A-Za-z]+(?:\s+and)?)\s*$/i);
      const prefixKey = lastWordMatch?.[1]?.toLowerCase() ?? "";
      const expectedSuffixes = STATE_PREFIX_CONTINUATIONS[prefixKey];
      if (
        expectedSuffixes &&
        expectedSuffixes.some((suf) => new RegExp(`^${suf}\\b`, "i").test(nextTrim))
      ) {
        reconstructedLines.push({
          text: `${curTrim} ${nextTrim}`,
          score: Math.min(cur.score, next.score),
          box: [
            Math.min(cur.box[0], next.box[0]),
            Math.min(cur.box[1], next.box[1]),
            Math.max(cur.box[2], next.box[2]),
            Math.max(cur.box[3], next.box[3]),
          ],
        });
        i++;
        continue;
      }
    }
    reconstructedLines.push(cur);
  }

  for (const rawLine of reconstructedLines) {
    if (rawLine.score < 0.5) continue;
    let text = rawLine.text.trim();
    if (PURE_RECEIVER_ANCHOR_RE.test(text) || PURE_SENDER_ANCHOR_RE.test(text)) continue;

    const heading = classifyHeading(text);
    if (heading) text = heading.remainder;
    if (!text || PURE_RECEIVER_ANCHOR_RE.test(text) || PURE_SENDER_ANCHOR_RE.test(text)) continue;

    // Exclude unrelated invoice, payment, hub, weight, date, and sample/disclaimer metadata
    if (INVOICE_METADATA_LINE_RE.test(text) || classifyMetadataLine(text).isMetadata) continue;

    // Priority 1: Explicit inline field captions (NAME, CITY, STATE, PIN, LANDMARK)
    const captioned = extractInlineCaptionedFields(text);
    if (captioned.name && /[A-Za-z]{2,}/.test(captioned.name)) {
      name = captioned.name;
      nameScore = rawLine.score;
      nameBoxes.push(rawLine.box);
      text = captioned.cleanedRemainder;
      if (!text) continue;
    }
    if (captioned.pinCode && !pinCode) {
      pinCode = captioned.pinCode;
      pinScore = rawLine.score;
      pinBox = rawLine.box;
    }
    if (captioned.state && !state) {
      const normSt = normalizeStateName(captioned.state);
      if (normSt) {
        state = normSt;
        stateScore = rawLine.score;
        stateBox = rawLine.box;
      }
    }
    if (captioned.city && !city && !isInvalidCityCandidate(captioned.city, INDIAN_STATES)) {
      city = captioned.city;
      cityScore = rawLine.score;
      cityBox = rawLine.box;
    }
    if (captioned.cleanedRemainder !== text.trim()) {
      text = captioned.cleanedRemainder;
      if (!text) continue;
    }

    // Country check (India must never be returned as state)
    if (/\bindia\b/i.test(text) && !country) {
      country = "India";
      countryScore = rawLine.score;
      countryBox = rawLine.box;
    }

    // State check: complete Indian state names + legacy names (Orissa -> Odisha).
    // Prefer "Delhi" over "New Delhi" when both appear (e.g. "New Delhi, Delhi 110001").
    if (!state) {
      const lower = text.toLowerCase();
      const foundState = INDIAN_STATES.find((s) => {
        if (s === "New Delhi" && /,\s*delhi\b/i.test(lower)) return false;
        return new RegExp(`\\b${s.toLowerCase()}\\b`).test(lower);
      });
      if (foundState) {
        state = foundState;
        stateScore = rawLine.score;
        stateBox = rawLine.box;
      } else {
        const legacyKey = Object.keys(LEGACY_STATE_MAP).find((k) =>
          new RegExp(`\\b${k}\\b`).test(lower)
        );
        if (legacyKey) {
          state = LEGACY_STATE_MAP[legacyKey];
          stateScore = rawLine.score;
          stateBox = rawLine.box;
        }
      }
    }

    // PIN + City check
    const pinMatch = PIN_RE.exec(text);
    if (pinMatch && !pinCode) {
      pinCode = pinMatch[1];
      pinScore = rawLine.score;
      pinBox = rawLine.box;

      const beforePin = text
        .slice(0, pinMatch.index)
        .replace(/\b(?:pin(?:\s*code)?|pincode)\b\s*[:.\-—–]*\s*$/i, "")
        .replace(/[:,\-—–\s]+$/, "")
        .trim();
      const afterPin = text
        .slice(pinMatch.index + pinMatch[0].length)
        .replace(/^[,-\s]+/, "")
        .trim();

      if (beforePin && !city) {
        const parts = beforePin
          .split(",")
          .map((p) => p.trim())
          .filter(
            (p) =>
              p.length >= 2 &&
              !/^(?:pin(?:\s*code)?|pincode|india|dist|district)$/i.test(p)
          );
        if (parts.length > 0) {
          const candidate = parts[parts.length - 1].replace(/[.,;\-]+$/, "").trim();
          const abbrState = STATE_ABBR_MAP[candidate.toUpperCase()];
          const isState =
            INDIAN_STATES.some((s) => s.toLowerCase() === candidate.toLowerCase()) ||
            Boolean(abbrState);
          if (abbrState && !state) {
            state = abbrState;
            stateScore = rawLine.score;
            stateBox = rawLine.box;
          }
          if (!isState) {
            // Also check if candidate ends with a multiword state without comma (e.g. "Indore Madhya Pradesh")
            const matchedEndState = INDIAN_STATES.find((s) =>
              new RegExp(`\\b${s}$`, "i").test(candidate)
            );
            if (matchedEndState && candidate.length > matchedEndState.length) {
              if (!state) {
                state = matchedEndState;
                stateScore = rawLine.score;
                stateBox = rawLine.box;
              }
              const strippedCity = candidate
                .slice(0, candidate.length - matchedEndState.length)
                .replace(/[,-\s]+$/, "")
                .trim();
              if (strippedCity && !isInvalidCityCandidate(strippedCity, INDIAN_STATES)) {
                city = strippedCity;
                cityScore = rawLine.score;
                cityBox = rawLine.box;
              }
            } else if (!isInvalidCityCandidate(candidate, INDIAN_STATES)) {
              city = candidate;
              cityScore = rawLine.score;
              cityBox = rawLine.box;
            }
          } else if (parts.length > 1) {
            const prevCandidate = parts[parts.length - 2];
            if (!isInvalidCityCandidate(prevCandidate, INDIAN_STATES)) {
              city = prevCandidate;
              cityScore = rawLine.score;
              cityBox = rawLine.box;
            }
          } else if (CITY_STATES.has(candidate.toLowerCase())) {
            city = candidate;
            cityScore = rawLine.score;
            cityBox = rawLine.box;
          }
        }
      }

      if (afterPin && /^[A-Za-z\s]{3,}$/.test(afterPin)) {
        if (/^india$/i.test(afterPin)) {
          if (!country) {
            country = "India";
            countryScore = rawLine.score;
            countryBox = rawLine.box;
          }
        } else if (!state) {
          const matchedState = INDIAN_STATES.find((s) => s.toLowerCase() === afterPin.toLowerCase());
          if (matchedState) {
            state = matchedState;
            stateScore = rawLine.score;
            stateBox = rawLine.box;
          }
        }
      }
    }

    // Skip pure phone/contact lines from name & address
    const strippedContact = cleanAddressLine(text);
    if (!strippedContact) continue;

    // Exclude tracking/reference lines and courier branding headers from name & address
    if (
      TRACKING_OR_REF_LINE_RE.test(text) ||
      /^\s*(?:ref|po|invoice)\s*[:.#-]/i.test(text)
    ) {
      continue;
    }

    // Name extraction (never select address lines, routing codes, or branding headers as name)
    const looksLikeAddressLine =
      ADDRESS_EVIDENCE_RE.test(strippedContact) && !COMPANY_SUFFIX_RE.test(strippedContact);
    const looksLikeShortCode = /^[A-Z0-9.\-]{1,5}$/.test(strippedContact);
    const isStateOnly =
      INDIAN_STATES.some((s) => s.toLowerCase() === strippedContact.toLowerCase()) ||
      Boolean(LEGACY_STATE_MAP[strippedContact.toLowerCase()]);
    const isExplicitCourierBranding =
      BRANDING_HEADER_RE.test(strippedContact) &&
      (/\b(?:courier|parcel\s*service|tax\s*invoice|delivery\s*note|packing\s*label|www\.|http|e-?mail)\b/i.test(
        strippedContact
      ) ||
        (!name && addressParts.length === 0 && !COMPANY_SUFFIX_RE.test(strippedContact)));
    if (isExplicitCourierBranding && !name && addressParts.length === 0) {
      continue;
    }
    const isInstructionalOrHeading =
      /\b(?:if\s+(?:not\s+delivered|undelivered)|non[\s\-]*delivery|return\s+to|customer\s+(?:address|details)|courier\s+routing)\b/i.test(
        strippedContact
      );
    if (
      !name &&
      rawLine.score >= 0.6 &&
      !PIN_RE.test(text) &&
      !isExplicitCourierBranding &&
      !isInstructionalOrHeading &&
      !looksLikeAddressLine &&
      !looksLikeShortCode &&
      !isStateOnly &&
      /[A-Za-z]{2,}/.test(strippedContact)
    ) {
      name = strippedContact;
      nameScore = rawLine.score;
      nameBoxes.push(rawLine.box);
      continue;
    }

    if (
      name &&
      addressParts.length === 0 &&
      nameBoxes.length < 2 &&
      COMPANY_SUFFIX_RE.test(strippedContact) &&
      !PIN_RE.test(text) &&
      !/\d{3,}/.test(strippedContact)
    ) {
      name = `${name} ${strippedContact}`.replace(/\s+/g, " ").trim();
      nameScore = Math.min(nameScore, rawLine.score);
      nameBoxes.push(rawLine.box);
      continue;
    }

    // Deduplicate extracted name from address lines
    if (name && strippedContact.toLowerCase() === name.toLowerCase()) {
      continue;
    }

    // Preserve legitimate building/plot/floor/locality address lines while avoiding exact duplicates
    if (strippedContact.length >= 2 || /^\d+[a-z]?$/i.test(strippedContact)) {
      const normPart = strippedContact.toLowerCase().replace(/\s+/g, " ").trim();
      const alreadyIncluded = addressParts.some((existing) => {
        const normExisting = existing.toLowerCase().replace(/\s+/g, " ").trim();
        return normExisting === normPart || (normPart.length >= 6 && normExisting.includes(normPart));
      });
      if (!alreadyIncluded) {
        addressParts.push(strippedContact);
        addressScores.push(rawLine.score);
        addressBoxes.push(rawLine.box);
      }
    }
  }

  if (!city && (state || pinCode) && addressParts.length > 0) {
    for (let idx = addressParts.length - 1; idx >= 0 && !city; idx--) {
      const prevParts = addressParts[idx]
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const lastToken = prevParts[prevParts.length - 1];
      if (
        lastToken &&
        /^[A-Za-z][A-Za-z\s]{1,30}$/.test(lastToken) &&
        !isInvalidCityCandidate(lastToken, INDIAN_STATES) &&
        !ADDRESS_EVIDENCE_RE.test(lastToken)
      ) {
        city = lastToken;
        cityScore = addressScores[idx] ?? 0;
        cityBox = addressBoxes[idx] ?? null;
      }
    }
  }

  return {
    name,
    address: addressParts.length > 0 ? addressParts.join(", ").slice(0, 500) : null,
    pinCode,
    city,
    state,
    country,
    confidences: {
      name: name ? Number(nameScore.toFixed(3)) : 0,
      address:
        addressScores.length > 0
          ? Number((addressScores.reduce((a, b) => a + b, 0) / addressScores.length).toFixed(3))
          : 0,
      pinCode: pinCode ? Number(pinScore.toFixed(3)) : 0,
      city: city ? Number(cityScore.toFixed(3)) : 0,
      state: state ? Number(stateScore.toFixed(3)) : 0,
      country: country ? Number(countryScore.toFixed(3)) : 0,
    },
    boxes: {
      name: unionBoxes(nameBoxes),
      address: unionBoxes(addressBoxes),
      pinCode: pinBox,
      city: cityBox,
      state: stateBox,
      country: countryBox,
    },
  };
}

function extractAwbAndReference(
  lines: OCRLine[],
  barcodes: BarcodeCandidate[]
): {
  awbNumber: string | null;
  awbScore: number;
  awbBox: [number, number, number, number] | null;
  referenceNumber: string | null;
  refScore: number;
  refBox: [number, number, number, number] | null;
} {
  let awbNumber: string | null = barcodes[0]?.value?.trim() || null;
  let awbScore = awbNumber ? 1.0 : 0;
  let awbBox: [number, number, number, number] | null = barcodes[0]?.box ?? null;
  let referenceNumber: string | null = null;
  let refScore = 0;
  let refBox: [number, number, number, number] | null = null;

  const orderedLines = [...lines].sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
  for (let i = 0; i < orderedLines.length; i++) {
    const line = orderedLines[i];
    const next = orderedLines[i + 1];
    if (!awbNumber) {
      const awbMatch = line.text.match(
        /\b(?:awb|waybill|tracking|consignment|docket)\s*(?:no\.?|number|id)?\s*[:.#-]?\s*([A-Z0-9][A-Z0-9\-]{6,22})\b/i
      );
      if (awbMatch && (awbMatch[1].match(/\d/g)?.length ?? 0) >= 4) {
        awbNumber = awbMatch[1];
        awbScore = line.score;
        awbBox = line.box;
      } else if (
        next &&
        /^\s*(?:awb|waybill|air\s*waybill|tracking)(?:\s*\/\s*(?:awb|waybill|tracking))?\s*(?:no\.?|number|id)?\s*[:.#-]*\s*$/i.test(
          line.text.trim()
        )
      ) {
        const nextVal = next.text.trim();
        const vGap = next.box[1] - line.box[3];
        if (
          vGap >= -5 &&
          vGap <= lineHeight(line) * 3.0 &&
          /^[A-Z0-9\-]{6,22}$/i.test(nextVal) &&
          (nextVal.match(/\d/g)?.length ?? 0) >= 4
        ) {
          awbNumber = nextVal;
          awbScore = Math.min(line.score, next.score);
          awbBox = next.box;
        }
      }
    }
    if (!referenceNumber) {
      const refMatch = line.text.match(
        /\b(?:other\s*references?|reference\s*(?:no\.?|number)?|ref\.?\s*(?:no\.?|number)|ref\.?(?=\s*[:.#-])|order\s*(?:no\.?|number)|serial\s*(?:no\.?|number)|invoice(?:\s*(?:no\.?|number))?(?=\s*[:.#-])|po(?:\s*(?:no\.?|number))?(?=\s*[:.#-]))\s*[:.#-]?\s*([A-Z0-9][A-Z0-9\-\/]{3,23})\b/i
      );
      if (
        refMatch &&
        !/\b(?:mobile|flat|bill)\s*no/i.test(line.text) &&
        !/^(?:erence|ence|number|no)$/i.test(refMatch[1]) &&
        /\d/.test(refMatch[1])
      ) {
        referenceNumber = refMatch[1];
        refScore = line.score;
        refBox = line.box;
      }
    }
  }

  // Fallback: standalone alphanumeric tracking ID (e.g. VL0086416018205) when no labelled AWB matched
  if (!awbNumber) {
    for (const line of orderedLines) {
      const t = line.text.trim();
      if (line.score >= 0.85 && /^[A-Z]{2,5}\d{8,16}$/.test(t)) {
        awbNumber = t;
        awbScore = line.score;
        awbBox = line.box;
        break;
      }
    }
  }

  return { awbNumber, awbScore, awbBox, referenceNumber, refScore, refBox };
}

/**
 * Layout-aware parcel label parser (`parseLabel(lines, barcodes, pastCorrections)`).
 */
export function parseLabel(
  lines: OCRLine[],
  barcodes: BarcodeCandidate[] = [],
  _pastCorrections: PastCorrection[] = []
): ParsedLabelResult {
  // Preserve low-confidence (>= 0.25) explicit heading lines as structural ownership
  // boundaries before filtering < 0.50 lines for value extraction.
  const boundaryOrValidLines = mergeSameRowPieces(
    lines.filter((l) => l.score >= 0.5 || (l.score >= 0.25 && classifyHeading(l.text) !== null))
  );
  const validLines = boundaryOrValidLines.filter((l) => l.score >= 0.5);
  const barcodeSet = new Set(
    barcodes.map((b) => b.value.replace(/\D/g, "")).filter(Boolean)
  );

  const { blocks, lineToBlock } = segmentBlocks(boundaryOrValidLines);
  attachAdjacentUnknownBlocks(blocks, lineToBlock, "receiver");
  attachAdjacentUnknownBlocks(blocks, lineToBlock, "sender");
  const activeBlocks = blocks.filter((b) => b.lines.length > 0);
  let receiverBlocks = activeBlocks.filter((b) => b.role === "receiver");
  let inferredUnlabelled = false;

  if (receiverBlocks.length === 0) {
    const inferred = inferUnlabelledReceiverBlock(activeBlocks);
    if (inferred) {
      inferred.role = "receiver";
      receiverBlocks = [inferred];
      inferredUnlabelled = true;
    }
  }

  const senderBlocks = activeBlocks.filter((b) => b.role === "sender");
  const trace: PhoneCandidateTrace[] = [];

  const explicitMatches = collectPhonesFromBlocks(receiverBlocks, "receiver", barcodeSet, trace);
  const existingPhones = new Set(explicitMatches.map((m) => m.phone));

  const receiverLandline = extractLandlineFromLines(
    receiverBlocks.flatMap((b) => b.lines),
    barcodeSet
  );

  // Extract sender phones & landline strictly from sender-owned blocks
  const senderMatches = collectPhonesFromBlocks(senderBlocks, "sender", barcodeSet);
  const senderPhones = senderMatches.map((m) => m.phone);
  const senderPhone = senderPhones[0] ?? null;
  const senderPhoneScore = senderMatches[0]?.score ?? 0;
  const senderPhoneBox = senderMatches[0]?.box ?? null;
  const senderLandline = extractLandlineFromLines(
    senderBlocks.flatMap((b) => b.lines),
    barcodeSet
  );

  const salvaged = salvageFromLines(
    validLines,
    lineToBlock,
    receiverBlocks,
    senderBlocks,
    barcodeSet,
    existingPhones,
    trace
  );

  const allReceiverMatches = [...explicitMatches, ...salvaged];
  const receiverPhones = allReceiverMatches.map((m) => m.phone);
  const receiverPhone = receiverPhones[0] ?? null;
  const primaryScore = allReceiverMatches[0]?.score ?? 0;
  const primaryPhoneBox = allReceiverMatches[0]?.box ?? null;

  const avgOcrConfidence =
    validLines.length > 0
      ? Number((validLines.reduce((acc, l) => acc + l.score, 0) / validLines.length).toFixed(3))
      : 0;

  const receiverOwnershipConfidence =
    explicitMatches.length > 0 && !inferredUnlabelled
      ? 1.0
      : salvaged.some((s) => s.proximityOwned)
      ? 0.8
      : inferredUnlabelled && receiverPhone
      ? 0.65
      : receiverPhone
      ? 0.65
      : 0.0;

  const senderExcludedEntry = trace.find(
    (t) => t.blockRole === "sender" && t.decision === "excluded"
  );

  // Detect unsupported non-Indian international numbers without assigning them
  let unsupportedIntlDetected = false;
  for (const line of validLines) {
    NON_INDIAN_INTL_PHONE_RE.lastIndex = 0;
    let intlMatch: RegExpExecArray | null;
    while ((intlMatch = NON_INDIAN_INTL_PHONE_RE.exec(line.text)) !== null) {
      unsupportedIntlDetected = true;
      const blkRole = lineToBlock.get(line)?.role ?? "unknown";
      trace.push({
        raw: intlMatch[1],
        normalized: intlMatch[1].replace(/\s+/g, ""),
        lineText: line.text,
        ocrScore: line.score,
        blockRole: blkRole,
        decision: "excluded",
        reason: "Unsupported international phone format (only Indian +91/STD numbers supported)",
      });
    }
    NON_INDIAN_INTL_PHONE_RE.lastIndex = 0;
  }

  const targetLines =
    receiverBlocks.length > 0 ? receiverBlocks.flatMap((b) => b.lines) : [];
  const details = extractPartyDetails(targetLines);
  const senderTargetLines =
    senderBlocks.length > 0 ? senderBlocks.flatMap((b) => b.lines) : [];
  const senderDetails = extractPartyDetails(senderTargetLines);
  const awbRef = extractAwbAndReference(validLines, barcodes);

  const reviewReasons: string[] = [];
  if (unsupportedIntlDetected) {
    reviewReasons.push("Unsupported international phone format detected — manual review required");
  }
  if (!receiverPhone) {
    if (senderExcludedEntry) {
      reviewReasons.push("Receiver phone missing — sender phone excluded");
    } else if (receiverLandline) {
      reviewReasons.push("Receiver mobile missing — landline detected (manual review required)");
    } else {
      reviewReasons.push("Receiver phone missing");
    }
  } else if (inferredUnlabelled) {
    reviewReasons.push("Unlabelled receiver block inferred — verify ownership");
  } else if (explicitMatches.length === 0) {
    reviewReasons.push("Receiver phone associated via fallback — verify ownership");
  } else if (primaryScore < 0.85) {
    reviewReasons.push("Receiver phone OCR confidence below 0.85");
  }

  if (!details.name) reviewReasons.push("Receiver name missing");
  if (!details.address) reviewReasons.push("Receiver address missing");
  if (!details.pinCode) reviewReasons.push("Destination PIN missing");
  if (details.pinCode && !details.city) reviewReasons.push("Destination city missing");
  if (details.pinCode && !details.state) reviewReasons.push("Destination state missing");

  const receiverPinValidation = validateLocationWithPinReference(
    details.pinCode,
    details.city,
    details.state
  );
  if (receiverPinValidation.conflict && receiverPinValidation.reason) {
    reviewReasons.push(receiverPinValidation.reason);
  }

  const nonLocationAddress = details.address
    ? details.address
        .split(",")
        .map((p) => p.trim())
        .filter((p) => p && p !== details.city && p !== details.state && p !== details.country)
        .join(" ")
        .trim()
    : "";
  const truncatedAddress =
    Boolean(details.address) &&
    nonLocationAddress.length > 0 &&
    !/\s/.test(nonLocationAddress) &&
    !/\d/.test(nonLocationAddress) &&
    nonLocationAddress.length < 14;
  if (truncatedAddress) {
    reviewReasons.push("Receiver address appears incomplete — verify");
  }

  // Separate semantic extraction confidence from raw OCR recognition confidence
  const semanticPartyFactor = inferredUnlabelled ? 0.72 : 0.90;
  const semanticGeoFactor = receiverPinValidation.verified ? 1.0 : 0.80;

  const calibratedNameConf = details.name
    ? Number((details.confidences.name * semanticPartyFactor).toFixed(3))
    : 0;
  const calibratedAddressConf = truncatedAddress
    ? Math.min(details.confidences.address, 0.55)
    : Number((details.confidences.address * semanticPartyFactor).toFixed(3));
  const calibratedCityConf = receiverPinValidation.conflict
    ? Math.min(details.confidences.city, 0.55)
    : Number((details.confidences.city * semanticGeoFactor).toFixed(3));
  const calibratedStateConf = receiverPinValidation.conflict
    ? Math.min(details.confidences.state, 0.55)
    : Number((details.confidences.state * semanticGeoFactor).toFixed(3));

  const essentialPresent = [details.name, receiverPhone, details.address, details.pinCode].filter(Boolean).length;
  const extractionCompleteness = Number((essentialPresent / 4).toFixed(2));

  const sure = Boolean(explicitMatches.length > 0 && !inferredUnlabelled && primaryScore >= 0.85);
  const needsReview = !sure || reviewReasons.length > 0;

  const fieldConfidence: FieldConfidenceMap = {
    name: calibratedNameConf,
    phone: receiverPhone ? Number((primaryScore * receiverOwnershipConfidence).toFixed(3)) : 0,
    landline: receiverLandline ? Number((receiverLandline.score * semanticPartyFactor).toFixed(3)) : 0,
    address: calibratedAddressConf,
    pinCode: details.confidences.pinCode,
    city: calibratedCityConf,
    state: calibratedStateConf,
    country: details.confidences.country,
    awb: Number(awbRef.awbScore.toFixed(3)),
    reference: Number(awbRef.refScore.toFixed(3)),
  };

  const fieldBoxes: FieldBoxesMap = {
    name: details.boxes.name,
    phone: primaryPhoneBox,
    landline: receiverLandline?.box ?? null,
    address: details.boxes.address,
    pinCode: details.boxes.pinCode,
    city: details.boxes.city,
    state: details.boxes.state,
    country: details.boxes.country,
    awb: awbRef.awbBox,
    reference: awbRef.refBox,
  };

  const fieldDiagnostics: Record<FieldBoxKey, string | null> = {
    name: details.name
      ? null
      : receiverBlocks.length === 0
      ? "No receiver block heading or coherent unlabelled address block detected"
      : "No valid recipient/company name found after receiver heading",
    phone: receiverPhone
      ? null
      : senderExcludedEntry
      ? "Only sender phone detected and excluded"
      : "No 10-digit Indian mobile number owned by receiver block",
    landline: receiverLandline ? null : "No STD landline detected in receiver block",
    address: details.address ? null : "No address lines remaining after cleaning",
    pinCode: details.pinCode ? null : "No 6-digit Indian PIN detected in receiver block",
    city: details.city ? null : "No city token found adjacent to PIN or address",
    state: details.state ? null : "No recognized Indian state name in receiver block",
    country: details.country ? null : "Country not explicitly printed in receiver block",
    awb: awbRef.awbNumber ? null : "No barcode or AWB caption detected",
    reference: awbRef.referenceNumber ? null : "No valid reference number detected",
  };

  const senderReviewReasons: string[] = [];
  const senderPinValidation = validateLocationWithPinReference(
    senderDetails.pinCode,
    senderDetails.city,
    senderDetails.state
  );
  if (senderBlocks.length === 0) {
    senderReviewReasons.push("No explicit sender block detected");
  } else {
    if (!senderDetails.name) senderReviewReasons.push("Sender name missing");
    if (!senderPhone) senderReviewReasons.push("Sender phone missing");
    if (!senderDetails.address) senderReviewReasons.push("Sender address missing");
    if (!senderDetails.pinCode) senderReviewReasons.push("Sender PIN missing");
    if (senderDetails.pinCode && !senderDetails.city) senderReviewReasons.push("Sender city missing");
    if (senderDetails.pinCode && !senderDetails.state) senderReviewReasons.push("Sender state missing");
    if (senderPinValidation.conflict && senderPinValidation.reason) {
      senderReviewReasons.push(senderPinValidation.reason);
    }
  }

  const senderEssentialPresent = [
    senderDetails.name,
    senderPhone,
    senderDetails.address,
    senderDetails.pinCode,
  ].filter(Boolean).length;
  const senderExtractionCompleteness = Number((senderEssentialPresent / 4).toFixed(2));
  const senderOwnershipConfidence = senderBlocks.length > 0 ? 1.0 : 0.0;
  const senderNeedsReview = senderBlocks.length === 0 || senderReviewReasons.length > 0 || (Boolean(senderPhone) && senderPhoneScore < 0.85);

  const senderFieldConfidence: FieldConfidenceMap = {
    name: senderDetails.confidences.name,
    phone: senderPhone ? Number(senderPhoneScore.toFixed(3)) : 0,
    landline: senderLandline ? Number(senderLandline.score.toFixed(3)) : 0,
    address: senderDetails.confidences.address,
    pinCode: senderDetails.confidences.pinCode,
    city: senderPinValidation.conflict ? Math.min(senderDetails.confidences.city, 0.55) : senderDetails.confidences.city,
    state: senderPinValidation.conflict ? Math.min(senderDetails.confidences.state, 0.55) : senderDetails.confidences.state,
    country: senderDetails.confidences.country,
    awb: 0,
    reference: 0,
  };

  const senderFieldBoxes: FieldBoxesMap = {
    name: senderDetails.boxes.name,
    phone: senderPhoneBox,
    landline: senderLandline?.box ?? null,
    address: senderDetails.boxes.address,
    pinCode: senderDetails.boxes.pinCode,
    city: senderDetails.boxes.city,
    state: senderDetails.boxes.state,
    country: senderDetails.boxes.country,
    awb: null,
    reference: null,
  };

  return {
    receiverName: details.name,
    receiverPhone,
    receiverPhones,
    landlinePhone: receiverLandline?.number ?? null,
    receiverAddress: details.address,
    pinCode: details.pinCode,
    city: details.city,
    state: details.state,
    country: details.country,
    cityStateVerified: receiverPinValidation.verified,
    awbNumber: awbRef.awbNumber,
    referenceNumber: awbRef.referenceNumber,
    senderPhoneDetected: senderExcludedEntry?.normalized ?? null,
    senderPhoneExcluded: Boolean(senderExcludedEntry),
    senderName: senderDetails.name,
    senderPhone,
    senderPhones,
    senderLandlinePhone: senderLandline?.number ?? null,
    senderAddress: senderDetails.address,
    senderPinCode: senderDetails.pinCode,
    senderCity: senderDetails.city,
    senderState: senderDetails.state,
    senderCountry: senderDetails.country,
    senderExtractionCompleteness,
    senderOwnershipConfidence,
    senderNeedsReview,
    senderReviewReasons,
    senderFieldConfidence,
    senderFieldBoxes,
    ocrConfidence: avgOcrConfidence,
    extractionCompleteness,
    fieldConfidence,
    fieldDiagnostics,
    receiverOwnershipConfidence,
    fieldBoxes,
    sure,
    needsReview,
    reviewReasons,
    blocks: activeBlocks,
    decisionTrace: trace,
  };
}
