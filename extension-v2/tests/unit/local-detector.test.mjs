import test from "node:test";
import assert from "node:assert/strict";
import { detectLocal } from "../../detector/local-detector.js";

test("detects email and credit card spans", async () => {
  const spans = await detectLocal(
    "Reach me at foo@bar.com and use 4111-1111-1111-1111",
    ["EMAIL_ADDRESS", "CREDIT_CARD"],
    { enableEntropy: false }
  );
  assert.equal(spans.some((s) => s.label === "EMAIL_ADDRESS"), true);
  assert.equal(spans.some((s) => s.label === "CREDIT_CARD"), true);
});

test("skips unknown labels", async () => {
  const spans = await detectLocal("foo@bar.com", ["PERSON"], { enableEntropy: false });
  assert.equal(spans.length, 0);
});
