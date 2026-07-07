# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

PII Guard — a Chrome MV3 extension (plain ES modules, **no build step**) that masks PII before text is sent to AI chat sites (chatgpt.com, claude.ai, gemini.google.com, grok.com). All code lives in `extension-v2/`. Target users are Vietnamese: the country-specific Tier-1 set is now first-class `VN_*` (`VN_CCCD`, `VN_CMND`, `VN_MST`, `VN_BHXH`, `VN_VEHICLE_REG`, `VN_PASSPORT`) — the old `IN_*` (India) scaffold has been removed. `todolist.md` (Vietnamese) is the current work board.

Key docs: `docs/plan.en.md` is the authoritative plan — **Appendix A wins over narrative text** if they conflict. `extension-v2/docs/cws-audit.md` is the pre-release checklist.

## Commands

All commands run from `extension-v2/`:

```bash
npm test                 # full gate: selfcheck + unit tests + ReDoS check + precision check
npm run selfcheck        # structural invariant asserts (see below — this WILL fail on careless refactors)
npm run test:unit        # node --test tests/unit/*.test.mjs
node --test tests/unit/validators.test.mjs   # run a single test file
npm run test:redos       # each pattern must match adversarial inputs in <50ms
npm run test:precision   # detector precision >= 0.97 on tests/fixtures/structured.json
npm run test:e2e         # Playwright; requires `npx playwright install chromium` + real network/site access
```

There is no lint or build. To run the extension: load `extension-v2/` unpacked at `chrome://extensions` (Developer mode), and click **Reload** on the extension card after every code change.

### selfcheck.mjs is a grep gate

`selfcheck.mjs` asserts that specific strings/regexes exist in `manifest.json`, `content_script.js`, `vault.js`, `offscreen.js`, `background.js`, `popup/*`, etc. (e.g. the literal `mode === "send" ? 500 : 3000` timeout policy, `withStorageQueue`, toast copy strings). When renaming or refactoring anything, run `npm run selfcheck` and update its asserts deliberately — they encode the plan's execution locks.

## Fixed architecture rules (from plan.en.md §A.2 — do not violate)

- No synthetic send re-dispatch; the send model is **block once → sanitize → user sends again** (gated by `allowNextSendUntil`).
- No fetch/XHR/WebSocket monkey-patching in the default path (selfcheck enforces this for `content_script.js`).
- `sanitizeText()` in `content_script.js` is the **only** place that assigns placeholders and writes vault mappings.
- Local mode must work with no backend and no NER model warmup (fail-open to Tier 1).
- Detectors are **spans-only**: they return `{ start, end, label, score, source: "regex"|"ner"|"entropy"|"custom" }[]`. Masking/placeholder assignment happens solely in the shared layer (`common.js` `overlapResolver` + `buildMaskedText` → `[LABEL_N]` placeholders).

## Architecture

Three execution contexts wired by message passing:

1. **Content scripts** (both injected at `document_start` on the 4 supported hosts):
   - `content_script_bootstrap.js` (isolated world) dynamically `import()`s `content_script.js` as an ES module — that's why `content_script.js` and its imports must be listed in `web_accessible_resources` in `manifest.json`. Adding a new module imported by the content script requires adding it there too.
   - `clipboard_interceptor.js` (MAIN world) patches `navigator.clipboard.writeText` for Smart Restore. The two worlds talk via CustomEvents (`__ss_resolved`, `__ss_write_request`/`__ss_write_resolved`), with a 1s timeout falling back to placeholder text.
   - `content_script.js` intercepts paste / Enter / send-button click / form submit (capture phase, synchronous `preventDefault`, then async sanitize). Per-site composer/send-button selectors live in `SITE_SELECTORS`.

2. **Background service worker** (`background.js`): badge stats, vault GC alarm (every 5 min), and relaying `ner` messages to the offscreen document (`ensureOffscreen()`).

3. **Offscreen document** (`offscreen.js`): runs Tier 2 NER via `vendor/transformers.bundle.js` (Xenova/bert-base-NER, ~110 MB downloaded on first use). MV3 CSP forces single-threaded WASM (`numThreads = 1`, no blob workers). Falls back to capitalization heuristics if the model fails. `vendor/` is a prebuilt bundle + ORT WASM binaries — never hand-edit.

### Detection tiers (local mode)

- **Tier 1**: regexes in `patterns.js` (+ `guard` substring pre-check) validated by checksums/structure in `validators.js` (Luhn, VN CCCD structure, VN MST mod-11 checksum, VN plate province, SSN rules, phone heuristics). `local-detector.js` enforces a 100 ms total regex budget and skips noisy labels on texts >5000 chars. Some VN patterns are **context-gated**: a pattern's optional `context: string[]` requires a keyword within a ±40-char window (see `hasContextKeyword`); `VN_CMND`/`VN_BHXH` are always gated, `VN_MST` is gated (`contextMobileOnly`) only when its digits look like a VN mobile number.
- **Custom rules** (`custom_rules.js`, stored in `chrome.storage.local`): user regexes run *first* and support `redact` and `allowlist` modes; allowlist ranges suppress overlapping Tier 1 matches.
- **Tier 2 NER**: only for text ≤5000 chars; timeout 500 ms on the send path, 3000 ms on paste. Timeout on send + `blockOnUncertain` config = block the send (paranoid mode); otherwise fail-open.
- **Tier 3**: Shannon-entropy scan for token-like strings (`ENTROPY` label).
- **Presidio mode** (`detector/presidio-detector.js`): optional POST to `http://127.0.0.1:9400/detect`; any failure silently falls back to `detectLocal`. No server exists in this repo.

### Vault (Smart Restore)

`vault.js` stores placeholder→original mappings AES-GCM-encrypted in `chrome.storage.local`, key derived from the extension ID (obfuscation only — see the threat model in `docs/plan.en.md` before claiming it is "encrypted" in user-facing copy). Entries expire by TTL (config, default 15 min), capped at 200 entries / 2 MB with oldest-first eviction. All writes go through `withStorageQueue` to serialize storage access.

### Config

`DEFAULT_CONFIG` in `common.js` is the single source of defaults; content script and popup both merge stored config over it. Adding an entity type means touching `ENTITY_LABELS` in `patterns.js` (which drives the default entity toggles), a pattern + optional validator, the popup entity list, and `tests/fixtures/structured.json`.

## Known gotchas

- The popup "Sites" setting only toggles protection within the 4 hosts granted in `manifest.json`; it cannot add new sites (no dynamic content-script registration yet).
- Attachments are never scanned — only a warning toast is shown.
- **VN vs. PHONE labeling:** most 10-digit VN identifiers also satisfy the permissive `PHONE_NUMBER` regex, so both spans fire at the detector level. VN structured patterns are ordered *before* `PHONE_NUMBER` in `PATTERNS` so the shared `overlapResolver` keeps the more specific VN label at runtime; `scripts/precision.mjs` bypasses `overlapResolver`, so its fixtures list *both* co-firing labels in `expected`. `isValidPhone` rejects a 12-digit value only when `isValidVnCccd` passes (formatted CCCD → `VN_CCCD`, not phone).
- **VN mobile spacing gap (known):** the generic `PHONE_NUMBER` regex needs a terminal 4-digit group, so it catches `0912345678`, `091 234 5678`, and `+84912345678` but **not** the common 4-3-3/dotted forms (`0912 345 678`, `0912.345.678`). VN-specific phone formatting is deferred (`docs/plan.en.md` §1.4) — improving it means touching the shared, ReDoS-sensitive phone regex.
