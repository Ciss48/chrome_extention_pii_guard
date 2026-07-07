# PII Guard — Project Overview

**Purpose**: A Chrome browser extension that automatically identifies and masks personally identifiable information (PII) before users send messages to AI chat websites. It acts as a privacy shield for people sharing sensitive data with ChatGPT, Claude, Gemini, or Grok.

**Target Users**: Vietnamese users who need to mask PII (like ID numbers, phone numbers) before sending prompts to AI.

**Current Status**: Working prototype (Phases 0-3 complete). Core masking works; Vietnamese-specific PII types still need to be added (it currently uses Indian patterns as a scaffold).

---

## High-Level Flow

### 1. User pastes text into a chat website
Example: "My phone is 555-1234 and email is john@example.com"

### 2. Extension detects PII
The extension scans the pasted text and identifies:
- Email addresses
- Phone numbers
- Credit card numbers
- ID numbers (currently Indian types; Vietnamese types planned)
- IP addresses
- Custom user-defined patterns

### 3. Extension replaces PII with placeholders
Original: `"My phone is 555-1234 and email is john@example.com"`
Masked: `"My phone is [PHONE_NUMBER_0] and email is [EMAIL_ADDRESS_0]"`

### 4. Masked text goes into the chat box
User sees and can edit the masked version before sending.

### 5. When user tries to send
- **First attempt**: If PII is detected, the send is blocked. Extension shows a toast: "Redacted 2 items. Press Enter again to send."
- **Second attempt**: User presses Enter again; this time it goes through with the masked text.

### 6. Smart Restore on copy
When user copies an AI's response containing placeholders, the extension automatically restores original values before placing it on the clipboard:
- Chat response: `"Here's your info: [PHONE_NUMBER_0]"`
- What gets copied: `"Here's your info: 555-1234"`

This makes copied text readable again.

---

## How Detection Works (The Mechanisms)

### Detection is organized in three tiers:

#### Tier 1: Regex Pattern Matching + Validators
**File**: `extension-v2/patterns.js`, `extension-v2/validators.js`

The extension has a list of regex patterns for common PII types:
```
EMAIL_ADDRESS:     /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i
PHONE_NUMBER:      /\b(?:\+?\d{1,3}[-\s]?)?(?:\(?\d{3,5}\)?[-\s]?)?\d{3,5}[-\s]?\d{4}\b/
CREDIT_CARD:       /\b(?:\d[ -]*?){13,19}\b/
IP_ADDRESS:        /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/
```

**Why just regex isn't enough:**
Regex can match false positives. For example, a CREDIT_CARD pattern might match any sequence of 13-19 digits, but not all such sequences are valid credit cards.

**Solution: Validators**
After regex matches, the validator double-checks:
- **Credit Card**: Uses the Luhn algorithm (math checksum that real cards must satisfy)
- **Phone Number**: Checks formatting rules (must have `+`, `-`, or parentheses if >12 digits) to avoid false positives
- **US SSN**: Rejects patterns like "000-00-0000" or "999-xx-xxxx" (known invalid ranges)
- **Indian Aadhaar**: Uses Verhoeff checksum algorithm

**Performance constraint**: All regex matching must complete in **100 milliseconds total**, even on large texts. This ensures the UI doesn't freeze.

#### Tier 2: AI-Powered NER (Named Entity Recognition)
**File**: `extension-v2/offscreen.js`, `extension-v2/vendor/transformers.bundle.js`

