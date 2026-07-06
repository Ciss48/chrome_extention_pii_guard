import { pipeline, env } from "./vendor/transformers.bundle.js";
import { mapNerTagToLabel, mergeAdjacentSpans } from "./detector/ner-normalize.mjs";

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;
env.backends.onnx.wasm.wasmPaths = chrome.runtime.getURL("vendor/");
// MV3 CSP blocks blob: workers; single-thread WASM avoids importScripts worker failures.
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
// TODO: replace "main" with the pinned commit hash from
// https://huggingface.co/Xenova/bert-base-NER/commits/main once confirmed.
const NER_MODEL_REVISION = "main";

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
    nerPipeline = await pipeline("token-classification", "Xenova/bert-base-NER", {
      revision: NER_MODEL_REVISION,
      quantized: true
    });
    modelStatus = "ready";
    return nerPipeline;
  } catch (_error) {
    modelStatus = "heuristic";
    nerPipeline = null;
    return null;
  }
}

async function detectModelEntities(text) {
  const ner = await ensurePipeline();
  if (!ner) return [];
  try {
    const raw = await ner(text, { ignore_labels: ["O"] });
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
    return mergeAdjacentSpans(spans, text);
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
