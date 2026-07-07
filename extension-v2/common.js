import { ENTITY_LABELS } from "./patterns.js";

export const DEFAULT_CONFIG = {
  detector: "local",
  entities: Object.fromEntries(ENTITY_LABELS.map((label) => [label, true])),
  vaultTtlMinutes: 15,
  nerEnabled: true,
  blockOnUncertain: false,
  sites: ["chatgpt.com", "claude.ai", "gemini.google.com", "grok.com"]
};

export function getTodayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

export function isExtensionContextValid() {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

export function overlapResolver(spans) {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end || b.score - a.score);
  const picked = [];
  for (const span of sorted) {
    const hasOverlap = picked.some((p) => !(span.end <= p.start || span.start >= p.end));
    if (!hasOverlap) picked.push(span);
  }
  return picked.sort((a, b) => a.start - b.start);
}

export function buildMaskedText(text, spans, startIndex = 0) {
  let output = "";
  let cursor = 0;
  const replacements = [];
  let placeholderIndex = startIndex;
  for (const span of spans) {
    output += text.slice(cursor, span.start);
    const placeholder = `[${span.label}_${placeholderIndex}]`;
    placeholderIndex += 1;
    replacements.push({ placeholder, original: text.slice(span.start, span.end), label: span.label });
    output += placeholder;
    cursor = span.end;
  }
  output += text.slice(cursor);
  return { maskedText: output, replacements, nextPlaceholderIndex: placeholderIndex };
}
