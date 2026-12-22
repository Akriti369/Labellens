import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { EvaluationAggregate } from "../types";

export function EvaluationDashboard() {
  const [data, setData] = useState<EvaluationAggregate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadSummary() {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch("/api/evaluation");
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      setData((await resp.json()) as EvaluationAggregate);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load evaluation summary.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSummary();
  }, []);

  const isCachedTiming = (data?.timing?.averageMs ?? 0) < 1000;

  return (
    <div className="container" style={{ padding: "28px 24px 56px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 18,
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 24 }}>Evaluation Summary</h1>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "var(--text-secondary)" }}>
            Verified synthetic ground-truth results and anonymized private dataset extraction coverage.
          </p>
        </div>
        <button className="btn-secondary" onClick={loadSummary} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {loading && <div className="surface-panel" style={{ padding: 24 }}>Loading evaluation metrics...</div>}
      {error && (
        <div style={{ padding: 14, borderRadius: 8, background: "var(--error-bg)", color: "var(--error)" }}>
          Could not load evaluation metrics: {error}
        </div>
      )}

      {!loading && data && !data.available && (
        <div className="surface-panel" style={{ padding: 24 }}>
          <h3 style={{ fontSize: 16, marginBottom: 6 }}>No evaluation report generated yet</h3>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>{data.message}</p>
        </div>
      )}

      {!loading && data && data.available && (
        <div style={{ display: "grid", gap: 20 }}>
          {/* Section 1: Verified Synthetic Ground Truth */}
          {data.syntheticBenchmark && (
            <div className="surface-panel" style={{ padding: 20 }}>
              <h2 style={{ fontSize: 17, marginBottom: 6 }}>Verified Synthetic Ground Truth</h2>
              <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--text-secondary)" }}>
                Evaluated against manually verified annotations ({data.syntheticBenchmark.fieldsPerDocument} fields per document).
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
                <StatBox
                  label="OCR Success"
                  value={`${data.syntheticBenchmark.ocrSuccess} / ${data.syntheticBenchmark.totalDocuments}`}
                />
                <StatBox
                  label="Fully Correct Documents"
                  value={`${data.syntheticBenchmark.fullyCorrectDocuments} / ${data.syntheticBenchmark.totalDocuments}`}
                  accent="navy"
                />
                <StatBox
                  label="Sender-to-Receiver Leakage"
                  value={String(data.syntheticBenchmark.senderLeakage)}
                  accent="navy"
                />
                <StatBox
                  label="Missing-Field False Positives"
                  value={String(data.syntheticBenchmark.falsePositives)}
                />
              </div>
            </div>
          )}

          {/* Section 2: Private Dataset Extraction Coverage */}
          <div className="surface-panel" style={{ padding: 20 }}>
            <h2 style={{ fontSize: 17, marginBottom: 6 }}>Private Dataset Extraction Coverage (80 Images)</h2>
            <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--text-secondary)" }}>
              {data.groundTruth?.accuracyAvailable
                ? `Verified against ${data.groundTruth.verifiedSampleCount} annotations.`
                : "Verified ground-truth annotations are not available for the private dataset; extraction counts are reported without claiming accuracy."}
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
              <StatBox
                label="Successful / Failed OCR"
                value={`${data.successfulOcr ?? 0} / ${data.failedOcr ?? 0}`}
              />
              <StatBox
                label="Receiver Review Rate"
                value={`${data.improved?.manualReviewRatePct ?? 0}% (${data.improved?.missingPhoneOrReviewFlagged ?? 0}/${data.successfulOcr ?? 0})`}
                accent="warn"
              />
              {data.sender && (
                <StatBox
                  label="Sender Review Rate"
                  value={`${data.sender.senderReviewRatePct}% (${data.sender.senderReviewFlagged}/${data.successfulOcr ?? 0})`}
                  accent="warn"
                />
              )}
              <StatBox
                label={isCachedTiming ? "Cached Replay Time (Avg / Med)" : "Processing Time (Avg / Med)"}
                value={`${data.timing?.averageMs ?? 0} / ${data.timing?.medianMs ?? 0} ms`}
              />
            </div>
          </div>

          {/* Baseline vs Improved Comparison */}
          <div className="surface-panel" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ background: "var(--surface-muted)", borderBottom: "1px solid var(--border)", textAlign: "left" }}>
                  <th style={{ padding: "12px 16px" }}>Private Dataset Aggregate Metric</th>
                  <th style={{ padding: "12px 16px" }}>Reproduced Baseline (Approx.)</th>
                  <th style={{ padding: "12px 16px" }}>Improved Layout-Aware Parser</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "12px 16px" }}>Receiver phones extracted</td>
                  <td className="mono" style={{ padding: "12px 16px" }}>
                    {data.baseline?.receiverPhonesExtracted ?? 0}
                  </td>
                  <td className="mono" style={{ padding: "12px 16px", fontWeight: 600, color: "var(--navy-primary)" }}>
                    {data.improved?.receiverPhonesExtracted ?? 0}
                  </td>
                </tr>
                <tr style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "12px 16px" }}>Sender-only phones explicitly excluded</td>
                  <td className="mono" style={{ padding: "12px 16px" }}>0</td>
                  <td className="mono" style={{ padding: "12px 16px", fontWeight: 600, color: "var(--navy-primary)" }}>
                    {data.improved?.senderPhonesExcluded ?? 0}
                  </td>
                </tr>
                <tr style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "12px 16px" }}>Flagged for manual review</td>
                  <td className="mono" style={{ padding: "12px 16px" }}>
                    {(data.successfulOcr ?? 0) - (data.baseline?.markedSureCount ?? 0)}
                  </td>
                  <td className="mono" style={{ padding: "12px 16px" }}>
                    {data.improved?.missingPhoneOrReviewFlagged ?? 0}
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: "12px 16px" }}>Quality-gate warnings</td>
                  <td className="mono" style={{ padding: "12px 16px" }} colSpan={2}>
                    {data.qualityGateWarnings ?? 0}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {data.sender && (
            <div className="surface-panel" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr style={{ background: "var(--surface-muted)", borderBottom: "1px solid var(--border)", textAlign: "left" }}>
                    <th style={{ padding: "12px 16px" }}>Party-Level Extraction Counts (80 Images)</th>
                    <th style={{ padding: "12px 16px" }}>Receiver</th>
                    <th style={{ padding: "12px 16px" }}>Sender</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 16px" }}>Name extracted</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.improved?.receiverNamesExtracted ?? "—"}</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.sender.senderNamesExtracted}</td>
                  </tr>
                  <tr style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 16px" }}>Primary phone extracted</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.improved?.receiverPhonesExtracted ?? 0}</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.sender.senderPhonesExtracted}</td>
                  </tr>
                  <tr style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 16px" }}>Address extracted</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.improved?.receiverAddressesExtracted ?? "—"}</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.sender.senderAddressesExtracted}</td>
                  </tr>
                  <tr style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 16px" }}>PIN code extracted</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.improved?.receiverPinsExtracted ?? "—"}</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.sender.senderPinsExtracted}</td>
                  </tr>
                  <tr>
                    <td style={{ padding: "12px 16px" }}>Cross-block phone overlap</td>
                    <td className="mono" style={{ padding: "12px 16px" }} colSpan={2}>
                      {data.sender.crossBlockAssignments}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatBox({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: "navy" | "warn";
}) {
  const color =
    accent === "navy"
      ? "var(--navy-primary)"
      : accent === "warn"
      ? "var(--warning)"
      : "var(--text-primary)";

  return (
    <div className="surface-panel" style={{ padding: "14px 16px" }}>
      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 4 }}>{label}</div>
      <div className="mono" style={{ fontSize: 20, fontWeight: 700, color }}>
        {value}
      </div>
    </div>
  );
}
