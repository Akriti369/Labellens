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
          <h1 style={{ fontSize: 24 }}>Dataset Evaluation Summary</h1>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "var(--text-secondary)" }}>
            {data?.sourceLabel || "Anonymized aggregate metrics generated locally from the 80-image dataset."}
          </p>
        </div>
        <button className="btn-secondary" onClick={loadSummary} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {loading && <div className="surface-panel" style={{ padding: 24 }}>Loading evaluation metrics...</div>}
      {error && (
        <div style={{ padding: 14, borderRadius: 8, background: "var(--error-bg)", color: "#991B1B" }}>
          Could not load evaluation metrics: {error}
        </div>
      )}

      {!loading && data && !data.available && (
        <div className="surface-panel" style={{ padding: 24 }}>
          <h3 style={{ fontSize: 16, marginBottom: 6 }}>No evaluation report generated yet</h3>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>
            {data.message}
          </p>
        </div>
      )}

      {!loading && data && data.available && (
        <div style={{ display: "grid", gap: 20 }}>
          {/* Top-line aggregate stats */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
            <StatBox label="Images Discovered" value={String(data.totalDiscovered ?? 0)} />
            <StatBox
              label="Successful / Failed OCR"
              value={`${data.successfulOcr ?? 0} / ${data.failedOcr ?? 0}`}
            />
            <StatBox
              label="Manual Review Rate"
              value={`${data.improved?.manualReviewRatePct ?? 0}%`}
              accent="warn"
            />
            <StatBox
              label="Avg / Median Time"
              value={`${data.timing?.averageMs ?? 0} / ${data.timing?.medianMs ?? 0} ms`}
            />
          </div>

          {/* Ground Truth / Leakage Section */}
          <div className="surface-panel" style={{ padding: 20 }}>
            <h2 style={{ fontSize: 17, marginBottom: 10 }}>Ground-Truth &amp; Sender Leakage Verification</h2>
            {data.groundTruth?.accuracyAvailable ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
                <StatBox
                  label="Verified Samples"
                  value={String(data.groundTruth.verifiedSampleCount)}
                />
                <StatBox
                  label="Improved Extraction Accuracy"
                  value={`${data.groundTruth.improvedAccuracyPct}%`}
                  accent="teal"
                />
                <StatBox
                  label="Baseline Sender Leakage"
                  value={`${data.groundTruth.baselineSenderLeakageRatePct ?? "N/A"}%`}
                  accent="warn"
                />
                <StatBox
                  label="Improved Sender Leakage"
                  value={`${data.groundTruth.improvedSenderLeakageRatePct ?? "N/A"}%`}
                  accent="teal"
                />
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>
                No manually verified ground-truth annotations found in{" "}
                <span className="mono">data/private/ground_truth/annotations.json</span>. Extraction counts are
                reported below without claiming ground-truth accuracy.
              </p>
            )}
          </div>

          {/* Baseline vs Improved Comparison */}
          <div className="surface-panel" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ background: "var(--surface-muted)", borderBottom: "1px solid var(--border)", textAlign: "left" }}>
                  <th style={{ padding: "12px 16px" }}>Metric (Anonymized Aggregate)</th>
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
                  <td style={{ padding: "12px 16px" }}>Quality-gate warnings (dark/glare/blur)</td>
                  <td className="mono" style={{ padding: "12px 16px" }} colSpan={2}>
                    {data.qualityGateWarnings ?? 0} images flagged by quality thresholds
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
                    <th style={{ padding: "12px 16px" }}>Party-Level Extraction Coverage</th>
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
                  <tr style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 16px" }}>Manual review rate</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.improved?.manualReviewRatePct ?? 0}%</td>
                    <td className="mono" style={{ padding: "12px 16px" }}>{data.sender.senderReviewRatePct}%</td>
                  </tr>
                  <tr>
                    <td style={{ padding: "12px 16px" }}>Cross-block phone overlap</td>
                    <td className="mono" style={{ padding: "12px 16px" }} colSpan={2}>
                      {data.sender.crossBlockAssignments} (strictly isolated)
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
  accent?: "teal" | "warn";
}) {
  const color =
    accent === "teal"
      ? "var(--navy-primary)"
      : accent === "warn"
      ? "var(--warning)"
      : "var(--text-primary)";
  return (
    <div className="surface-panel" style={{ padding: 16 }}>
      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>{label}</div>
      <div className="mono" style={{ fontSize: 22, fontWeight: 600, color }}>
        {value}
      </div>
    </div>
  );
}
