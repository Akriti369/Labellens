import { useState } from "react";
import { Play, CheckCircle2, XCircle } from "lucide-react";
import type { OCRLine, ParsedLabelResult } from "../types";

interface SyntheticCase {
  id: string;
  title: string;
  description: string;
  expectedReceiverPhone: string | null;
  expectedNeedsReview: boolean;
  lines: OCRLine[];
  barcodes: Array<{ value: string }>;
}

const SYNTHETIC_CASES: SyntheticCase[] = [
  {
    id: "page8-from",
    title: "Only sender has a phone (From:)",
    description: "Page 8 synthetic repro: Receiver phone missing; From: has Mobile: 9876543210.",
    expectedReceiverPhone: null,
    expectedNeedsReview: true,
    lines: [
      { text: "To: Example Store", score: 0.99, box: [10, 10, 330, 40] },
      { text: "12 Sample Road", score: 0.99, box: [10, 55, 330, 85] },
      { text: "Mumbai 400001", score: 0.99, box: [10, 100, 330, 130] },
      { text: "From:", score: 0.99, box: [10, 145, 330, 175] },
      { text: "Demo Sender", score: 0.99, box: [10, 190, 330, 220] },
      { text: "Mobile: 9876543210", score: 0.99, box: [10, 235, 330, 265] },
    ],
    barcodes: [],
  },
  {
    id: "sender-variant",
    title: "Sender heading variant (Sender: / Return To:)",
    description: "Sender block uses 'Return To:' heading with a high-confidence mobile.",
    expectedReceiverPhone: null,
    expectedNeedsReview: true,
    lines: [
      { text: "To: Example Store", score: 0.98, box: [10, 10, 330, 40] },
      { text: "Mumbai 400001", score: 0.98, box: [10, 55, 330, 85] },
      { text: "Return To: Central Hub", score: 0.98, box: [10, 110, 330, 140] },
      { text: "Mobile: 9876543210", score: 0.98, box: [10, 155, 330, 185] },
    ],
    barcodes: [],
  },
  {
    id: "both-receiver-above",
    title: "Both have phones (Receiver above Sender)",
    description: "Receiver phone is above Sender phone; must not be overwritten by lower line.",
    expectedReceiverPhone: "9123456789",
    expectedNeedsReview: false,
    lines: [
      { text: "To: Example Store", score: 0.99, box: [10, 10, 330, 40] },
      { text: "Mumbai 400001", score: 0.99, box: [10, 55, 330, 85] },
      { text: "Phone: 9123456789", score: 0.99, box: [10, 100, 330, 130] },
      { text: "From: Demo Sender", score: 0.99, box: [10, 155, 330, 185] },
      { text: "Mobile: 9876543210", score: 0.99, box: [10, 200, 330, 230] },
    ],
    barcodes: [],
  },
  {
    id: "both-sender-above",
    title: "Both have phones (Sender above Receiver)",
    description: "Reversed block order: Sender appears above Receiver.",
    expectedReceiverPhone: "9123456789",
    expectedNeedsReview: false,
    lines: [
      { text: "From: Demo Sender", score: 0.99, box: [10, 10, 330, 40] },
      { text: "Mobile: 9876543210", score: 0.99, box: [10, 55, 330, 85] },
      { text: "To: Example Store", score: 0.99, box: [10, 110, 330, 140] },
      { text: "Mumbai 400001", score: 0.99, box: [10, 155, 330, 185] },
      { text: "Phone: 9123456789", score: 0.99, box: [10, 200, 330, 230] },
    ],
    barcodes: [],
  },
  {
    id: "side-by-side",
    title: "Side-by-side address blocks",
    description: "Consignee on left without phone; Sender on right with phone.",
    expectedReceiverPhone: null,
    expectedNeedsReview: true,
    lines: [
      { text: "Consignee (Ship to)", score: 0.98, box: [10, 20, 260, 45] },
      { text: "Example Logistics Pvt Ltd", score: 0.98, box: [10, 50, 260, 75] },
      { text: "Delhi 110077", score: 0.98, box: [10, 80, 260, 105] },
      { text: "Sender: Demo Hub", score: 0.98, box: [340, 20, 620, 45] },
      { text: "Contact: +91-7604014592", score: 0.98, box: [340, 50, 620, 75] },
    ],
    barcodes: [],
  },
  {
    id: "separate-line",
    title: "Only receiver has a phone (separate line)",
    description: "Phone number appears on the line below 'Mobile:'.",
    expectedReceiverPhone: "9774169401",
    expectedNeedsReview: false,
    lines: [
      { text: "To: North East Traders", score: 0.98, box: [10, 10, 330, 40] },
      { text: "Imphal 795001", score: 0.98, box: [10, 55, 330, 85] },
      { text: "Mobile:", score: 0.98, box: [10, 100, 330, 130] },
      { text: "+91 97741 69401", score: 0.98, box: [10, 145, 330, 175] },
    ],
    barcodes: [],
  },
  {
    id: "awb-resembling-mobile",
    title: "No phone — AWB resembling mobile",
    description: "10-digit AWB starting with 9 must never be substituted.",
    expectedReceiverPhone: null,
    expectedNeedsReview: true,
    lines: [
      { text: "To: Example Store", score: 0.99, box: [10, 10, 330, 40] },
      { text: "Mumbai 400001", score: 0.99, box: [10, 55, 330, 85] },
      { text: "AWB: 9876543210", score: 0.99, box: [10, 100, 330, 130] },
    ],
    barcodes: [{ value: "9876543210" }],
  },
  {
    id: "low-confidence",
    title: "Low-confidence receiver phone (0.72)",
    description: "Extracted from receiver block but flagged for manual review.",
    expectedReceiverPhone: "9876543210",
    expectedNeedsReview: true,
    lines: [
      { text: "To: Example Store", score: 0.97, box: [10, 10, 330, 40] },
      { text: "Mumbai 400001", score: 0.97, box: [10, 55, 330, 85] },
      { text: "Mobile: 9876543210", score: 0.72, box: [10, 100, 330, 130] },
    ],
    barcodes: [],
  },
];

