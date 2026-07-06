# Chrome Web Store Pre-Submit Audit

## Permissions Justification

| Permission | Why it is required |
| --- | --- |
| `storage` | Store user config, stats, and short-lived vault entries locally. |
| `alarms` | Run periodic vault garbage collection (TTL enforcement). |
| `offscreen` | Run local NER inference in an MV3 offscreen document. |

## Host Permissions

| Host pattern | Why it is required |
| --- | --- |
| `*://chatgpt.com/*` | Inject paste/send/copy interception on ChatGPT. |
| `*://claude.ai/*` | Inject paste/send/copy interception on Claude. |
| `*://gemini.google.com/*` | Inject paste/send/copy interception on Gemini. |
| `*://grok.com/*` | Inject paste/send/copy interception on Grok. |
| `https://huggingface.co/*` | Download NER model weights (data only) on first use. |
| `https://cdn.jsdelivr.net/*` | Optional CDN mirror for model artifacts. |

All host checks are also gated in runtime via the popup-managed allowlist.

## Model Download Disclosure

- Model: `Xenova/bert-base-NER` (quantized), approximately **110 MB** on first NER use.
- Download happens from Hugging Face (or mirror) as **model data**, not remote code.
- Model is cached locally (IndexedDB/browser cache); no prompt text is sent for scanning.
- Tier 1 regex/validator protection remains active while the model downloads.
- Users can disable Tier 2 NER via the popup toggle (`nerEnabled`).

## Privacy / Threat-Model Alignment

- Default path has no fetch/XHR monkey-patching in `content_script.js`.
- Prompt content is sanitized locally before send for supported flows.
- Vault is local, TTL-bounded cache with deterministic device-key obfuscation at rest (defense-in-depth, not key management).
- Vault is not exported in config backup.
- Vault inspector uses per-row click-to-confirm reveal and auto-hide on blur.

## Security Review

- No `eval` in extension source.
- No `innerHTML` assignment from untrusted text.
- Content-script toasts use text-only DOM updates and ARIA live regions.
- No remote code execution: Transformers.js library and ONNX WASM are vendored under `vendor/`.
- `wasm-unsafe-eval` is declared only for the local ONNX runtime in extension pages.

## Operational Checks

| Gate | Command | Status |
| --- | --- | --- |
| Selfcheck (grep + wiring) | `npm run selfcheck` | Pass |
| Unit tests | `npm run test:unit` | Pass |
| ReDoS runtime gate | `npm run test:redos` | Pass |
| Structured precision >= 0.97 | `npm run test:precision` | Pass (1.0000) |
| Full CI script | `npm test` | Pass |

## Manual Ship Checks (recorded)

- [ ] Smart Restore via AI "Copy" button on ChatGPT (programmatic `writeText` bridge).
- [ ] Paste-path feels instant on 10 KB Tier-1 text.
- [ ] Send-path waits <= 500 ms for NER then masks or fail-opens.

## Reviewer Sign-off

- Reviewer:
- Date:
- Notes:
