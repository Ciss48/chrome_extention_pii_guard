import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const extDir = path.dirname(fileURLToPath(import.meta.url));

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

async function run() {
  const manifestPath = path.join(extDir, "manifest.json");
  const manifest = readJson(manifestPath);
  assert(manifest.manifest_version === 3, "manifest_version must be 3");
  assert(Array.isArray(manifest.content_scripts), "content_scripts must exist");
  const contentScriptEntry = manifest.content_scripts?.[0]?.js?.[0];
  assert(contentScriptEntry === "content_script_bootstrap.js", "manifest should load content script via bootstrap file");
  const warBlocks = manifest.web_accessible_resources || [];
  const contentModuleResources = new Set(
    warBlocks.flatMap((block) => block.resources || [])
  );
  for (const resource of [
    "content_script.js",
    "patterns.js",
    "validators.js",
    "vault.js",
    "detector/local-detector.js",
    "detector/presidio-detector.js"
  ]) {
    assert(contentModuleResources.has(resource), `web_accessible_resources must expose ${resource} for bootstrap import`);
  }
  const pkg = readJson(path.join(extDir, "package.json"));
  assert(pkg?.scripts?.test && pkg?.scripts?.selfcheck, "package.json should expose test and selfcheck scripts");

  const contentPath = path.join(extDir, "content_script.js");
  const content = fs.readFileSync(contentPath, "utf8");
  assert(!/fetch|XMLHttpRequest/.test(content), "default content_script.js must not contain fetch/XHR monkey-patching");
  assert(/detectNerWithTimeout/.test(content), "content_script.js must include timeout-based NER call");
  assert(/mode === "send" \? 500 : 3000/.test(content), "send/paste NER timeout policy must be present");
  assert(/execCommand\("insertText"/.test(content), "contentEditable write path should attempt native insertText first");
  assert(/new Set\(tokens\)/.test(content), "copy restore should dedupe placeholders before vault lookup");
  assert(/PII Guard does not scan attachments/.test(content), "content_script.js must include attachment warning toast");
  assert(/function isSiteAllowed/.test(content), "content_script.js must centralize site allowlist checks");
  assert(/__ss_write_request/.test(content), "content_script.js must answer programmatic-copy restore requests");
  assert(/function restorePlaceholders/.test(content), "content_script.js must expose shared placeholder restorer");
  assert(/Programmatic send detected/.test(content), "content_script.js must warn on programmatic send fallback");
  assert(/role", "status"/.test(content) && /aria-live", "polite"/.test(content), "content toast should be screen-reader friendly");
  const vaultPath = path.join(extDir, "vault.js");
  const vaultCode = fs.readFileSync(vaultPath, "utf8");
  assert(/withStorageQueue/.test(vaultCode), "vault.js must serialize storage writes with queue");
  const interceptorCode = fs.readFileSync(path.join(extDir, "clipboard_interceptor.js"), "utf8");
  assert(/navigator\.clipboard/.test(interceptorCode) && /writeText/.test(interceptorCode), "clipboard_interceptor.js must patch navigator.clipboard.writeText");
  const detectorPath = path.join(extDir, "detector", "local-detector.js");
  const detectorCode = fs.readFileSync(detectorPath, "utf8");
  assert(/REGEX_BUDGET_MS\s*=\s*100/.test(detectorCode), "local detector must enforce regex runtime budget");
  const offscreenPath = path.join(extDir, "offscreen.js");
  const offscreenCode = fs.readFileSync(offscreenPath, "utf8");
  assert(/label,\s*start,\s*end,\s*score,\s*source:\s*"ner"/.test(offscreenCode), "offscreen NER spans must use label/source fields");
  assert(/numThreads\s*=\s*1/.test(offscreenCode), "offscreen ONNX must use single-thread WASM for MV3");
  assert(/lastRunAt/.test(offscreenCode) && /lastEntityCount/.test(offscreenCode), "offscreen should track NER run telemetry");
  const backgroundPath = path.join(extDir, "background.js");
  const backgroundCode = fs.readFileSync(backgroundPath, "utf8");
  assert(/stats:updated/.test(backgroundCode), "background.js must handle stats:updated badge refresh");
  assert(/ner:status/.test(backgroundCode), "background.js must handle ner:status");
  assert(/DEFAULT_CONFIG/.test(backgroundCode), "background default config should initialize entity toggles");
  const popupJsPath = path.join(extDir, "popup", "popup.js");
  const popupJsCode = fs.readFileSync(popupJsPath, "utf8");
  assert(/Confirm reveal/.test(popupJsCode), "popup vault reveal should require click-to-confirm");
  assert(/selectorMissCount/.test(popupJsCode), "popup should surface selector miss observability");
  assert(/renderNerStatusLine/.test(popupJsCode), "popup should render live NER status line");
  assert(/normalizeSitesList/.test(popupJsCode), "popup should normalize and validate sites input");

  const popupPath = path.join(extDir, "popup", "popup.html");
  const popupHtml = fs.readFileSync(popupPath, "utf8");
  assert(/id="nerEnabled"/.test(popupHtml), "popup must expose NER enable toggle");
  assert(/id="healthBanner"/.test(popupHtml), "popup must expose health banner");
  assert(/id="dismissHealthBanner"/.test(popupHtml), "popup must expose dismissible health warning control");
  assert(/id="exportConfig"/.test(popupHtml) && /id="importConfig"/.test(popupHtml), "popup must expose config import/export controls");
  assert(/id="sitesInput"/.test(popupHtml) && /id="saveSites"/.test(popupHtml), "popup must expose sites allowlist controls");
  assert(/id="blockOnUncertain"/.test(popupHtml), "popup must expose paranoid mode toggle");
  assert(/id="nerStatusLine"/.test(popupHtml), "popup must expose NER status line");
  assert(/id="previewInput"/.test(popupHtml) && /id="runPreview"/.test(popupHtml), "popup must expose test preview controls");
  assert(/aria-live="polite"/.test(popupHtml), "popup status areas should be aria-live polite");
  assert(fs.existsSync(path.join(extDir, "docs", "cws-audit.md")), "docs/cws-audit.md must exist");

  const { isValidLuhn, isValidUsSsn, isValidVnCccd, isValidVnMst } = await import(path.join(extDir, "validators.js"));
  const { detectLocal } = await import(path.join(extDir, "detector", "local-detector.js"));

  assert(isValidLuhn("4111 1111 1111 1111"), "Luhn valid fixture failed");
  assert(!isValidLuhn("4111 1111 1111 1112"), "Luhn invalid fixture failed");
  assert(!isValidUsSsn("000-12-3456"), "SSN invalid fixture failed");
  assert(isValidVnCccd("031203567897"), "VN CCCD valid fixture failed (real-world miss)");
  assert(!isValidVnCccd("991203567897"), "VN CCCD bad-province fixture failed");
  assert(isValidVnMst("0101248141"), "VN MST checksum valid fixture failed (FPT)");

  const spans = await detectLocal(
    "Contact me at foo@bar.com and card 4111-1111-1111-1111",
    ["EMAIL_ADDRESS", "CREDIT_CARD"],
    { enableEntropy: false }
  );
  assert(spans.some((s) => s.label === "EMAIL_ADDRESS"), "Local detector should detect email");
  assert(spans.some((s) => s.label === "CREDIT_CARD"), "Local detector should detect credit card");

  const cccdSpans = await detectLocal("CCCD của tôi là 031203567897 nhé", ["VN_CCCD"], { enableEntropy: false });
  assert(cccdSpans.some((s) => s.label === "VN_CCCD"), "Local detector should detect VN_CCCD");

  const gatedSpans = await detectLocal("Dãy số 0123456789 ngẫu nhiên", ["VN_BHXH"], { enableEntropy: false });
  assert(!gatedSpans.some((s) => s.label === "VN_BHXH"), "VN_BHXH must stay context-gated without a keyword");
  const bhxhSpans = await detectLocal("Sổ BHXH 0123456789 đã cấp", ["VN_BHXH"], { enableEntropy: false });
  assert(bhxhSpans.some((s) => s.label === "VN_BHXH"), "VN_BHXH should fire with a context keyword");

  console.log("Self-check passed.");
}

run().catch((error) => {
  console.error("Self-check failed:", error.message);
  process.exit(1);
});
