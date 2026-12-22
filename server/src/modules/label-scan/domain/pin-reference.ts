/**
 * Optional local authorized Indian PIN-code reference dataset for validating
 * extracted city and state pairs without guessing or silently overwriting OCR evidence.
 */

export interface PinReferenceEntry {
  pin: string;
  cities: string[];
  state: string;
}

const PIN_REFERENCE_DATA: Record<string, PinReferenceEntry> = {
  "110001": { pin: "110001", cities: ["New Delhi", "Delhi"], state: "New Delhi" },
  "400001": { pin: "400001", cities: ["Mumbai"], state: "Maharashtra" },
  "400072": { pin: "400072", cities: ["Mumbai"], state: "Maharashtra" },
  "411001": { pin: "411001", cities: ["Pune"], state: "Maharashtra" },
  "411045": { pin: "411045", cities: ["Pune"], state: "Maharashtra" },
  "452001": { pin: "452001", cities: ["Indore"], state: "Madhya Pradesh" },
  "452010": { pin: "452010", cities: ["Indore"], state: "Madhya Pradesh" },
  "462001": { pin: "462001", cities: ["Bhopal"], state: "Madhya Pradesh" },
  "462016": { pin: "462016", cities: ["Bhopal"], state: "Madhya Pradesh" },
  "500001": { pin: "500001", cities: ["Hyderabad"], state: "Telangana" },
  "500032": { pin: "500032", cities: ["Hyderabad"], state: "Telangana" },
  "560001": { pin: "560001", cities: ["Bengaluru", "Bangalore"], state: "Karnataka" },
  "600001": { pin: "600001", cities: ["Chennai"], state: "Tamil Nadu" },
  "700001": { pin: "700001", cities: ["Kolkata"], state: "West Bengal" },
  "700144": { pin: "700144", cities: ["Kolkata"], state: "West Bengal" },
  "721301": {
    pin: "721301",
    cities: ["Kharagpur", "Paschim Medinipur", "Medinipur"],
    state: "West Bengal",
  },
};

export interface PinValidationResult {
  knownPin: boolean;
  verified: boolean;
  conflict: boolean;
  reason: string | null;
}

function normalizeGeoToken(value: string | null): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function validateLocationWithPinReference(
  pinCode: string | null,
  city: string | null,
  state: string | null
): PinValidationResult {
  if (!pinCode) {
    return { knownPin: false, verified: false, conflict: false, reason: null };
  }

  const entry = PIN_REFERENCE_DATA[pinCode];
  if (!entry) {
    return { knownPin: false, verified: false, conflict: false, reason: null };
  }

  const normCity = normalizeGeoToken(city);
  const normState = normalizeGeoToken(state);
  const expectedState = normalizeGeoToken(entry.state);

  const stateMatches =
    Boolean(normState) &&
    (normState === expectedState ||
      (expectedState === "new delhi" && normState === "delhi"));

  const cityMatches =
    Boolean(normCity) &&
    entry.cities.some((c) => {
      const nc = normalizeGeoToken(c);
      return nc === normCity || normCity.includes(nc) || nc.includes(normCity);
    });

  if (normState && !stateMatches) {
    return {
      knownPin: true,
      verified: false,
      conflict: true,
      reason: `Extracted state "${state}" does not match PIN ${pinCode} (${entry.state})`,
    };
  }

  if (normCity && !cityMatches) {
    return {
      knownPin: true,
      verified: false,
      conflict: true,
      reason: `Extracted city "${city}" does not match PIN ${pinCode}`,
    };
  }

  if (stateMatches && cityMatches) {
    return { knownPin: true, verified: true, conflict: false, reason: null };
  }

  return { knownPin: true, verified: false, conflict: false, reason: null };
}
