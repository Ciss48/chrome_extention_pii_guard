import test from "node:test";
import assert from "node:assert/strict";
import { isValidAadhaar, isValidLuhn, isValidPan, isValidUsSsn } from "../../validators.js";

test("luhn validator", () => {
  assert.equal(isValidLuhn("4111 1111 1111 1111"), true);
  assert.equal(isValidLuhn("4111 1111 1111 1112"), false);
});

test("PAN validator", () => {
  assert.equal(isValidPan("ABCDE1234F"), true);
  assert.equal(isValidPan("ABCD1234F"), false);
});

test("US SSN validator", () => {
  assert.equal(isValidUsSsn("123-45-6789"), true);
  assert.equal(isValidUsSsn("000-45-6789"), false);
});

test("Aadhaar validator negative fixture", () => {
  assert.equal(isValidAadhaar("4321 5678 9012"), false);
});