interface CaseRunResult {
  improved: ParsedLabelResult;
  baseline: ParsedLabelResult;
}

export function TestLab() {
  const [results, setResults] = useState<Record<string, CaseRunResult>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runAllCases() {
    setRunning(true);
    setError(null);
    const next: Record<string, CaseRunResult> = {};
    try {
      for (const tc of SYNTHETIC_CASES) {
        const resp = await fetch("/api/test-lab/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: tc.lines, barcodes: tc.barcodes }),
        });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} running case ${tc.id}`);
        }
        next[tc.id] = (await resp.json()) as CaseRunResult;
      }
      setResults(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run Test Lab cases.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="container" style={{ padding: "28px 24px 56px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 24 }}>Test Lab — Baseline vs. Layout-Aware Parser</h1>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "var(--text-secondary)" }}>
            Executes synthetic OCR fixtures against the live TypeScript parser via FastAPI → Bun.
          </p>
        </div>
        <button className="btn-primary" onClick={runAllCases} disabled={running}>
          <Play size={15} /> {running ? "Running Suite..." : "Run All Synthetic Cases"}
        </button>
      </div>

      <div
        style={{
          padding: 12,
          borderRadius: 8,
          background: "var(--surface)",
          border: "1px solid var(--border)",
          fontSize: 13,
          color: "var(--text-secondary)",
          marginBottom: 20,
        }}
      >
        <strong>Note:</strong> The &ldquo;Reproduced Baseline&rdquo; column is a{" "}
        <strong>locally reproduced approximation</strong> of the documented failure mode (favoring lower mobile
        numbers without block ownership checks), not the company&apos;s original production implementation.
      </div>

      {error && (
        <div style={{ padding: 12, borderRadius: 8, background: "var(--error-bg)", color: "#991B1B", marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div className="surface-panel" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ background: "var(--surface-muted)", borderBottom: "1px solid var(--border)", textAlign: "left" }}>
              <th style={{ padding: "12px 14px" }}>Synthetic Scenario</th>
              <th style={{ padding: "12px 14px" }}>Expected Phone</th>
              <th style={{ padding: "12px 14px" }}>Reproduced Baseline (Approx.)</th>
              <th style={{ padding: "12px 14px" }}>Improved Parser</th>
              <th style={{ padding: "12px 14px" }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {SYNTHETIC_CASES.map((tc) => {
              const run = results[tc.id];
              const passed =
                run &&
                run.improved.receiverPhone === tc.expectedReceiverPhone &&
                run.improved.needsReview === tc.expectedNeedsReview;

              return (
                <tr key={tc.id} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "12px 14px", maxWidth: 320 }}>
                    <div style={{ fontWeight: 600 }}>{tc.title}</div>
                    <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{tc.description}</div>
                  </td>
                  <td className="mono" style={{ padding: "12px 14px" }}>
                    {tc.expectedReceiverPhone ?? "null"}
                  </td>
                  <td className="mono" style={{ padding: "12px 14px", color: "var(--warning)" }}>
                    {run ? `${run.baseline.receiverPhone ?? "null"} (sure=${String(run.baseline.sure)})` : "—"}
                  </td>
                  <td className="mono" style={{ padding: "12px 14px", color: "var(--navy-primary)", fontWeight: 600 }}>
                    {run
                      ? `${run.improved.receiverPhone ?? "null"} (review=${String(run.improved.needsReview)})`
                      : "—"}
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    {!run ? (
                      <span className="badge badge-neutral">Not run</span>
                    ) : passed ? (
                      <span className="badge badge-ok">
                        <CheckCircle2 size={13} /> PASS
                      </span>
                    ) : (
                      <span className="badge badge-err">
                        <XCircle size={13} /> FAIL
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
