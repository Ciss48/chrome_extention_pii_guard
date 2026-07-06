# PII Guard (ChatbotExtension)

Browser extension that masks personally identifiable information (PII) before text is sent to AI chat sites. Detection runs locally in the browser by default; an optional Presidio backend is available for advanced NER.

The extension lives in [`extension-v2/`](extension-v2/).

## Supported sites

- [chatgpt.com](https://chatgpt.com)
- [claude.ai](https://claude.ai)
- [gemini.google.com](https://gemini.google.com)
- [grok.com](https://grok.com)

## Install (load unpacked)

No build step is required — the extension is plain JavaScript ES modules.

1. Open your browser extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the `extension-v2/` folder in this repository.
5. Pin **PII Guard v2** from the toolbar for quick access to settings.

After code changes, click **Reload** on the extension card on the extensions page.

## Usage

### Paste

When you paste text into a chat composer on a supported site, PII is replaced with indexed placeholders (for example `[EMAIL_ADDRESS_0]`) before it appears in the input box. A toast in the bottom-right confirms how many items were redacted.

### Send

When you press Enter or click Send, the composer is scanned again. If PII is found, the text is masked and the send is blocked once — press Send again to submit the sanitized version.

### Copy (Smart Restore)

When you copy an AI reply that contains placeholders, the extension can restore original values from the local vault so pasted text reads naturally again.

### Attachments

File attachments are **not** scanned. A warning is shown if you attempt to send attachments.

## Popup settings

Click the extension icon to open the popup:

| Setting | Description |
| --- | --- |
| **Detector → Local** | Default. All detection runs in the browser; no server required. |
| **Detector → Presidio** | Opt-in. Uses a local backend at `http://127.0.0.1:9400/detect`; falls back to local detection if unavailable. |
| **Vault TTL** | How long originals are kept for Smart Restore (15 / 30 / 60 minutes). |
| **Enable Tier 2 NER** | Detects names, locations, and organizations in addition to regex-based patterns. |
| **Block send if uncertain** | Paranoid mode — blocks send when NER times out on the send path. |
| **Entities** | Toggle which PII types to mask. |
| **Test Preview** | Paste sample text and preview masking without visiting a chat site. |
| **Sites** | Add or remove hostnames where protection is active. |
| **Vault** | Inspect stored placeholder → original mappings. |
| **Export / Import Config** | Backup and restore settings. |

## Detected entity types

Emails, phone numbers, credit cards, IP addresses, US SSN, and Indian identifiers (Aadhaar, PAN, GSTIN, IFSC, UPI ID, voter ID, passport, vehicle registration, driving license). With NER enabled, person names, locations, and organizations are also detected.

## Optional: Presidio backend

Only needed if you select **Presidio** in the popup. The extension sends:

```
POST http://127.0.0.1:9400/detect
Content-Type: application/json

{ "text": "...", "entities": ["EMAIL_ADDRESS", "..."] }
```

There is no Presidio server in this repository — run your own service on port 9400, or stay on **Local** detection.

## Quick try

1. Load the extension (see [Install](#install-load-unpacked)).
2. Open the popup → **Test Preview** → paste `Contact me at john@example.com or 555-123-4567` → **Run Preview**.
3. Open a supported chat site and paste the same text — it should be masked automatically.

## Development

From the `extension-v2/` directory:

```bash
cd extension-v2
npm test
```

This runs the self-check, unit tests, and ReDoS checks. E2E tests (Playwright) are planned — see [`extension-v2/tests/e2e/README.md`](extension-v2/tests/e2e/README.md).

## Documentation

- [`docs/plan.en.md`](docs/plan.en.md) — technical review and build plan
- [`extension-v2/docs/cws-audit.md`](extension-v2/docs/cws-audit.md) — Chrome Web Store audit notes
- [`extension-v2/docs/privacy-listing-copy.md`](extension-v2/docs/privacy-listing-copy.md) — privacy listing copy
