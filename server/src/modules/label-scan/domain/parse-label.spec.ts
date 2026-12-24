import { describe, expect, test } from "bun:test";
import canonicalFixtures from "../../../../../data/synthetic/fixtures.json";
import { parseLabelBaseline } from "./baseline-parser";
import { parseLabel } from "./parse-label";
import type { OCRLine } from "./types";

function makeLines(rows: string[], score = 0.99): OCRLine[] {
  return rows.map((text, i) => ({
    text,
    score,
    box: [10, 10 + 45 * i, 330, 40 + 45 * i],
  }));
}

describe("Page 8 Synthetic Bug Reproduction & Acceptance Tests", () => {
  const syntheticRows = [
    "To: Example Store",
    "12 Sample Road",
    "Mumbai 400001",
    "From:",
    "Demo Sender",
    "Mobile: 9876543210",
  ];

  test("reproduced faulty baseline leaks sender phone as sure=true", () => {
    const lines = makeLines(syntheticRows, 0.99);
    const baseline = parseLabelBaseline(lines, [], []);
    expect(baseline.receiverPhone).toBe("9876543210");
    expect(baseline.sure).toBe(true);
  });

  test("improved parser excludes sender phone and returns null for From:, Sender:, Return to:", () => {
    for (const heading of ["From:", "Sender:", "Return to:"]) {
      const lines = makeLines([
        "To: Example Store",
        "12 Sample Road",
        "Mumbai 400001",
        heading,
        "Demo Sender",
        "Mobile: 9876543210",
      ]);
      const result = parseLabel(lines, [], []);
      expect(result.receiverPhone).toBeNull();
      expect(result.senderPhoneExcluded).toBe(true);
      expect(result.senderPhoneDetected).toBe("9876543210");
      expect(result.needsReview).toBe(true);
      expect(result.sure).toBe(false);
    }
  });

  test("both have phones — chooses receiver in either block order (To above From)", () => {
    const lines = makeLines([
      "To: Example Store",
      "12 Sample Road",
      "Mumbai 400001",
      "Phone: 9123456789",
      "From:",
      "Demo Sender",
      "Mobile: 9876543210",
    ]);
    const result = parseLabel(lines, [], []);
    expect(result.receiverPhone).toBe("9123456789");
    expect(result.sure).toBe(true);
  });

  test("both have phones — chooses receiver when From is above To", () => {
    const lines = makeLines([
      "From: Demo Sender",
      "Mobile: 9876543210",
      "To: Example Store",
      "12 Sample Road",
      "Mumbai 400001",
      "Phone: 9123456789",
    ]);
    const result = parseLabel(lines, [], []);
    expect(result.receiverPhone).toBe("9123456789");
    expect(result.sure).toBe(true);
  });

  test("only receiver has a phone (including on a separate line)", () => {
    const lines = makeLines([
      "To: Mr Ajit Kumar Bagri",
      "Thangal Bazar, Imphal",
      "Manipur - 795001",
      "Mobile:",
      "+91 97741 69401",
    ]);
    const result = parseLabel(lines, [], []);
    expect(result.receiverPhone).toBe("9774169401");
    expect(result.sure).toBe(true);
  });

  test("no phone on label — leaves receiverPhone null and never substitutes AWB", () => {
    const lines = makeLines([
      "To: Example Store",
      "12 Sample Road",
      "Mumbai 400001",
      "AWB: 9876543210",
    ]);
    const result = parseLabel(lines, [{ value: "9876543210" }], []);
    expect(result.receiverPhone).toBeNull();
    expect(result.awbNumber).toBe("9876543210");
    expect(result.needsReview).toBe(true);
  });
});

