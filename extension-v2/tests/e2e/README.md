# E2E Tests (Playwright)

Run locally with a real Chrome profile (requires network + ChatGPT access):

```bash
cd extension-v2
npx playwright install chromium
npm run test:e2e
```

## Covered

- `chatgpt.spec.mjs` — paste masking golden path (with manual fallback note if selectors drift)

## TODO

- Claude / Gemini / Grok variants
- Typed-send guard
- Copy-restore round-trip