For detecting names, locations, and organizations (which can't be reliably detected with regex alone):
- Downloads a machine learning model (BERT-NER, ~110 MB) on first use
- Scans text to find: PERSON, LOCATION, ORGANIZATION
- Runs in a background "offscreen document" so it doesn't block the UI

**Timeout strategy**:
- **On paste**: 3000 ms allowed (user isn't in a hurry)
- **On send**: 500 ms allowed (user is about to submit, so faster is better)
- **If timeout**: Falls back to regex-only detection (Tier 1)

#### Tier 3: Entropy Detection
For suspicious random-looking strings that don't match any pattern:
- Calculates Shannon entropy (a measure of randomness)
- Labels high-entropy strings as `ENTROPY` (likely tokens, API keys, etc.)
- Score: 0.5 (lower confidence than regex/NER)

#### Custom User Rules
Users can create their own regex patterns in the popup:
- Redact mode: custom regex acts like a built-in pattern
- Allowlist mode: custom regex marks ranges that should NOT be masked (even if Tier 1 matches)

---

## How Masking & Blocking Works

### Step 1: Text Sanitization
**File**: `content_script.js:sanitizeText()`

After detection, the extension:
1. **Resolves overlaps**: If multiple detectors found overlapping matches, picks the highest-confidence one
2. **Assigns placeholders**: `[LABEL_INDEX]` format
   - `[EMAIL_ADDRESS_0]`, `[EMAIL_ADDRESS_1]`, `[PHONE_NUMBER_0]`, etc.
3. **Saves originals to encrypted vault**: Maps `[EMAIL_ADDRESS_0]` → `"john@example.com"`

### Step 2: Send-Time Blocking
**File**: `content_script.js` event listeners

The extension intercepts three send mechanisms:
1. **Enter key pressed** in the text box → block until user presses Enter again
2. **Send button clicked** → same block-once behavior
3. **Form submitted** → catches programmatic sends

**The "block once" pattern**:
```
allowNextSendUntil = Date.now() + 5000  // set timestamp
// User's first attempt → blocked, show toast
// User's second attempt within 5 sec → allowed, send masked text
```

This UX gives users a chance to review what's being sent.

### Step 3: Vault (Smart Restore)
**File**: `extension-v2/vault.js`

When sending masked text to the AI:
- Placeholder→original mappings are encrypted with AES-GCM and stored locally
- When user copies the AI's response (containing placeholders), the extension patches `navigator.clipboard.writeText` to restore originals
- Storage is capped at 200 entries or 2 MB; oldest entries are evicted first
- Entries expire after configurable TTL (default 15 minutes)

**Why encrypt?**
- Obfuscation against casual inspection
- Not strong security (the key is derived from the extension ID), but adequate for a local storage mechanism

---

## Configuration & Settings

Users control via the popup:

| Setting | What it does |
|---------|-------------|
| **Detector mode** | "Local" (Tier 1+3 only) or "Presidio" (optional backend, not included) |
| **Entity toggles** | Enable/disable specific PII types (EMAIL, PHONE, CREDIT_CARD, etc.) |
| **NER enabled** | Turn Tier 2 (ML model) on/off |
| **Block on uncertain** | Paranoid mode: if NER times out on send, block the send and ask user to retry |
| **Vault TTL** | How long to keep placeholder→original mappings (15/30/60 minutes) |
| **Sites** | Which chatbot sites to protect (default: ChatGPT, Claude, Gemini, Grok) |
| **Custom rules** | Add user-defined regex patterns |

---

## Architecture Overview

### Three Execution Contexts (Wired by Messages)

1. **Content Script** (runs on the 4 chatbot websites)
   - Listens for paste/send/copy events
   - Calls detectors and applies masking
   - Responsible for the user-facing behavior

2. **Background Service Worker** (runs in browser background)
   - Relays NER requests to the offscreen document
   - Updates badge (shows daily redaction count)
   - Runs vault cleanup every 5 minutes

3. **Offscreen Document** (isolated page in browser background)
   - Runs the ML model (NER)
   - Can't access DOM of chatbot sites (security isolation)
   - Only role is detection; actual masking happens in content script

### Why This Architecture?
- **Isolation**: ML model runs isolated, can't interfere with chatbot UI
- **Performance**: NER happens in parallel without blocking user input
- **Security**: Content script has minimal permissions; most logic is compartmentalized

---

## Example Walk-Through

**User action**: Paste `"Call me at +1-555-1234"` into ChatGPT

**Step 1: Extension detects**
- Regex pattern matches `+1-555-1234`
- Validator checks: has `+` formatting → valid phone number ✓
- Result: `{ start: 11, end: 24, label: "PHONE_NUMBER", score: 1 }`

**Step 2: Extension masks**
- Replaces matched text with `[PHONE_NUMBER_0]`
- Result: `"Call me at [PHONE_NUMBER_0]"`
- Saves to vault: `[PHONE_NUMBER_0]` → `"+1-555-1234"` (encrypted)

**Step 3: User sees masked text in composer**
- Toast shows: "1 item(s) redacted"
- User can still undo or edit

**Step 4: User presses Enter (first time)**
- Extension detects PII still present (it re-scans before send)
- Blocks send, shows toast: "Redacted 1 item. Press Enter again to send."
- Sets `allowNextSendUntil` to 5 seconds from now

**Step 5: User presses Enter again (within 5 sec)**
- Extension allows it
- Masked text `"Call me at [PHONE_NUMBER_0]"` is sent to ChatGPT

**Step 6: ChatGPT responds**
- `"Got it! I'll call [PHONE_NUMBER_0] tomorrow."`

**Step 7: User copies the response**
- Extension intercepts the copy
- Before it hits clipboard, restores: `"Got it! I'll call +1-555-1234 tomorrow."`
- User pastes readable text elsewhere

---

## Current Limitations

1. **Vietnamese PII types missing**: Only Indian patterns (Aadhaar, PAN, etc.) are implemented. Vietnamese ID (CCCD), tax numbers, etc. are not yet detected.

2. **Attachments not scanned**: If user uploads a PDF or image, it's not analyzed. Only a warning is shown.

3. **No Firefox support yet**: Only Chrome/Edge (MV3 extensions). Firefox needs rewrite.

4. **No dynamic site registration**: Can only protect the 4 hardcoded sites. Cannot easily add a new chatbot.

5. **Tier 2 (NER) is slow**: ~110 MB model download; first run takes time. Most users will see heuristic fallback initially.

---

## Key Insight: Defense in Depth

The extension doesn't rely on a single detection method. It layers:
- **Regex** for structured data (emails, cards, IDs)
- **Validators** to reduce false positives
- **ML (NER)** for unstructured data (names, places)
- **Entropy** for random tokens
- **User rules** for custom patterns

This combination catches most PII while minimizing false positives.
