import test from "node:test";
import assert from "node:assert/strict";
import { detectLocal } from "../../detector/local-detector.js";
import { buildMaskedText } from "../../common.js";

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

test("email beats UPI handle on dotted-domain address", async () => {
  const spans = await detectLocal("pay foo@bar.com", ["EMAIL_ADDRESS", "IN_UPI_ID"], { enableEntropy: false });
  assert.equal(
    spans.some((s) => s.label === "EMAIL_ADDRESS" && s.end - s.start === "foo@bar.com".length),
    true
  );
});

test("UPI handle without a TLD is not flagged as email", async () => {
  const spans = await detectLocal("pay user@okicici", ["EMAIL_ADDRESS", "IN_UPI_ID"], { enableEntropy: false });
  assert.equal(spans.some((s) => s.label === "EMAIL_ADDRESS"), false);
  assert.equal(spans.some((s) => s.label === "IN_UPI_ID"), true);
});

test("numbers placeholders increment in detection order", () => {
  const text = "0321241194 foo@bar.com";
  const spans = [
    { start: 0, end: 10, label: "PHONE_NUMBER" },
    { start: 11, end: 22, label: "EMAIL_ADDRESS" }
  ];
  const { maskedText, replacements } = buildMaskedText(text, spans);
  assert.equal(maskedText, "[PHONE_NUMBER_0] [EMAIL_ADDRESS_1]");
  assert.deepEqual(replacements.map((r) => r.placeholder), ["[PHONE_NUMBER_0]", "[EMAIL_ADDRESS_1]"]);
});

test("placeholder numbering can continue from an offset", () => {
  const text = "0321241194";
  const spans = [{ start: 0, end: 10, label: "PHONE_NUMBER" }];
  const { maskedText } = buildMaskedText(text, spans, 4);
  assert.equal(maskedText, "[PHONE_NUMBER_4]");
});