describe("Layout-Aware Edge Cases (Columns, Buyer Block, Formats, Confidence)", () => {
  test("side-by-side columns: keeps Consignee (left) separate from Sender (right)", () => {
    const lines: OCRLine[] = [
      { text: "Consignee (Ship to)", score: 0.98, box: [10, 20, 260, 45] },
      { text: "Great India Overseas", score: 0.98, box: [10, 50, 260, 75] },
      { text: "Delhi 110077", score: 0.98, box: [10, 80, 260, 105] },
      { text: "Sender: A&S Solutions", score: 0.98, box: [340, 20, 620, 45] },
      { text: "Contact: +91-7604014592", score: 0.98, box: [340, 50, 620, 75] },
    ];
    const result = parseLabel(lines, [], []);
    expect(result.receiverPhone).toBeNull();
    expect(result.senderPhoneExcluded).toBe(true);
    expect(result.senderPhoneDetected).toBe("7604014592");
  });

  test("excludes Buyer (Bill to) phone and Other References when Consignee has no phone", () => {
    const lines = makeLines([
      "Consignee (Ship to)",
      "Elior India Food Services",
      "Bangalore - 560048",
      "Buyer (Bill to)",
      "Elior India Food Services",
      "M: +91 9742021507",
      "Other References: 8110503240",
    ]);
    const result = parseLabel(lines, [], []);
    expect(result.receiverPhone).toBeNull();
    expect(result.needsReview).toBe(true);
    expect(result.referenceNumber).toBe("8110503240");
  });

  test("supports +91, leading 0, spaces, and hyphens for receiver phone", () => {
    const lines = makeLines([
      "Ship To: Greenply Industries",
      "Tinsukia - 786125",
      "Ph: 0-94028-42140",
    ]);
    const result = parseLabel(lines, [], []);
    expect(result.receiverPhone).toBe("9402842140");
    expect(result.pinCode).toBe("786125");
  });

  test("rejects lines below 0.50 OCR score and flags 0.50-0.84 for review", () => {
    const lowLines: OCRLine[] = [
      { text: "To: Example Store", score: 0.95, box: [10, 10, 300, 40] },
      { text: "Mobile: 9876543210", score: 0.42, box: [10, 55, 300, 85] },
    ];
    expect(parseLabel(lowLines, [], []).receiverPhone).toBeNull();

    const midLines: OCRLine[] = [
      { text: "To: Example Store", score: 0.95, box: [10, 10, 300, 40] },
      { text: "Mobile: 9876543210", score: 0.72, box: [10, 55, 300, 85] },
    ];
    const midRes = parseLabel(midLines, [], []);
    expect(midRes.receiverPhone).toBe("9876543210");
    expect(midRes.sure).toBe(false);
    expect(midRes.needsReview).toBe(true);
  });

  test("extracts both mobile and landline, skips 'Pin' as city, and extracts West Bengal state", () => {
    const lines = makeLines([
      "TO:",
      "Amer-Sil-Ketex PVT. LTD.",
      "Vidya Sagar Industrial Park, Kharagpur",
      "Pin - 721301",
      "West Bengal, West Midnapore, 721301",
      "MOB :- 8240242346 / 03222291522",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.receiverPhone).toBe("8240242346");
    expect(res.landlinePhone).toBe("03222291522");
    expect(res.pinCode).toBe("721301");
    expect(res.city).not.toBe("Pin");
    expect(res.state).toBe("West Bengal");
  });

  test("never returns receiver anchor as name and supports multiline company names", () => {
    const lines = makeLines([
      "Recipient:",
      "Great India Overseas",
      "Private Limited",
      "Sector 28 Dwarka, Delhi 110077",
      "India",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Great India Overseas Private Limited");
    expect(res.state).toBe("Delhi");
    expect(res.country).toBe("India");
  });

  test("never returns India as state and rejects incomplete reference labels like 'erence'", () => {
    const lines = makeLines([
      "Deliver To: Horizon Logistics LLP",
      "Mumbai 400001, India",
      "Ref: erence",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.state).toBeNull();
    expect(res.country).toBe("India");
    expect(res.referenceNumber).toBeNull();
  });

  test("associates unknown phone candidate by spatial proximity to receiver when no sender conflict", () => {
    const lines: OCRLine[] = [
      { text: "Consignee:", score: 0.98, box: [20, 20, 220, 45] },
      { text: "Kharagpur Traders", score: 0.98, box: [20, 50, 240, 75] },
      { text: "Pin - 721301", score: 0.98, box: [20, 80, 200, 105] },
      // Adjacent unknown phone block just below/beside receiver
      { text: "Mob: 9876543210", score: 0.96, box: [250, 90, 440, 115] },
      // Far away sender block
      { text: "From: Distant Hub", score: 0.98, box: [20, 400, 240, 425] },
      { text: "Phone: 9111122222", score: 0.98, box: [20, 430, 240, 455] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverPhone).toBe("9876543210");
    expect(res.receiverOwnershipConfidence).toBeGreaterThanOrEqual(0.8);
    expect(res.fieldBoxes.phone).toEqual([250, 90, 440, 115]);
  });

  test("extracts multiple receiver phones (slash, comma, separate lines, deduplicated) and excludes sender", () => {
    const lines = makeLines([
      "To: Horizon Logistics Pvt. Ltd.",
      "Plot 42, Sector 5, Hyderabad 500081",
      "Telangana",
      "Mob: 9848011111 / +91 98480-22222, 9848011111",
      "Alt: 9848033333",
      "From: Central Dispatch",
      "Mobile: 9999988888",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.receiverPhone).toBe("9848011111");
    expect(res.receiverPhones).toEqual(["9848011111", "9848022222", "9848033333"]);
    expect(res.receiverPhones).not.toContain("9999988888");
    expect(res.state).toBe("Telangana");
    expect(res.receiverAddress).toContain("Plot 42");
    expect(res.receiverAddress).not.toContain("98480");
  });

  test("rejects single-char state 'M' and excludes adjacent Mode/Terms of Payment metadata", () => {
    const lines: OCRLine[] = [
      { text: "Consignee (Ship to)", score: 0.98, box: [10, 10, 260, 35] },
      { text: "Deccan Biotech", score: 0.98, box: [10, 45, 260, 70] },
      { text: "Private Limited", score: 0.98, box: [10, 75, 260, 100] },
      { text: "Road No 12, Banjara Hills", score: 0.98, box: [10, 105, 260, 130] },
      { text: "Hyderabad, Telangana 500034", score: 0.98, box: [10, 135, 260, 160] },
      { text: "M: 9849012345", score: 0.98, box: [10, 165, 260, 190] },
      // Adjacent right-hand invoice column
      { text: "Mode/Terms of Payment", score: 0.99, box: [380, 45, 620, 70] },
      { text: "Advance", score: 0.99, box: [380, 75, 620, 100] },
      { text: "Dated: 15-Dec-26", score: 0.99, box: [380, 105, 620, 130] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Deccan Biotech Private Limited");
    expect(res.receiverName).not.toContain("Mode/Terms");
    expect(res.state).toBe("Telangana");
    expect(res.state).not.toBe("M");
    expect(res.pinCode).toBe("500034");
    expect(res.city).toBe("Hyderabad");
    expect(res.receiverPhone).toBe("9849012345");
  });

  test("infers unlabelled receiver block while skipping top branding header and extracting embedded PIN", () => {
    const lines: OCRLine[] = [
      { text: "TAX INVOICE", score: 0.99, box: [200, 10, 400, 35] },
      { text: "Acme Courier Solutions", score: 0.99, box: [20, 40, 260, 65] },
      // Coherent unlabelled receiver address block below
      { text: "Ananya Chatterjee", score: 0.97, box: [20, 140, 280, 165] },
      { text: "Flat 4B, Lake Gardens", score: 0.97, box: [20, 170, 280, 195] },
      { text: "Kolkata 700144", score: 0.97, box: [20, 200, 280, 225] },
      { text: "West Bengal", score: 0.97, box: [20, 230, 280, 255] },
      { text: "Mob: 9830011223", score: 0.97, box: [20, 260, 280, 285] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Ananya Chatterjee");
    expect(res.pinCode).toBe("700144");
    expect(res.city).toBe("Kolkata");
    expect(res.state).toBe("West Bengal");
    expect(res.receiverPhone).toBe("9830011223");
    expect(res.needsReview).toBe(true);
  });

  test("Case A: preserves low-confidence (0.49) sender heading boundary so sender phone does not leak", () => {
    const lines: OCRLine[] = [
      { text: "To: Example Store", score: 0.99, box: [10, 10, 330, 40] },
      { text: "12 Sample Road, Mumbai 400001", score: 0.99, box: [10, 55, 330, 85] },
      { text: "From:", score: 0.49, box: [10, 110, 120, 140] },
      { text: "Demo Sender", score: 0.98, box: [10, 155, 240, 185] },
      { text: "Mobile: 9876543210", score: 0.99, box: [10, 200, 330, 230] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverPhone).toBeNull();
    expect(res.senderPhoneExcluded).toBe(true);
    expect(res.senderPhoneDetected).toBe("9876543210");
    expect(res.needsReview).toBe(true);
  });

  test("Case B: excludes contextual sender heading variants (Dispatch Address, Shipped From, Return Address, Pickup Address, Origin Address)", () => {
    for (const heading of [
      "Dispatch Address:",
      "Shipped From:",
      "Return Address:",
      "Pickup Address:",
      "Origin Address:",
    ]) {
      const lines = makeLines([
        "To: Example Store",
        "12 Sample Road, Mumbai 400001",
        heading,
        "Demo Warehouse",
        "Mob: 9876543210",
      ]);
      const res = parseLabel(lines, [], []);
      expect(res.receiverPhone).toBeNull();
      expect(res.senderPhoneExcluded).toBe(true);
      expect(res.needsReview).toBe(true);
    }
  });

  test("Case C: prevents mergeSameRowPieces from merging adjacent receiver and sender headings", () => {
    const lines: OCRLine[] = [
      { text: "To: Example Store", score: 0.98, box: [10, 20, 220, 45] },
      { text: "From: Demo Sender", score: 0.98, box: [240, 20, 460, 45] },
      { text: "Mumbai 400001", score: 0.98, box: [10, 55, 220, 80] },
      { text: "Mobile: 9876543210", score: 0.99, box: [240, 55, 460, 80] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverPhone).toBeNull();
    expect(res.senderPhoneExcluded).toBe(true);
    expect(res.needsReview).toBe(true);
  });

  test("Sample 08: reconstructs fragmented/tilted receiver address, PIN, city, and multiword state", () => {
    const lines: OCRLine[] = [
      { text: "To: QA Recipient Eight", score: 0.98, box: [20, 20, 260, 46] },
      // Slightly tilted / horizontally split address fragments
      { text: "House", score: 0.97, box: [22, 54, 90, 80] },
      { text: "3, Demo Garden, Indore", score: 0.97, box: [112, 58, 340, 84] },
      { text: "Indore, Madhya Pradesh 452001", score: 0.98, box: [26, 92, 350, 118] },
      { text: "AWB: LLTEST000008", score: 0.99, box: [24, 140, 250, 166] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("QA Recipient Eight");
    expect(res.receiverPhone).toBeNull();
    expect(res.receiverAddress).toContain("House 3, Demo Garden, Indore");
    expect(res.pinCode).toBe("452001");
    expect(res.city).toBe("Indore");
    expect(res.state).toBe("Madhya Pradesh");
    expect(res.awbNumber).toBe("LLTEST000008");
  });

  test("Sample 06: extracts city for 'New Delhi 110001' and reference for 'REF: LLTEST000006'", () => {
    const lines = makeLines([
      "To: QA Recipient Six",
      "14 Connaught Place",
      "New Delhi 110001",
      "REF: LLTEST000006",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.pinCode).toBe("110001");
    expect(res.city).toBe("New Delhi");
    expect(res.state).toBe("New Delhi");
    expect(res.referenceNumber).toBe("LLTEST000006");
  });

  test("calibrates address confidence down when extracted address is a truncated single-word fragment", () => {
    const lines = makeLines([
      "To: Example Store",
      "House",
      "Mumbai 400001",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.fieldConfidence.address).toBeLessThanOrEqual(0.55);
    expect(res.needsReview).toBe(true);
  });
});

describe("Independent Sender Information Extraction", () => {
  test("extracts complete sender and receiver details independently without cross-contamination", () => {
    const lines = makeLines([
      "To: Neha Sample",
      "Flat 12, Palm Residency, Model Road, Pune",
      "Maharashtra 411045",
      "Mobile: 9000000137",
      "From: Demo Dispatch Warehouse",
      "Plot 8, Sample Industrial Park, Mumbai",
      "Maharashtra 400001",
      "Mobile: 9000000138",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Neha Sample");
    expect(res.receiverPhone).toBe("9000000137");
    expect(res.pinCode).toBe("411045");
    expect(res.city).toBe("Pune");
    expect(res.state).toBe("Maharashtra");

    expect(res.senderName).toBe("Demo Dispatch Warehouse");
    expect(res.senderPhone).toBe("9000000138");
    expect(res.senderPhones).toEqual(["9000000138"]);
    expect(res.senderAddress).toContain("Plot 8, Sample Industrial Park");
    expect(res.senderPinCode).toBe("400001");
    expect(res.senderCity).toBe("Mumbai");
    expect(res.senderState).toBe("Maharashtra");
    expect(res.senderExtractionCompleteness).toBe(1);
    expect(res.senderNeedsReview).toBe(false);
  });

  test("sender-only phone populates senderPhone while keeping receiverPhone null", () => {
    const lines = makeLines([
      "To: Example Store",
      "12 Sample Road, Mumbai 400001",
      "From: Demo Sender",
      "Mobile: 9876543210",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.receiverPhone).toBeNull();
    expect(res.senderPhoneExcluded).toBe(true);
    expect(res.senderPhone).toBe("9876543210");
    expect(res.senderName).toBe("Demo Sender");
  });

  test("receiver-only phone & missing sender block returns null sender fields", () => {
    const lines = makeLines([
      "To: Example Store",
      "12 Sample Road, Mumbai 400001",
      "Mobile: 9123456789",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.receiverPhone).toBe("9123456789");
    expect(res.senderName).toBeNull();
    expect(res.senderPhone).toBeNull();
    expect(res.senderPhones).toEqual([]);
    expect(res.senderNeedsReview).toBe(true);
  });

  test("extracts multiple sender and receiver phones independently in reversed block order", () => {
    const lines = makeLines([
      "Dispatch Address: Central Hub",
      "Sector 5, Noida 201301",
      "Uttar Pradesh",
      "Mob: 9811111111 / +91 98222-22222",
      "To: Horizon Retail",
      "MG Road, Bengaluru 560001",
      "Karnataka",
      "Mob: 9833333333, 9844444444",
    ]);
    const res = parseLabel(lines, [], []);
    expect(res.senderPhones).toEqual(["9811111111", "9822222222"]);
    expect(res.senderPinCode).toBe("201301");
    expect(res.senderState).toBe("Uttar Pradesh");
    expect(res.receiverPhones).toEqual(["9833333333", "9844444444"]);
    expect(res.pinCode).toBe("560001");
    expect(res.state).toBe("Karnataka");
  });

  test("side-by-side columns extract separate sender & receiver while excluding Buyer and Courier", () => {
    const lines: OCRLine[] = [
      { text: "Consignee (Ship to)", score: 0.98, box: [10, 20, 240, 45] },
      { text: "Beta Logistics", score: 0.98, box: [10, 50, 240, 75] },
      { text: "Indore 452001", score: 0.98, box: [10, 80, 240, 105] },
      { text: "Sender: Alpha Hub", score: 0.98, box: [320, 20, 560, 45] },
      { text: "Jaipur 302001", score: 0.98, box: [320, 50, 560, 75] },
      { text: "Mob: 9829012345", score: 0.98, box: [320, 80, 560, 105] },
      { text: "Buyer (Bill to)", score: 0.98, box: [10, 160, 240, 185] },
      { text: "Third Party Billing", score: 0.98, box: [10, 190, 240, 215] },
      { text: "Mob: 9899999999", score: 0.98, box: [10, 220, 240, 245] },
      { text: "Shree Tirupati Courier M: 9777777777", score: 0.98, box: [320, 160, 560, 185] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Beta Logistics");
    expect(res.receiverPhone).toBeNull();
    expect(res.pinCode).toBe("452001");
    expect(res.senderName).toBe("Alpha Hub");
    expect(res.senderPhone).toBe("9829012345");
    expect(res.senderPinCode).toBe("302001");
    expect(res.receiverPhones).not.toContain("9899999999");
    expect(res.senderPhones).not.toContain("9899999999");
    expect(res.senderPhones).not.toContain("9777777777");
  });
});

describe("Semantic Validation & Geographic Refinement", () => {
  test("preserves Model Road, Near Model School, and Pharmacy without stripping Mo/Ph prefixes", () => {
    const lines: OCRLine[] = [
      { text: "SHIP TO:", score: 0.99, box: [120, 640, 340, 690] },
      { text: "Asha Demo", score: 0.99, box: [120, 700, 420, 750] },
      { text: "Flat 12, Model Road, Near Model School", score: 0.99, box: [120, 760, 640, 805] },
      { text: "Pharmacy Lane, Pune", score: 0.99, box: [120, 810, 520, 855] },
      { text: "Maharashtra 411045", score: 0.99, box: [120, 860, 540, 905] },
      { text: "Mobile: 9000000137", score: 0.99, box: [120, 910, 560, 955] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Asha Demo");
    expect(res.receiverAddress).toContain("Model Road");
    expect(res.receiverAddress).toContain("Near Model School");
    expect(res.receiverAddress).toContain("Pharmacy Lane");
    expect(res.city).toBe("Pune");
    expect(res.state).toBe("Maharashtra");
    expect(res.pinCode).toBe("411045");
    expect(res.cityStateVerified).toBe(true);
  });

  test("excludes COD: INR 749, HUB: BPL-02, and SAMPLE / NOT FOR SHIPMENT from names and addresses", () => {
    const lines: OCRLine[] = [
      { text: "AWB: 843200000248", score: 0.99, box: [295, 551, 799, 605] },
      { text: "COD: INR 749", score: 0.99, box: [148, 643, 521, 706] },
      { text: "HUB: BPL-02", score: 0.99, box: [626, 653, 928, 712] },
      { text: "SHIP TO", score: 0.99, box: [135, 752, 305, 797] },
      { text: "Test Buyer Riya", score: 0.94, box: [142, 802, 465, 862] },
      { text: "House 21, Demo Colony", score: 0.98, box: [134, 856, 585, 913] },
      { text: "Near Model School", score: 0.98, box: [136, 907, 488, 955] },
      { text: "Bhopal, Madhya Pradesh 462016", score: 1.0, box: [134, 953, 733, 1014] },
      { text: "RETURN TO:", score: 0.99, box: [138, 1060, 411, 1105] },
      { text: "Demo Dispatch Hub", score: 0.98, box: [139, 1110, 620, 1155] },
      { text: "Plot 8, Industrial Park", score: 0.99, box: [140, 1160, 660, 1205] },
      { text: "Mumbai, Maharashtra 400072", score: 0.99, box: [141, 1210, 690, 1255] },
      { text: "Contact: 9000000138", score: 0.99, box: [143, 1260, 576, 1305] },
      { text: "SAMPLE / NOT FOR SHIPMENT", score: 0.99, box: [264, 1315, 846, 1360] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Test Buyer Riya");
    expect(res.receiverName).not.toContain("COD");
    expect(res.receiverAddress).not.toContain("HUB");
    expect(res.receiverAddress).toContain("Near Model School");
    expect(res.receiverPhone).toBeNull();
    expect(res.senderName).toBe("Demo Dispatch Hub");
    expect(res.senderAddress).not.toContain("SAMPLE");
    expect(res.senderAddress).not.toContain("NOT FOR SHIPMENT");
    expect(res.senderPhone).toBe("9000000138");
  });

  test("reconstructs tilted/fragmented Indore, Madhya Pradesh 452010 row without extracting Pradesh as city", () => {
    const lines: OCRLine[] = [
      { text: "DISPATCH ADDRESS", score: 0.99, box: [124, 1070, 535, 1118] },
      { text: "Sample Retail Hub", score: 0.99, box: [122, 1120, 486, 1185] },
      { text: "Plot 5, Example Market", score: 1.0, box: [120, 1176, 541, 1236] },
      { text: "Indore,", score: 1.0, box: [120, 1237, 256, 1282] },
      { text: "Madhya", score: 1.0, box: [255, 1232, 408, 1279] },
      { text: "Pradesh 452010", score: 1.0, box: [403, 1222, 691, 1275] },
      { text: "Mobile: 9000000248", score: 0.99, box: [115, 1280, 498, 1335] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.senderCity).toBe("Indore");
    expect(res.senderState).toBe("Madhya Pradesh");
    expect(res.senderPinCode).toBe("452010");
    expect(res.senderNeedsReview).toBe(false);
  });

  test("flags PIN-city/state conflict and lowers confidence instead of marking Verified", () => {
    const lines: OCRLine[] = [
      { text: "To: Conflict Receiver", score: 0.98, box: [20, 20, 320, 45] },
      { text: "10 Sample Street", score: 0.98, box: [20, 50, 320, 75] },
      { text: "Jaipur, Maharashtra 411045", score: 0.98, box: [20, 80, 320, 105] },
      { text: "Mob: 9811112222", score: 0.98, box: [20, 110, 320, 135] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.cityStateVerified).toBe(false);
    expect(res.needsReview).toBe(true);
    expect(res.fieldConfidence.city).toBeLessThanOrEqual(0.55);
    expect(res.reviewReasons.some((r) => r.includes("does not match PIN 411045"))).toBe(true);
  });

  test("Sample 05 actual OCR: excludes branding header and packing label banner from unlabelled receiver", () => {
    const lines: OCRLine[] = [
      { text: "DEMO PAPER CO.", score: 0.996, box: [45, 35, 448, 78] },
      { text: "PACKING LABEL | SAMPLE", score: 0.995, box: [45, 94, 289, 117] },
      { text: "QA Recipient Five", score: 0.998, box: [71, 226, 370, 267] },
      { text: "Flat 4, Demo Residency", score: 0.99, box: [67, 286, 474, 330] },
      { text: "Near Sample Park", score: 0.995, box: [69, 349, 377, 390] },
      { text: "Kolkata 700019", score: 1.0, box: [70, 412, 337, 450] },
      { text: "West Bengal", score: 0.995, box: [70, 474, 285, 516] },
      { text: "Mobile: +91 90000 00055", score: 0.989, box: [70, 535, 514, 571] },
      { text: "REF: QA-000005", score: 0.994, box: [69, 722, 282, 752] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("QA Recipient Five");
    expect(res.receiverPhone).toBe("9000000055");
    expect(res.receiverAddress).toBe("Flat 4, Demo Residency, Near Sample Park, Kolkata, West Bengal");
    expect(res.pinCode).toBe("700019");
    expect(res.city).toBe("Kolkata");
    expect(res.state).toBe("West Bengal");
    expect(res.awbNumber).toBeNull();
    expect(res.referenceNumber).toBe("QA-000005");
    expect(res.senderName).toBeNull();
    expect(res.needsReview).toBe(true);
  });

  test("Sample 07 actual OCR: extracts AWB on next line after AWB / TRACKING:", () => {
    const lines: OCRLine[] = [
      { text: "WAYBILL", score: 1.0, box: [32, 29, 218, 63] },
      { text: "SYNTHETIC QA LABEL | NOT FOR SHIPPING", score: 0.988, box: [32, 77, 416, 100] },
      { text: "RECEIVER:", score: 1.0, box: [43, 152, 230, 186] },
      { text: "Test Recipient Seven", score: 0.975, box: [42, 210, 356, 246] },
      { text: "Plot 12, Example Layout", score: 0.995, box: [40, 257, 413, 298] },
      { text: "Patna, Bihar 800001", score: 0.999, box: [45, 311, 350, 340] },
      { text: "AWB / TRACKING:", score: 0.998, box: [45, 462, 321, 493] },
      { text: "9000000077", score: 1.0, box: [45, 523, 316, 564] },
      { text: "NO CONTACT NUMBER PRINTED", score: 0.984, box: [45, 680, 396, 707] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverPhone).toBeNull();
    expect(res.awbNumber).toBe("9000000077");
    expect(res.referenceNumber).toBeNull();
    expect(res.needsReview).toBe(true);
  });

  test("Sample 08 actual OCR: preserves House 3, full sender name Sample Distribution Office, and rejects Distribution Office as city", () => {
    const lines: OCRLine[] = [
      { text: "PARCEL", score: 1.0, box: [75, 29, 249, 75] },
      { text: "SHIPPING", score: 1.0, box: [243, 38, 460, 86] },
      { text: "SYNTHETIC QA LABEL | NOT FOR SHIPPING", score: 0.997, box: [69, 76, 464, 123] },
      { text: "SHIP", score: 1.0, box: [82, 154, 176, 191] },
      { text: "TO:", score: 1.0, box: [171, 155, 249, 197] },
      { text: "QA Recipient Eight", score: 0.999, box: [76, 210, 378, 266] },
      { text: "House", score: 1.0, box: [74, 259, 189, 300] },
      { text: "3,", score: 0.982, box: [175, 266, 227, 300] },
      { text: "Demo", score: 1.0, box: [214, 267, 324, 306] },
      { text: "Garden", score: 1.0, box: [319, 271, 444, 314] },
      { text: "Indore, Madhya", score: 1.0, box: [71, 305, 325, 358] },
      { text: "Pradesh 452001", score: 0.997, box: [319, 318, 581, 371] },
      { text: "FROM:", score: 1.0, box: [65, 454, 192, 499] },
      { text: "Sample", score: 1.0, box: [60, 515, 192, 562] },
      { text: "Distribution Office", score: 0.998, box: [170, 520, 476, 575] },
      { text: "Warehouse", score: 1.0, box: [59, 564, 245, 609] },
      { text: "6, Model Road", score: 0.978, box: [235, 572, 471, 622] },
      { text: "Mobile:", score: 0.999, box: [56, 613, 184, 655] },
      { text: "9000000088", score: 0.963, box: [173, 619, 382, 666] },
      { text: "AWB: LLTEST000008", score: 0.983, box: [45, 839, 327, 883] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("QA Recipient Eight");
    expect(res.receiverAddress).toBe("House 3, Demo Garden, Indore, Madhya Pradesh");
    expect(res.pinCode).toBe("452001");
    expect(res.city).toBe("Indore");
    expect(res.state).toBe("Madhya Pradesh");
    expect(res.receiverPhone).toBeNull();
    expect(res.senderName).toBe("Sample Distribution Office");
    expect(res.senderPhone).toBe("9000000088");
    expect(res.senderAddress).toBe("Warehouse 6, Model Road");
    expect(res.senderCity).toBeNull();
    expect(res.senderState).toBeNull();
    expect(res.senderPinCode).toBeNull();
    expect(res.awbNumber).toBe("LLTEST000008");
  });
});

describe("Canonical Test Lab Fixtures", () => {
  for (const tc of canonicalFixtures as Array<{
    id: string;
    title: string;
    expectedReceiverPhone: string | null;
    expectedSenderExcluded: boolean;
    expectedNeedsReview: boolean;
    lines: OCRLine[];
    barcodes: Array<{ value: string }>;
  }>) {
    test(`${tc.id}: ${tc.title}`, () => {
      const res = parseLabel(tc.lines, tc.barcodes, []);
      expect(res.receiverPhone).toBe(tc.expectedReceiverPhone);
      expect(res.needsReview).toBe(tc.expectedNeedsReview);
      if (tc.expectedSenderExcluded) {
        expect(res.senderPhoneExcluded).toBe(true);
      }
    });
  }
});

describe("Offline Indian Postal Directory Validation", () => {
  test("verifies city/state against full offline postal directory without fabrication", () => {
    const verifiedRes = parseLabel(
      [
        { text: "To: Surat Demo Traders", score: 0.99, box: [10, 10, 320, 35] },
        { text: "Unit 12, Ring Road", score: 0.99, box: [10, 45, 320, 70] },
        { text: "Surat, Gujarat 395003", score: 0.99, box: [10, 80, 320, 105] },
        { text: "Mob: 9811112222", score: 0.99, box: [10, 115, 320, 140] },
      ],
      [],
      []
    );
    expect(verifiedRes.cityStateVerified).toBe(true);
    expect(verifiedRes.needsReview).toBe(false);

    // Multi-locality PIN 721301 without printed city/state must NOT fabricate values
    const missingGeoRes = parseLabel(
      [
        { text: "To: Kharagpur Demo Unit", score: 0.99, box: [10, 10, 320, 35] },
        { text: "Plot 4, Industrial Park", score: 0.99, box: [10, 45, 320, 70] },
        { text: "PIN: 721301", score: 0.99, box: [10, 80, 320, 105] },
        { text: "Mob: 9811112222", score: 0.99, box: [10, 115, 320, 140] },
      ],
      [],
      []
    );
    expect(missingGeoRes.pinCode).toBe("721301");
    expect(missingGeoRes.city).toBeNull();
    expect(missingGeoRes.state).toBeNull();
    expect(missingGeoRes.cityStateVerified).toBe(false);
    expect(missingGeoRes.needsReview).toBe(true);
  });
});

describe("Generalization: Headings, Same-Line Name+Phone, Tables & International Phones", () => {
  test("supports Reciever typo, Dropoff/Pickup, Seller, and Delivery Address headings", () => {
    const lines: OCRLine[] = [
      { text: "Pickup Address:", score: 0.98, box: [10, 10, 320, 35] },
      { text: "Seller Hub Logistics", score: 0.98, box: [10, 45, 320, 70] },
      { text: "Plot 9, Industrial Area, Jaipur, Rajasthan 302001", score: 0.98, box: [10, 80, 420, 105] },
      { text: "Contact: 9829011111", score: 0.98, box: [10, 115, 320, 140] },
      { text: "Reciever / Dropoff Address:", score: 0.98, box: [10, 180, 320, 205] },
      { text: "Meera Nair", score: 0.98, box: [10, 215, 320, 240] },
      { text: "Flat 5, Green Park, Kochi, Kerala 682001", score: 0.98, box: [10, 250, 420, 275] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.senderName).toBe("Seller Hub Logistics");
    expect(res.senderPhone).toBe("9829011111");
    expect(res.receiverName).toBe("Meera Nair");
    expect(res.receiverPhone).toBeNull();
    expect(res.senderPhoneExcluded).toBe(true);
    expect(res.pinCode).toBe("682001");
  });

  test("separates name and phone on the same line without losing name", () => {
    const lines: OCRLine[] = [
      { text: "Delivery Address:", score: 0.99, box: [10, 10, 320, 35] },
      { text: "Rahul Sharma (9876543210)", score: 0.99, box: [10, 45, 360, 70] },
      { text: "14 MG Road, Bengaluru, Karnataka 560001", score: 0.99, box: [10, 80, 420, 105] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Rahul Sharma");
    expect(res.receiverPhone).toBe("9876543210");
    expect(res.cityStateVerified).toBe(true);
  });

  test("excludes product tables, prices, schedules, weights, and routing codes from names/addresses", () => {
    const lines: OCRLine[] = [
      { text: "Shipping Address:", score: 0.99, box: [10, 10, 320, 35] },
      { text: "Ananya Verma M: 9811122233", score: 0.99, box: [10, 45, 360, 70] },
      { text: "House 8, Sector 15, Gurugram, Haryana 122001", score: 0.99, box: [10, 80, 440, 105] },
      { text: "Expected Delivery: 24-12-2026", score: 0.99, box: [10, 120, 360, 145] },
      { text: "Zone: NCR-04", score: 0.99, box: [10, 155, 220, 180] },
      { text: "1 x Cotton Kurta", score: 0.99, box: [10, 190, 260, 215] },
      { text: "MRP: INR 1299", score: 0.99, box: [10, 225, 240, 250] },
      { text: "0.5 kg", score: 0.99, box: [10, 260, 180, 285] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Ananya Verma");
    expect(res.receiverPhone).toBe("9811122233");
    expect(res.receiverAddress).toBe("House 8, Sector 15, Gurugram, Haryana");
    expect(res.receiverAddress).not.toContain("Kurta");
    expect(res.receiverAddress).not.toContain("NCR-04");
    expect(res.receiverAddress).not.toContain("1299");
  });

  test("rejects unsupported international phones without assigning as Indian mobile", () => {
    const lines: OCRLine[] = [
      { text: "To: Global Buyer", score: 0.99, box: [10, 10, 320, 35] },
      { text: "10 Park Street, Kolkata, West Bengal 700019", score: 0.99, box: [10, 45, 420, 70] },
      { text: "Tel: +44 7911 123456", score: 0.99, box: [10, 80, 340, 105] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverPhone).toBeNull();
    expect(res.receiverAddress).not.toContain("7911");
    expect(res.needsReview).toBe(true);
    expect(res.reviewReasons.some((r) => r.includes("Unsupported international phone"))).toBe(true);
  });

  test("extracts inline NAME, CITY, STATE, PIN, LANDMARK captions and normalizes Orissa -> Odisha", () => {
    const lines: OCRLine[] = [
      { text: "Site Contact Person:", score: 0.99, box: [10, 10, 300, 35] },
      { text: "Name : Sample Person, Landmark: Near Temple", score: 0.99, box: [10, 45, 420, 70] },
      { text: "Plot 12, Sample Nagar", score: 0.99, box: [10, 80, 320, 105] },
      { text: "City: Cuttack, State: Orissa, Pin: 753001", score: 0.99, box: [10, 115, 440, 140] },
      { text: "Contact Number: +91 98111 00099", score: 0.99, box: [10, 150, 360, 175] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Sample Person");
    expect(res.receiverAddress).not.toContain("Name :");
    expect(res.city).toBe("Cuttack");
    expect(res.state).toBe("Odisha");
    expect(res.pinCode).toBe("753001");
    expect(res.receiverPhone).toBe("9811100099");
  });

  test("never selects address lines, state names, or routing codes as name, and expands MP/MH with PIN", () => {
    const lines: OCRLine[] = [
      { text: "DEL", score: 0.99, box: [10, 10, 100, 35] },
      { text: "(By Air)", score: 0.99, box: [10, 40, 140, 65] },
      { text: "To:", score: 0.99, box: [10, 80, 80, 105] },
      { text: "4th Floor, Block 3b", score: 0.99, box: [10, 115, 320, 140] },
      { text: "Indore, MP 452016", score: 0.99, box: [10, 150, 320, 175] },
      { text: "Pin code — 452016", score: 0.99, box: [10, 185, 280, 210] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBeNull();
    expect(res.city).toBe("Indore");
    expect(res.state).toBe("Madhya Pradesh");
    expect(res.pinCode).toBe("452016");
    expect(res.needsReview).toBe(true);
  });

  test("separates semantic fieldConfidence from raw OCR score", () => {
    const lines: OCRLine[] = [
      { text: "To: Example Store", score: 0.99, box: [10, 10, 320, 35] },
      { text: "12 Sample Road", score: 0.99, box: [10, 45, 320, 70] },
      { text: "Pune, Maharashtra 411045", score: 0.99, box: [10, 80, 360, 105] },
      { text: "Mob: 9811112222", score: 0.99, box: [10, 115, 320, 140] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.ocrConfidence).toBe(0.99);
    expect(res.fieldConfidence.name).toBeLessThan(0.95);
    expect(res.fieldConfidence.phone).toBeLessThanOrEqual(0.99);
  });

  test("recognizes Customer Address and If undelivered return to with right-column courier metadata", () => {
    const lines: OCRLine[] = [
      { text: "Customer Address", score: 0.98, box: [20, 20, 220, 45] },
      { text: "Nikhil Joshi", score: 0.98, box: [20, 52, 200, 76] },
      { text: "Flat 9B, Palm Residency", score: 0.97, box: [20, 84, 300, 108] },
      { text: "Bhopal, Madhya Pradesh 462016", score: 0.98, box: [20, 116, 360, 140] },
      { text: "Bhopal, Madhya Pradesh", score: 0.95, box: [20, 146, 260, 170] },
      { text: "If undelivered, return to:", score: 0.97, box: [20, 220, 280, 244] },
      { text: "Apex Fulfillment Center", score: 0.98, box: [20, 252, 290, 276] },
      { text: "Plot 12, Industrial Area, Indore", score: 0.97, box: [20, 284, 360, 308] },
      { text: "Indore, Madhya Pradesh 452010", score: 0.98, box: [20, 316, 350, 340] },
      { text: "BOM/BPL/04", score: 0.99, box: [460, 40, 620, 66] },
      { text: "Pickup Date: 24-Dec-2026", score: 0.98, box: [460, 80, 700, 104] },
      { text: "AWB: VL0098123456", score: 0.99, box: [460, 120, 680, 146] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Nikhil Joshi");
    expect(res.receiverPhone).toBeNull();
    expect(res.pinCode).toBe("462016");
    expect(res.city).toBe("Bhopal");
    expect(res.state).toBe("Madhya Pradesh");
    expect(res.receiverAddress).not.toContain("BOM/BPL/04");
    expect(res.receiverAddress).not.toContain("Pickup Date");
    // No duplicated Bhopal, Madhya Pradesh
    expect(res.receiverAddress?.match(/Bhopal,\s*Madhya Pradesh/gi)?.length ?? 0).toBe(1);
    expect(res.senderName).toBe("Apex Fulfillment Center");
    expect(res.senderPinCode).toBe("452010");
    expect(res.awbNumber).toBe("VL0098123456");
    expect(res.needsReview).toBe(true);
  });

  test("handles In case of non-delivery return to and Recipient Address without selecting headings as names", () => {
    const lines: OCRLine[] = [
      { text: "Recipient Address:", score: 0.97, box: [20, 20, 230, 45] },
      { text: "Ritu Sharma", score: 0.98, box: [20, 52, 190, 76] },
      { text: "22 MG Road, Camp", score: 0.97, box: [20, 84, 260, 108] },
      { text: "Pune, Maharashtra 411001", score: 0.98, box: [20, 116, 320, 140] },
      { text: "Mob: 9822011223", score: 0.98, box: [20, 148, 220, 172] },
      { text: "In case of non-delivery, return to", score: 0.96, box: [20, 220, 360, 244] },
      { text: "Deccan Warehouse", score: 0.97, box: [20, 252, 240, 276] },
      { text: "Hyderabad 500001", score: 0.97, box: [20, 284, 220, 308] },
    ];
    const res = parseLabel(lines, [], []);
    expect(res.receiverName).toBe("Ritu Sharma");
    expect(res.receiverPhone).toBe("9822011223");
    expect(res.senderName).toBe("Deccan Warehouse");
    expect(res.senderPinCode).toBe("500001");
  });
});
