import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { FieldBoxKey, FieldConfidenceMap } from "../types";
import { formatPartyCopyText } from "../utils/businessExport";

export interface PartyFormValues {
  name: string;
  phone: string;
  landline: string;
  address: string;
  city: string;
  pinCode: string;
  state: string;
  country: string;
}

interface PartyDetailsProps {
  party: "receiver" | "sender";
  title: string;
  values: PartyFormValues;
  onChange: (key: keyof PartyFormValues, value: string) => void;
  alternatePhones: string[];
  fieldConfidence?: FieldConfidenceMap;
  diagnostics?: Partial<Record<FieldBoxKey, string | null>>;
  activeFieldKey: FieldBoxKey | null;
  onSelectField: (key: FieldBoxKey) => void;
  ownershipConfidence?: number;
  completeness?: number;
  needsReview?: boolean;
  reviewReasons?: string[];
  hasData: boolean;
}

export function PartyDetails({
  party,
  title,
  values,
  onChange,
  alternatePhones,
  fieldConfidence,
  diagnostics,
  activeFieldKey,
  onSelectField,
  ownershipConfidence,
  completeness,
  needsReview,
  reviewReasons,
  hasData,
}: PartyDetailsProps) {
  const isSender = party === "sender";
  const [copiedParty, setCopiedParty] = useState(false);
  const accentColor = isSender ? "var(--warning)" : "var(--navy-primary)";

  function handleCopyParty() {
    const text = formatPartyCopyText(values, alternatePhones);
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedParty(true);
    setTimeout(() => setCopiedParty(false), 1800);
  }
  const badgeClass = !hasData
    ? "badge-neutral"
    : needsReview
    ? "badge-warn"
    : "badge-ok";

  const statusLabel = !hasData
    ? "Awaiting scan"
    : needsReview
    ? "Review"
    : "Verified";

  return (
    <section
      className="surface-panel"
      style={{
        padding: 18,
        display: "flex",
        flexDirection: "column",
        gap: 12,
        minWidth: 0,
        borderTop: `3px solid ${accentColor}`,
      }}
    >
      {/* Panel Header */}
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
        <h2 style={{ fontSize: 18, color: isSender ? "var(--warning)" : "var(--text-primary)" }}>
          {title}
        </h2>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {hasData && (
            <button
              type="button"
              className="btn-secondary"
              onClick={handleCopyParty}
              style={{ padding: "4px 8px", fontSize: 11 }}
              title={`Copy ${isSender ? "Sender" : "Receiver"} Details`}
            >
              {copiedParty ? <Check size={12} /> : <Copy size={12} />}
              {copiedParty ? "Copied" : isSender ? "Copy Sender Details" : "Copy Receiver Details"}
            </button>
          )}
          <span className={`badge ${badgeClass}`}>{statusLabel}</span>
        </div>
      </div>

      {/* Synchronized Field Arrangement */}
      <PartyInput
        label="Name"
        value={values.name}
        placeholder="Not detected"
        onChange={(v) => onChange("name", v)}
        confidence={fieldConfidence?.name}
        diagnostic={diagnostics?.name}
        active={activeFieldKey === "name"}
        onSelect={() => onSelectField("name")}
        accentColor={accentColor}
      />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, alignItems: "start" }}>
        <PartyInput
          label="Mobile"
          value={values.phone}
          placeholder="Not detected"
          mono
          onChange={(v) => onChange("phone", v)}
          confidence={fieldConfidence?.phone}
          diagnostic={diagnostics?.phone}
          active={activeFieldKey === "phone"}
          onSelect={() => onSelectField("phone")}
          accentColor={accentColor}
        />
        <PartyInput
          label="Landline"
          value={values.landline}
          placeholder="Not detected"
          mono
          onChange={(v) => onChange("landline", v)}
          confidence={fieldConfidence?.landline}
          active={activeFieldKey === "landline"}
          onSelect={() => onSelectField("landline")}
          accentColor={accentColor}
        />
      </div>

      <div
        style={{
          padding: "7px 10px",
          borderRadius: 7,
          background: "var(--surface-muted)",
          border: "1px solid var(--border)",
          fontSize: 12,
          minHeight: 34,
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        <span style={{ fontWeight: 600, color: "var(--text-secondary)" }}>
          Alternate Mobiles:
        </span>
        <span className="mono" style={{ color: "var(--text-primary)", wordBreak: "break-word" }}>
          {alternatePhones.length > 0 ? alternatePhones.join(", ") : "Not detected"}
        </span>
      </div>

      <PartyTextarea
        label="Address"
        value={values.address}
        placeholder="Not detected"
        onChange={(v) => onChange("address", v)}
        confidence={fieldConfidence?.address}
        diagnostic={diagnostics?.address}
        active={activeFieldKey === "address"}
        onSelect={() => onSelectField("address")}
        accentColor={accentColor}
      />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, alignItems: "start" }}>
        <PartyInput
          label="City (unverified)"
          value={values.city}
          placeholder="Not detected"
          onChange={(v) => onChange("city", v)}
          confidence={fieldConfidence?.city}
          active={activeFieldKey === "city"}
          onSelect={() => onSelectField("city")}
          accentColor={accentColor}
        />
        <PartyInput
          label="PIN code"
          value={values.pinCode}
          placeholder="Not detected"
          mono
          onChange={(v) => onChange("pinCode", v)}
          confidence={fieldConfidence?.pinCode}
          diagnostic={diagnostics?.pinCode}
          active={activeFieldKey === "pinCode"}
          onSelect={() => onSelectField("pinCode")}
          accentColor={accentColor}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, alignItems: "start" }}>
        <PartyInput
          label="State (unverified)"
          value={values.state}
          placeholder="Not detected"
          onChange={(v) => onChange("state", v)}
          confidence={fieldConfidence?.state}
          active={activeFieldKey === "state"}
          onSelect={() => onSelectField("state")}
          accentColor={accentColor}
        />
        <PartyInput
          label="Country"
          value={values.country}
          placeholder="Not detected"
          onChange={(v) => onChange("country", v)}
          confidence={fieldConfidence?.country}
          active={activeFieldKey === "country"}
          onSelect={() => onSelectField("country")}
          accentColor={accentColor}
        />
      </div>

      {/* Party Footer Metrics & Review Notes */}
      {hasData && (
        <div
          style={{
            marginTop: "auto",
            paddingTop: 10,
            borderTop: "1px solid var(--border)",
            fontSize: 12,
            color: "var(--text-secondary)",
            display: "grid",
            gap: 4,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <span>
              Ownership: <strong className="mono">{(ownershipConfidence ?? 0).toFixed(2)}</strong>
            </span>
            <span>
              Completeness: <strong className="mono">{Math.round((completeness ?? 0) * 100)}%</strong>
            </span>
          </div>
          {reviewReasons && reviewReasons.length > 0 && (
            <div style={{ fontSize: 11, color: "var(--warning)" }}>
              {reviewReasons[0]}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function PartyInput({
  label,
  value,
  placeholder,
  mono,
  onChange,
  confidence,
  diagnostic,
  active,
  onSelect,
  accentColor,
}: {
  label: string;
  value: string;
  placeholder: string;
  mono?: boolean;
  onChange: (v: string) => void;
  confidence?: number;
  diagnostic?: string | null;
  active: boolean;
  onSelect: () => void;
  accentColor: string;
}) {
  const borderColor = active ? "#2563EB" : value ? accentColor : "var(--border)";
  return (
    <label style={{ display: "grid", gap: 4, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>{label}</span>
        {typeof confidence === "number" && confidence > 0 && (
          <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
            {confidence.toFixed(2)}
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
          width: "100%",
          minWidth: 0,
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

function PartyTextarea({
  label,
  value,
  placeholder,
  onChange,
  confidence,
  diagnostic,
  active,
  onSelect,
  accentColor,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  confidence?: number;
  diagnostic?: string | null;
  active: boolean;
  onSelect: () => void;
  accentColor: string;
}) {
  const borderColor = active ? "#2563EB" : value ? accentColor : "var(--border)";
  return (
    <label style={{ display: "grid", gap: 4, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>{label}</span>
        {typeof confidence === "number" && confidence > 0 && (
          <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
            {confidence.toFixed(2)}
          </span>
        )}
      </div>
      <textarea
        rows={3}
        value={value}
        placeholder={placeholder}
        onFocus={onSelect}
        onClick={onSelect}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: "100%",
          minWidth: 0,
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
      {diagnostic && !value && (
        <span style={{ fontSize: 11, color: "var(--warning)" }}>{diagnostic}</span>
      )}
    </label>
  );
}
