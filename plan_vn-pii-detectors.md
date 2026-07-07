# Plan — VN_* Vietnamese PII Detectors (todolist Priority 1)

Status: **approved 2026-07-07** (decisions: drop `IN_*` scaffold entirely; scope below).
Refs: `todolist.md` (Ưu tiên 1), `docs/plan.en.md` §1.4 (Post-MVP VN first-class), `CLAUDE.md`.

## Context

The product targets Vietnamese users, but every country-specific Tier-1 pattern in
`extension-v2/patterns.js` is an India scaffold (`IN_*`). Verified real-world failure:
CCCD `031203567897` is not detected because

1. `IN_AADHAAR` requires first digit 2–9 — VN CCCD always starts with `0` (province codes 001–096);
2. the `PHONE_NUMBER` regex does catch the 12-digit run, but `validators.js:66`
   rejects any ≥12-digit string without formatting chars as "not a phone".

This phase replaces the scaffold with a first-class `VN_*` entity set, keeping the
generic entities (EMAIL_ADDRESS, PHONE_NUMBER, CREDIT_CARD, US_SSN, IP_ADDRESS) and the
Tier-2/3 pipeline untouched.

**Approved product decision:** remove all 9 `IN_*` patterns, their validators, fixtures,
and selfcheck asserts. Do not keep them behind a toggle.

## Entity specifications

Placeholder style follows the existing `[LABEL_N]` convention automatically.

### VN_CCCD — Căn cước công dân (12 digits) — ungated
- Regex: `/\b0\d{2}[ .-]?\d{3}[ .-]?\d{3}[ .-]?\d{3}\b/g` (solid 12 digits or 3-3-3-3 grouping; first digit always `0`).
- Validator `isValidVnCccd(value)` (new, in `validators.js`), on normalized digits:
  - length exactly 12;
  - province code (digits 1–3) in `001`–`096`;
  - birth-year sanity from century/gender digit `c` (digit 4) + `yy` (digits 5–6):
    year = `1900 + 100*floor(c/2) + yy`; reject years in the future (this also kills
    `c ≥ 4` codes until year 2100). Structure per Thông tư 07/2016/TT-BCA.
- Test vector (real-world miss, must pass): `031203567897` → province 031, c=2 → male
  born 2003. Negatives: `991203567897` (bad province), `038012345678` (c=8 → year 23xx, future).

### VN_CMND — old 9-digit ID — context-gated
- Regex: `/\b\d{9}\b/g`, only accepted when a context keyword is within ±40 chars:
  `["cmnd", "chứng minh", "chung minh", "căn cước", "can cuoc", "cccd"]`.
- No structural checksum exists; 9 bare digits without gating would destroy precision.
- Note: CMND is legally phased out since 2025 but still appears in pasted documents. Ship ON.

### VN_MST — mã số thuế (10 or 10-3 digits) — checksum
- Regex: `/\b\d{10}(?:-\d{3})?\b/g`.
- Validator `isValidVnMst(value)`: check digit on the first 10 digits —
  `N10 = 10 − ((31·N1 + 29·N2 + 23·N3 + 19·N4 + 17·N5 + 13·N6 + 7·N7 + 5·N8 + 3·N9) mod 11)`.
- **Verification step (blocking):** confirm the algorithm against ≥5 real public company
  MSTs (public registry data, e.g. FPT/Viettel/Vingroup) before trusting it.
  **Contingency:** if the documented algorithm does not reproduce real check digits,
  demote VN_MST to context-gated (`["mst", "mã số thuế", "ma so thue", "tax code"]`).
- **Phone collision rule:** a 10-digit VN mobile (starts `03/05/07/08/09`) passes the MST
  checksum ~9% of the time. In `isValidByLabel` for VN_MST: if digits start with a VN
  mobile prefix, additionally require an MST context keyword; otherwise checksum alone
  suffices. Keeps fixtures like `Gọi 0912345678` labeled PHONE_NUMBER only.

### VN_BHXH — social insurance (10 digits) — context-gated
- Regex: `/\b\d{10}\b/g` + context keywords
  `["bhxh", "bảo hiểm xã hội", "bao hiem xa hoi", "sổ bảo hiểm", "so bao hiem", "social insurance"]`.
- No public checksum exists → context gating is mandatory.

### VN_VEHICLE_REG — biển số xe — ungated
- Shapes: `30A-123.45`, `51G1-234.56`, `29B-1234`, motorbike `59-P1 123.45`.
- Regex (refine with fixtures):
  `/\b[1-9]\d(?:[A-Z]{1,2}\d?|[ -][A-Z]\d)[ -]?\d{3}(?:\.\d{2}|\d?)\b/g`
- Validator: province code (first 2 digits) in 11–99.
- Add to `LARGE_TEXT_SKIP_LABELS` (replaces the removed `IN_VEHICLE_REG`/`IN_DRIVING_LICENSE`).

### VN_PASSPORT — ungated
- Regex: `/\b[A-Z]\d{7}\b/g` (same shape as the removed `IN_PASSPORT`; VN series letters
  B/C/N/P are not a reliable whitelist). If precision fixtures show FP problems,
  fall back to context gating (`["hộ chiếu", "ho chieu", "passport"]`).

### Out of scope (explicit)
- VN bank account numbers — no national checksum, per-bank lengths → pure FP generator.
- NER improvements for Vietnamese names (Phase 4/5 territory).

## Code changes by file (all under `extension-v2/`)

