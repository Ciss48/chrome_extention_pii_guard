import path from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const patternsPath = path.join(root, "patterns.js");
const moduleUrl = new URL(`file://${patternsPath}`);
const { PATTERNS } = await import(moduleUrl.href);

const TEST_INPUTS = [
  "a".repeat(32768),
  "1".repeat(32768),
  "A".repeat(32768),
  "(((())))".repeat(4000),
  "foo@bar.com and card 4111-1111-1111-1111"
];

const BUDGET_MS = 50;
let hasFailure = false;

for (const pattern of PATTERNS) {
  for (const input of TEST_INPUTS) {
    const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
    const start = performance.now();
    regex.test(input);
    const elapsed = performance.now() - start;
    if (elapsed > BUDGET_MS) {
      hasFailure = true;
      console.error(`ReDoS gate failure: ${pattern.label} took ${elapsed.toFixed(2)}ms`);
      break;
    }
  }
}

if (hasFailure) {
  process.exit(1);
}

console.log("ReDoS gate passed.");
