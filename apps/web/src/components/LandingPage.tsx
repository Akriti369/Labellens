import { ArrowRight, CheckCircle2, ScanLine, ShieldAlert, Upload } from "lucide-react";

interface LandingPageProps {
  onStartScanning: () => void;
  onOpenTestLab: () => void;
}

export function LandingPage({ onStartScanning, onOpenTestLab }: LandingPageProps) {
  return (
    <div style={{ position: "relative", overflow: "hidden" }}>
      {/* Subtle outer-corner postal stamp & dotted route motifs */}
      <svg
        width="180"
        height="140"
        viewBox="0 0 180 140"
        fill="none"
        aria-hidden="true"
        style={{ position: "absolute", top: 18, right: 24, opacity: 0.24, pointerEvents: "none" }}
      >
        <circle cx="130" cy="48" r="34" stroke="var(--navy-primary)" strokeWidth="1.4" strokeDasharray="4 3" />
        <circle cx="130" cy="48" r="24" stroke="var(--navy-primary)" strokeWidth="1" />
        <path d="M12 110 C 48 80, 74 96, 102 68" stroke="var(--navy-primary)" strokeWidth="1.4" strokeDasharray="3 5" />
        <rect x="6" y="102" width="18" height="14" rx="2" stroke="var(--navy-primary)" strokeWidth="1.4" />
      </svg>

      <section className="container">
        <div className="hero-grid">
          <div>
            <span className="badge badge-ok" style={{ marginBottom: 16 }}>
              Document Intelligence • Local CPU OCR
            </span>
            <h1 style={{ fontSize: "clamp(2.1rem, 3.8vw, 2.9rem)", lineHeight: 1.12, marginBottom: 18 }}>
              Every label tells a story. Read the right details.
            </h1>
            <p style={{ fontSize: 16, color: "var(--text-secondary)", maxWidth: 520, marginBottom: 28 }}>
              <strong>LabelLens</strong> pairs PaddleOCR 3.2.0 and ZXing-C++ with a layout-aware
              TypeScript parser so sender, buyer, and tracking numbers never leak into receiver
              fields—even when the receiver&apos;s phone is missing.
            </p>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <button className="btn-primary" onClick={onStartScanning}>
                Start Scanning <ArrowRight size={16} />
              </button>
              <button className="btn-secondary" onClick={onOpenTestLab}>
                Open Test Lab
              </button>
            </div>
          </div>

          {/* Editorial Courier Label Illustration */}
          <div style={{ position: "relative", padding: "12px 0" }}>
            <div
              className="surface-panel"
              style={{
                padding: 24,
                position: "relative",
                overflow: "hidden",
              }}
            >
              <div className="scan-beam" />
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  paddingBottom: 12,
                  marginBottom: 14,
                  borderBottom: "1px dashed var(--border)",
                }}
              >
                <span className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  SYNTHETIC WAYBILL #LL-400001
                </span>
                <span className="badge badge-ok">UPRIGHT 0°</span>
              </div>

              <div
                style={{
                  border: "1.5px solid var(--navy-primary)",
                  background: "var(--accent-powder)",
                  borderRadius: 8,
                  padding: 12,
                  marginBottom: 14,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span className="mono" style={{ fontSize: 11, fontWeight: 600, color: "var(--navy-primary)" }}>
                    RECEIVER BLOCK • TO:
                  </span>
                  <span className="mono" style={{ fontSize: 11, color: "var(--navy-primary)" }}>
                    ownership: 1.00
                  </span>
                </div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Example Store</div>
                <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                  12 Sample Road, Mumbai 400001
                </div>
                <div
                  className="mono"
                  style={{ fontSize: 12, color: "var(--warning)", marginTop: 6, fontWeight: 500 }}
                >
                  receiverPhone: null (flagged for review)
                </div>
              </div>

              <div
                style={{
                  border: "1.5px dashed var(--warning)",
                  background: "var(--warning-bg)",
                  borderRadius: 8,
                  padding: 12,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span className="mono" style={{ fontSize: 11, fontWeight: 600, color: "var(--warning)" }}>
                    SENDER BLOCK • FROM:
                  </span>
                  <span className="mono" style={{ fontSize: 11, color: "var(--warning)" }}>
                    EXCLUDED
                  </span>
                </div>
                <div style={{ fontSize: 13 }}>Demo Sender</div>
                <div className="mono" style={{ fontSize: 13, color: "var(--warning)" }}>
                  Mobile: 9876543210 (ocr: 0.99)
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
                <span className="badge badge-ok">
                  <CheckCircle2 size={13} /> Receiver block isolated
                </span>
                <span className="badge badge-warn">
                  <ShieldAlert size={13} /> Sender phone excluded
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section style={{ borderTop: "1px solid var(--border)", background: "var(--surface)", padding: "44px 0" }}>
        <div className="container">
          <h2 style={{ fontSize: 22, marginBottom: 20 }}>Three-step extraction workflow</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 20 }}>
            <div className="surface-panel" style={{ padding: 20 }}>
              <Upload size={20} color="var(--navy-primary)" />
              <h3 style={{ fontSize: 16, marginTop: 10, marginBottom: 6 }}>1. Upload</h3>
              <p style={{ fontSize: 14, color: "var(--text-secondary)", margin: 0 }}>
                Validates JPEG, PNG, or WebP up to 10 MB and checks brightness, glare, and Laplacian blur before OCR.
              </p>
            </div>
            <div className="surface-panel" style={{ padding: 20 }}>
              <ScanLine size={20} color="var(--navy-primary)" />
              <h3 style={{ fontSize: 16, marginTop: 10, marginBottom: 6 }}>2. Recognize</h3>
              <p style={{ fontSize: 14, color: "var(--text-secondary)", margin: 0 }}>
                Detects 0°/90°/180°/270° orientation, rotates upright, reads text via PP-OCRv5, and decodes barcodes.
              </p>
            </div>
            <div className="surface-panel" style={{ padding: 20 }}>
              <CheckCircle2 size={20} color="var(--navy-primary)" />
              <h3 style={{ fontSize: 16, marginTop: 10, marginBottom: 6 }}>3. Verify</h3>
              <p style={{ fontSize: 14, color: "var(--text-secondary)", margin: 0 }}>
                Segments Receiver, Sender, Buyer, and Tracking blocks by geometry and flags missing receiver fields.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="container" style={{ padding: "44px 0" }}>
        <div className="surface-panel" style={{ padding: 28 }}>
          <h2 style={{ fontSize: 22, marginBottom: 10 }}>Why OCR confidence is not field ownership</h2>
          <p style={{ fontSize: 14, color: "var(--text-secondary)", margin: 0, maxWidth: 820 }}>
            A high character-recognition score (e.g. <span className="mono">0.99</span>) only means the OCR model
            read the digits accurately—it cannot tell whether a mobile number belongs to the receiver or the sender.
            LabelLens separates <strong>OCR confidence</strong>, <strong>field extraction confidence</strong>, and{" "}
            <strong>block ownership confidence</strong>, ensuring that fallback selection never promotes a sender,
            buyer, courier hub, or AWB number into <span className="mono">receiverPhone</span>.
          </p>
        </div>
      </section>

      <footer style={{ borderTop: "1px solid var(--border)", padding: "24px 0", color: "var(--text-secondary)", fontSize: 13 }}>
        <div className="container" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <span><strong>LabelLens</strong> — Read the label. Find the right details.</span>
          <span>Local CPU-only POC • Independent Engineering Prototype</span>
        </div>
      </footer>
    </div>
  );
}
