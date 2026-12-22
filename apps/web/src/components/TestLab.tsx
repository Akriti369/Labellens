import { useState } from "react";
import { Play, CheckCircle2, XCircle } from "lucide-react";
import canonicalFixtures from "../../../../data/synthetic/fixtures.json";
import type { OCRLine, ParsedLabelResult } from "../types";

interface SyntheticCase {
  id: string;
  title: string;
  description: string;
  expectedReceiverPhone: string | null;
  expectedSenderExcluded: boolean;
  expectedNeedsReview: boolean;
  lines: OCRLine[];
  barcodes: Array<{ value: string }>;
}

const SYNTHETIC_CASES = canonicalFixtures as SyntheticCase[];

interface CaseRunResult {
  improved: ParsedLabelResult;
  baseline: ParsedLabelResult;
}

function evaluateCase(tc: SyntheticCase, run: CaseRunResult) {
  const { improved } = run;
  const phoneOk = improved.receiverPhone === tc.expectedReceiverPhone;
  const ownershipOk = tc.expectedSenderExcluded
    ? improved.senderPhoneExcluded && improved.receiverPhone === null
    : tc.expectedReceiverPhone !== null
    ? improved.receiverOwnershipConfidence >= 0.8
    : improved.receiverPhone === null;
  const reviewOk = improved.needsReview === tc.expectedNeedsReview;
  const passed = phoneOk && ownershipOk && reviewOk;

  const failureReasons: string[] = [];
  if (!phoneOk) {
    failureReasons.push(
      `Phone mismatch: expected ${tc.expectedReceiverPhone ?? "null"}, got ${improved.receiverPhone ?? "null"}`
    );
  }
  if (!ownershipOk) {
    failureReasons.push(
      tc.expectedSenderExcluded
        ? "Ownership mismatch: sender phone was not explicitly excluded"
        : `Ownership confidence too low (${improved.receiverOwnershipConfidence.toFixed(2)})`
    );
  }
  if (!reviewOk) {
    const reasons = improved.reviewReasons.length > 0 ? `: ${improved.reviewReasons.join("; ")}` : "";
    failureReasons.push(
      `Review flag mismatch: expected ${String(tc.expectedNeedsReview)}, got ${String(improved.needsReview)}${reasons}`
    );
  }

  return { phoneOk, ownershipOk, reviewOk, passed, failureReasons };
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

  const evaluations = SYNTHETIC_CASES.map((tc) => ({
    tc,
    run: results[tc.id],
    evalResult: results[tc.id] ? evaluateCase(tc, results[tc.id]) : null,
  }));

  const executedCount = evaluations.filter((e) => e.evalResult).length;
  const passedCount = evaluations.filter((e) => e.evalResult?.passed).length;
  const phonePassedCount = evaluations.filter((e) => e.evalResult?.phoneOk).length;
  const ownershipPassedCount = evaluations.filter((e) => e.evalResult?.ownershipOk).length;
  const reviewPassedCount = evaluations.filter((e) => e.evalResult?.reviewOk).length;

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
            Canonical synthetic fixtures executed against the live TypeScript parser.
          </p>
        </div>
        <button className="btn-primary" onClick={runAllCases} disabled={running}>
          <Play size={15} /> {running ? "Running Suite..." : "Run Canonical Suite"}
        </button>
      </div>

      {executedCount > 0 && (
        <div
          className="surface-panel"
          style={{
            padding: "12px 16px",
            marginBottom: 16,
            display: "flex",
            gap: 20,
            flexWrap: "wrap",
            fontSize: 13,
          }}
        >
          <span>
            <strong>Overall:</strong>{" "}
            <span className="mono">{passedCount}/{executedCount} passed</span>
          </span>
          <span>
            <strong>Phone Match:</strong>{" "}
            <span className="mono">{phonePassedCount}/{executedCount}</span>
          </span>
          <span>
            <strong>Ownership:</strong>{" "}
            <span className="mono">{ownershipPassedCount}/{executedCount}</span>
          </span>
          <span>
            <strong>Review Validation:</strong>{" "}
            <span className="mono">{reviewPassedCount}/{executedCount}</span>
          </span>
        </div>
      )}

      {error && (
        <div style={{ padding: 12, borderRadius: 8, background: "var(--error-bg)", color: "var(--error)", marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div className="surface-panel" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ background: "var(--surface-muted)", borderBottom: "1px solid var(--border)", textAlign: "left" }}>
              <th style={{ padding: "12px 14px" }}>Scenario</th>
              <th style={{ padding: "12px 14px" }}>Expected</th>
              <th style={{ padding: "12px 14px" }}>Reproduced Baseline (Approx.)</th>
              <th style={{ padding: "12px 14px" }}>Improved Parser</th>
              <th style={{ padding: "12px 14px" }}>Checks</th>
              <th style={{ padding: "12px 14px" }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {evaluations.map(({ tc, run, evalResult }) => (
              <tr key={tc.id} style={{ borderBottom: "1px solid var(--border)", verticalAlign: "top" }}>
                <td style={{ padding: "12px 14px", maxWidth: 280 }}>
                  <div style={{ fontWeight: 600 }}>{tc.title}</div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{tc.description}</div>
                  {evalResult && evalResult.failureReasons.length > 0 && (
                    <div style={{ marginTop: 6, fontSize: 12, color: "var(--error)" }}>
                      {evalResult.failureReasons.join(" | ")}
                    </div>
                  )}
                </td>
                <td className="mono" style={{ padding: "12px 14px", fontSize: 12 }}>
                  <div>phone: {tc.expectedReceiverPhone ?? "null"}</div>
                  <div>review: {String(tc.expectedNeedsReview)}</div>
                </td>
                <td className="mono" style={{ padding: "12px 14px", fontSize: 12, color: "var(--warning)" }}>
                  {run ? (
                    <>
                      <div>phone: {run.baseline.receiverPhone ?? "null"}</div>
                      <div>sure: {String(run.baseline.sure)}</div>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="mono" style={{ padding: "12px 14px", fontSize: 12, color: "var(--navy-primary)" }}>
                  {run ? (
                    <>
                      <div>phone: {run.improved.receiverPhone ?? "null"}</div>
                      <div>review: {String(run.improved.needsReview)}</div>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="mono" style={{ padding: "12px 14px", fontSize: 12 }}>
                  {evalResult ? (
                    <>
                      <div>Phone: {evalResult.phoneOk ? "OK" : "FAIL"}</div>
                      <div>Ownership: {evalResult.ownershipOk ? "OK" : "FAIL"}</div>
                      <div>Review: {evalResult.reviewOk ? "OK" : "FAIL"}</div>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td style={{ padding: "12px 14px" }}>
                  {!evalResult ? (
                    <span className="badge badge-neutral">Not run</span>
                  ) : evalResult.passed ? (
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
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
