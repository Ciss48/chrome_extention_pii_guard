export function mapNerTagToLabel(rawTag) {
  const tag = String(rawTag || "").replace(/^B-/, "").replace(/^I-/, "").toUpperCase();
  if (tag === "PER" || tag === "PERSON") return "PERSON";
  if (tag === "LOC" || tag === "LOCATION") return "LOCATION";
  if (tag === "ORG" || tag === "ORGANIZATION") return "ORGANIZATION";
  return null;
}

export function mergeAdjacentSpans(spans, text) {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const merged = [];
  for (const span of sorted) {
    const prev = merged[merged.length - 1];
    const gap = prev ? text.slice(prev.end, span.start) : null;
    if (prev && prev.label === span.label && /^\s*$/.test(gap || "")) {
      prev.end = span.end;
      prev.score = Math.min(prev.score, span.score);
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}
