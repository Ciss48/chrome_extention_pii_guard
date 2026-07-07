import test from "node:test";
import assert from "node:assert/strict";
import { isValidLuhn, isValidPhone, isValidUsSsn, isValidVnCccd, isValidVnMst, isValidVnPlateProvince } from "../../validators.js";

test("luhn validator", () => {
  assert.equal(isValidLuhn("4111 1111 1111 1111"), true);
  assert.equal(isValidLuhn("4111 1111 1111 1112"), false);
});

test("US SSN validator", () => {
  assert.equal(isValidUsSsn("123-45-6789"), true);
  assert.equal(isValidUsSsn("000-45-6789"), false);
});

test("VN CCCD validator", () => {
  // Real-world miss that motivated this phase: province 031, century/gender 2 (male, born 2003).
  assert.equal(isValidVnCccd("031203567897"), true);
  // Formatted 3-3-3-3 grouping normalizes to the same valid digits.
  assert.equal(isValidVnCccd("031 203 567 897"), true);
  // Bad province (099 > 096) and non-zero leading digit.
  assert.equal(isValidVnCccd("991203567897"), false);
  assert.equal(isValidVnCccd("097203567897"), false);
  // Century/gender 8 => 23xx birth year (future) => rejected.
  assert.equal(isValidVnCccd("031803567897"), false);
  // Wrong length.
  assert.equal(isValidVnCccd("03120356789"), false);
});

test("VN MST checksum validator", () => {
  // Verified real public company tax codes.
  assert.equal(isValidVnMst("0101248141"), true); // FPT
  assert.equal(isValidVnMst("0100109106"), true); // Viettel
  assert.equal(isValidVnMst("0101245486"), true); // Vingroup
  assert.equal(isValidVnMst("0300588569"), true); // Vinamilk
  assert.equal(isValidVnMst("0100230800"), true); // Techcombank
  // Dependent-unit suffix keeps the same 10-digit checksum.
  assert.equal(isValidVnMst("0101248141-016"), true);
  // Wrong check digit.
  assert.equal(isValidVnMst("0101248142"), false);
  // Wrong length.
  assert.equal(isValidVnMst("010124814"), false);
});

test("VN vehicle plate province validator", () => {
  assert.equal(isValidVnPlateProvince("30A-123.45"), true);
  assert.equal(isValidVnPlateProvince("51G1-234.56"), true);
  assert.equal(isValidVnPlateProvince("10A-123.45"), false); // province < 11
});

test("phone validator excludes a formatted CCCD but keeps VN mobiles", () => {
  // A formatted 12-digit CCCD belongs to VN_CCCD, not PHONE.
  assert.equal(isValidPhone("031-203-567-897"), false);
  // A real VN mobile is still a phone.
  assert.equal(isValidPhone("0912345678"), true);
  assert.equal(isValidPhone("091 234 5678"), true);
});
