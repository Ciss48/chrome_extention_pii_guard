export const ENTITY_LABELS = [
  "PERSON",
  "LOCATION",
  "ORGANIZATION",
  "EMAIL_ADDRESS",
  "PHONE_NUMBER",
  "CREDIT_CARD",
  "VN_CCCD",
  "VN_CMND",
  "VN_MST",
  "VN_BHXH",
  "VN_VEHICLE_REG",
  "VN_PASSPORT",
  "US_SSN",
  "IP_ADDRESS"
];

// VN structured-ID patterns are ordered before PHONE_NUMBER/CREDIT_CARD so that on an
// exact-range collision the shared overlapResolver keeps the more specific VN label.
export const PATTERNS = [
  { label: "EMAIL_ADDRESS", regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, guard: "@", tier: 1 },
  { label: "VN_CCCD", regex: /\b0\d{2}[ .-]?\d{3}[ .-]?\d{3}[ .-]?\d{3}\b/g, guard: undefined, tier: 1 },
  { label: "VN_CMND", regex: /\b\d{9}\b/g, guard: undefined, tier: 1, context: ["cmnd", "chứng minh", "chung minh", "căn cước", "can cuoc", "cccd"] },
  { label: "VN_MST", regex: /\b\d{10}(?:-\d{3})?\b/g, guard: undefined, tier: 1, context: ["mst", "mã số thuế", "ma so thue", "tax code"], contextMobileOnly: true },
  { label: "VN_BHXH", regex: /\b\d{10}\b/g, guard: undefined, tier: 1, context: ["bhxh", "bảo hiểm xã hội", "bao hiem xa hoi", "sổ bảo hiểm", "so bao hiem", "social insurance"] },
  { label: "VN_VEHICLE_REG", regex: /\b[1-9]\d(?:[A-Z]{1,2}\d?|[ -][A-Z]\d)[ -]?(?:\d{3}\.\d{2}|\d{4,5})\b/g, guard: undefined, tier: 1 },
  { label: "VN_PASSPORT", regex: /\b[A-Z]\d{7}\b/g, guard: undefined, tier: 1 },
  { label: "PHONE_NUMBER", regex: /\b(?:\+?\d{1,3}[-\s]?)?(?:\(?\d{3,5}\)?[-\s]?)?\d{3,5}[-\s]?\d{4}\b/g, guard: undefined, tier: 1 },
  { label: "CREDIT_CARD", regex: /\b(?:\d[ -]*?){13,19}\b/g, guard: undefined, tier: 1 },
  { label: "US_SSN", regex: /\b\d{3}-\d{2}-\d{4}\b/g, guard: "-", tier: 1 },
  { label: "IP_ADDRESS", regex: /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g, guard: ".", tier: 1 }
];

export const LARGE_TEXT_SKIP_LABELS = new Set([
  "PHONE_NUMBER",
  "CREDIT_CARD",
  "VN_VEHICLE_REG"
]);

export function compilePatterns() {
  return PATTERNS.map((pattern) => ({
    ...pattern,
    regex: new RegExp(pattern.regex.source, pattern.regex.flags)
  }));
}