1. **`detector/local-detector.js`** — new capability + wiring
   - Support optional `context: string[]` on patterns: after a regex match (before
     validator), lowercase-scan a ±40-char window around the span for any keyword.
     Keyword lists include accented + unaccented forms (text is `toLowerCase()`d already
     as `textLower`; reuse it).
   - Update `isValidByLabel`: remove `IN_AADHAAR`/`IN_PAN`/`IN_UPI_ID` branches; add
     `VN_CCCD → isValidVnCccd`, `VN_MST → isValidVnMst` (+ phone-prefix rule),
     `VN_VEHICLE_REG → province check`.
   - Update imports accordingly.

2. **`patterns.js`**
   - `ENTITY_LABELS`: remove the 9 `IN_*` labels; add `VN_CCCD`, `VN_CMND`, `VN_MST`,
     `VN_BHXH`, `VN_VEHICLE_REG`, `VN_PASSPORT`. (Popup toggles and
     `DEFAULT_CONFIG.entities` in `common.js` derive from this list — no popup change.)
   - `PATTERNS`: remove `IN_*` entries, add the 6 `VN_*` entries above (`tier: 1`,
     `guard: undefined` except none needed; context lists per spec).
   - `LARGE_TEXT_SKIP_LABELS`: swap `IN_VEHICLE_REG`/`IN_DRIVING_LICENSE` → `VN_VEHICLE_REG`.

3. **`validators.js`**
   - Remove `isValidAadhaar` (+ Verhoeff tables), `isValidPan`, `isValidUpi`.
   - Add `isValidVnCccd`, `isValidVnMst`, `isValidVnPlateProvince` (or fold into detector).
   - `isValidPhone`: replace the Aadhaar exclusion (line 63) with a CCCD exclusion —
     reject 12-digit values where `isValidVnCccd` passes (so a formatted CCCD like
     `031-203-567-897` is labeled VN_CCCD, not PHONE). Keep the ≥12-digit-unformatted
     rule at line 66 (it is now correct: VN_CCCD claims those strings).

4. **`tests/fixtures/structured.json`**
   - Remove IN_* fixtures (PAN, Aadhaar, UPI, GSTIN, IFSC rows and the Aadhaar negatives).
   - Add VN positives: `031203567897` (the real miss), a 3-3-3-3 spaced CCCD, CMND with
     context, MST 10-digit + 10-3, BHXH with context, plates `30A-123.45` / `51G1-234.56`,
     passport, VN phone `0912 345 678` and `+84 912 345 678`.
   - Add VN negatives: bare 9/10-digit numbers with no context, 12 digits not starting 0,
     CCCD with bad province / future birth year, order-id-like strings, phone that must
     NOT be labeled MST.
   - Keep the precision gate ≥ 0.97 (`scripts/precision.mjs`).

5. **`scripts/precision.mjs`** — `STRUCTURED_LABELS`: remove `IN_*`, add the 6 `VN_*` labels.

6. **`selfcheck.mjs`** (grep gate — update deliberately, per CLAUDE.md)
   - Remove `isValidAadhaar` import + asserts (lines 92, 99).
   - Add: `isValidVnCccd("031203567897")` is true; `isValidVnCccd("991203567897")` is false;
     `detectLocal` finds `VN_CCCD` in a sample sentence; context-gating assert
     (bare 10-digit string yields no `VN_BHXH` without keyword).

7. **`tests/unit/validators.test.mjs` / `tests/unit/local-detector.test.mjs`**
   - Remove Aadhaar/PAN validator tests and the two UPI-vs-email tests.
   - Add: CCCD valid/invalid vectors; MST checksum vectors (from the public-MST
     verification step); phone-vs-MST disambiguation; CMND/BHXH fire only with context;
     plate shapes; `031203567897` end-to-end through `detectLocal`.

8. **Docs**
   - `CLAUDE.md`: update project blurb + "Known gotchas" (IN_*/CCCD gotcha is fixed).
   - `docs/plan.en.md` §1.4: mark VN_* as shipped (Appendix A wins on conflicts — check it).
   - `todolist.md`: tick the Priority-1 checkboxes that this phase completes.
   - No `manifest.json` change (no new module files; `patterns.js`/`validators.js` are
     already in `web_accessible_resources`).

## Suggested implementation order

1. Context-gating support in `local-detector.js` + unit test (isolated, unblocks the rest).
2. Verify MST checksum against public MSTs → lock validator design (or trigger contingency).
3. New validators + unit tests.
4. `patterns.js` swap (drop `IN_*`, add `VN_*`).
5. Fixtures + `precision.mjs` labels; iterate regexes until precision ≥ 0.97 with zero
   missed-expected warnings.
6. `selfcheck.mjs` asserts.
7. Docs + todolist ticks.

## Verification

- `cd extension-v2 && npm test` — full gate: selfcheck + unit + ReDoS (<50 ms/pattern —
  all proposed regexes are linear, no nested quantifiers) + precision (≥0.97).
- Manual end-to-end: load `extension-v2/` unpacked → chatgpt.com → paste
  `"CCCD của tôi là 031203567897, MST 0101243150, gọi 0912345678"` → expect send blocked
  once and text masked as `[VN_CCCD_0] … [VN_MST_1] … [PHONE_NUMBER_2]`.
- Popup Preview box spot-checks for plate / BHXH / CMND context behavior.
- Confirm the popup entity list shows the 6 new `VN_*` toggles and no `IN_*` leftovers
  (config from a previous install may retain stale `entities` keys — verify merge
  behavior in `getConfig` handles removed labels gracefully; stale keys are harmless
  but must not crash `createEntityRows`).
