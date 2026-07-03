export const ENTITY_LABELS = [
  "PERSON",
  "LOCATION",
  "ORGANIZATION",
  "EMAIL_ADDRESS",
  "PHONE_NUMBER",
  "CREDIT_CARD",
  "IN_AADHAAR",
  "IN_PAN",
  "IN_GSTIN",
  "IN_IFSC",
  "IN_UPI_ID",
  "IN_VOTER_ID",
  "IN_PASSPORT",
  "IN_VEHICLE_REG",
  "IN_DRIVING_LICENSE",
  "US_SSN",
  "IP_ADDRESS"
];

export const PATTERNS = [
  { label: "EMAIL_ADDRESS", regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, guard: "@", tier: 1 },
  { label: "PHONE_NUMBER", regex: /\b(?:\+?\d{1,3}[-\s]?)?(?:\(?\d{3,5}\)?[-\s]?)?\d{3,5}[-\s]?\d{4}\b/g, guard: undefined, tier: 1 },
  { label: "CREDIT_CARD", regex: /\b(?:\d[ -]*?){13,19}\b/g, guard: undefined, tier: 1 },
  { label: "IN_AADHAAR", regex: /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g, guard: undefined, tier: 1 },
  { label: "IN_PAN", regex: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, guard: undefined, tier: 1 },
  { label: "IN_GSTIN", regex: /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g, guard: undefined, tier: 1 },
  { label: "IN_IFSC", regex: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g, guard: "0", tier: 1 },
  { label: "IN_UPI_ID", regex: /\b[a-z0-9.\-_]{2,}@[a-z]{2,}(?!\.)\b/gi, guard: "@", tier: 1 },
  { label: "IN_VOTER_ID", regex: /\b[A-Z]{3}[0-9]{7}\b/g, guard: undefined, tier: 1 },
  { label: "IN_PASSPORT", regex: /\b[A-Z][0-9]{7}\b/g, guard: undefined, tier: 1 },
  { label: "IN_VEHICLE_REG", regex: /\b[A-Z]{2}[ -]?\d{1,2}[ -]?[A-Z]{1,3}[ -]?\d{4}\b/g, guard: undefined, tier: 1 },
  { label: "IN_DRIVING_LICENSE", regex: /\b[A-Z]{2}[ -]?\d{2}[ -]?\d{11}\b/g, guard: undefined, tier: 1 },
  { label: "US_SSN", regex: /\b\d{3}-\d{2}-\d{4}\b/g, guard: "-", tier: 1 },
  { label: "IP_ADDRESS", regex: /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g, guard: ".", tier: 1 }
];

export const PATTERN_GUARDS = Object.fromEntries(PATTERNS.map((p) => [p.label, p.guard]));

export const LARGE_TEXT_SKIP_LABELS = new Set([
  "PHONE_NUMBER",
  "CREDIT_CARD",
  "IN_VEHICLE_REG",
  "IN_DRIVING_LICENSE"
]);

export function compilePatterns() {
  return PATTERNS.map((pattern) => ({
    ...pattern,
    regex: new RegExp(pattern.regex.source, pattern.regex.flags)
  }));
}
