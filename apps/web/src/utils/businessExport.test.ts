import { describe, expect, test } from "bun:test";
import { parseLabel } from "../../../../server/src/modules/label-scan/domain/parse-label";
import {
  buildBusinessCsv,
  buildBusinessExport,
  formatPartyCopyText,
  sanitizeCsvCell,
} from "./businessExport";

describe("Business Export Schema & CSV Injection Protection", () => {
  const sampleLines = [
    { text: "SHIP TO:", score: 0.99, box: [10, 10, 120, 35] as [number, number, number, number] },
    { text: "Test Buyer Riya", score: 0.99, box: [10, 40, 220, 65] as [number, number, number, number] },
    { text: "House 21, Demo Colony", score: 0.98, box: [10, 70, 320, 95] as [number, number, number, number] },
    { text: "Bhopal, Madhya Pradesh 462016", score: 0.99, box: [10, 100, 360, 125] as [number, number, number, number] },
    { text: "FROM:", score: 0.99, box: [10, 160, 120, 185] as [number, number, number, number] },
    { text: "Sample Retail Hub", score: 0.99, box: [10, 190, 240, 215] as [number, number, number, number] },
    { text: "Plot 5, Indore, Madhya Pradesh 452010", score: 0.99, box: [10, 220, 380, 245] as [number, number, number, number] },
    { text: "Mobile: 9000000248", score: 0.98, box: [10, 250, 240, 275] as [number, number, number, number] },
    { text: "AWB: 843200000248", score: 0.99, box: [10, 300, 240, 325] as [number, number, number, number] },
  ];

  test("uses explicit allowlist, preserves nulls, reflects manual edits, and excludes OCR/Base64/debug fields", () => {
    const parsed = parseLabel(sampleLines, [], []);
    const payload = buildBusinessExport(
      parsed,
      {
        name: "Test Buyer Riya",
        phone: "9811122233", // manually corrected
        landline: "",
        address: parsed.receiverAddress ?? "",
        city: parsed.city ?? "",
        pinCode: parsed.pinCode ?? "",
        state: parsed.state ?? "",
        country: "",
      },
      {
        name: parsed.senderName ?? "",
        phone: parsed.senderPhone ?? "",
        landline: "",
        address: parsed.senderAddress ?? "",
        city: parsed.senderCity ?? "",
        pinCode: parsed.senderPinCode ?? "",
        state: parsed.senderState ?? "",
        country: "",
      },
      parsed.awbNumber ?? "",
      ""
    );

    expect(payload.receiver.phone).toBe("9811122233");
    expect(payload.receiver.landlinePhone).toBeNull();
    expect(payload.receiver.country).toBeNull();
    expect(payload.shipment.referenceNumber).toBeNull();
    expect(payload.reviewStatus.manuallyEdited).toBe(true);
    // Manually edited state must NOT flip needsReview to false
    expect(payload.reviewStatus.needsReview).toBe(true);

    const jsonStr = JSON.stringify(payload);
    expect(jsonStr).not.toContain("uprightImageDataUrl");
    expect(jsonStr).not.toContain("decisionTrace");
    expect(jsonStr).not.toContain("fieldBoxes");
    expect(jsonStr).not.toContain("blocks");
  });

  test("protects CSV cells against spreadsheet formula injection", () => {
    expect(sanitizeCsvCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(sanitizeCsvCell("+1234567890")).toBe("'+1234567890");
    expect(sanitizeCsvCell("-100")).toBe("'-100");
    expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");

    const parsed = parseLabel(sampleLines, [], []);
    const payload = buildBusinessExport(
      parsed,
      {
        name: "=HYPERLINK(\"http://bad.example\",\"Click\")",
        phone: "",
        landline: "",
        address: "House 21, Demo Colony",
        city: "Bhopal",
        pinCode: "462016",
        state: "Madhya Pradesh",
        country: "",
      },
      {
        name: "Sample Retail Hub",
        phone: "9000000248",
        landline: "",
        address: "Plot 5, Indore",
        city: "Indore",
        pinCode: "452010",
        state: "Madhya Pradesh",
        country: "",
      },
      "843200000248",
      ""
    );
    const csv = buildBusinessCsv(payload);
    expect(csv).toContain("\"'=HYPERLINK(");
  });

  test("formats party copy text cleanly from corrected values", () => {
    const text = formatPartyCopyText(
      {
        name: "Asha Demo",
        phone: "9811100099",
        landline: "",
        address: "Flat 4, Model Road",
        city: "Pune",
        pinCode: "411045",
        state: "Maharashtra",
        country: "India",
      },
      ["9811100088"]
    );
    expect(text).toContain("Name: Asha Demo");
    expect(text).toContain("Alternate Phones: 9811100088");
    expect(text).toContain("Pune, Maharashtra, 411045");
  });
});
