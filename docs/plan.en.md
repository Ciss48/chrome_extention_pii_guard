# PII Guard — Technical Review & Build Plan

**Prepared:** 2026-05-28
**Revised:** 2026-05-28 (architecture aligned with shipped Secret Sanitizer pattern)
**Tech-Lead Review:** 2026-05-28 — added §1.5 Threat Model, §1.7 Open Questions, Engineering Notes 10–14 (CSP/Trusted Types, Shadow DOM, ReDoS, Observability, Send-UX A/B), expanded Risk Register, hardened Phase 1.9 / 2.7 / 2.10 / 2.11 and Phase 3.9–3.14, tightened Ship Blockers and Timeline Assumptions.
**Target users:** Vietnamese users masking PII before AI chat prompts (see [§1.4](#14-target-market--entity-scope))

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
   - [1.4 Target Market & Entity Scope](#14-target-market--entity-scope)
   - [1.5 Threat Model](#15-threat-model-read-before-quoting-encrypted-vault)
   - [1.6 Execution Locks](#16-execution-locks-must-stay-true)
   - [1.7 Open Questions / Decisions Required](#17-open-questions--decisions-required-before-phase-1-kickoff)
2. [Appendix A — One-Page Execution Plan](#appendix-a--one-page-execution-plan)
3. [Build Plan — Phases](#7-build-plan--phases)
4. [API Contract](#9-api-contract)
5. [Risk Register](#11-risk-register)
6. [Timeline Summary](#14-timeline-summary)
7. [Reference Architecture — Conceptual Blueprint Only](#2-reference-architecture--conceptual-blueprint-only)
8. [What the Project Does](#3-what-the-project-does)
9. [Target Architecture](#4-target-architecture)
10. [Full Data Flow Diagrams](#8-full-data-flow-diagrams)
11. [Tech Stack Decisions](#12-tech-stack-decisions)
12. [Key Engineering Notes (incl. Notes 10–14: CSP, Shadow DOM, ReDoS, Observability, Send-UX A/B)](#13-key-engineering-notes)
13. [Pros & Cons Analysis](#5-pros--cons-analysis)
14. [Competitive Landscape](#6-competitive-landscape)
15. [Entity Type Reference](#10-entity-type-reference)
16. [Appendix B — Directory Layout (Target State)](#appendix-b--directory-layout-target-state)

---

## Start Here

If this is your first read, use this order:

1. Read **Section 1** (Executive Summary) for product intent and boundaries.
2. Read **Appendix A** for the practical execution board (what to build now).
3. Return to **Section 7** for phase-by-phase implementation detail.
4. Use **Section 9** only when implementing detector/API code.
5. Use **Sections 11 and 14** before release (risk + timeline gates).

Reader paths by role:

- **Tech lead / reviewer:** 1 -> Appendix A -> 7 -> 11 -> 14.
- **Implementer:** Appendix A -> 7 -> 9 -> 13.
- **Product / stakeholder:** 1 -> 6 -> Appendix A (A.5 ship blockers).

Glossary (plain language):

- **Tier 1:** deterministic regex + validators (fast, low latency).
- **Tier 2:** NER model for names/locations (higher recall, slower).
- **Tier 3:** entropy fallback for suspicious random-looking strings.
- **Fail-open:** if advanced detection times out, continue with safer baseline path.
- **Smart Restore:** copy-time replacement of placeholders back to original text.
- **Spans-only:** detector returns match positions; masking happens in one shared layer.

---

## Appendix A — One-Page Execution Plan

Use this as the execution board. If there is any conflict with earlier narrative text, this section wins.

How to use this appendix:

- At sprint start: read A.1 + A.4.
- During implementation: keep A.2 and A.3 open.
- Before merge/release: verify A.5 completely.

### A.1 Quick Start (read in 30s)

| Field | Value |
| --- | --- |
| MVP scope | Phases 0-3 |
| Core interception | Paste + Send + Copy (DOM-level only) |
| Send model | Block -> sanitize -> `allowNextSend` (one pass) |
| Detector contract | Spans-only |
| Placeholder format | `[LABEL_N]` |
| Backend | Optional, localhost-only, post-MVP |

Current recommendation:

- Build and ship Phases 0-3 first.
- Keep Phase 4 behind explicit opt-in after MVP metrics.

### A.2 Fixed Rules (do not change during build)

- No synthetic send re-dispatch.
- No fetch/XHR/WS monkey-patching in default path.
- `sanitizeText()` is the only place that assigns placeholders and writes vault mappings.
- Local mode must work without backend or model warmup.

### A.3 Runtime Contract (single source of truth)

```ts
type DetectionSpan = {
  start: number;
  end: number;
  label: string;
  score: number;
  source: "regex" | "ner" | "entropy";
};
```

| Layer | Input | Output | Responsibility |
| --- | --- | --- | --- |
| `local-detector` | text + enabled entities | `DetectionSpan[]` | Regex/validator + NER (Phase 2) + entropy |
| `presidio-detector` | text + enabled entities | `DetectionSpan[]` | Call `/detect`, normalize spans, fallback local |
| `sanitizeText()` | text + spans | masked text + replacements | Resolve overlap, assign `[LABEL_N]`, save vault |

### A.4 Build Board (Now / Next / Later)

| Stage | Goal | Exit Check |
| --- | --- | --- |
| **Now: P0** | Scaffold + one regex paste path | `foo@bar.com` -> `[EMAIL_ADDRESS_0]`; CI grep gate passes |
| **Next: P1** | Tier 1 core + vault + Smart Restore + send guard | Typed PII masked before send; restore round-trip passes |
| **Then: P2** | Offscreen NER integration | PERSON/LOCATION improved with timeout policy |
| **Then: P3** | Polish + release prep | E2E + CWS assets complete |
| **Later: P4** | Optional Presidio backend | Presidio mode stable; default local path unchanged |

### A.5 Ship Blockers (must all pass)

Quality gates:

- Structured-entity precision >= 0.97 on fixtures.
- Send-path added latency p95 <= 500 ms (NER enabled).
- Paste-path latency p95 <= 20 ms for 10 KB Tier 1 text.
- Smart Restore success >= 99% on supported E2E flows.

Security / privacy gates:

- Default extension path has zero fetch/XHR monkey-patching hits (CI grep).
- ReDoS CI gate passes for all shipped patterns (Note 12).
- CWS listing copy aligned with §1.5 threat model — no "encrypted vault protects you" phrasing.
- Vault inspector requires per-row reveal; vault never included in export/backup.
- No `eval`, no `innerHTML` from text inputs, Trusted Types compliance verified (Note 10).

Compatibility gates:

- E2E green on ChatGPT, Claude, Gemini, Grok for paste + send + copy.
- `composedPath()` Shadow-DOM probe verified on at least one shadow-root composer (Note 11).
- Accessibility: popup + toast pass keyboard-only + screen-reader smoke test (Phase 3.9).

Operational gates:

- Observability banner fires on simulated selector miss (Phase 3.11).
- Send-UX A/B decision logged with measured abandonment (Phase 3.14).
- Storage budget guard caps vault at 200 entries / 2 MB (Phase 2.11).

### A.6 Not in MVP

- File/image content scanning and redaction.
- Streaming response scanning.
- Enterprise MDM/audit workflows.
- Firefox/CLI/coding-tool integrations.

---

## 1. Executive Summary

**PII Guard** is a Chrome extension that strips personally identifiable information from text before it leaves the user's machine into an AI chat (ChatGPT, Claude, Gemini, Grok, custom sites). It is a **greenfield build** — no code is reused from any prior prototype. The architecture is modelled on the patterns proven in the author's separately shipped **Secret Sanitizer** extension, but every file is written fresh against the design in this plan.

**One-sentence summary:** Intercept text at paste/send, replace sensitive values with indexed placeholders, store originals briefly in an encrypted local vault, and restore them on copy when needed.

The architecture is **hybrid**:


| Tier                   | Where it runs                  | Detection                                                          | Setup                                                       |
| ---------------------- | ------------------------------ | ------------------------------------------------------------------ | ----------------------------------------------------------- |
| **Local (default)**    | Browser only                   | Regex + entropy (Tier 1) + Transformers.js NER (Tier 2, offscreen) | Zero — just install                                         |
| **Backend (optional)** | Localhost Go + Python/Presidio | spaCy `en_core_web_lg` + custom recognizers                        | Opt-in install for power users who want higher NER accuracy |


The local tier is the primary product. The backend tier is a swap-in detector for users who want higher PERSON/LOCATION recall — same UI, same placeholders, same vault, same Smart Restore.

**Interception strategy:** DOM-level events only — **paste** (catches pasted text + screenshot blobs), **send** (Enter keydown + send-button click; catches typed PII as a safety net), and **copy** (Smart Restore). Never fetch/XHR monkey-patching. This lets us claim — verifiably — that `grep -r "fetch\|XMLHttpRequest" content_script.js` returns zero results in the default build. The optional backend is opt-in and gated behind a popup toggle.

**Differentiators:**

1. **Privacy by architecture** — no user prompt text is sent to third-party scanning services in the default build. Verifiable by grep in extension code paths.
2. **Indexed placeholders + Smart Restore** — `[PERSON_0]`, `[EMAIL_ADDRESS_1]` round-trip cleanly through multi-turn conversations.
3. **At-rest-obfuscated local vault (AES-GCM with deterministic device key)** — originals stored locally with 15-minute default TTL. Treated as defense-in-depth cache, not a cryptographic secret store; see threat model in §1.5.
4. **Vietnamese PII first-class (product target)** — CCCD/CMND, MST (tax ID), BHXH, Vietnamese license plates, VN passport formats, and VN phone conventions. **Phase 1 uses a generic `IN_*` scaffold** until `VN_*` patterns are specified — see §1.4.

### At a glance

```mermaid
flowchart LR
    U([User]) -->|paste| CS[content_script<br/>sanitizeText]
    U -->|type then Enter| CS
    CS -->|Tier 1| RX[Regex + guards<br/>+ Luhn / Verhoeff]
    CS -->|Tier 2| NER[Transformers.js NER<br/>offscreen doc]
    CS -->|Tier 3| EN[Entropy fallback]
    CS -.->|opt-in only| PRX[Localhost Go + Presidio]
    RX --> M[overlap +<br/>LABEL_N placeholders]
    NER --> M
    EN --> M
    PRX --> M
    M --> V[(AES-GCM Vault<br/>15-min TTL)]
    M --> AI[AI Chat]
    AI -.copy reply.-> SR[Smart Restore<br/>MAIN-world hook]
    V --> SR
    SR --> Clip[(Clipboard)]
    Clip -.paste anywhere.-> U

    classDef opt fill:#fff3cd,stroke:#856404
    class PRX opt
```



### What ships in v1 (plain scope)

- Default local protection on supported chat sites (no required backend install).
- Regex/validator masking for structured PII + NER enhancement when available.
- Send-time guard for typed PII (not only pasted content).
- Smart Restore and local at-rest-obfuscated vault with TTL (see threat model in §1.5).
- Popup controls for entity toggles, sites, and basic visibility/stats.

### 1.4 Target Market & Entity Scope

**Who this is for:** Vietnamese users who paste or type sensitive information into ChatGPT, Claude, Gemini, Grok, or other allowed sites and need it masked before it leaves the browser.

**MVP Tier 1 scope (Phases 0–3):**

| Category | Phase | Notes |
| --- | --- | --- |
| Email, credit card, IP | 1 | Tier 1 regex + validators |
| Phone numbers | 1 | Generic/international regex (covers many `+84` / `0xxx` shapes; VN-specific validation deferred) |
| US SSN | 1 | Generic US format |
| `IN_*` entity labels | 1 (scaffold) | Placeholder taxonomy from the original plan draft: `IN_AADHAAR`, `IN_PAN`, `IN_GSTIN`, `IN_IFSC`, `IN_UPI_ID`, voter ID, passport, vehicle reg, driving license. **Not the long-term product scope** — kept so Phase 1 has concrete fixtures and validators before `VN_*` is designed. |
| NER (PERSON, LOCATION, ORG) | 2 | English-centric `bert-base-NER`; Vietnamese names/places are best-effort |
| Presidio backend | 4 (optional) | Localhost sidecar; not required for MVP |

**Post-MVP (VN first-class):**

- `VN_CCCD` / `VN_CMND` — national ID numbers
- `VN_MST` — tax ID (mã số thuế)
- `VN_BHXH` — social insurance number
- `VN_VEHICLE_REG` — biển số xe
- VN passport and bank-account conventions where regex + checksum are practical

Until `VN_*` patterns are specified, treat **`IN_*` rows in Phase 1 tasks and §10** as scaffolding examples only. Happy-path diagrams and entity tables may still use Indian labels for concreteness.

### 1.5 Threat Model (read before quoting "encrypted vault")

The plan must be honest about what the local vault does and does not protect against. The "AES-GCM vault" framing in earlier drafts is **defense-in-depth obfuscation**, not cryptographic protection against an attacker with disk access.

| Adversary | In scope (we defend) | Out of scope (we do not defend) |
| --- | --- | --- |
| AI service operator reading prompts | **Yes** — masked text leaves the browser. | — |
| Network observer (ISP, corp MITM) | **Yes** for the default build (no outbound prompt scanning). | — |
| Casual roommate / shoulder-surfer at unlocked laptop | Partial — vault inspector requires opening the popup. | Full UI lock; clipboard history; OS screenshots. |
| Malicious browser extension running alongside ours | Partial — origin isolation by Chrome. | A peer extension reading `chrome.storage.local` if user granted it `storage` permission. |
| Attacker with on-disk access to the user profile | **No.** Vault key is deterministic from extension ID; PBKDF2 with a public salt does not stop them. | Treat the vault as obfuscated cache, not a secret store. |
| Compromised content script (XSS on host site) | Partial — placeholders limit blast radius. | If the host site can call our message bus, vault contents for the active session may leak. |
| Local kernel / OS-level malware | **No.** | — |

**Implications the plan must reflect:**

- CWS listing copy says "**encrypted at rest with a deterministic device key (defense-in-depth, not key-management)**", not "encrypted vault that protects your data".
- Vault inspector in the popup is guarded by a **per-session confirm step** (Phase 1.9 update), not just an open click.
- TTL exists primarily to **shrink the on-disk window**, not because the encryption is the protection. This justifies the default 15 min and the configurable upper bound.
- We never write vault contents to backup/export (already in Phase 1.12 — keep it).

### 1.6 Execution Locks (must stay true)

(Locks renumbered from previous §"Execution Locks"; content unchanged.)

1. **Greenfield implementation:** no file copy from `extension/` or `extension-lite/`; only architectural ideas are reused.
2. **Default runtime guarantee:** no outbound prompt-text scanning API calls; optional backend is localhost-only and opt-in.
3. **Interception model:** paste + send + copy only. No fetch/XHR/WS monkey-patching in default path.
4. **Placeholder contract:** indexed placeholders only (`[LABEL_N]`) across all detectors.
5. **Timeout policy:** send path waits up to **500 ms** for NER, then fail-open to Tier 1; paste path is best-effort with **3 s** cap.
6. **MVP boundary:** Phases 0–3 are release scope. Phase 4 is strictly optional and post-MVP.
7. **Honest framing of vault security:** see §1.5. Do not market the vault as a cryptographic secret store.

### 1.7 Open Questions / Decisions Required Before Phase 1 Kickoff

These need an explicit tech-lead decision; the plan currently leaves them ambiguous.

| # | Question | Default if no decision |
| --- | --- | --- |
| Q1 | Fail-open vs. fail-closed on NER timeout for send path? | Fail-open (current); add popup toggle in Phase 3 for power users. |
| Q2 | Send-time UX: block-once + `allowNextSend` vs. inline-mask + visible diff toast? | Keep block-once (current) but ship A/B alternative in Phase 3 (see §7 Phase 1.13). |
| Q3 | Eager NER model warmup on install vs. lazy on first paste? | Lazy (current). Revisit if first-use bounce rate > 25%. |
| Q4 | Default vault TTL: 15 / 30 / 60 min? | 15 min default, 60 min cap, popup slider in Phase 1.9. |
| Q5 | Strict greenfield vs. license-permitted lift of vault.js / patterns scaffolding from Secret Sanitizer? | Strict greenfield (current) — confirm before Phase 1. |
| Q6 | Telemetry: none / local-only / opt-in error reporting (Sentry)? | Opt-in error reporting with stack-trace-only (no text payload). Decide before Phase 3. |
| Q7 | Staffing assumption: 1 senior dev, 1 reviewer? | 1 senior dev FT; if true, multiply phase durations by 1.3 (see §14). |

---

## 2. Reference Architecture — Conceptual Blueprint Only

The **Secret Sanitizer** Chrome extension (shipped separately by this author; **not** in this repo) inspires the architecture below. Every pattern in the table is referenced as a **design idea to re-implement from scratch** — no source code is copied. PII Guard is a greenfield build.


| Design idea                                                       | What we re-implement                                                                                                                                     | Why                                                                                                                                |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Paste-event interception (capture phase)                          | `window.addEventListener("paste", h, true)` in the content script                                                                                        | Simpler than fetch monkey-patching; no async/XHR races; works on every editable surface.                                           |
| Send-event interception (DOM-level)                               | `keydown` Enter (no Shift) + send-button click capture; block once, sanitize composer, then allow one-pass user re-send (`allowNextSend`)                 | Catches **typed PII** without synthetic re-dispatch; deterministic behavior across frameworks.                                      |
| Shared pattern table                                              | One module exporting the full pattern set, consumed by content script and popup                                                                          | Single source of truth — prevents drift.                                                                                           |
| Tier 1 / Tier 2 / Entropy detection split                         | Pipeline in `sanitizeText()`                                                                                                                             | Specific prefixed patterns first, generic fallbacks last, entropy as catch-all.                                                    |
| Pattern guards (literal pre-filter)                               | `PATTERN_GUARDS = { LABEL: 'literal' }`, checked via `text.toLowerCase().includes(g)`                                                                    | Order-of-magnitude speedup vs. running every regex.                                                                                |
| Large-paste optimization                                          | `LARGE_TEXT_SKIP_LABELS` set; skipped when `text.length > 5_000`                                                                                         | Broad/unanchored patterns generate FPs on code/HTML.                                                                               |
| Indexed placeholders `[LABEL_N]`                                  | Placeholder allocator in `sanitizeText()`                                                                                                                | Each entity gets a unique restore key — multi-turn safe.                                                                           |
| AES-GCM vault with PBKDF2 from extension ID                       | `vault.js` with WebCrypto: PBKDF2 100k iter, AES-GCM-256                                                                                                 | Local-only, no user key management, recoverable across reloads.                                                                    |
| Smart Restore — MAIN-world clipboard interceptor                  | Two new files: ISO copy handler in content script + MAIN-world clipboard interceptor + `CustomEvent('__ss_resolved')` bridge                             | ISO resolves tokens from vault; MAIN sets `clipboardData`. Works without `clipboardWrite` permission.                              |
| `_suppressNextPaste` guard                                        | Module-level flag set after Smart Restore writes clipboard                                                                                               | Pasting restored text back must not re-mask.                                                                                       |
| Dynamic `chrome.scripting.registerContentScripts` per active site | Service-worker startup routine                                                                                                                           | Only inject where the user wants.                                                                                                  |
| Storage write serialization                                       | `storageQueue` promise chain                                                                                                                             | Prevents read-modify-write races on vault.                                                                                         |
| MV3 alarms for vault TTL cleanup                                  | `chrome.alarms.create('vault-gc', { periodInMinutes: 5 })`                                                                                               | Service worker can be killed; alarms survive.                                                                                      |


**Beyond the blueprint, PII Guard adds:**

1. NER for unstructured PII (PERSON, LOCATION) — Transformers.js DistilBERT in offscreen document.
2. Optional localhost Presidio backend for higher-accuracy NER.
3. PII-specific pattern set — **target:** Vietnamese IDs (CCCD, MST, …); **Phase 1 scaffold:** `IN_*` labels (see §1.4).

### 2.1 Relationship to Prior Prototypes (if any)

If legacy trees exist in the repo, **do not reuse their code.** They are cautionary context only.

| Path (example) | Typical problems | Status under this plan |
| --- | --- | --- |
| `extension/` | fetch/XHR/WS monkey-patching, required Go + Presidio sidecar | **Do not extend.** Reference only. |
| `extension-lite/` | fetch interception in inject layer, unindexed `<TYPE>` tokens | **Do not extend.** Some ideas overlap but data model differs. |

**Why greenfield (not an incremental rework):**

- Fetch/XHR patching is the path this plan explicitly avoids.
- Indexed `[LABEL_N]` placeholders require a different vault + restore model than `<TYPE>` tokens.
- A clean tree enforces the headline privacy claim — `grep -r "fetch\|XMLHttpRequest" content_script.js` returns zero — from the first commit.

**Layout:** the extension lives in its own directory (name TBD). See Appendix B.

**What we are explicitly NOT doing (despite the previous version of this plan proposing it):**

- ❌ MAIN-world monkey-patching of `window.fetch` / `XMLHttpRequest` / `WebSocket` as the primary interception path.
- ❌ Required Go proxy in the default install.
- ❌ Required Python/Presidio for basic protection.
- ❌ Unindexed `<PERSON>` tokens.
- ❌ Treating de-anonymization as a future problem (it's already solved in the reference).

---

## 3. What the Project Does

### Happy Path

> Example below uses **Phase 1 `IN_*` scaffold labels** (Aadhaar, etc.). Product examples for Vietnamese users should use CCCD/MST once `VN_*` patterns ship (§1.4).

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant CS as content_script ISO
    participant OS as offscreen NER
    participant V as AES-GCM Vault
    participant CGPT as ChatGPT
    participant AI as LLM
    participant MAIN as MAIN-world clipboard hook

    U->>CGPT: Pastes Hi I am Hari Prasad hari@company.com Aadhaar 4321 5678 9012
    CGPT-->>CS: paste event capture phase
    CS->>CS: Tier 1 regex + guards -> EMAIL + IN_AADHAAR Verhoeff OK
    CS->>OS: detect_ner text
    OS-->>CS: PERSON span Hari Prasad
    CS->>CS: overlap resolver, build LABEL_N placeholders
    CS->>V: saveToVault traceId, replacements, AES-GCM, 15-min TTL
    CS->>CGPT: insert Hi I am PERSON_0 EMAIL_ADDRESS_1 Aadhaar IN_AADHAAR_2
    CGPT->>AI: send sanitized prompt
    AI-->>CGPT: reply referencing PERSON_0 and IN_AADHAAR_2
    U->>CGPT: Cmd+C on AI reply
    CGPT-->>MAIN: copy event MAIN sees live event
    CGPT-->>CS: copy event ISO resolves placeholders
    CS->>V: lookup originals
    CS->>MAIN: dispatchEvent ss_resolved with restored
    MAIN->>MAIN: clipboardData setData text/plain restored
    U->>U: Cmd+V elsewhere - originals back
```



### Supported Platforms (default install)


| Platform | Match pattern             | Interception surface                          |
| -------- | ------------------------- | --------------------------------------------- |
| ChatGPT  | `*://chatgpt.com/*`       | paste + send (Enter/click)                    |
| Claude   | `*://claude.ai/*`         | paste + send (Enter/click)                    |
| Gemini   | `*://gemini.google.com/*` | paste + send (Enter/click)                    |
| Grok     | `*://grok.com/*`          | paste + send (Enter/click)                    |
| Custom   | User-added via popup      | paste + send (selector-driven, best-effort)   |


The optional Presidio backend, when enabled, does not change interception surfaces. It only changes the detector implementation used inside `sanitizeText()`.

---

## 4. Target Architecture

### 4.1 Component Map

```mermaid
graph TD
    subgraph Browser["Chrome Browser - MV3 Extension"]
        subgraph SW["Service Worker"]
            BG["background.js<br/>- registerContentScripts<br/>- alarms vault TTL + weekly<br/>- milestone notifs<br/>- offscreen lifecycle<br/>- decrypt helper"]
        end

        subgraph Tab["Each active-site tab"]
            CS["content_script.js ISO<br/>+ patterns.js<br/>- paste listener capture<br/>- send-time hook keydown + click<br/>- sanitizeText Tier1+Tier2+entropy<br/>- overlap resolver<br/>- LABEL_N placeholders<br/>- saveToVault AES-GCM<br/>- copy listener<br/>- suppressNextPaste guard"]
            MAIN["clipboard_interceptor.js MAIN<br/>- capture copy events<br/>- patch navigator.clipboard.writeText<br/>- ss_resolved -> setData on live event"]
        end

        subgraph Off["Offscreen Document - lazy"]
            NER["offscreen.js<br/>- Transformers.js<br/>- Xenova/bert-base-NER<br/>- returns spans + scores"]
        end

        subgraph PopupUI["Popup"]
            POP["popup.html / popup.js<br/>- site allowlist<br/>- entity toggles<br/>- vault inspector<br/>- detector selector<br/>- stats"]
        end

        STORE[("chrome.storage.local<br/>vault, stats, config")]
    end

    subgraph Opt["Optional Localhost Backend - opt-in"]
        GO["Go Proxy 9400<br/>stdlib only<br/>- POST /detect<br/>- GET /health<br/>- GET/PUT /config<br/>- SidecarManager<br/>- CORS = ext ID only"]
        PR["Presidio 9401<br/>FastAPI + spaCy lg<br/>+ custom recognizers<br/>(Phase 1 IN_* scaffold;<br/>VN_* post-MVP §1.4)"]
    end

    CS <--> BG
    BG <--> NER
    CS <--> MAIN
    CS <--> STORE
    POP <--> STORE
    BG <--> STORE
    CS -.->|opt-in HTTP| GO
    GO --> PR

    classDef opt fill:#fff3cd,stroke:#856404
    class Opt,GO,PR opt
```



### 4.2 Detector Interface (single contract, no branching)

All detectors return spans only. `sanitizeText()` owns masking and vault mapping.

```js
// detector.js
async function detect(text, enabledEntities) {
  // returns: [{ start, end, label, score, source }]
}
```

Responsibilities:

- `local-detector.js`: Tier 1 regex + validators (+ Tier 2 NER in Phase 2) + Tier 3 entropy.
- `presidio-detector.js`: POST `127.0.0.1:9400/detect`, return the same span shape, fallback to local on timeout/failure.
- `sanitizeText()`: overlap resolution -> indexed placeholder assignment -> masked text build -> vault save.

This keeps Local and Presidio behavior identical after detection.

---

## 5. Pros & Cons Analysis

### Strengths

**1. Local-by-default is the strongest privacy story available.**
The default install keeps detection in-browser and does not send prompt text to third-party scanning APIs. This is verifiable by `grep` in the extension path. The optional Presidio backend never leaves `127.0.0.1`. This is a strictly stronger position than Prompt Security (cloud) or Microsoft Purview (cloud).

**2. Paste-event interception is simpler than network interception.**

- No MAIN-world race conditions on `window.fetch` patching.
- No platform-specific body extractors for ChatGPT vs. Claude vs. Gemini JSON shapes.
- No CSP-bypass injection trickery.
- No WebSocket binary-frame edge cases.
- One event handler, one code path, works on every editable surface (textarea, input, contentEditable, Lexical, ProseMirror).
- Same trick as the shipped extension — proven on production traffic.

**3. Indexed placeholders + at-rest-obfuscated vault solve de-anonymization correctly.**
The earlier draft of this plan flagged de-anonymization as a Phase 3 unknown. It is not — the reference project already does it. Each entity gets `[LABEL_N]`, originals are stored AES-GCM-encrypted with a device-derived key in `chrome.storage.local` (see §1.5 for the honest threat-model framing) with 15-minute default TTL, and the MAIN-world clipboard interceptor restores them on copy.

**4. Tier 1 / Tier 2 / Entropy detection has known performance characteristics.**
With `PATTERN_GUARDS` literal pre-filter, the reference processes a 10 KB paste in single-digit milliseconds. Adding offscreen NER as Tier 2 keeps the synchronous path fast — NER is async and runs after Tier 1 returns.

**5. Luhn / Verhoeff validators cut FP rates dramatically.**
Aadhaar regex matches one in every ~10⁸ 12-digit strings; the Verhoeff check digit cuts that 10× further. Same for credit cards via Luhn.

**6. Optional backend gives a clean upgrade path without forcing complexity on most users.**
Users who care about PERSON/LOCATION precision can run `brew install pii-guard-backend` (or equivalent) and toggle the popup. Everyone else gets a zero-install product.

**7. Existing project's reusable design is significant.**
Pattern taxonomy, vault shape, Smart Restore handshake, and alarms/lifecycle strategy are reusable as **design references**. Implementation remains greenfield per this plan.

---

### Weaknesses

**1. Paste-event interception alone would miss typed PII — solved by adding send-event interception in Phase 1.**
Most short PII (email, phone, address line) is *typed*, not pasted. We close this gap with a DOM-level send-time hook (Enter keydown + send-button click) that re-runs `sanitizeText` on the composer content before the message ships. The two surfaces are complementary: paste gives instant visible feedback; send-time is the safety net.

**2. Transformers.js model download is large (~110 MB quantized, up to ~420 MB unquantized) and slow on first use.**
DistilBERT-NER (`Xenova/bert-base-NER`) downloads once, caches via IndexedDB. First detection request after install is ~5–10 s slower until model is warm. Lock in the quantized variant in Phase 2 to keep the budget at ~110 MB. Mitigation: lazy-load on first detection (not on extension install); show a one-time popup notice with **explicit download size, network usage warning, and a "Tier 1 only" mode toggle** for users who decline. Handle CDN failure gracefully (see Risk Register and Engineering Note 11).

**3. Offscreen document NER has cold-start latency per service-worker restart.**
MV3 kills the service worker; the offscreen document goes with it. First NER call after wake-up has ~500ms overhead to reinstantiate. Acceptable — Tier 1 regex still fires synchronously and catches structured PII.

**4. Optional Presidio backend has same cold-start problem as before (5–15s).**
But it's opt-in, so it only affects users who chose to install it. Mitigation: warmup queue + popup status indicator.

**5. NER quality is platform-dependent.**
DistilBERT-NER is good but not great on non-English names, addresses with novel formats, or domain-specific entities (medical, legal). Acceptable for v1 — power users have the Presidio escape hatch.

**6. No interception of file uploads or images.**
Users dragging a PDF into ChatGPT bypass the paste handler entirely. Phase 5+ problem.

**7. No interception of streamed AI responses.**
If the LLM echoes back PII it hallucinated (e.g., a plausible-looking SSN), we don't catch it. Phase 5+ problem.

**8. Adding PII patterns to existing secret patterns may increase FP rate.**
PERSON-by-NER on a paste full of code/JSON could flag random capitalized identifiers. Mitigation: skip NER on large pastes (>5 KB), reuse the `LARGE_TEXT_SKIP_LABELS` pattern from `content_script.js:106`.

---

## 6. Competitive Landscape


| Feature                                      | PII Guard (local)    | PII Guard (+Presidio)    | Secret Sanitizer (shipped) | Prompt Security | Microsoft Purview |
| -------------------------------------------- | -------------------- | ------------------------ | -------------------------- | --------------- | ----------------- |
| Detection location                           | Browser              | Localhost only           | Browser                    | Cloud           | Cloud             |
| User prompt text leaves machine for scanning | Never (default mode) | Never (localhost only)   | Never                      | Always          | Always            |
| Install friction                             | Zero (CWS)           | Medium (CLI install)     | Zero (CWS)                 | Medium (MDM)    | High (enterprise) |
| PII coverage                                 | High (regex + NER)   | Highest (Presidio)       | Medium (secrets-focused)   | Unknown         | High              |
| Country-specific IDs (`IN_*` scaffold; **VN target** §1.4) | Yes (`IN_*`)           | Yes (custom recognizers) | Yes                        | Unknown         | Partial           |
| Indexed placeholders / de-anonymization      | Yes                  | Yes                      | Yes                        | No (manual)     | No                |
| Encrypted local vault                        | Yes                  | Yes                      | Yes                        | N/A             | N/A               |
| Open source                                  | Yes                  | Yes                      | Yes                        | No              | No                |
| Response scanning                            | No                   | No                       | No                         | Yes             | Yes               |
| Enterprise policy/MDM                        | No                   | No                       | No                         | Yes             | Yes               |
| Streaming support                            | N/A (paste model)    | N/A                      | N/A                        | Yes             | Yes               |


**Key insight:** The local-only architecture and Smart Restore round-trip are the differentiators. Everyone else either ships data to a cloud or doesn't restore it back for the user.

---

## 7. Build Plan — Phases

### Phase 0 — Scaffolding (Days 1–2)

**Goal:** Scaffold a brand-new extension tree from empty. Nothing is copied from prior prototypes or Secret Sanitizer — every file is written fresh against the design in this plan.


| #   | Task                                                                                                                                                                                              | Done when                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 0.1 | Author `manifest.json` (MV3): `content_scripts`, `background.service_worker`, `offscreen` permission, `host_permissions` for the four default sites, `action` popup. | Extension loads in `chrome://extensions`, no console errors.                       |
| 0.2 | Author empty `background.js`, `content_script.js`, `popup/popup.html`, `offscreen.html` shells. No logic yet — just wiring.                                                                       | Loading the extension opens a working popup; background script logs on install.    |
| 0.3 | Author a one-pattern `patterns.js` (EMAIL_ADDRESS only) + `PATTERN_GUARDS` skeleton + `compilePatterns()` helper.                                                                                 | Unit test: `compilePatterns()` returns the EMAIL_ADDRESS regex with its guard.     |
| 0.4 | Author a minimal `sanitizeText()` that runs the single pattern and emits `[EMAIL_ADDRESS_0]`. Wire to `paste` event with `capture=true`.                                                          | Paste `foo@bar.com` into a test page in ChatGPT → `[EMAIL_ADDRESS_0]` is inserted. |
| 0.5 | CI check: `rg "fetch|XMLHttpRequest" content_script.js` must return zero matches.                                                                                                                 | CI fails if default content script introduces fetch/XHR patching.                  |


**Deliverable:** A clean MV3 extension that proves the paste-interception path with one regex and one placeholder. No fetch in the default content script. No code copied from anywhere.

---

### Phase 1 — Core Local Detection (Days 3–8)

**Goal:** Production-quality local protection with Tier 1 detection, vault, Smart Restore, and send-time guard. NER is explicitly deferred to Phase 2.


| #    | Task                                                                                                                                                                                                                                                                                                                                                                                         | Notes                                                                                                                                          |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1  | Author full `patterns.js` PII set from scratch: EMAIL_ADDRESS, PHONE_NUMBER (IN+intl), CREDIT_CARD (Luhn), IN_AADHAAR (Verhoeff), IN_PAN, IN_GSTIN, IN_IFSC, IN_UPI_ID, IN_VOTER_ID, IN_PASSPORT, IN_VEHICLE_REG, IN_DRIVING_LICENSE, US_SSN, IP_ADDRESS. Each entry: `{ label, regex, guard, tier, validate? }`.                                                                            | Unit tests for each pattern: ≥3 true positives, ≥3 true negatives.                                                                             |
| 1.2  | Author `validators.js` from scratch: Luhn, Verhoeff, PAN-format, SSN area/group rules. Called from `runPatterns()` post-match.                                                                                                                                                                                                                                                               | Validator unit tests: Verhoeff rejects 1234-5678-9012, accepts a valid Aadhaar; Luhn rejects 4111-1111-1111-1112, accepts 4111-1111-1111-1111. |
| 1.3  | `PATTERN_GUARDS` literal per label. `runPatterns` skips any pattern whose guard isn't in `text.toLowerCase()`.                                                                                                                                                                                                                                                                               | Microbenchmark: 10 KB paste with zero PII completes in <2 ms.                                                                                  |
| 1.4  | `LARGE_TEXT_SKIP_LABELS` set; broad labels skipped when `text.length > 5 KB`.                                                                                                                                                                                                                                                                                                                | Pasting a 50 KB JSON blob does not flag PHONE_NUMBER or CREDIT_CARD.                                                                           |
| 1.5  | Full `sanitizeText()` pipeline: guard filter → regex → validate → entropy → overlap resolver → assign `[LABEL_N]` → build masked text + replacements map.                                                                                                                                                                                                                                    | Snapshot test on a 30-line fixture covering all entity types.                                                                                  |
| 1.6  | Author `vault.js` from scratch: WebCrypto AES-GCM-256, PBKDF2 100k iter, salt = extension ID, 15-min TTL via alarm. `saveToVault(traceId, replacements)` / `lookup(placeholder)`.                                                                                                                                                                                                            | Vault inspector in popup decrypts and shows recent entries.                                                                                    |
| 1.7  | `_suppressNextPaste` module flag set by Smart Restore writer; cleared by paste handler after one no-op pass.                                                                                                                                                                                                                                                                                 | Manual: Smart-Restore a reply, paste elsewhere, then re-paste back into chat — second paste is not re-masked.                                  |
| 1.8  | Smart Restore from scratch: ISO copy handler reads selection, resolves `[LABEL_N]` via vault, sets `_suppressNextPaste`, dispatches `CustomEvent('__ss_resolved', { detail: { text } })`. New MAIN-world script `clipboard_interceptor.js` listens, calls `e.preventDefault()` + `clipboardData.setData('text/plain', restored)` on the active copy event.                                   | E2E: paste PII into ChatGPT, copy a reply containing `[PERSON_0]`, paste into Notes — original name appears.                                   |
| 1.9  | Popup from scratch: tabs for Sites / Entities / Vault / Stats. Per-entity toggle, per-site allowlist, **vault entry list with per-row "Reveal (5 s)" click-to-confirm** (no auto-decrypt on tab open; auto-blur on popup blur; never include vault in export/backup). Vault TTL slider (15 / 30 / 60 min). | Toggle off `IN_AADHAAR` → Aadhaar no longer masked on subsequent paste. Vault rows show `[REDACTED]` until per-row reveal; blur returns to redacted. |
| 1.10 | Background from scratch: `chrome.alarms` for vault GC (5 min) + weekly summary (24 h). Milestone notifications on stats thresholds (100, 1000, 10000 redactions).                                                                                                                                                                                                                            | Vault entries older than 15 min are gone after the next alarm tick.                                                                            |
| 1.11 | Stats from scratch: `stats.totalBlocked`, `stats.todayBlocked`, `patternStats[label]`. Badge text = today's count.                                                                                                                                                                                                                                                                           | Badge updates immediately after a masked paste.                                                                                                |
| 1.12 | Backup/restore: export/import JSON of config (pattern toggles, allowlist) — never vault contents.                                                                                                                                                                                                                                                                                            | Round-trip export → wipe storage → import restores all toggles.                                                                                |
| 1.13 | **Send-time interception (Tier 1 only in Phase 1).** Capture Enter (no Shift) + send-button click + form `submit` event, hard-block default, sanitize composer text, replace with masked text, then arm one-pass send (`allowNextSend`) for the next user action within 5 s. No re-dispatch of synthetic events. Also probe `navigator.userActivation` to detect when send is fired programmatically (voice / "Regenerate" / hotkeys) and degrade to "warn + pass-through" rather than silent miss. | Manual: type `my email is foo@bar.com`, first Enter masks text; second Enter sends masked text. Manual: trigger Regenerate — verify warning toast (or block) appears. |
| 1.13a | **Send UX A/B decision deferred to Phase 3** (see Q2). Phase 1.13 ships **block-once**. Engineering Note 14 documents the **inline-mask + diff toast** alternative so Phase 3.7 can run a measured comparison before locking the default. | Decision logged in plan with measured abandonment ratio. |


**Deliverable:** Zero-backend extension with full Tier 1 PII coverage, indexed placeholders, encrypted vault, Smart Restore, popup controls, and deterministic send guard.

---

### Phase 2 — In-Browser NER (Days 9–14)

**Goal:** Add Tier 2 detection via Transformers.js DistilBERT-NER in an offscreen document. Picks up PERSON, LOCATION, ORG that regex cannot.


| #   | Task                                                                                                                                        | Notes                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 2.1 | `offscreen.html` + `offscreen.js`: import `@xenova/transformers`, instantiate NER pipeline (`Xenova/bert-base-NER`).                        | Lazy load on first detection request, not on extension install.                                     |
| 2.2 | `background.js`: manage offscreen doc lifecycle. `chrome.offscreen.createDocument` on first NER call, keep alive while service worker runs. | Reason: `DOM_PARSER` reason works.                                                                  |
| 2.3 | `content_script.js` -> `background.js` -> offscreen RPC: `chrome.runtime.sendMessage({ action: 'ner', text, mode })` -> returns entity spans. | Timeout policy introduced in Phase 2: `mode=send` <=500 ms, `mode=paste` <=3 s, both fail-open to Tier 1. |
| 2.4 | Tier 2 wiring in `sanitizeText()`: run NER after Tier 1 and merge spans before masking when NER returns within timeout.                      | Send path can wait up to 500 ms; paste path remains best-effort (up to 3 s).                         |
| 2.5 | Overlap resolver: when Tier 1 finds EMAIL inside text and NER also flags PERSON nearby, dedupe by span. Longer/higher-confidence wins.      | Spec from `content_script.js:332`.                                                                  |
| 2.6 | NER entity mapping: NER's `PER` → `PERSON`, `LOC` → `LOCATION`, `ORG` → `ORGANIZATION`. Honor popup toggles.                                |                                                                                                     |
| 2.7 | First-use notice: popup shows "**NER model downloading (~110 MB quantized)…**" on first detection, with **explicit "metered connection?" warning** and a **"Tier 1 only" decline button**. "Active" after caching. | One-time toast on first paste; declining keeps regex-only mode. |
| 2.8 | Skip NER on large pastes (>5 KB) by default.                                                                                                | Reuse `isLargePaste` flag from `content_script.js:311`.                                             |
| 2.9 | Unit tests for offscreen RPC, overlap resolver, indexed placeholder uniqueness.                                                             | `jest` or `vitest`.                                                                                 |
| 2.10 | **Pin model revision** (`Xenova/bert-base-NER@<commit-hash>`) and configure a **secondary CDN mirror** (jsDelivr / Cloudflare R2 bucket). Detect download failure and surface actionable toast. | On HuggingFace CDN outage, NER falls back to secondary; if both fail, user is told and Tier 1 keeps working. |
| 2.11 | **Storage budget guard.** Cap vault to `200` entries or `2 MB` (whichever first); LRU + TTL evict. Emit non-blocking toast when 80 % full. | Manual: paste 250 distinct PII items; vault stays within cap; toast shown once. |


**Deliverable:** Local extension with NER for unstructured PII. Default install is still zero-backend; the NER model is fetched once via Transformers.js CDN and cached in IndexedDB.

---

### Phase 3 — Polish (Days 15–20)


| #   | Task                                                                                                                                                                                                                                     | Priority                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 3.1 | **Drop / file-input warning toasts.** Listen on `drop` (composer area) and `change` (`input[type=file]`). Do **not** parse the file in v1 — just show a one-time toast: *"PII Guard does not scan attachments. Preview before sending."* | Toast appears on every drag-drop and file-picker upload. |
| 3.2 | Test mode / preview in popup: paste text, see what would be masked, without committing to vault.                                                                                                                                         | Medium                                                   |
| 3.3 | Per-site config: enable/disable specific entities per hostname.                                                                                                                                                                          | Medium                                                   |
| 3.4 | Toast UX: "3 items redacted (1 PERSON, 1 EMAIL, 1 AADHAAR)" with 5-second undo. Direct port from `content_script.js:643+`.                                                                                                               | High                                                     |
| 3.5 | Vault inspector UI in popup: list of decrypted entries with copy buttons.                                                                                                                                                                | High                                                     |
| 3.6 | E2E tests with Playwright: golden paths for ChatGPT, Claude, Gemini, Grok. Assert no PII in outgoing fetch payload.                                                                                                                      | High                                                     |
| 3.7 | FP tuning: run pattern set against 1000-line sample of real chat text, measure precision/recall, adjust thresholds.                                                                                                                      | High                                                     |
| 3.8 | Chrome Web Store privacy policy and listing copy. **Wording aligned with §1.5 threat model** (no "encrypted vault protects your data"; instead "deterministic device-key obfuscation at rest").                                          | Required for release.                                    |
| 3.9 | **Accessibility.** Popup, toasts, undo button: full keyboard navigation, ARIA labels, screen-reader announcements ("3 items redacted, press Z to undo"). High-contrast mode honored. | Manual: navigate entire popup with keyboard only; VoiceOver/NVDA reads every state change. |
| 3.10 | **Pre-CWS audit.** Self-audit checklist: permissions justification doc, model-download disclosure, host_permissions narrowed, no remote code execution, no `eval`, Trusted-Types compliance (Note 10). Dry-run with an external reviewer. | Audit doc in `docs/cws-audit.md`; reviewer sign-off. |
| 3.11 | **Observability rollout (Note 13).** Local-only health signals; opt-in error reporting toggle (default OFF). Selector-rot banner. | Manual: simulate selector miss → banner appears within 50 send-attempts. |
| 3.12 | **ReDoS CI gate (Note 12)** integrated into the build. | CI fails on a deliberately-bad regex PR. |
| 3.13 | **Fail-closed toggle (Q1).** Popup option "Block send if uncertain (paranoid mode)". Default OFF. | Manual: turn ON, type PII, force NER timeout → send is blocked with explanation. |
| 3.14 | **Send UX A/B (§13 Note 14).** Implement inline-mask + diff toast alternative behind a hidden flag; measure abandonment ratio on ChatGPT for one week before locking default. | Decision logged in plan; default chosen with data. |


---

### Phase 4 — Optional Presidio Backend (Days 21–28)

**Only build this once the local-only product is shipped and stable.** Skip entirely if local NER quality turns out to be sufficient.


| #    | Task                                                                                                                                              | Notes                                                                                                           |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 4.1  | Go proxy: `main.go`, `handlers.go`, `presidio.go`, `sidecar.go`, `config.go`. Stdlib only.                                                        | Modeled on the previous version of this plan.                                                                   |
| 4.2  | Presidio FastAPI app: `presidio/app.py`. spaCy `en_core_web_lg`. Custom recognizers (extend beyond `IN_*` scaffold toward VN types in §1.4).                                               | Return detection spans only; placeholder assignment stays in extension `sanitizeText()`.                       |
| 4.3  | `presidio-detector.js` in extension: HTTP POST to `127.0.0.1:9400/detect`, consume `{ start, end, label, score }[]` spans.                      | Falls back to local detector on timeout or non-200.                                                             |
| 4.4  | Popup detector selector: radio button "Local (default)" / "Presidio (advanced)". Default: Local.                                                  | Stored in `chrome.storage.local.detector`.                                                                      |
| 4.5  | Health check: extension polls `127.0.0.1:9400/health` every 60s when Presidio mode is selected. Popup shows status.                               | Don't break the user if backend is down.                                                                        |
| 4.6  | CORS on Go proxy: restrict to `chrome-extension://EXTENSION_ID` only.                                                                             | Mandatory security fix.                                                                                         |
| 4.7  | Sidecar: Go proxy auto-spawns Presidio subprocess on startup, polls health, restarts on crash.                                                    | Direct port.                                                                                                    |
| 4.8  | Warmup queue: buffer requests during cold start, replay after health=ok. 8s timeout, fall through to local detector.                              | High — same fix as before, but scope narrowed.                                                                  |
| 4.9  | macOS: Go binary + Python venv bundled in `.app`, menu bar status icon.                                                                           |                                                                                                                 |
| 4.10 | Homebrew formula: `brew install pii-guard-backend`.                                                                                               |                                                                                                                 |
| 4.11 | Windows: defer. Most enterprise users on Mac/Linux for ML stacks.                                                                                 |                                                                                                                 |


**Deliverable:** Power users can opt in to Presidio for higher NER accuracy. Same UX everywhere else. Zero impact on default users.

---

### Phase 5 — Advanced (Future)


| Feature                                             | Complexity | Value                                           |
| --------------------------------------------------- | ---------- | ----------------------------------------------- |
| Firefox port                                        | Medium     | Doubles addressable user base.                  |
| File/image upload scanning                          | High       | Real leak vector for screenshots and PDFs.      |
| Streaming response scanning                         | High       | Catch LLM-echoed PII.                           |
| Coding-tool support (Cursor, Windsurf, v0, Lovable) | Medium     | Direct match to existing project roadmap.       |
| CLI tool support (Claude Code, Codex CLI)           | High       | New surface; requires non-browser interception. |
| Community pattern packs                             | Low        | Crowdsourced FP/FN improvement.                 |
| Enterprise: MDM config, audit logs, allowlists      | High       | Revenue path.                                   |


---

## 8. Full Data Flow Diagrams

### 8.1 Paste Flow (Local Detector — Default)

```mermaid
flowchart TD
    Start([User hits Cmd+V in AI chat]) --> Evt[paste event fires<br/>captured at window level]
    Evt --> Read[text = clipboardData.getData]
    Read --> Short{text.length<br/>under minTextLength?}
    Short -->|yes| Pass([pass through])
    Short -->|no| Supp{suppressNextPaste<br/>set?}
    Supp -->|yes| Clear[clear flag] --> Pass
    Supp -->|no| Quick{quickCheck regex<br/>any obvious guard?}
    Quick -->|"no, text under 200"| Pass
    Quick -->|yes| San[sanitizeText]

    subgraph San["sanitizeText"]
        T1[Tier 1 regex + PATTERN_GUARDS<br/>+ Luhn + Verhoeff validators]
        T2[Tier 2 NER via offscreen RPC<br/>3s timeout, fail-open]
        T3[Tier 3 Shannon entropy<br/>only if Tier1+2 empty + small paste]
        OV[Overlap resolver<br/>earliest start, then longest span]
        PH[Assign LABEL_N + build masked text]
        T1 --> T2 --> T3 --> OV --> PH
    end

    San --> Empty{replacements<br/>empty?}
    Empty -->|yes| Clean[showCleanToast] --> Done([no insertion])
    Empty -->|no| Stop[preventDefault +<br/>stopImmediatePropagation]
    Stop --> Vault[saveToVault AES-GCM<br/>15-min TTL]
    Stop --> Insert{target type?}
    Insert -->|contentEditable| Exec[execCommand insertText<br/>integrates undo stack]
    Insert -->|textarea/input| Native[native value setter<br/>+ input/change events]
    Exec --> Toast[showToast<br/>N items redacted +<br/>5s undo]
    Native --> Toast
    Toast --> End([AI receives masked text])

    classDef pass fill:#d4edda,stroke:#155724
    class Pass,Clean,Done pass
```



### 8.2 Send-Time Flow (Typed PII, No Paste)

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant Comp as Composer DOM
    participant CS as content_script ISO
    participant OffscreenNER as offscreen NER
    participant V as Vault
    participant Site as Chat site JS
    participant AI as LLM

    Note over U,AI: User has typed "my email is foo@bar.com"<br/>No paste event ever fired.
    U->>Comp: Press Enter or click Send
    Comp-->>CS: keydown Enter capture, or click on send button
    CS->>CS: stopImmediatePropagation, preventDefault
    CS->>CS: read composer text
    CS->>CS: Tier 1 regex + validators sync
    CS->>OffscreenNER: detect_ner text (Phase 2), timeout 500ms
    OffscreenNER-->>CS: spans
    CS->>CS: overlap resolver, assign LABEL_N
    alt no entities
        CS->>CS: allowNextSend true for 5s
        U->>Comp: press Enter/click once more
        Comp-->>CS: allowed send pass-through
        Site->>AI: ship raw text
    else entities found
        CS->>V: saveToVault traceId, replacements
        CS->>Comp: replace text with masked via native setter
        CS->>CS: showToast 3 items redacted, press send again
        CS->>CS: allowNextSend true for 5s
        U->>Comp: press Enter/click once more
        Comp-->>CS: allowed send pass-through
        Site->>AI: ship masked prompt
    end
```



### 8.3 Smart Restore Flow (Copy of AI Reply)

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant DOM as Browser DOM
    participant MAIN as MAIN world clipboard_interceptor
    participant ISO as ISOLATED world content_script
    participant V as Vault Lookup in-memory Map
    participant Clip as System Clipboard

    Note over U,Clip: AI reply contains PERSON_0 and EMAIL_ADDRESS_1
    U->>DOM: Cmd+C on selected reply
    DOM-->>MAIN: copy event capture phase first
    Note over MAIN: activeCopyEvent = e, setTimeout clear 0
    DOM-->>ISO: copy event same tick
    ISO->>ISO: selection.toString
    ISO->>ISO: PLACEHOLDER_DETECT regex
    alt no placeholders
        ISO-->>Clip: pass through browser default copy
    else placeholders present
        ISO->>V: lookup each LABEL_N
        V-->>ISO: original strings
        ISO->>ISO: restored = selection.replace, suppressNextPaste = true
        ISO->>MAIN: dispatchEvent ss_resolved with text
        Note over MAIN: synchronous, user-activation still valid
        MAIN->>MAIN: e.preventDefault
        MAIN->>Clip: clipboardData setData text/plain restored
    end
    U->>U: Cmd+V anywhere - original PII back
```



### 8.4 Programmatic Copy (AI "Copy" Button)

Same outcome as 8.3, but the page calls `navigator.clipboard.writeText(text)` programmatically. The trick: synthesize a real copy event so the 8.3 flow can run.

```mermaid
sequenceDiagram
    autonumber
    participant Page as Page JS ChatGPT Copy button
    participant MAIN as MAIN world patched writeText
    participant TA as Hidden textarea
    participant ISO as ISOLATED world
    participant Clip as System Clipboard

    Page->>MAIN: navigator.clipboard.writeText with PERSON_0 text
    MAIN->>MAIN: PLACEHOLDER_RE.test
    alt no placeholders
        MAIN->>Clip: origWriteText pass through
    else has placeholders
        MAIN->>TA: append, set value, focus, select
        MAIN->>TA: document.execCommand copy
        TA-->>MAIN: copy event live
        TA-->>ISO: copy event live
        Note over ISO,MAIN: same handshake as 8.3, ss_resolved then setData
        MAIN->>Clip: clipboardData setData text/plain restored
        MAIN->>TA: remove + restore focus
        MAIN-->>Page: Promise resolve
    end
```



### 8.5 Optional Presidio Detector Flow

```mermaid
flowchart LR
    A[sanitizeText text] --> B{popup detector<br/>setting?}
    B -->|local default| L[localDetect<br/>Tier1+Tier2+entropy]
    B -->|presidio| P[presidioDetect<br/>POST 127.0.0.1 9400 detect]
    P -->|timeout or non-200| L
    P -->|200 OK| Norm[spans already in<br/>internal detector shape]
    L --> Merge[overlap resolver]
    Norm --> Merge
    Merge --> Pl[assign LABEL_N]
    Pl --> Vlt[vault save AES-GCM]
    Pl --> Ins[insert into editor]

    classDef fall fill:#fff3cd,stroke:#856404
    class P fall
```



**Key invariant:** The Presidio detector returns the same shape as the local detector. Placeholder generation, vault save, and Smart Restore are detector-agnostic.

### 8.6 Backend Startup (Presidio Mode Only)

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant BR as brew services
    participant GO as Go Proxy 9400
    participant SC as SidecarManager
    participant PY as Presidio 9401
    participant EXT as Extension popup

    U->>BR: brew services start pii-guard-backend
    BR->>GO: spawn proxy binary
    GO->>SC: SidecarManager Start
    SC->>PY: exec python presidio app.py
    loop up to 30s
        SC->>PY: GET /health
        PY-->>SC: status loading
    end
    PY-->>SC: status ok en_core_web_lg ready
    GO->>GO: ListenAndServe 127.0.0.1 9400, CORS = chrome-extension EXT_ID
    loop every 60s while Presidio mode on
        EXT->>GO: GET /health
        alt healthy
            GO-->>EXT: 200 ok
            EXT->>EXT: popup status Backend connected
        else unreachable
            GO-->>EXT: timeout
            EXT->>EXT: fall back to local, Backend offline
        end
    end
```



---

## 9. API Contract

### 9.1 Internal Detector Interface

All detectors implement:

```ts
detect(text: string, enabledEntities: string[]): Promise<{
  start: number;
  end: number;
  label: string;       // "PERSON", "EMAIL_ADDRESS", "IN_AADHAAR", ...
  score: number;       // 0-1, 1.0 for deterministic regex
  source: "regex" | "ner" | "entropy";
}[]>
```

`sanitizeText()` is the only layer that creates `[LABEL_N]`, builds masked text, and writes the vault.

### 9.2 Offscreen NER RPC

```js
// content_script → background → offscreen
chrome.runtime.sendMessage({ action: "ner", text: "..." })
// response
{ entities: [{ type: "PER", start: 12, end: 23, score: 0.94 }, ...] }
```

### 9.3 Optional Go Proxy — `127.0.0.1:9400`

#### `POST /detect`

```json
// Request
{ "text": "My name is John, email john@example.com", "entities": ["PERSON","EMAIL_ADDRESS","IN_AADHAAR"] }

// Response — spans only (no masked text, no placeholders)
{
  "entities": [
    { "label": "PERSON",        "start": 11, "end": 15, "score": 0.85, "source": "ner" },
    { "label": "EMAIL_ADDRESS", "start": 23, "end": 39, "score": 1.00, "source": "regex" }
  ],
  "count": 2
}
```

#### `GET /health`

```json
{ "status": "ok", "presidio": "ok", "model": "en_core_web_lg" }
```

#### `GET /config` / `PUT /config`

```json
// GET
{ "PERSON": true, "EMAIL_ADDRESS": true, "IN_AADHAAR": true, "DATE_TIME": false }
// PUT — partial update
{ "PHONE_NUMBER": true }
```

### 9.4 What Is Explicitly NOT in the API

- ❌ No de-anonymize endpoint. De-anonymization is local (vault + Smart Restore). The backend never sees originals after the initial scan.
- ❌ No "return masked text" endpoint. Masking is centralized in extension `sanitizeText()`.
- ❌ No streaming endpoint. Paste-event model is request/response only.
- ❌ No bulk endpoint. One paste = one request.

---

## 10. Entity Type Reference

> **Scope note:** Product target is **Vietnamese PII** (§1.4). The table below lists **`IN_*` entities** as the Phase 1 scaffold. Replace or supplement these rows when `VN_*` patterns are specified.


| Entity               | Placeholder              | Detection                      | Validator        | Confidence         | Tier |
| -------------------- | ------------------------ | ------------------------------ | ---------------- | ------------------ | ---- |
| `PERSON`             | `[PERSON_N]`             | NER (DistilBERT or spaCy)      | —                | 0.5–0.95 (context) | 2    |
| `LOCATION`           | `[LOCATION_N]`           | NER                            | —                | 0.5–0.9            | 2    |
| `ORGANIZATION`       | `[ORGANIZATION_N]`       | NER (optional, off by default) | —                | 0.5–0.9            | 2    |
| `EMAIL_ADDRESS`      | `[EMAIL_ADDRESS_N]`      | Regex                          | —                | 1.0                | 1    |
| `PHONE_NUMBER`       | `[PHONE_NUMBER_N]`       | Regex (IN+intl)                | Digit count ≥10  | 0.85–0.90          | 1    |
| `CREDIT_CARD`        | `[CREDIT_CARD_N]`        | Regex                          | Luhn             | 0.95               | 1    |
| `IN_AADHAAR`         | `[IN_AADHAAR_N]`         | Regex `[2-9]\d{11}`            | Verhoeff         | 0.95               | 1    |
| `IN_PAN`             | `[IN_PAN_N]`             | Regex AAAAA0000A               | Format           | 0.90               | 1    |
| `IN_GSTIN`           | `[IN_GSTIN_N]`           | Regex                          | Checksum         | 0.90               | 1    |
| `IN_IFSC`            | `[IN_IFSC_N]`            | Regex                          | —                | 0.85               | 1    |
| `IN_UPI_ID`          | `[IN_UPI_ID_N]`          | Regex `xxx@bank`               | Bank suffix list | 0.85               | 1    |
| `IN_VOTER_ID`        | `[IN_VOTER_ID_N]`        | Regex with context             | Context          | 0.80               | 1    |
| `IN_PASSPORT`        | `[IN_PASSPORT_N]`        | Regex with context             | Context          | 0.80               | 1    |
| `IN_VEHICLE_REG`     | `[IN_VEHICLE_REG_N]`     | Regex with context             | Context          | 0.75               | 1    |
| `IN_DRIVING_LICENSE` | `[IN_DRIVING_LICENSE_N]` | Regex                          | —                | 0.75               | 1    |
| `US_SSN`             | `[US_SSN_N]`             | Regex NNN-NN-NNNN              | Area/group rules | 0.90               | 1    |
| `IP_ADDRESS`         | `[IP_ADDRESS_N]`         | Regex IPv4                     | Octet 0–255      | 0.90               | 1    |
| `ENTROPY`            | `[ENTROPY_N]`            | Shannon entropy ≥ 4.2          | —                | 0.50               | 3    |


**Disabled by default (FP-prone):** `DATE_TIME`, `US_DRIVER_LICENSE`, `IBAN`, `MEDICAL_LICENSE`, `CRYPTO`, `NRP`, `URL`.

---

## 11. Risk Register


| Risk                                                                  | Probability | Impact                 | Mitigation                                                                                                                                                                   |
| --------------------------------------------------------------------- | ----------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paste-event handler doesn't fire on a future platform (custom editor) | Medium      | High                   | Maintain platform-specific composer selector list; integration tests detect zero-redaction sessions; user can add custom sites manually.                                     |
| Tier 2 NER cold start exposes early pastes to PERSON/LOCATION miss    | Medium      | Medium                 | Tier 1 regex still fires synchronously; show first-use toast; consider eager warmup on extension install (off by default — adds ~110 MB quantized model fetch upfront).      |
| Transformers.js model goes stale or vendor (Xenova) pulls the model   | Low         | Medium                 | Pin model version + cache; have fallback CDN mirror configured.                                                                                                              |
| Adding PII NER on top of existing patterns degrades FP rate           | High        | Medium                 | Disable NER on large pastes (>5KB); per-entity toggles in popup; user-reportable FP feedback link.                                                                           |
| User types PII (no paste event) → not caught                          | Low         | Low                    | **Covered in Phase 1.13** by send-time interception (Enter keydown + send-button click). Only failure mode is a platform changing its send mechanism — covered by E2E tests. |
| User drags/uploads a file with PII                                    | High        | High (out of scope v1) | Phase 3.1: warning toast on drop/file-input change. Real scanning (OCR / PDF / DOCX) deferred to Phase 5.                                                                    |
| Optional Presidio backend cold start (5–15s)                          | High        | Low                    | Opt-in only; affects 5–10% of users; warmup queue; fall through to local.                                                                                                    |
| LLM platform changes paste-event timing semantics                     | Low         | High                   | Capture-phase listener at `window` level survives most changes; E2E tests catch regressions.                                                                                 |
| Vault expiry (15 min) makes Smart Restore fail on long-running chats  | Medium      | Medium                 | Extend TTL configurable via popup (max 60 min); document trade-off vs. data-at-rest exposure.                                                                                |
| CWS rejection over offscreen + clipboard interceptor + 200 MB model bundle | Medium      | Critical                   | Pre-submit privacy-policy + permission justification doc (Phase 3.10); explicit disclosure of model download in store listing; budget 2–4 weeks of CWS review/iteration. |
| Concurrent paste + vault write race                                   | Low         | Low                    | Already solved by `storageQueue` serialization (reference `content_script.js:85`).                                                                                           |
| Strict CSP / Trusted Types breaks `execCommand('insertText')` on ChatGPT/Claude | High      | High                   | Detect Trusted Types globals at content-script init; fall back to native value setter + InputEvent dispatch for contentEditable. E2E gate per site in Phase 3.6. See Note 10. |
| Composer inside closed Shadow DOM bypasses paste listener             | Medium      | High                   | Attach listeners with `composed: true` semantics; walk `event.composedPath()`; integration tests per platform; document supported editors. See Note 11.                       |
| Async Clipboard API loses user-activation in programmatic-copy path (8.4) | Medium    | High                   | Keep `execCommand('copy')` path while it still works in Chromium; add capability probe; if dropped, downgrade to "Smart Restore unavailable on Copy button" toast.            |
| HuggingFace CDN outage or model version pull breaks new-install NER   | Low         | High                   | Pin `revision` hash; mirror model on second CDN (jsDelivr / R2 bucket) configured before launch; offer "Tier 1 only" toggle so the product still works.                       |
| Catastrophic regex backtracking (ReDoS) hangs content script on adversarial paste | Medium    | High                   | CI gate: run each pattern through `safe-regex` + 32 KB random + worst-case fuzz vectors; reject if compile-time backtracking class is non-linear. See Note 12.                |
| Vault inspector in popup leaks plaintext to anyone with desk access   | High        | Medium                 | Phase 1.9 update: vault inspector requires a "Reveal (5 s)" click-to-confirm per entry; auto-blur on popup blur; never auto-decrypt all entries on popup open.                |
| `chrome.storage.local` quota exhaustion (10 MB) in long sessions      | Low         | Medium                 | Cap vault to N entries / M bytes; LRU evict + TTL evict; emit non-blocking toast when nearing cap.                                                                            |
| Send-time double-press confuses users; they paste original from clipboard history | High      | High                   | Phase 1.13 ships block-once UX; Phase 3 ships A/B alternative (inline-mask + diff toast) gated by popup. Measure abandonment in Phase 3.7.                                    |
| Send-button / composer selectors rot when ChatGPT/Claude redesign     | High        | High                   | Local "zero-redaction in last 24 h" heuristic raises a popup banner; optional opt-in error reporting (Q6) catches selector miss. See Note 13.                                 |


---

## 12. Tech Stack Decisions

### Why Paste + Send (DOM-level) instead of fetch monkey-patching or input-debounced


| Concern                  | Paste + Send (chosen)                            | Fetch/XHR/WS patching                     | input/beforeinput debounced                                                |
| ------------------------ | ------------------------------------------------ | ----------------------------------------- | -------------------------------------------------------------------------- |
| Privacy story            | Zero network calls, grep-verifiable              | Even local proxy still leaves the browser | Same as paste+send                                                         |
| Async/sync edge cases    | Paste sync; send awaits NER ≤500 ms with spinner | XHR sync gap, WebSocket binary frames     | Debounce window competes with NER latency                                  |
| Per-platform code        | Send-button selector per site (small table)      | JSON body extractor per provider          | Composer mutation logic per editor (Lexical, ProseMirror, contentEditable) |
| Catches typed PII        | **Yes** (via send-time hook)                     | Yes                                       | Yes                                                                        |
| Catches pasted PII       | **Yes** (instant visible feedback)               | Yes                                       | Yes (delayed by debounce)                                                  |
| Cursor / UX while typing | Untouched — replacement only on send             | Untouched                                 | Cursor jumps when text mutates mid-typing                                  |
| MAIN-world injection     | Only for clipboard interceptor (Smart Restore)   | Required as primary path                  | Not needed                                                                 |


**Decision:** **Paste + send (both DOM-level), no input/beforeinput, no fetch patching.** Paste gives the user immediate visible feedback (`[EMAIL_0]` appears the moment they paste). Send is the safety net that closes the typed-PII gap. Debounced input/beforeinput was considered and rejected — the cursor-jump and framework-churn problems outweigh its benefits when send-time gives us the same coverage cleanly.

### Why Indexed Placeholders `[LABEL_N]` (not `<LABEL>`)


| Concern                         | `[LABEL_N]`                                            | `<LABEL>`                  |
| ------------------------------- | ------------------------------------------------------ | -------------------------- |
| Multi-turn de-anonymization     | Trivial (each token unique)                            | Ambiguous                  |
| Vault key                       | The placeholder itself                                 | Requires position tracking |
| Reference project compatibility | Same format → can share clipboard interceptor verbatim | Would need rewrite         |
| LLM tolerance                   | Both work; LLMs preserve `[X_N]` literally             | Same                       |
| Smart Restore round-trip        | Just `placeholder.replace()`                           | Needs disambiguation logic |


**Decision:** Indexed `[LABEL_N]` everywhere — local detector, NER pipeline, Presidio anonymizer. Presidio's default `<LABEL>` output gets remapped in `presidio/app.py`.

### Why Transformers.js (DistilBERT) for In-Browser NER


| Concern             | Transformers.js                             | TFJS custom      | WASM-only spaCy                 |
| ------------------- | ------------------------------------------- | ---------------- | ------------------------------- |
| Model availability  | Hundreds, well-maintained                   | Limited          | Experimental                    |
| Bundle size         | Lib ~2 MB, model ~110 MB cached (quantized) | Smaller possible | Large (spaCy compiled is heavy) |
| MV3 compatibility   | Works in offscreen document                 | Same             | Same                            |
| Accuracy on PII NER | Good (DistilBERT-NER trained on CoNLL-2003) | Depends          | High                            |
| Maintenance         | Active (Xenova)                             | Self-maintain    | Niche                           |


**Decision:** Transformers.js, lazy-loaded on first detection.

### Why Go (only for the optional backend)

Same reasoning as previous version of this plan, but the scope is much smaller: only ~5–10% of users will install the backend.

### Why MV3 Offscreen Document (not Web Worker)

MV3 service workers cannot use `DOMParser`, `Image`, `OffscreenCanvas` in many configurations, and Transformers.js needs DOM-adjacent APIs. Offscreen documents are the official MV3 escape hatch for ML inference.

---

## 13. Key Engineering Notes

### Note 1: Capture-Phase Paste Listener on `window`

```js
// In content_script.js — written fresh; design only borrowed from Secret Sanitizer
window.addEventListener("paste", handler, true); // capture=true
```

Capture phase ensures we run *before* the site's own paste handler (ChatGPT/Claude/Gemini all register on document/composer). `stopImmediatePropagation()` in the handler then prevents the site from seeing the raw clipboard.

### Note 2: Reuse `_suppressNextPaste` Verbatim

```js
// If Smart Restore just wrote to clipboard, the immediate next paste
// is the restored text. Do NOT re-mask it.
if (_suppressNextPaste) {
  _suppressNextPaste = false;
  clearTimeout(_suppressTimer);
  return;
}
```

This is the single most important anti-loop guard in the system. Without it, restored text gets re-masked on paste, which gets restored on copy, which gets re-masked on paste — infinite ping-pong.

### Note 3: `execCommand('insertText')` for ContentEditable, Native Setter for Inputs

```js
// contentEditable (ChatGPT/Claude/Gemini)
document.execCommand('insertText', false, maskedText);  // integrates with undo stack

// textarea/input
const nativeSetter = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(target), 'value'
)?.set;
nativeSetter.call(target, newValue);   // React/framework-safe
target.dispatchEvent(new Event('input', { bubbles: true }));
```

`element.value = x` alone does NOT fire React's controlled-input change detection. The native setter does.

### Note 4: Pattern Guards Are Mandatory

```js
const PATTERN_GUARDS = {
  AWS_KEY: 'akia', GITHUB_TOKEN: 'gh', JWT: 'eyj', ...
};
// Inside runPatterns():
if (guard && !textLower.includes(guard)) continue;
```

Without guards, every regex runs on every paste. With guards, 90%+ of regexes are pre-filtered in single-digit microseconds. This is the single biggest perf optimization in the reference.

### Note 5: Verhoeff for Aadhaar, Luhn for Credit Cards

```js
function isValidAadhaar(s) {
  const digits = s.replace(/[\s-]/g, '').split('').map(Number);
  if (digits.length !== 12) return false;
  // Verhoeff: see https://en.wikipedia.org/wiki/Verhoeff_algorithm
  // d[][] and p[][] tables, c walks reverse, must end at 0
  ...
}
```

A 12-digit number matching `[2-9]\d{11}` is one in ~10⁸ random strings — *and* the Verhoeff check digit fails 90% of those. Same logic for credit cards (Luhn). Without these, mobile number fragments and bank account snippets become FPs.

### Note 6: AES-GCM Vault — Key from Extension ID via PBKDF2

```js
// vault.js — fresh WebCrypto implementation; same key-derivation design as Secret Sanitizer
keyMaterial = importKey("raw", encode(extensionId + "vault-key"), PBKDF2)
key = deriveKey(PBKDF2, salt=extensionId, iter=100000, SHA-256, AES-GCM-256)
```

The key is deterministic per-installation, so the user doesn't manage a password. The downside: anyone with the on-disk extension storage + extension ID can decrypt. Acceptable trade-off — see §1.5 Threat Model. **Do not market this as "encryption that protects the user"; it is at-rest obfuscation that defends against AI operator + network observer + casual peer extension, not against an attacker with disk access.**

### Note 7: Offscreen Document Lifecycle

```js
// background.js
async function ensureOffscreen() {
  const has = await chrome.offscreen.hasDocument?.();
  if (has) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: [chrome.offscreen.Reason.DOM_PARSER],
    justification: 'Run Transformers.js NER pipeline for local PII detection'
  });
}
```

`DOM_PARSER` is the lowest-risk reason; CWS reviewers see fewer flags than `IFRAME_SCRIPTING`.

### Note 8: Smart Restore Two-World Dance

The clipboard interceptor lives in MAIN because `clipboardData.setData()` from ISOLATED-world copy handlers is silently dropped by Chrome. The token resolver lives in ISOLATED because that's where `chrome.storage` and the vault decrypt key derivation work.

The bridge: a `CustomEvent('__ss_resolved')` dispatched synchronously inside the copy handler. Both worlds see the same event. ISO does the lookup, MAIN does the clipboard write. Synchronous-ness preserves user-activation context.

This pattern is non-obvious. It is also load-bearing — do not try to "simplify" by moving the clipboard write to ISO. It will appear to work in tests and silently fail in 30% of real-world copies.

### Note 9: No `fetch` in `content_script.js` (default build)

`grep -r "fetch\|XMLHttpRequest" content_script.js` must return zero results in the local-only build. This is a verifiable privacy claim and it's the project's headline differentiator. The Presidio detector's HTTP code lives in a *separate* file (`presidio-detector.js`) imported only when the user opts in. The grep check is part of the CI suite.

### Note 10: CSP / Trusted Types Compatibility

ChatGPT and Claude both ship strict Content-Security-Policy headers (some routes also enable Trusted Types). `document.execCommand('insertText', ...)` is **deprecated** and unreliable on Trusted-Types-enabled pages.

```js
// In content_script.js — probe capability before relying on execCommand.
function insertTextInto(target, text) {
  const isContentEditable = target.isContentEditable;
  const trustedTypesActive = !!window.trustedTypes && !!document.defaultPolicy;

  if (isContentEditable && !trustedTypesActive) {
    if (document.execCommand("insertText", false, text)) return;
  }
  // Fallback: range-based DOM insertion for contentEditable, native setter for input/textarea.
  // For contentEditable: getSelection() -> range.deleteContents() -> insertNode(text) -> dispatch InputEvent.
  // See spec: https://w3c.github.io/input-events/
}
```

Trusted Types impact: never write to `innerHTML` from the content script. Toasts and popup UI must build DOM with `createElement` / `textContent`. This is non-negotiable for CWS approval on sites that enable TT.

### Note 11: Shadow DOM, Iframes, and `composedPath()`

Modern composers (Lexical, ProseMirror) sometimes embed editor surfaces inside open shadow roots. Capture-phase listeners on `window` see events that bubble through open shadow boundaries with `composed: true`, but **closed** shadow roots block visibility entirely.

```js
window.addEventListener("paste", (e) => {
  const target = e.composedPath?.()[0] || e.target;   // pierce open shadow roots
  // … handler …
}, true);
```

Cross-origin iframes (e.g., embedded login/payment UIs) cannot be intercepted from the parent content script. The content script must be declared on the iframe's URL match pattern, or the iframe is out of scope (documented behavior). Phase 3.6 E2E tests assert per-platform composer reachability.

### Note 12: ReDoS Defense (CI gate)

User-pasted text is adversarial input. One catastrophic regex can hang the content script and freeze the tab.

```js
// In CI (Node): static check + worst-case fuzz before bundling patterns.js
const safe = require("safe-regex");                  // static heuristic
for (const { label, regex } of PATTERNS) {
  if (!safe(regex)) throw new Error(`ReDoS-prone pattern: ${label}`);
}
// Plus: run each pattern against `'a'.repeat(32_768)` + adversarial vectors
// from the OWASP ReDoS cheat sheet, fail if any single match exceeds 50 ms.
```

A second runtime guard: a 100 ms hard cap on `runPatterns()` per paste; on cap hit, drop to "no-redaction + warn" rather than freeze. Logged via Note 13's observability hooks.

### Note 13: Lightweight Observability Without Sending User Text

Risk-register row "selectors rot when ChatGPT redesigns" is the single most likely silent failure. We need a way to detect it without shipping prompt text anywhere.

```js
// Local-only health signals, persisted to chrome.storage.local:
//   - lastRedactionAt per host
//   - sendsObservedPerHost (counter)
//   - selectorMissCount per host (incremented when keydown Enter fires
//     but our send-button selector returned null this session)
// Popup surfaces a banner when:
//   sendsObservedPerHost[host] > 50 && lastRedactionAt[host] > 7 days ago
// → "PII Guard hasn't redacted anything on chatgpt.com this week. Selector may be stale."
//
// Opt-in (Q6): if user enables crash reporting, we send only:
//   { host, ts, errType, stackTraceHash } — NEVER `text`, `selection`, or vault contents.
```

This is the minimum observability bar for a "fire and forget" privacy extension on rapidly-changing host sites.

### Note 14: Send UX A/B Alternative — Inline-Mask + Diff Toast

For Phase 3.7 measurement, the alternative to **block-once + allowNextSend** is **inline-mask-before-send + diff toast**:

```text
User presses Enter.
  → content_script intercepts.
  → sanitize composer in place.
  → IF nothing changed: pass-through (no double press).
  → IF changed:
       • replace composer text with masked version
       • show non-modal toast: "Masked 3 items — sending now (Undo, 3 s)"
       • immediately re-dispatch native send (or call site's submit() once)
       • on user "Undo": restore original, do NOT auto-resend.
```

Trade-off vs. block-once:

- ✅ Single-press UX, fewer abandoned sends.
- ❌ Synthetic event re-dispatch was explicitly banned by Execution Lock §1.6 #3 → only viable if we can call the site's existing `submit()` directly (composer form). Document per-platform feasibility before committing.
- ❌ Toast-with-undo is racy if user types more text in the 3-s window.

Decision rule: ship block-once by default; A/B with inline-mask only on ChatGPT in Phase 3.7. Lock the winner before CWS submission.

---

## 14. Timeline Summary

```mermaid
gantt
    title PII Guard Build Plan
    dateFormat YYYY-MM-DD
    axisFormat %b %d

    section Phase 0 Scaffolding
    New tree and manifest baseline :p0a, 2026-05-28, 2d

    section Phase 1 Core Local Detection
    Tier 1 regex validators guards :p1a, after p0a, 3d
    Vault smart restore popup :p1b, after p1a, 2d
    Send-time interception selectors :p1c, after p1b, 1d

    section Phase 2 In-Browser NER
    Offscreen document setup :p2a, after p1c, 2d
    RPC and Tier 2 integration :p2b, after p2a, 2d
    First-use UX and lazy load :p2c, after p2b, 2d

    section Phase 3 Polish
    Attachment warning toasts :p3a, after p2c, 2d
    Toast UX vault inspector site config :p3b, after p3a, 2d
    E2E tests tuning CWS prep :p3c, after p3b, 2d

    section Phase 4 Optional Presidio deferred
    Go proxy and Presidio app :p4a, after p3c, 3d
    Detector swap health CORS :p4b, after p4a, 2d
    Homebrew macOS bundle docs :p4c, after p4b, 3d

    section Phase 5 Future
    Firefox files streaming CLI MDM :p5, after p4c, 30d
```



### Critical path

```mermaid
flowchart LR
    P0[Phase 0<br/>Scaffolding<br/>2 days] --> P1[Phase 1<br/>Local Detection<br/>+ Send-time hook<br/>6 days]
    P1 --> P2[Phase 2<br/>In-Browser NER<br/>6 days]
    P2 --> P3[Phase 3<br/>Polish + CWS<br/>6 days]
    P3 -.->|optional| P4[Phase 4<br/>Presidio Backend<br/>8 days]
    P3 ==>|ship to CWS| Ship([v1.0 Released])
    P4 -.->|ship later| ShipB([Backend v1.0])

    classDef opt fill:#fff3cd,stroke:#856404
    class P4,ShipB opt
```



**The local-only product (Phases 0–3) is the minimum viable release.** Phase 4 is only worth building if Phase 2 NER quality falls short on real user traffic — measure first.

### Timeline Assumptions (state explicitly)

The day-counts in the Gantt chart assume:

- **1 senior front-end engineer full-time**, no context-switching.
- **Reviewer available within 24 h** for PR turnaround.
- **No major redesign** on ChatGPT/Claude/Gemini mid-build.
- **CWS review** is not in the day-count — budget **2–4 calendar weeks** of review/iteration **after** Phase 3 completion.

If any of those is false, **multiply phase durations by 1.3–1.5**. Concretely:

| Phase | Optimistic (current chart) | Realistic (1 dev, normal review) | Pessimistic (selectors rot mid-build) |
| --- | --- | --- | --- |
| Phase 0 | 2 d | 2 d | 3 d |
| Phase 1 | 6 d | 9 d | 12 d |
| Phase 2 | 6 d | 9 d | 12 d |
| Phase 3 | 6 d | 9 d | 14 d |
| **MVP total** | **20 d** | **29 d** | **41 d** |
| Phase 4 | 8 d | 12 d | 18 d |
| **CWS review (separate clock)** | n/a | 14–28 d | — |

### v1.0 Release Gates (go/no-go)

Quality:

- Precision on structured entities (EMAIL, PHONE, AADHAAR, PAN, CREDIT_CARD): **>= 0.97** on the curated fixture set.
- Send-path added latency (p95): **<= 500 ms** with NER enabled; fail-open behavior verified.
- Paste-path latency (p95, 10 KB text, Tier 1 only): **<= 20 ms**.
- Smart Restore success rate across supported sites: **>= 99%** on E2E suite.

Privacy:

- CI assertion that default extension path contains no fetch/XHR monkey-patching.
- ReDoS CI gate green for all patterns (Note 12).
- CWS listing copy & privacy policy reviewed against §1.5 threat model.

Compatibility:

- E2E green on ChatGPT, Claude, Gemini, Grok (paste + send + copy).
- Trusted-Types compatibility verified on at least ChatGPT and Claude (Note 10).
- Shadow-DOM composer probe passes (Note 11).

Operations:

- Observability stale-selector banner verified (Phase 3.11).
- Storage budget guard verified (Phase 2.11).
- Pre-CWS audit doc signed off (Phase 3.10).
- Send-UX default chosen with measurement (Phase 3.14).

---

## Appendix B — Directory Layout (Target State)

```
pii-guard/                         # extension root (name TBD); authored fresh in Phase 0–3
├── manifest.json
├── background.js                  # Service Worker — fresh
├── content_script.js              # ISOLATED — paste/copy handlers, vault, suppress flag
├── patterns.js                    # PII pattern set + PATTERN_GUARDS + LARGE_TEXT_SKIP_LABELS
├── validators.js                  # Luhn, Verhoeff, PAN-format, SSN rules
├── vault.js                       # AES-GCM helpers, WebCrypto
├── detector/
│   ├── local-detector.js          # Tier1 regex + Tier2 NER + Tier3 entropy
│   └── presidio-detector.js       # Opt-in HTTP client (Phase 4)
├── clipboard_interceptor.js       # MAIN world — Smart Restore (fresh implementation)
├── offscreen.html
├── offscreen.js                   # Transformers.js NER
├── popup/
│   ├── popup.html
│   ├── popup.js                   # entity toggles, sites, detector selector, vault inspector
│   └── popup.css
├── icons/
└── tests/
    ├── unit/                      # detector, validators, overlap resolver
    └── e2e/                       # Playwright per-platform

pii-guard-backend/  (separate repo, optional, Phase 4)
├── proxy/
│   ├── main.go
│   ├── handlers.go
│   ├── presidio.go
│   ├── sidecar.go
│   ├── config.go
│   └── go.mod
├── presidio/
│   ├── app.py                     # FastAPI + indexed-placeholder anonymizer
│   ├── requirements.txt
│   ├── recognizers_indian.py
│   └── tests/
├── Formula/pii-guard-backend.rb
└── Makefile
```

---

*End of document.*