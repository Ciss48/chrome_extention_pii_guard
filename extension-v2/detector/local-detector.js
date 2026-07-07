import { compilePatterns, LARGE_TEXT_SKIP_LABELS } from "../patterns.js";
import { isValidLuhn, isValidPhone, isValidUsSsn, isValidVnCccd, isValidVnMst, isValidVnPlateProvince } from "../validators.js";
import { getCustomRules } from "../custom_rules.js";

const COMPILED = compilePatterns();
const REGEX_BUDGET_MS = 100;
const CONTEXT_WINDOW = 40;

// Scan a ±CONTEXT_WINDOW-char window (in the already-lowercased text) around a match
// for any of the (lowercase, accented + unaccented) context keywords.
function hasContextKeyword(textLower, start, end, keywords) {
  const from = Math.max(0, start - CONTEXT_WINDOW);
  const to = Math.min(textLower.length, end + CONTEXT_WINDOW);
  const windowText = textLower.slice(from, to);
  return keywords.some((keyword) => windowText.includes(keyword));
}

function startsWithVnMobilePrefix(value) {
  return /^0[35789]/.test(value.replace(/[^\d]/g, ""));
}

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
  if (label === "US_SSN") return isValidUsSsn(value);
  if (label === "PHONE_NUMBER") return isValidPhone(value);
  if (label === "VN_CCCD") return isValidVnCccd(value);
  if (label === "VN_MST") return isValidVnMst(value);
  if (label === "VN_VEHICLE_REG") return isValidVnPlateProvince(value);
  return true;
}

export async function detectLocal(text, enabledEntities, options = {}) {
  const textLower = text.toLowerCase();
  const spans = [];
  const allowlistRanges = [];
  const isLargeText = text.length > 5000;
  const startedAt = Date.now();
  let budgetExceeded = false;

  // Apply custom rules first (redact / allowlist)
  try {
    const custom = await getCustomRules();
    for (const rule of custom) {
      try {
        if (!rule || !rule.enabled) continue;
        // site restriction
        if (Array.isArray(rule.sites) && rule.sites.length > 0 && options.host) {
          const host = String(options.host || "").toLowerCase();
          const matchesHost = rule.sites.some((s) => host === s || host.endsWith(`.${s}`));
          if (!matchesHost) continue;
        }
        const flags = rule.flags || "g";
        const re = new RegExp(rule.pattern, flags.includes("g") ? flags : `g${flags}`);
        let m;
        if (rule.mode === "allowlist") {
          while ((m = re.exec(text)) !== null) {
            allowlistRanges.push([m.index, m.index + m[0].length]);
            if (Date.now() - startedAt > REGEX_BUDGET_MS) break;
          }
        } else {
          // redact mode by default
          while ((m = re.exec(text)) !== null) {
            spans.push({ start: m.index, end: m.index + m[0].length, label: rule.label || "CUSTOM", score: 1, source: "custom" });
            if (Date.now() - startedAt > REGEX_BUDGET_MS) {
              budgetExceeded = true;
              break;
            }
          }
        }
      } catch (_e) {
        // ignore invalid rules
        continue;
      }
      if (budgetExceeded) break;
    }
  } catch (_e) {
    // ignore storage failures
  }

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
      // skip if overlapping allowlist
      const start = match.index;
      const end = match.index + value.length;
      let overlapped = false;
      for (const r of allowlistRanges) {
        if (!(end <= r[0] || start >= r[1])) {
          overlapped = true;
          break;
        }
      }
      if (overlapped) continue;
      // Optional context-keyword gating (±40-char window). Patterns flagged
      // contextMobileOnly only require the keyword when the value looks like a VN
      // mobile number (VN_MST: a mobile-prefix 10-digit passes the checksum ~9% of
      // the time, so it needs an "MST" keyword to win over PHONE_NUMBER).
      if (Array.isArray(pattern.context) && pattern.context.length > 0) {
        const contextRequired = !pattern.contextMobileOnly || startsWithVnMobilePrefix(value);
        if (contextRequired && !hasContextKeyword(textLower, start, end, pattern.context)) continue;
      }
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
