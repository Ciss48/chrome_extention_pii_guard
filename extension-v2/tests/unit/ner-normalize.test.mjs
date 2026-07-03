import test from "node:test";
import assert from "node:assert/strict";
import { mapNerTagToLabel, mergeAdjacentSpans } from "../../detector/ner-normalize.mjs";

test("maps NER tags to internal labels", () => {
  assert.equal(mapNerTagToLabel("B-PER"), "PERSON");
  assert.equal(mapNerTagToLabel("I-LOC"), "LOCATION");
  assert.equal(mapNerTagToLabel("ORG"), "ORGANIZATION");
  assert.equal(mapNerTagToLabel("O"), null);
});

test("merges adjacent same-label tokens", () => {
  const text = "Hari Prasad went home";
  const spans = [
    { label: "PERSON", start: 0, end: 4, score: 0.9 },
    { label: "PERSON", start: 5, end: 11, score: 0.8 }
  ];
  const merged = mergeAdjacentSpans(spans, text);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].start, 0);
  assert.equal(merged[0].end, 11);
});
