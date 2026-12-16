import { describe, expect, test } from "bun:test";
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
});
