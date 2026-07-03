# Privacy Listing Copy (Draft)

PII Guard masks selected personal data in supported chat composers before text is sent.

- Detection and masking run locally in the browser by default.
- No cloud scanning service is required for core behavior.
- Optional backend mode is user opt-in and localhost-only.
- Local vault entries are short-lived and encrypted at rest with a deterministic device key (defense-in-depth, not key management).
- Vault contents are not included in config export/import.
- Tier 2 NER may download an approximately 110 MB model (`Xenova/bert-base-NER`) on first use; only model weights are fetched, never your prompt text for third-party scanning.
