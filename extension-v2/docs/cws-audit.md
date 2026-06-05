# Chrome Web Store Pre-Submit Audit

## Permissions Justification

- `storage`: configuration, stats, and vault metadata.
- `alarms`: periodic vault garbage collection.
- `offscreen`: local NER execution in offscreen document.

## Host Permissions

- `*://chatgpt.com/*`
- `*://claude.ai/*`
- `*://gemini.google.com/*`
- `*://grok.com/*`

All host checks are also gated in runtime via the popup-managed allowlist.

## Privacy/Threat-Model Alignment

- Default path has no fetch/XHR monkey-patching in `content_script.js`.
- Prompt content is sanitized locally before send for supported flows.
- Vault is local, TTL-bounded cache; not exported in config backup.
- Vault inspector uses per-row click-to-confirm reveal and auto-hide on blur.

## Security Review

- No `eval` in extension source.
- No `innerHTML` assignment from untrusted text.
- Content-script toasts use text-only DOM updates and ARIA live regions.

## Operational Checks

- Selfcheck command: `node selfcheck.mjs`
- Unit tests: `node --test tests/unit/*.test.mjs`
- ReDoS runtime gate: `node scripts/redos-check.mjs`
