import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const fixturesPath = path.join(root, "tests", "fixtures", "structured.json");
const { detectLocal } = await import(path.join(root, "detector", "local-detector.js"));

const STRUCTURED_LABELS = [
  "EMAIL_ADDRESS",
  "PHONE_NUMBER",
  "CREDIT_CARD",
  "VN_CCCD",
  "VN_CMND",
  "VN_MST",
  "VN_BHXH",
  "VN_VEHICLE_REG",
  "VN_PASSPORT",
  "US_SSN",
  "IP_ADDRESS"
];

const fixtures = JSON.parse(fs.readFileSync(fixturesPath, "utf8"));
let tp = 0;
let fp = 0;

for (const fixture of fixtures) {
  const expected = new Set(fixture.expected || []);
  const spans = await detectLocal(fixture.text, STRUCTURED_LABELS, { enableEntropy: false });
  const detected = new Set(spans.map((s) => s.label));

  for (const label of detected) {
    if (expected.has(label)) {
      tp += 1;
    } else {
      fp += 1;
    }
  }

  for (const label of expected) {
    if (!detected.has(label)) {
      console.warn(`Warning: missed expected ${label} in: ${fixture.text.slice(0, 60)}...`);
    }
  }
}

const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
console.log(`Structured precision: ${precision.toFixed(4)} (${tp} TP, ${fp} FP)`);

if (precision < 0.97) {
  console.error("Precision gate failed: need >= 0.97");
  process.exit(1);
}

console.log("Precision gate passed.");
