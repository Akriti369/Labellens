import { useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { BlockRole, FieldBoxKey, ScanResponse } from "../types";

export function ScannerWorkspace() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scanData, setScanData] = useState<ScanResponse | null>(null);
  const [showBoxes, setShowBoxes] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [rotationOverride, setRotationOverride] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeField, setActiveField] = useState<FieldBoxKey | null>(null);
  const [copied, setCopied] = useState(false);

  // Editable receiver fields
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formLandline, setFormLandline] = useState("");
  const [formAddress, setFormAddress] = useState("");
  const [formPin, setFormPin] = useState("");
  const [formCity, setFormCity] = useState("");
  const [formState, setFormState] = useState("");
  const [formCountry, setFormCountry] = useState("");
  const [formAwb, setFormAwb] = useState("");
  const [formRef, setFormRef] = useState("");

  // Collapsible Advanced Diagnostics
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  async function processFile(file: File, rotOverride?: number) {
    setErrorMsg(null);
    setLoading(true);
    setSelectedFile(file);
    setFileName(file.name);
    const objUrl = URL.createObjectURL(file);
    setPreviewUrl(objUrl);

    try {
      const fd = new FormData();
      fd.append("file", file);
      const params = new URLSearchParams();
      if (rotOverride && rotOverride !== 0) {
        params.set("rotation_override", String(rotOverride));
      }
      const url = params.toString() ? `/api/scan?${params.toString()}` : "/api/scan";
      const resp = await fetch(url, { method: "POST", body: fd });
      const body = await resp.json();

      if (!resp.ok) {
        const msg =
          body?.detail?.message ||
          (typeof body?.detail === "string" ? body.detail : "Scan failed.");
        setErrorMsg(msg);
        setScanData(null);
        return;
      }

      const data = body as ScanResponse;
      setScanData(data);
      setActiveField(null);
      setFormName(data.parsed.receiverName ?? "");
      setFormPhone(data.parsed.receiverPhone ?? "");
      setFormLandline(data.parsed.landlinePhone ?? "");
      setFormAddress(data.parsed.receiverAddress ?? "");
      setFormPin(data.parsed.pinCode ?? "");
      setFormCity(data.parsed.city ?? "");
      setFormState(data.parsed.state ?? "");
      setFormCountry(data.parsed.country ?? "");
      setFormAwb(data.parsed.awbNumber ?? "");
      setFormRef(data.parsed.referenceNumber ?? "");
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Could not reach OCR backend: ${err.message}`
          : "Could not reach OCR backend."
      );
    } finally {
      setLoading(false);
    }
  }

  function handleRotate() {
    if (!selectedFile) return;
    const next = (rotationOverride + 90) % 360;
    setRotationOverride(next);
    processFile(selectedFile, next);
  }

  function handleToggleFullscreen() {
    const el = previewContainerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }

  function handleReset() {
    setSelectedFile(null);
    setPreviewUrl(null);
    setFileName(null);
    setScanData(null);
    setErrorMsg(null);
    setZoom(1);
    setRotationOverride(0);
    setActiveField(null);
    setFormName("");
    setFormPhone("");
    setFormLandline("");
    setFormAddress("");
    setFormPin("");
    setFormCity("");
    setFormState("");
    setFormCountry("");
    setFormAwb("");
    setFormRef("");
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (cameraInputRef.current) cameraInputRef.current.value = "";
  }

  function handleCopyJson() {
    if (!scanData) return;
    navigator.clipboard.writeText(JSON.stringify(scanData, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function boxRoleColor(role: BlockRole): string {
    if (role === "receiver") return "#183653";
    if (role === "sender") return "#B45309";
    return "#64748B";
  }

  const parsed = scanData?.parsed;
  const alternatePhones = parsed?.receiverPhones?.slice(1) ?? [];
  const essentialFieldsMissing =
    !parsed ||
    !parsed.receiverName ||
    !parsed.receiverPhone ||
    !parsed.receiverAddress ||
    !parsed.pinCode;
  const displayImageSrc = scanData?.uprightImageDataUrl || previewUrl;
  const highlightedBox = activeField && parsed?.fieldBoxes ? parsed.fieldBoxes[activeField] : null;

  return (
    <div className="container" style={{ padding: "28px 24px 56px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 20,
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 26 }}>Document Intelligence Workspace</h1>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "var(--text-secondary)" }}>
            Click any extracted field on the right to highlight its source region on the upright parcel image.
          </p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          {scanData && (
            <button className="btn-secondary" onClick={handleCopyJson}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copied JSON" : "Copy JSON"}
            </button>
          )}
          <button className="btn-secondary" onClick={handleReset}>
            <RotateCcw size={14} /> Reset Scan
          </button>
        </div>
      </div>

      <div className="workspace-grid">
        {/* LEFT PANEL */}
        <div ref={previewContainerRef} className="surface-panel" style={{ padding: 20 }}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setRotationOverride(0);
                processFile(f);
              }
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setRotationOverride(0);
                processFile(f);
              }
            }}
          />

          {!displayImageSrc ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) {
                  setRotationOverride(0);
                  processFile(f);
                }
              }}
              style={{
                border: "2px dashed var(--border)",
                borderRadius: 10,
                padding: "56px 24px",
                textAlign: "center",
                background: "var(--surface-muted)",
              }}
            >
              <Upload size={28} color="var(--navy-primary)" style={{ marginBottom: 10 }} />
              <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>
                Drop parcel label image or take a photo
              </div>
              <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 18 }}>
                Supports JPEG, PNG, WebP up to 10 MB • Auto-orients 0°/90°/180°/270°
              </div>
              <div style={{ display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => cameraInputRef.current?.click()}
                >
                  <Camera size={15} /> Take Photo
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={15} /> Upload File
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 12,
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <span className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  {fileName} {scanData ? `(rot: ${scanData.ocr.rotationAngle}°)` : ""}
                </span>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    className="btn-secondary"
                    onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(1))))}
                    title="Zoom in"
                  >
                    <ZoomIn size={14} />
                  </button>
                  <button
                    className="btn-secondary"
                    onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(1))))}
                    title="Zoom out"
                  >
                    <ZoomOut size={14} />
                  </button>
                  <button className="btn-secondary" onClick={() => setZoom(1)}>
                    100%
                  </button>
                  <button className="btn-secondary" onClick={handleRotate} title="Rotate 90° and re-scan">
                    <RotateCw size={14} /> Rotate
                  </button>
                  <button className="btn-secondary" onClick={handleToggleFullscreen} title="Toggle fullscreen">
                    {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  </button>
                  <button className="btn-secondary" onClick={() => setShowBoxes((v) => !v)}>
                    {showBoxes ? <Eye size={14} /> : <EyeOff size={14} />}
                    {showBoxes ? "Boxes On" : "Boxes Off"}
                  </button>
                </div>
              </div>

              <div
                style={{
                  position: "relative",
                  overflow: "auto",
                  maxHeight: 560,
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  background: "var(--surface-muted)",
                }}
              >
                <div style={{ position: "relative", width: `${zoom * 100}%`, display: "inline-block" }}>
                  <img
                    src={displayImageSrc}
                    alt="Uploaded parcel label (upright)"
                    style={{ width: "100%", display: "block" }}
                  />
                  {loading && <div className="scan-beam" />}
                  {showBoxes && scanData && (
                    <svg
                      viewBox={`0 0 ${scanData.ocr.width} ${scanData.ocr.height}`}
                      style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        pointerEvents: "none",
                      }}
                    >
                      {scanData.parsed.blocks.map((block, bIdx) => {
                        const [x1, y1, x2, y2] = block.box;
                        const color = boxRoleColor(block.role);
                        return (
                          <g key={`blk-${bIdx}`}>
                            <rect
                              x={x1}
                              y={y1}
                              width={Math.max(1, x2 - x1)}
                              height={Math.max(1, y2 - y1)}
                              fill={color}
                              fillOpacity={0.07}
                              stroke={color}
                              strokeWidth={2.5}
                              strokeDasharray={block.role === "sender" ? "6 4" : undefined}
                            />
                            <text
                              x={x1 + 4}
                              y={Math.max(14, y1 - 4)}
                              fill={color}
                              fontSize="13"
                              fontWeight="700"
                            >
                              {block.role.toUpperCase()}
                            </text>
                          </g>
                        );
                      })}

                      {highlightedBox && (
                        <rect
                          x={highlightedBox[0] - 3}
                          y={highlightedBox[1] - 3}
                          width={Math.max(1, highlightedBox[2] - highlightedBox[0] + 6)}
                          height={Math.max(1, highlightedBox[3] - highlightedBox[1] + 6)}
                          fill="#2563EB"
                          fillOpacity={0.18}
                          stroke="#2563EB"
                          strokeWidth={4}
                        />
                      )}

                      {scanData.ocr.barcodes.map((bc, idx) =>
                        bc.box ? (
                          <rect
                            key={`bc-${idx}`}
                            x={bc.box[0]}
                            y={bc.box[1]}
                            width={Math.max(1, bc.box[2] - bc.box[0])}
                            height={Math.max(1, bc.box[3] - bc.box[1])}
                            fill="none"
                            stroke="#183653"
                            strokeWidth={3}
                            strokeDasharray="4 3"
                          />
                        ) : null
                      )}
                    </svg>
                  )}
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginTop: 12,
                  flexWrap: "wrap",
                  gap: 8,
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <span className="badge badge-ok">Receiver</span>
                  <span className="badge badge-warn">Sender</span>
                  <span className="badge badge-neutral">Barcode</span>
                  {activeField && <span className="badge badge-ok">Source: {activeField}</span>}
                </div>
                <span className="mono" style={{ color: "var(--text-secondary)" }}>
                  {loading
                    ? "Running PaddleOCR + ZXing..."
                    : scanData
                    ? `${scanData.processingTimeMs} ms ${scanData.cacheHit ? "(cached)" : ""}`
                    : ""}
                </span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              style={{
                marginTop: 14,
                padding: 12,
                borderRadius: 8,
                background: "var(--error-bg)",
                color: "var(--error)",
                fontSize: 13,
              }}
            >
              <strong>Quality / Scan Error:</strong> {errorMsg}
            </div>
          )}
        </div>

        {/* RIGHT PANEL */}
        <div className="surface-panel" style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <h2 style={{ fontSize: 20 }}>Extracted Receiver Details</h2>
            {parsed && (
              essentialFieldsMissing ? (
                <span className="badge badge-warn">
                  <AlertTriangle size={13} /> Incomplete — Manual Review
                </span>
              ) : parsed.needsReview ? (
                <span className="badge badge-warn">
                  <AlertTriangle size={13} /> Manual Review Required
                </span>
              ) : (
                <span className="badge badge-ok">
                  <ShieldCheck size={13} /> Complete &amp; Ownership Verified
                </span>
              )
            )}
          </div>

          {parsed && !parsed.receiverPhone && (
            <div
              style={{
                padding: 12,
                borderRadius: 8,
                background: "var(--warning-bg)",
                color: "var(--warning)",
                fontSize: 13,
                fontWeight: 500,
                marginBottom: 12,
              }}
            >
              Receiver phone not found — manual review required.
            </div>
          )}

          {parsed?.senderPhoneExcluded && (
            <div
              style={{
                padding: 12,
                borderRadius: 8,
                background: "var(--accent-powder)",
                color: "var(--navy-primary)",
                fontSize: 13,
                marginBottom: 14,
              }}
            >
              Sender phone (<span className="mono">{parsed.senderPhoneDetected}</span>) was detected and{" "}
              <strong>excluded</strong> from the receiver phone field.
            </div>
          )}

          <div style={{ display: "grid", gap: 12 }}>
            <FieldInput
              label="Receiver Name"
              value={formName}
              onChange={setFormName}
              confidence={parsed?.fieldConfidence?.name}
              active={activeField === "name"}
              onSelect={() => setActiveField("name")}
              status={formName ? "ok" : "warn"}
            />

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <FieldInput
                label="Receiver Phone (Primary)"
                value={formPhone}
                onChange={setFormPhone}
                mono
                placeholder="null — enter manually"
                confidence={parsed?.fieldConfidence?.phone}
                diagnostic={parsed?.fieldDiagnostics?.phone}
                active={activeField === "phone"}
                onSelect={() => setActiveField("phone")}
                status={formPhone ? (parsed?.sure ? "ok" : "warn") : "warn"}
              />
              <FieldInput
                label="Landline Phone"
                value={formLandline}
                onChange={setFormLandline}
                mono
                placeholder="None detected"
                confidence={parsed?.fieldConfidence?.landline}
                active={activeField === "landline"}
                onSelect={() => setActiveField("landline")}
                status={formLandline ? "ok" : "neutral"}
              />
            </div>

            {alternatePhones.length > 0 && (
              <div
                style={{
                  padding: "8px 12px",
                  borderRadius: 7,
                  background: "var(--surface-muted)",
                  border: "1px solid var(--border)",
                  fontSize: 12,
                }}
              >
                <span style={{ fontWeight: 600, color: "var(--text-secondary)" }}>
                  Alternate Mobile Numbers:{" "}
                </span>
                <span className="mono">{alternatePhones.join(", ")}</span>
              </div>
            )}

            <FieldTextarea
              label="Receiver Address"
              value={formAddress}
              onChange={setFormAddress}
              confidence={parsed?.fieldConfidence?.address}
              active={activeField === "address"}
              onSelect={() => setActiveField("address")}
              status={formAddress ? "ok" : "warn"}
            />

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <FieldInput
                label="PIN Code"
                value={formPin}
                onChange={setFormPin}
                mono
                confidence={parsed?.fieldConfidence?.pinCode}
                active={activeField === "pinCode"}
                onSelect={() => setActiveField("pinCode")}
                status={formPin ? "ok" : "warn"}
              />
              <FieldInput
                label="City (unverified)"
                value={formCity}
                onChange={setFormCity}
                confidence={parsed?.fieldConfidence?.city}
                active={activeField === "city"}
                onSelect={() => setActiveField("city")}
                status={formCity ? "neutral" : "missing"}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <FieldInput
                label="State (unverified)"
                value={formState}
                onChange={setFormState}
                confidence={parsed?.fieldConfidence?.state}
                active={activeField === "state"}
                onSelect={() => setActiveField("state")}
                status={formState ? "neutral" : "missing"}
              />
              <FieldInput
                label="Country"
                value={formCountry}
                onChange={setFormCountry}
                confidence={parsed?.fieldConfidence?.country}
                active={activeField === "country"}
                onSelect={() => setActiveField("country")}
                status={formCountry ? "neutral" : "missing"}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <FieldInput
                label="AWB / Tracking No"
                value={formAwb}
                onChange={setFormAwb}
                mono
                confidence={parsed?.fieldConfidence?.awb}
                active={activeField === "awb"}
                onSelect={() => setActiveField("awb")}
                status={formAwb ? "ok" : "neutral"}
              />
              <FieldInput
                label="Reference No"
                value={formRef}
                onChange={setFormRef}
                mono
                confidence={parsed?.fieldConfidence?.reference}
                active={activeField === "reference"}
                onSelect={() => setActiveField("reference")}
                status={formRef ? "ok" : "neutral"}
              />
            </div>
          </div>

          {parsed && (
            <div
              style={{
                display: "flex",
                gap: 16,
                marginTop: 16,
                padding: "10px 12px",
                background: "var(--surface-muted)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: 12,
                flexWrap: "wrap",
              }}
            >
              <span>
                OCR Confidence: <strong className="mono">{parsed.ocrConfidence.toFixed(2)}</strong>
              </span>
              <span>
                Ownership: <strong className="mono">{parsed.receiverOwnershipConfidence.toFixed(2)}</strong>
              </span>
              <span>
                Completeness: <strong className="mono">{Math.round((parsed.extractionCompleteness ?? 0) * 100)}%</strong>
              </span>
              <span>
                OCR Time: <strong className="mono">{scanData.ocr.ocrTimeMs} ms</strong>
              </span>
            </div>
          )}

          {scanData && (
            <div style={{ marginTop: 18, border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
              <button
                type="button"
                onClick={() => setShowDiagnostics((v) => !v)}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "11px 14px",
                  background: "var(--surface-muted)",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 600,
                  color: "var(--text-primary)",
                }}
              >
                <span>Advanced Diagnostics (Decision Trace, Raw OCR &amp; JSON)</span>
                {showDiagnostics ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
              {showDiagnostics && (
                <div style={{ padding: 14, borderTop: "1px solid var(--border)", display: "grid", gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Parser Decision Trace</div>
                    {scanData.parsed.decisionTrace.length === 0 ? (
                      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>No phone candidates found.</div>
                    ) : (
                      <div style={{ display: "grid", gap: 6 }}>
                        {scanData.parsed.decisionTrace.map((t, idx) => (
                          <div
                            key={idx}
                            className="mono"
                            style={{
                              fontSize: 11,
                              padding: 8,
                              borderRadius: 6,
                              background: "var(--surface-muted)",
                              border: "1px solid var(--border)",
                            }}
                          >
                            <div>
                              <strong>{t.normalized}</strong> [{t.blockRole}] → {t.decision.toUpperCase()} (ocr:{" "}
                              {t.ocrScore})
                            </div>
                            <div style={{ color: "var(--text-secondary)" }}>{t.reason}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                      Raw OCR Lines &amp; Upright Bounding Boxes ({scanData.ocr.width}×{scanData.ocr.height})
                    </div>
                    <pre
                      className="mono"
                      style={{
                        fontSize: 11,
                        margin: 0,
                        maxHeight: 200,
                        overflow: "auto",
                        background: "var(--surface-muted)",
                        padding: 10,
                        borderRadius: 6,
                      }}
                    >
                      {JSON.stringify(scanData.ocr.lines, null, 2)}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  mono,
  placeholder,
  confidence,
  diagnostic,
  active,
  onSelect,
  status,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  mono?: boolean;
  placeholder?: string;
  confidence?: number;
  diagnostic?: string | null;
  active?: boolean;
  onSelect?: () => void;
  status: "ok" | "warn" | "missing" | "neutral";
}) {
  const borderColor = active
    ? "#2563EB"
    : status === "warn"
    ? "var(--warning)"
    : status === "ok"
    ? "var(--navy-primary)"
    : "var(--border)";
  return (
    <label style={{ display: "grid", gap: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>{label}</span>
        {typeof confidence === "number" && confidence > 0 && (
          <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
            conf: {confidence.toFixed(2)}
          </span>
        )}
      </div>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onFocus={onSelect}
        onClick={onSelect}
        onChange={(e) => onChange(e.target.value)}
        className={mono ? "mono" : undefined}
        style={{
          padding: "8px 10px",
          borderRadius: 7,
          border: `1.5px solid ${borderColor}`,
          fontSize: 13,
          color: "var(--text-primary)",
          background: "var(--surface)",
        }}
      />
      {diagnostic && !value && (
        <span style={{ fontSize: 11, color: "var(--warning)" }}>{diagnostic}</span>
      )}
    </label>
  );
}

function FieldTextarea({
  label,
  value,
  onChange,
  confidence,
  active,
  onSelect,
  status,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  confidence?: number;
  active?: boolean;
  onSelect?: () => void;
  status: "ok" | "warn" | "missing" | "neutral";
}) {
  const borderColor = active
    ? "#2563EB"
    : status === "warn"
    ? "var(--warning)"
    : status === "ok"
    ? "var(--navy-primary)"
    : "var(--border)";
  return (
    <label style={{ display: "grid", gap: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>{label}</span>
        {typeof confidence === "number" && confidence > 0 && (
          <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
            conf: {confidence.toFixed(2)}
          </span>
        )}
      </div>
      <textarea
        rows={3}
        value={value}
        onFocus={onSelect}
        onClick={onSelect}
        onChange={(e) => onChange(e.target.value)}
        style={{
          padding: "8px 10px",
          borderRadius: 7,
          border: `1.5px solid ${borderColor}`,
          fontSize: 13,
          fontFamily: "var(--font-body)",
          color: "var(--text-primary)",
          background: "var(--surface)",
          resize: "vertical",
        }}
      />
    </label>
  );
}
