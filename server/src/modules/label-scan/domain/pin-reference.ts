/**
 * Offline authorized Indian postal directory validator backed by
 * `data/postal/in_postal_directory.json` (19,238 unique Indian PIN codes,
 * GeoNames India Postal Codes, CC BY 4.0).
 *
 * Handles multiple localities/districts and ambiguous multi-state PINs without
 * fabricating or silently replacing missing OCR values.
 */

import fs from "node:fs";
import path from "node:path";

type CompactPostalTuple = [string[], string[], string[]];
type PostalDirectoryMap = Record<string, CompactPostalTuple>;

export interface PinValidationResult {
  knownPin: boolean;
  verified: boolean;
  ambiguous: boolean;
  conflict: boolean;
  reason: string | null;
}

const STATE_ALIASES: Record<string, string[]> = {
  "delhi": ["new delhi", "nct of delhi"],
  "new delhi": ["delhi", "nct of delhi"],
  "odisha": ["orissa"],
  "orissa": ["odisha"],
  "puducherry": ["pondicherry"],
  "pondicherry": ["puducherry"],
  "uttarakhand": ["uttaranchal"],
  "jammu & kashmir": ["jammu and kashmir"],
  "jammu and kashmir": ["jammu & kashmir"],
  "andaman & nicobar islands": ["andaman and nicobar islands"],
};

const CITY_ALIASES: Record<string, string[]> = {
  "bengaluru": ["bangalore", "bangalore north", "bangalore south"],
  "bangalore": ["bengaluru"],
  "gurugram": ["gurgaon"],
  "gurgaon": ["gurugram"],
  "mumbai": ["bombay", "mumbai suburban"],
  "chennai": ["madras"],
  "kolkata": ["calcutta"],
  "vadodara": ["baroda"],
  "paschim medinipur": ["west midnapore", "midnapore", "medinipur", "kharagpur"],
  "west midnapore": ["paschim medinipur", "midnapore", "medinipur"],
  "purba medinipur": ["east midnapore"],
  "hyderabad": ["k.v.rangareddy", "rangareddy", "seri lingampally", "secunderabad"],
};

let cachedDirectory: PostalDirectoryMap | null | undefined;

function loadPostalDirectory(): PostalDirectoryMap | null {
  if (cachedDirectory !== undefined) {
    return cachedDirectory;
  }
  const candidates = [
    path.resolve(import.meta.dir, "../../../../data/postal/in_postal_directory.json"),
    path.resolve(process.cwd(), "data/postal/in_postal_directory.json"),
    path.resolve(process.cwd(), "../../data/postal/in_postal_directory.json"),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      cachedDirectory = JSON.parse(fs.readFileSync(filePath, "utf-8")) as PostalDirectoryMap;
      return cachedDirectory;
    }
  }
  cachedDirectory = null;
  return null;
}

function normalizeGeoToken(value: string | null): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[.&]/g, " ")
    .replace(/\s+/g, " ");
}

function expandAliases(token: string, aliasMap: Record<string, string[]>): string[] {
  if (!token) return [];
  const aliases = aliasMap[token] ?? [];
  return [token, ...aliases.map(normalizeGeoToken)];
}

function matchesAnyCandidate(extracted: string, candidates: string[], aliasMap: Record<string, string[]>): boolean {
  const expanded = expandAliases(extracted, aliasMap);
  return candidates.some((cand) => {
    const nc = normalizeGeoToken(cand);
    if (!nc) return false;
    return expanded.some((ex) => ex === nc || nc.includes(ex) || ex.includes(nc));
  });
}

export function validateLocationWithPinReference(
  pinCode: string | null,
  city: string | null,
  state: string | null
): PinValidationResult {
  if (!pinCode) {
    return { knownPin: false, verified: false, ambiguous: false, conflict: false, reason: null };
  }

  const directory = loadPostalDirectory();
  const entry = directory?.[pinCode];
  if (!entry) {
    return { knownPin: false, verified: false, ambiguous: false, conflict: false, reason: null };
  }

  const [states, districts, places] = entry;
  const locationCandidates = [...districts, ...places];
  const normCity = normalizeGeoToken(city);
  const normState = normalizeGeoToken(state);
  const multiState = states.length > 1;
  const multiLocality = districts.length > 1 || places.length > 1;

  const stateMatches = Boolean(normState) && matchesAnyCandidate(normState, states, STATE_ALIASES);
  const cityMatches = Boolean(normCity) && matchesAnyCandidate(normCity, locationCandidates, CITY_ALIASES);

  if (normState && !stateMatches) {
    return {
      knownPin: true,
      verified: false,
      ambiguous: multiState,
      conflict: true,
      reason: `Extracted state "${state}" does not match PIN ${pinCode} (${states.join(" / ")})`,
    };
  }

  if (normCity && !cityMatches) {
    return {
      knownPin: true,
      verified: false,
      ambiguous: multiLocality,
      conflict: true,
      reason: `Extracted city "${city}" does not match PIN ${pinCode}`,
    };
  }

  if (multiState && !normState) {
    return {
      knownPin: true,
      verified: false,
      ambiguous: true,
      conflict: false,
      reason: `PIN ${pinCode} spans multiple states (${states.join(" / ")}) — manual review required`,
    };
  }

  if (stateMatches && cityMatches) {
    return {
      knownPin: true,
      verified: true,
      ambiguous: multiState || multiLocality,
      conflict: false,
      reason: null,
    };
  }

  return {
    knownPin: true,
    verified: false,
    ambiguous: multiState || multiLocality,
    conflict: false,
    reason: null,
  };
}
