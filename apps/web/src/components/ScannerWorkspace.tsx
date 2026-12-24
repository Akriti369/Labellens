import { useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { BlockRole, FieldBoxKey, ScanResponse } from "../types";
import { buildBusinessCsv, buildBusinessExport } from "../utils/businessExport";
import { buildDiagnosticExport } from "../utils/diagnosticExport";
import { PartyDetails, type PartyFormValues } from "./PartyDetails";

const EMPTY_PARTY: PartyFormValues = {
  name: "",
  phone: "",
  landline: "",
  address: "",
  city: "",
  pinCode: "",
  state: "",
  country: "",
};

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
  const [activeField, setActiveField] = useState<{ party: "receiver" | "sender"; key: FieldBoxKey } | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedDiag, setCopiedDiag] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const [receiverValues, setReceiverValues] = useState<PartyFormValues>(EMPTY_PARTY);
  const [senderValues, setSenderValues] = useState<PartyFormValues>(EMPTY_PARTY);
  const [formAwb, setFormAwb] = useState("");
  const [formRef, setFormRef] = useState("");
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  function clearExtractedState() {
    setScanData(null);
    setActiveField(null);
    setReceiverValues(EMPTY_PARTY);
    setSenderValues(EMPTY_PARTY);
    setFormAwb("");
    setFormRef("");
  }

  async function processFile(file: File, rotOverride?: number, bypassCache?: boolean) {
    setErrorMsg(null);
    clearExtractedState();
    setLoading(true);
    setSelectedFile(file);
    setFileName(file.name);
    setPreviewUrl(URL.createObjectURL(file));

    try {
      const fd = new FormData();
      fd.append("file", file);
      const params = new URLSearchParams();
      if (rotOverride && rotOverride !== 0) {
        params.set("rotation_override", String(rotOverride));
      }
      if (bypassCache) {
        params.set("bypass_cache", "true");
      }
      const url = params.toString() ? `/api/scan?${params.toString()}` : "/api/scan";
      const resp = await fetch(url, { method: "POST", body: fd });
      const contentType = resp.headers.get("content-type") || "";
      const isJson = contentType.includes("application/json");
      const body = isJson ? await resp.json() : null;

      if (!resp.ok) {
        const fallbackText = !isJson ? (await resp.text()).slice(0, 200) : "";
        const msg =
          body?.detail?.message ||
          (typeof body?.detail === "string" ? body.detail : "") ||
          fallbackText ||
          `Scan failed (HTTP ${resp.status}).`;
        clearExtractedState();
        setErrorMsg(msg);
        return;
      }
      if (!isJson || !body) {
        clearExtractedState();
        setErrorMsg("OCR backend returned an unexpected non-JSON response.");
        return;
      }

      const data = body as ScanResponse;
      setScanData(data);
      setActiveField(null);
      setReceiverValues({
        name: data.parsed.receiverName ?? "",
        phone: data.parsed.receiverPhone ?? "",
        landline: data.parsed.landlinePhone ?? "",
        address: data.parsed.receiverAddress ?? "",
        city: data.parsed.city ?? "",
        pinCode: data.parsed.pinCode ?? "",
        state: data.parsed.state ?? "",
        country: data.parsed.country ?? "",
      });
      setSenderValues({
        name: data.parsed.senderName ?? "",
        phone: data.parsed.senderPhone ?? "",
        landline: data.parsed.senderLandlinePhone ?? "",
        address: data.parsed.senderAddress ?? "",
        city: data.parsed.senderCity ?? "",
        pinCode: data.parsed.senderPinCode ?? "",
        state: data.parsed.senderState ?? "",
        country: data.parsed.senderCountry ?? "",
      });
      setFormAwb(data.parsed.awbNumber ?? "");
      setFormRef(data.parsed.referenceNumber ?? "");
    } catch (err) {
      clearExtractedState();
      setErrorMsg(
        err instanceof Error
          ? `Scan request failed: ${err.message}`
          : "Scan request failed."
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
    setReceiverValues(EMPTY_PARTY);
    setSenderValues(EMPTY_PARTY);
    setFormAwb("");
    setFormRef("");
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (cameraInputRef.current) cameraInputRef.current.value = "";
  }

  function showFeedback(label: string) {
    setExportFeedback(label);
    setTimeout(() => setExportFeedback(null), 2200);
  }

  function triggerDownload(content: string, filename: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function getBusinessPayload() {
    if (!scanData) return null;
    return buildBusinessExport(scanData.parsed, receiverValues, senderValues, formAwb, formRef);
  }

  function handleCopyJson() {
    const payload = getBusinessPayload();
    if (!payload) return;
    navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    setCopied(true);
    setExportOpen(false);
    showFeedback("Copied JSON");
    setTimeout(() => setCopied(false), 1800);
  }

  function handleDownloadJson() {
    const payload = getBusinessPayload();
    if (!payload) return;
    triggerDownload(JSON.stringify(payload, null, 2), "labellens-export.json", "application/json");
    setExportOpen(false);
    showFeedback("Downloaded JSON");
  }

  function handleDownloadCsv() {
    const payload = getBusinessPayload();
    if (!payload) return;
    triggerDownload(buildBusinessCsv(payload), "labellens-export.csv", "text/csv;charset=utf-8");
    setExportOpen(false);
    showFeedback("Downloaded CSV");
  }

  function handleCopyDiagnostics() {
    if (!scanData) return;
    navigator.clipboard.writeText(JSON.stringify(buildDiagnosticExport(scanData), null, 2));
    setCopiedDiag(true);
    setExportOpen(false);
    showFeedback("Copied Diagnostics");
    setTimeout(() => setCopiedDiag(false), 1800);
  }

  function boxRoleColor(role: BlockRole): string {
    if (role === "receiver") return "#183653";
    if (role === "sender") return "#B45309";
    return "#64748B";
  }

  const parsed = scanData?.parsed;
  const receiverAlternates = parsed?.receiverPhones?.slice(1) ?? [];
  const senderAlternates = parsed?.senderPhones?.slice(1) ?? [];
  const essentialReceiverMissing =
    !parsed ||
    !parsed.receiverName ||
    !parsed.receiverPhone ||
    !parsed.receiverAddress ||
    !parsed.pinCode;
  const displayImageSrc = scanData?.uprightImageDataUrl || previewUrl;
  const highlightedBox =
    activeField && parsed
      ? activeField.party === "sender"
        ? parsed.senderFieldBoxes?.[activeField.key]
        : parsed.fieldBoxes?.[activeField.key]
      : null;

  return (
    <div className="scanner-container">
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

      {/* Compact Horizontal Toolbar */}
      <div className="scanner-toolbar">
        <div>
          <h1 style={{ fontSize: 24 }}>Document Intelligence Workspace</h1>
          <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--text-secondary)" }}>
            Click any receiver or sender field to highlight its source bounding box on the parcel label.
          </p>
        </div>
        <div className="scanner-toolbar-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} /> Upload New Image
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => cameraInputRef.current?.click()}
          >
            <Camera size={14} /> Take Photo
          </button>
          {selectedFile && (
            <button
              type="button"
              className="btn-secondary"
              disabled={loading}
              onClick={() => processFile(selectedFile, rotationOverride, true)}
            >
              <RefreshCw size={14} /> Force Rescan
            </button>
          )}
          {scanData && (
            <div style={{ position: "relative" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setExportOpen((v) => !v)}
                aria-expanded={exportOpen}
              >
                {exportFeedback ? <Check size={14} /> : <Download size={14} />}
                {exportFeedback || "Export"}
                <ChevronDown size={13} />
              </button>
              {exportOpen && (
                <div
                  className="surface-panel"
                  style={{
                    position: "absolute",
                    right: 0,
                    top: "calc(100% + 6px)",
                    minWidth: 230,
                    padding: 8,
                    zIndex: 40,
                    display: "grid",
                    gap: 4,
                    boxShadow: "0 8px 24px rgba(24, 54, 83, 0.12)",
                  }}
                >
                  {(essentialReceiverMissing || parsed?.needsReview) && (
                    <div
                      style={{
                        padding: "6px 8px",
                        borderRadius: 6,
                        background: "var(--warning-bg)",
                        color: "var(--warning)",
                        fontSize: 11,
                        fontWeight: 600,
                        marginBottom: 4,
                      }}
                    >
                      Warning: Unverified or incomplete details — review before OMS import.
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ justifyContent: "flex-start", border: "none" }}
                    onClick={handleCopyJson}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    Copy JSON
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ justifyContent: "flex-start", border: "none" }}
                    onClick={handleDownloadJson}
                  >
                    <Download size={13} />
                    Download JSON
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ justifyContent: "flex-start", border: "none" }}
                    onClick={handleDownloadCsv}
                  >
                    <Download size={13} />
                    Download CSV
                  </button>
                  <div style={{ borderTop: "1px solid var(--border)", margin: "2px 0" }} />
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ justifyContent: "flex-start", border: "none", color: "var(--text-secondary)" }}
                    onClick={handleCopyDiagnostics}
                  >
                    {copiedDiag ? <Check size={13} /> : <Copy size={13} />}
                    Copy Diagnostics (Debug)
                  </button>
                </div>
              )}
            </div>
          )}
          <button type="button" className="btn-secondary" onClick={handleReset}>
            <RotateCcw size={14} /> Reset Scan
          </button>
        </div>
      </div>

      {/* Three-Column Workspace: Preview | Receiver Details | Sender Details */}
      <div className="scanner-grid">
        {/* LEFT COLUMN: Parcel Preview */}
        <section
          ref={previewContainerRef}
          className="surface-panel scanner-preview-col"
          style={{
            padding: 18,
            display: "flex",
            flexDirection: "column",
            gap: 12,
            minWidth: 0,
            borderTop: "3px solid var(--border)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              paddingBottom: 10,
              borderBottom: "1px solid var(--border)",
              gap: 8,
            }}
          >
            <h2 style={{ fontSize: 18 }}>Parcel Preview</h2>
            <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
              {scanData ? `rot: ${scanData.ocr.rotationAngle}°` : "ready"}
            </span>
          </div>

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
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
              style={{
                border: "2px dashed var(--border)",
                borderRadius: 10,
                padding: "72px 20px",
                textAlign: "center",
                cursor: "pointer",
                background: "var(--surface-muted)",
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Upload size={26} color="var(--navy-primary)" style={{ marginBottom: 10 }} />
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>
                Drop parcel label here or click to upload
              </div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                JPEG, PNG, WebP up to 10 MB • Auto-orients 0°/90°/180°/270°
              </div>
            </div>
          ) : (
            <>
              <div
                style={{
                  position: "relative",
                  overflow: "auto",
                  maxHeight: 500,
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  background: "var(--surface-muted)",
                }}
              >
                <div style={{ position: "relative", width: `${zoom * 100}%`, display: "inline-block" }}>
                  <img
                    src={displayImageSrc}
                    alt="Uploaded parcel label"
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

              {/* Preview Controls */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 6,
                }}
              >
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(1))))}
                    title="Zoom in"
                  >
                    <ZoomIn size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(1))))}
                    title="Zoom out"
                  >
                    <ZoomOut size={14} />
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setZoom(1)}>
                    100%
                  </button>
                  <button type="button" className="btn-secondary" onClick={handleRotate} title="Rotate 90°">
                    <RotateCw size={14} /> Rotate
                  </button>
                  <button type="button" className="btn-secondary" onClick={handleToggleFullscreen} title="Fullscreen">
                    {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setShowBoxes((v) => !v)}>
                    {showBoxes ? <Eye size={14} /> : <EyeOff size={14} />}
                    {showBoxes ? "Boxes" : "Hidden"}
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 11 }}>
                <span className="badge badge-ok">Receiver</span>
                <span className="badge badge-warn">Sender</span>
                <span className="badge badge-neutral">Barcode</span>
                {fileName && (
                  <span className="mono" style={{ color: "var(--text-secondary)", marginLeft: "auto" }}>
                    {fileName}
                  </span>
                )}
              </div>
            </>
          )}

          {errorMsg && (
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                background: "var(--error-bg)",
                color: "var(--error)",
                fontSize: 12,
              }}
            >
              <strong>Quality / Scan Error:</strong> {errorMsg}
            </div>
          )}
        </section>

        {/* MIDDLE COLUMN: Receiver Details */}
        <PartyDetails
          party="receiver"
          title="Receiver Details"
          values={receiverValues}
          onChange={(k, v) => setReceiverValues((prev) => ({ ...prev, [k]: v }))}
          alternatePhones={receiverAlternates}
          fieldConfidence={parsed?.fieldConfidence}
          diagnostics={parsed?.fieldDiagnostics}
          activeFieldKey={activeField?.party === "receiver" ? activeField.key : null}
          onSelectField={(key) => setActiveField({ party: "receiver", key })}
          ownershipConfidence={parsed?.receiverOwnershipConfidence}
          completeness={parsed?.extractionCompleteness}
          needsReview={essentialReceiverMissing || parsed?.needsReview}
          reviewReasons={parsed?.reviewReasons}
          hasData={Boolean(parsed)}
        />

        {/* RIGHT COLUMN: Sender Details */}
        <PartyDetails
          party="sender"
          title="Sender Details"
          values={senderValues}
          onChange={(k, v) => setSenderValues((prev) => ({ ...prev, [k]: v }))}
          alternatePhones={senderAlternates}
          fieldConfidence={parsed?.senderFieldConfidence}
          activeFieldKey={activeField?.party === "sender" ? activeField.key : null}
          onSelectField={(key) => setActiveField({ party: "sender", key })}
          ownershipConfidence={parsed?.senderOwnershipConfidence}
          completeness={parsed?.senderExtractionCompleteness}
          needsReview={parsed?.senderNeedsReview}
          reviewReasons={parsed?.senderReviewReasons}
          hasData={Boolean(parsed)}
        />
      </div>

      {/* SHARED SHIPMENT INFORMATION */}
      <section className="surface-panel" style={{ padding: 18, marginTop: 20 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <h2 style={{ fontSize: 18 }}>Shipment Information</h2>
          {parsed && (
            essentialReceiverMissing || parsed.needsReview ? (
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

        {parsed?.senderPhoneExcluded && (
          <div
            style={{
              padding: "9px 12px",
              borderRadius: 7,
              background: "var(--accent-powder)",
              color: "var(--navy-primary)",
              fontSize: 12,
              marginBottom: 14,
            }}
          >
            Sender phone (<span className="mono">{parsed.senderPhoneDetected}</span>) was detected and{" "}
            <strong>excluded</strong> from the receiver phone field.
          </div>
        )}

        <div className="shipment-grid">
          <label style={{ display: "grid", gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
              AWB / Tracking No
            </span>
            <input
              type="text"
              value={formAwb}
              placeholder="Not detected"
              onFocus={() => setActiveField({ party: "receiver", key: "awb" })}
              onClick={() => setActiveField({ party: "receiver", key: "awb" })}
              onChange={(e) => setFormAwb(e.target.value)}
              className="mono"
              style={{
                padding: "8px 10px",
                borderRadius: 7,
                border: "1.5px solid var(--border)",
                fontSize: 13,
                color: "var(--text-primary)",
                background: "var(--surface)",
              }}
            />
          </label>

          <label style={{ display: "grid", gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
              Reference No
            </span>
            <input
              type="text"
              value={formRef}
              placeholder="Not detected"
              onFocus={() => setActiveField({ party: "receiver", key: "reference" })}
              onClick={() => setActiveField({ party: "receiver", key: "reference" })}
              onChange={(e) => setFormRef(e.target.value)}
              className="mono"
              style={{
                padding: "8px 10px",
                borderRadius: 7,
                border: "1.5px solid var(--border)",
                fontSize: 13,
                color: "var(--text-primary)",
                background: "var(--surface)",
              }}
            />
          </label>

          <div style={{ display: "grid", gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
              OCR Confidence
            </span>
            <div className="mono" style={{ fontSize: 16, fontWeight: 600, paddingTop: 6 }}>
              {parsed ? `${Math.round(parsed.ocrConfidence * 100)}%` : "—"}
            </div>
          </div>

          <div style={{ display: "grid", gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
              Processing Time
            </span>
            <div className="mono" style={{ fontSize: 16, fontWeight: 600, paddingTop: 6 }}>
              {scanData ? `${scanData.processingTimeMs} ms` : "—"}
            </div>
          </div>

          <div style={{ display: "grid", gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
              Review Status
            </span>
            <div style={{ paddingTop: 4 }}>
              {!parsed ? (
                <span className="badge badge-neutral">Pending</span>
              ) : essentialReceiverMissing || parsed.needsReview ? (
                <span className="badge badge-warn">Manual review</span>
              ) : (
                <span className="badge badge-ok">Verified</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* COLLAPSIBLE ADVANCED DIAGNOSTICS */}
      {scanData && (
        <div style={{ marginTop: 16, border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden", background: "var(--surface)" }}>
          <button
            type="button"
            onClick={() => setShowDiagnostics((v) => !v)}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "12px 16px",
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
            <div style={{ padding: 16, borderTop: "1px solid var(--border)", display: "grid", gap: 12 }}>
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
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 6,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    Compact Diagnostic Export (Base64 excluded, {scanData.ocr.width}×{scanData.ocr.height})
                  </span>
                  <button type="button" className="btn-secondary" onClick={handleCopyDiagnostics}>
                    {copiedDiag ? <Check size={13} /> : <Copy size={13} />}
                    {copiedDiag ? "Copied" : "Copy Diagnostics"}
                  </button>
                </div>
                <pre
                  className="mono"
                  style={{
                    fontSize: 11,
                    margin: 0,
                    maxHeight: 260,
                    overflow: "auto",
                    background: "var(--surface-muted)",
                    padding: 10,
                    borderRadius: 6,
                  }}
                >
                  {JSON.stringify(buildDiagnosticExport(scanData), null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
