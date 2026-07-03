import { compilePatterns, LARGE_TEXT_SKIP_LABELS } from "../patterns.js";
import { isValidAadhaar, isValidLuhn, isValidPan, isValidPhone, isValidUpi, isValidUsSsn } from "../validators.js";

const COMPILED = compilePatterns();
const REGEX_BUDGET_MS = 100;

function computeEntropy(str) {
  const freq = new Map();
  for (const c of str) freq.set(c, (freq.get(c) || 0) + 1);
  let entropy = 0;
  for (const count of freq.values()) {
    const p = count / str.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function isValidByLabel(label, value) {
  if (label === "CREDIT_CARD") return isValidLuhn(value);
  if (label === "IN_AADHAAR") return isValidAadhaar(value);
  if (label === "IN_PAN") return isValidPan(value);
  if (label === "US_SSN") return isValidUsSsn(value);
  if (label === "PHONE_NUMBER") return isValidPhone(value);
  if (label === "IN_UPI_ID") return isValidUpi(value);
  return true;
}

export async function detectLocal(text, enabledEntities, options = {}) {
  const textLower = text.toLowerCase();
  const spans = [];
  const isLargeText = text.length > 5000;
  const startedAt = Date.now();
  let budgetExceeded = false;

  for (const pattern of COMPILED) {
    if (Date.now() - startedAt > REGEX_BUDGET_MS) {
      budgetExceeded = true;
      break;
    }
    if (!enabledEntities.includes(pattern.label)) continue;
    if (isLargeText && LARGE_TEXT_SKIP_LABELS.has(pattern.label)) continue;
    if (pattern.guard && !textLower.includes(pattern.guard.toLowerCase())) continue;

    pattern.regex.lastIndex = 0;
    let match;
    while ((match = pattern.regex.exec(text)) !== null) {
      if (Date.now() - startedAt > REGEX_BUDGET_MS) {
        budgetExceeded = true;
        break;
      }
      const value = match[0];
      if (!isValidByLabel(pattern.label, value)) continue;
      spans.push({
        start: match.index,
        end: match.index + value.length,
        label: pattern.label,
        score: 1,
        source: "regex"
      });
    }
    if (budgetExceeded) break;
  }

  if (options.enableEntropy && !isLargeText && !budgetExceeded) {
    const tokenRegex = /\b[A-Za-z0-9+/=_-]{16,}\b/g;
    let token;
    while ((token = tokenRegex.exec(text)) !== null) {
      if (Date.now() - startedAt > REGEX_BUDGET_MS) break;
      const value = token[0];
      if (computeEntropy(value) >= 4.2) {
        spans.push({
          start: token.index,
          end: token.index + value.length,
          label: "ENTROPY",
          score: 0.5,
          source: "entropy"
        });
      }
    }
  }

  return spans;
}
