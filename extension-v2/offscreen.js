let modelStatus = "idle";
let lastRunAt = 0;
let lastEntityCount = 0;
let nerPipeline = null;
let pipelineInitAttempted = false;

function pushSpan(spans, start, end, label, score) {
  if (start < 0 || end <= start) return;
  spans.push({ label, start, end, score, source: "ner" });
}

function detectHeuristicEntities(text) {
  const spans = [];

  // Basic PERSON heuristic: two consecutive capitalized words.
  const personRe = /\b([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/g;
  let match;
  while ((match = personRe.exec(text)) !== null) {
    pushSpan(spans, match.index, match.index + match[0].length, "PERSON", 0.62);
  }

  // Basic LOCATION heuristic with simple context prefix.
  const locationRe = /\b(?:in|at|from)\s+([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)\b/g;
  while ((match = locationRe.exec(text)) !== null) {
    const phrase = match[1];
    const start = match.index + match[0].indexOf(phrase);
    pushSpan(spans, start, start + phrase.length, "LOCATION", 0.58);
  }

  // Basic ORGANIZATION heuristic for common suffixes.
  const orgRe = /\b([A-Z][A-Za-z&.\s]{2,}\s+(?:Inc|LLC|Ltd|Corp|Company|University))\b/g;
  while ((match = orgRe.exec(text)) !== null) {
    pushSpan(spans, match.index, match.index + match[0].length, "ORGANIZATION", 0.57);
  }

  return spans;
}

async function ensurePipeline() {
  if (nerPipeline || pipelineInitAttempted) return nerPipeline;
  pipelineInitAttempted = true;
  modelStatus = "loading";
  try {
    // Optional local bundle path. If unavailable, we fail open to heuristics.
    const mod = await import("./vendor/transformers.bundle.js");
    const pipelineFactory = mod?.pipeline || mod?.default?.pipeline;
    if (typeof pipelineFactory !== "function") throw new Error("pipeline factory missing");
    nerPipeline = await pipelineFactory("token-classification", "Xenova/bert-base-NER", {
      revision: "main"
    });
    modelStatus = "ready";
    return nerPipeline;
  } catch (_error) {
    modelStatus = "heuristic";
    nerPipeline = null;
    return null;
  }
}

function mapNerTagToLabel(rawTag) {
  const tag = String(rawTag || "").replace(/^B-/, "").replace(/^I-/, "").toUpperCase();
  if (tag === "PER" || tag === "PERSON") return "PERSON";
  if (tag === "LOC" || tag === "LOCATION") return "LOCATION";
  if (tag === "ORG" || tag === "ORGANIZATION") return "ORGANIZATION";
  return null;
}

async function detectModelEntities(text) {
  const pipeline = await ensurePipeline();
  if (!pipeline) return [];
  try {
    const raw = await pipeline(text, { ignore_labels: ["O"] });
    if (!Array.isArray(raw)) return [];
    const spans = [];
    for (const entity of raw) {
      const label = mapNerTagToLabel(entity?.entity || entity?.entity_group || entity?.label);
      if (!label) continue;
      const start = Number(entity?.start);
      const end = Number(entity?.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      pushSpan(spans, start, end, label, Number(entity?.score || 0.6));
    }
    return spans;
  } catch (_error) {
    modelStatus = "heuristic";
    return [];
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.action === "offscreen:status") {
    sendResponse({ modelStatus, lastRunAt, lastEntityCount });
    return true;
  }
  if (message?.action !== "offscreen:ner") return undefined;
  (async () => {
    const text = String(message?.text || "");
    const modelEntities = await detectModelEntities(text);
    const entities = modelEntities.length > 0 ? modelEntities : detectHeuristicEntities(text);
    if (modelStatus === "idle") modelStatus = "heuristic";
    lastRunAt = Date.now();
    lastEntityCount = entities.length;
    sendResponse({ entities, modelStatus });
  })();
  return true;
});
