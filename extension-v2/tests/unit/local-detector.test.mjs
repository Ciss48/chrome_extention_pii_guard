import test from "node:test";
import assert from "node:assert/strict";
import { detectLocal } from "../../detector/local-detector.js";
import { buildMaskedText, overlapResolver } from "../../common.js";

const ALL_VN = ["VN_CCCD", "VN_CMND", "VN_MST", "VN_BHXH", "VN_VEHICLE_REG", "VN_PASSPORT", "PHONE_NUMBER"];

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

test("detects VN_CCCD including the real-world miss 031203567897", async () => {
  const spans = await detectLocal("CCCD của tôi là 031203567897 nhé", ["VN_CCCD"], { enableEntropy: false });
  const hit = spans.find((s) => s.label === "VN_CCCD");
  assert.ok(hit, "VN_CCCD should be detected");
  assert.equal(spans[0] && "CCCD của tôi là 031203567897 nhé".slice(hit.start, hit.end), "031203567897");
});

test("VN_CCCD rejects bad province and future birth year", async () => {
  const bad = await detectLocal("Thẻ 097203567897 và 031803567897", ["VN_CCCD"], { enableEntropy: false });
  assert.equal(bad.some((s) => s.label === "VN_CCCD"), false);
});

test("VN_CMND fires only with a context keyword", async () => {
  const withCtx = await detectLocal("CMND số 123456789 hết hạn", ["VN_CMND"], { enableEntropy: false });
  assert.equal(withCtx.some((s) => s.label === "VN_CMND"), true);
  const noCtx = await detectLocal("Mã đơn 123456789 đã xong", ["VN_CMND"], { enableEntropy: false });
  assert.equal(noCtx.some((s) => s.label === "VN_CMND"), false);
});

test("VN_BHXH fires only with a context keyword", async () => {
  const withCtx = await detectLocal("Sổ BHXH 0123456789 đã cấp", ["VN_BHXH"], { enableEntropy: false });
  assert.equal(withCtx.some((s) => s.label === "VN_BHXH"), true);
  const noCtx = await detectLocal("Dãy số 0123456789 bất kỳ", ["VN_BHXH"], { enableEntropy: false });
  assert.equal(noCtx.some((s) => s.label === "VN_BHXH"), false);
});

test("VN_MST validates by checksum; a VN mobile is not mislabeled as MST", async () => {
  const mst = await detectLocal("MST công ty 0101248141", ["VN_MST"], { enableEntropy: false });
  assert.equal(mst.some((s) => s.label === "VN_MST"), true);
  // 0912345678 fails the MST checksum and has a mobile prefix -> never VN_MST without context.
  const phone = await detectLocal("gọi 0912345678", ALL_VN, { enableEntropy: false });
  assert.equal(phone.some((s) => s.label === "VN_MST"), false);
  assert.equal(phone.some((s) => s.label === "PHONE_NUMBER"), true);
});

test("detects VN vehicle plate shapes", async () => {
  // Dotted 3.2, 2-letter+digit series, 4-digit serial, and 5-digit plain serial.
  for (const plate of ["30A-123.45", "51G1-234.56", "29B-1234", "29A-56942", "30E-12345"]) {
    const spans = await detectLocal(`Biển số ${plate}`, ["VN_VEHICLE_REG"], { enableEntropy: false });
    assert.equal(spans.some((s) => s.label === "VN_VEHICLE_REG"), true, `plate not detected: ${plate}`);
  }
});

test("end-to-end masking: CCCD, MST, and phone resolve to the right placeholders", async () => {
  const text = "CCCD của tôi là 031203567897, MST 0101248141, gọi 0912345678";
  const spans = await detectLocal(text, ALL_VN, { enableEntropy: false });
  const { maskedText } = buildMaskedText(text, overlapResolver(spans));
  assert.equal(maskedText, "CCCD của tôi là [VN_CCCD_0], MST [VN_MST_1], gọi [PHONE_NUMBER_2]");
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
