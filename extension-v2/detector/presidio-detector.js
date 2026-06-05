import { detectLocal } from "./local-detector.js";

export async function detectWithPresidio(text, enabledEntities) {
  try {
    const result = await fetch("http://127.0.0.1:9400/detect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, entities: enabledEntities })
    });
    if (!result.ok) throw new Error(`Presidio error ${result.status}`);
    const payload = await result.json();
    return (payload.entities || []).map((e) => ({
      start: e.start,
      end: e.end,
      label: e.label,
      score: e.score ?? 0.9,
      source: e.source || "ner"
    }));
  } catch (_error) {
    return detectLocal(text, enabledEntities, { enableEntropy: true });
  }
}
