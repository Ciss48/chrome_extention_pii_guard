import { ENTITY_LABELS } from "./patterns.js";
import { detectLocal } from "./detector/local-detector.js";
import { detectWithPresidio } from "./detector/presidio-detector.js";
import { resolvePlaceholder, saveToVault } from "./vault.js";

const PLACEHOLDER_RE = /\[([A-Z_]+_\d+)\]/g;
let suppressNextPaste = false;
let suppressNextSend = false;
let suppressNextSendClick = false;
let suppressNextSubmit = false;
let allowNextSendUntil = 0;
const HOST = window.location.hostname;
let vaultNearLimitToastShown = false;
let attachmentWarningShownAt = 0;
let configCache = null;
let nerNoticeShown = false;

const SITE_SELECTORS = [
  {
    hostMatch: (host) => host.includes("chatgpt.com"),
    composer: [
      'div[contenteditable="true"][data-id]',
      'div#prompt-textarea[contenteditable="true"]',
      'textarea#prompt-textarea'
    ],
    sendButton: ['button[data-testid="send-button"]', 'button[aria-label*="Send"]']
  },
  {
    hostMatch: (host) => host.includes("claude.ai"),
    composer: [
      'div[contenteditable="true"][role="textbox"]',
      'div.ProseMirror[contenteditable="true"]',
      'textarea'
    ],
    sendButton: ['button[aria-label*="Send"]', 'button[type="submit"]']
  },
  {
    hostMatch: (host) => host.includes("gemini.google.com"),
    composer: ['div[contenteditable="true"]', 'textarea'],
    sendButton: ['button[aria-label*="Send"]', 'button[mattooltip*="Send"]']
  },
  {
    hostMatch: (host) => host.includes("grok.com"),
    composer: ['div[contenteditable="true"]', 'textarea'],
    sendButton: ['button[aria-label*="Send"]', 'button[type="submit"]']
  }
];

const DEFAULT_CONFIG = {
  detector: "local",
  entities: Object.fromEntries(ENTITY_LABELS.map((label) => [label, true])),
  vaultTtlMinutes: 15,
  nerEnabled: true,
  blockOnUncertain: false,
  sites: ["chatgpt.com", "claude.ai", "gemini.google.com", "grok.com"]
};

function getEnabledEntities(config) {
  return Object.entries(config.entities || {})
    .filter(([, enabled]) => Boolean(enabled))
    .map(([label]) => label);
}

async function getConfig() {
  if (configCache) return configCache;
  const result = await chrome.storage.local.get(["config"]);
  if (!result.config) {
    await chrome.storage.local.set({ config: DEFAULT_CONFIG });
    configCache = { ...DEFAULT_CONFIG };
    return configCache;
  }
  configCache = { ...DEFAULT_CONFIG, ...result.config, entities: { ...DEFAULT_CONFIG.entities, ...(result.config.entities || {}) } };
  return configCache;
}

void getConfig();

function blockEvent(event) {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function triggerComposerSend(target) {
  allowNextSendUntil = Date.now() + 500;
  const site = getSiteConfig();
  const sendBtn = site?.sendButton ? queryFromList(site.sendButton) : null;
  if (sendBtn instanceof HTMLElement) {
    sendBtn.click();
    return;
  }
  const composer = target || findActiveComposer();
  if (!composer) return;
  suppressNextSend = true;
  composer.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true })
  );
}

function clickSendButton(target) {
  const button = target instanceof HTMLElement ? target : target?.closest?.("button");
  if (button instanceof HTMLElement) button.click();
}

function isSiteAllowed(config) {
  const allowedSites = Array.isArray(config.sites) ? config.sites : DEFAULT_CONFIG.sites;
  return allowedSites.some((site) => HOST === site || HOST.endsWith(`.${site}`));
}

function overlapResolver(spans) {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end || b.score - a.score);
  const picked = [];
  for (const span of sorted) {
    const hasOverlap = picked.some((p) => !(span.end <= p.start || span.start >= p.end));
    if (!hasOverlap) picked.push(span);
  }
  return picked.sort((a, b) => a.start - b.start);
}

function buildMaskedText(text, spans) {
  let output = "";
  let cursor = 0;
  const replacements = [];
  const counters = new Map();
  for (const span of spans) {
    output += text.slice(cursor, span.start);
    const count = counters.get(span.label) || 0;
    const placeholder = `[${span.label}_${count}]`;
    counters.set(span.label, count + 1);
    replacements.push({ placeholder, original: text.slice(span.start, span.end), label: span.label });
    output += placeholder;
    cursor = span.end;
  }
  output += text.slice(cursor);
  return { maskedText: output, replacements };
}

async function restorePlaceholders(text) {
  if (typeof text !== "string") return { restored: text, changed: false };
  const tokens = text.match(PLACEHOLDER_RE);
  if (!tokens || tokens.length === 0) return { restored: text, changed: false };
  const uniqueTokens = [...new Set(tokens)];
  const resolvedPairs = await Promise.all(
    uniqueTokens.map(async (token) => [token, await resolvePlaceholder(token)])
  );
  const resolvedMap = new Map(
    resolvedPairs.filter(([, value]) => typeof value === "string" && value.length > 0)
  );
  if (resolvedMap.size === 0) return { restored: text, changed: false };
  let restored = text;
  for (const [token, value] of resolvedMap.entries()) {
    restored = restored.split(token).join(value);
  }
  return { restored, changed: restored !== text };
}

async function detectNerWithTimeout(text, mode, timeoutMs) {
  try {
    const response = await Promise.race([
      chrome.runtime.sendMessage({ action: "ner", text, mode }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("NER timeout")), timeoutMs))
    ]);
    return {
      entities: Array.isArray(response?.entities) ? response.entities : [],
      modelStatus: response?.modelStatus,
      timedOut: false
    };
  } catch (_error) {
    return {
      entities: [],
      modelStatus: undefined,
      timedOut: true
    };
  }
}

function mergeSpans(localSpans, nerSpans) {
  if (!Array.isArray(nerSpans) || nerSpans.length === 0) return localSpans;
  const normalizedNer = nerSpans
    .filter((span) => Number.isInteger(span.start) && Number.isInteger(span.end) && span.end > span.start)
    .map((span) => ({
      start: span.start,
      end: span.end,
      label: span.label,
      score: span.score ?? 0.75,
      source: span.source || "ner"
    }));
  return [...localSpans, ...normalizedNer];
}

async function detect(text, enabledEntities, detectorMode, mode, config) {
  if (detectorMode === "presidio") {
    return {
      spans: await detectWithPresidio(text, enabledEntities),
      uncertain: false
    };
  }
  const localSpans = await detectLocal(text, enabledEntities, { enableEntropy: true });
  const shouldTryNer = config.nerEnabled !== false && text.length <= 5000;
  if (!shouldTryNer) return { spans: localSpans, uncertain: false };

  const timeoutMs = mode === "send" ? 500 : 3000;
  const nerResult = await detectNerWithTimeout(text, mode, timeoutMs);
  if (!nerNoticeShown && nerResult.modelStatus === "loading") {
    nerNoticeShown = true;
    showToast("Downloading NER model (~110 MB). Tier 1 protection is active now.");
  }
  const enabledSet = new Set(enabledEntities);
  const filteredNer = nerResult.entities.filter((span) => enabledSet.has(span.label));
  return {
    spans: mergeSpans(localSpans, filteredNer),
    uncertain: mode === "send" && nerResult.timedOut
  };
}

async function sanitizeText(text, mode) {
  const config = await getConfig();
  if (!isSiteAllowed(config)) return { changed: false, maskedText: text, replacements: [], uncertain: false };
  const enabledEntities = getEnabledEntities(config);
  const detection = await detect(text, enabledEntities, config.detector, mode, config);
  const spans = detection.spans;
  const resolvedSpans = overlapResolver(spans);
  if (resolvedSpans.length === 0) {
    return { changed: false, maskedText: text, replacements: [], uncertain: detection.uncertain };
  }

  const masked = buildMaskedText(text, resolvedSpans);
  const traceId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const usage = await saveToVault(traceId, masked.replacements, Math.max(1, Number(config.vaultTtlMinutes || 15)) * 60 * 1000);
  if (usage.nearLimit && !vaultNearLimitToastShown) {
    vaultNearLimitToastShown = true;
    showToast("Vault is near capacity (80%). Old entries will be evicted.");
  }
  await bumpStats(masked.replacements);
  await updateHealthSignals({ redactionCount: masked.replacements.length });
  return { changed: true, ...masked, traceId, mode, uncertain: detection.uncertain };
}

function bumpToday(stats) {
  const now = new Date();
  const key = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  return key;
}

async function bumpStats(replacements) {
  const dateKey = bumpToday();
  const data = await chrome.storage.local.get(["stats"]);
  const stats = data.stats || { totalBlocked: 0, today: {}, patternStats: {} };
  stats.totalBlocked += replacements.length;
  stats.today[dateKey] = (stats.today[dateKey] || 0) + replacements.length;
  for (const r of replacements) {
    stats.patternStats[r.label] = (stats.patternStats[r.label] || 0) + 1;
  }
  await chrome.storage.local.set({ stats });
  try {
    await chrome.runtime.sendMessage({ action: "stats:updated" });
  } catch (_error) {
    // Ignore badge update failure.
  }
}

function defaultHealthSignals() {
  return {
    hosts: {}
  };
}

async function updateHealthSignals(update) {
  const data = await chrome.storage.local.get(["healthSignals"]);
  const healthSignals = data.healthSignals || defaultHealthSignals();
  const host = HOST;
  const hostState = healthSignals.hosts[host] || {
    sendsObserved: 0,
    selectorMissCount: 0,
    lastRedactionAt: 0,
    staleBannerDismissedAt: 0
  };
  if (update.sendObserved) hostState.sendsObserved += 1;
  if (update.selectorMiss) hostState.selectorMissCount += 1;
  if (update.redactionCount > 0) {
    hostState.lastRedactionAt = Date.now();
    hostState.selectorMissCount = 0;
  }
  healthSignals.hosts[host] = hostState;
  await chrome.storage.local.set({ healthSignals });
}

function findEditableTarget(event) {
  const target = event.composedPath?.()[0] || event.target;
  if (!target) return null;
  if (isEditable(target)) return target;
  if (target.closest) {
    const nearEditable = target.closest('[contenteditable="true"], textarea, input[type="text"]');
    if (isEditable(nearEditable)) return nearEditable;
  }
  return null;
}

function isEditable(node) {
  if (!(node instanceof Element)) return false;
  if (node.isContentEditable) return true;
  if (node.tagName === "TEXTAREA") return true;
  if (node.tagName === "INPUT" && node.type === "text") return true;
  return false;
}

function getSiteConfig() {
  return SITE_SELECTORS.find((site) => site.hostMatch(HOST)) || null;
}

function queryFromList(selectors) {
  for (const selector of selectors) {
    try {
      const node = document.querySelector(selector);
      if (node) return node;
    } catch (_error) {
      // Ignore invalid selectors and continue with the fallback list.
    }
  }
  return null;
}

function findActiveComposer() {
  const site = getSiteConfig();
  if (site?.composer?.length) {
    const node = queryFromList(site.composer);
    if (isEditable(node)) return node;
  }
  const active = document.activeElement;
  if (isEditable(active)) return active;
  const generic = document.querySelector('[contenteditable="true"], textarea, input[type="text"]');
  return isEditable(generic) ? generic : null;
}

function readTextFromEditable(target) {
  if (!target) return "";
  if (target.isContentEditable) {
    const text = target.innerText || target.textContent || "";
    return text.replace(/\u00a0/g, " ").trimEnd();
  }
  return target.value || "";
}

function writeTextToEditable(target, text) {
  if (target.isContentEditable) {
    target.focus();
    // Prefer native insertText to preserve editor undo/redo integration.
    if (document.execCommand && document.execCommand("selectAll", false)) {
      if (document.execCommand("insertText", false, text)) {
        target.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
        return;
      }
    }
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      range.selectNodeContents(target);
      range.deleteContents();
      range.insertNode(document.createTextNode(text));
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    } else {
      target.textContent = text;
    }
    target.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, data: text, inputType: "insertText" }));
    target.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
    return;
  }
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), "value")?.set;
  if (setter) {
    setter.call(target, text);
  } else {
    target.value = text;
  }
  target.dispatchEvent(new Event("input", { bubbles: true }));
  target.dispatchEvent(new Event("change", { bubbles: true }));
}

function isLikelySendButton(target) {
  if (!(target instanceof Element)) return false;
  const site = getSiteConfig();
  if (site?.sendButton?.length) {
    for (const selector of site.sendButton) {
      if (target.matches(selector) || target.closest(selector)) return true;
    }
  }
  const label = (target.getAttribute("aria-label") || "").toLowerCase();
  const text = (target.textContent || "").toLowerCase();
  if (label.includes("send") || text.includes("send")) return true;
  if (target.matches('button[type="submit"]') || target.closest('button[type="submit"]')) return true;
  return false;
}

async function sanitizeComposerForSend(target, source) {
  await updateHealthSignals({ sendObserved: true });
  if (Date.now() < allowNextSendUntil) return { changed: false, blocked: false };
  const config = await getConfig();
  const editable = target || findActiveComposer();
  if (!editable) {
    await updateHealthSignals({ selectorMiss: true });
    return { changed: false, blocked: false };
  }
  const original = readTextFromEditable(editable);
  if (!original.trim()) return { changed: false, blocked: false };
  const result = await sanitizeText(original, "send");
  if (result.uncertain && config.blockOnUncertain) {
    showToast("Send blocked: NER timeout in paranoid mode. Try again.");
    return { changed: false, blocked: true };
  }
  if (!result.changed) return { changed: false, blocked: false };
  writeTextToEditable(editable, result.maskedText);
  allowNextSendUntil = Date.now() + 5000;
  showToast(`Redacted ${result.replacements.length} item(s). ${source} again to send.`);
  return { changed: true, blocked: false };
}

function showToast(message) {
  let node = document.getElementById("__pii_guard_toast");
  if (!node) {
    node = document.createElement("div");
    node.id = "__pii_guard_toast";
    node.setAttribute("role", "status");
    node.setAttribute("aria-live", "polite");
    node.setAttribute("aria-atomic", "true");
    node.style.position = "fixed";
    node.style.bottom = "16px";
    node.style.right = "16px";
    node.style.zIndex = "2147483647";
    node.style.background = "#111827";
    node.style.color = "#fff";
    node.style.fontSize = "12px";
    node.style.padding = "10px 12px";
    node.style.borderRadius = "8px";
    node.style.maxWidth = "360px";
    node.style.boxShadow = "0 10px 20px rgba(0,0,0,0.25)";
    document.documentElement.appendChild(node);
  }
  node.textContent = message;
  window.clearTimeout(node.__hideTimer);
  node.__hideTimer = window.setTimeout(() => node.remove(), 3500);
}

function showToastWithUndo(message, onUndo) {
  showToast(message);
  const node = document.getElementById("__pii_guard_toast");
  if (!node) return;
  const undo = document.createElement("button");
  undo.type = "button";
  undo.textContent = "Undo";
  undo.style.marginLeft = "10px";
  undo.style.background = "transparent";
  undo.style.color = "#93c5fd";
  undo.style.border = "1px solid #93c5fd";
  undo.style.borderRadius = "6px";
  undo.style.cursor = "pointer";
  undo.style.fontSize = "12px";
  undo.style.padding = "2px 8px";
  undo.addEventListener("click", () => {
    onUndo?.();
    node.remove();
  });
  node.appendChild(undo);
  window.clearTimeout(node.__hideTimer);
  node.__hideTimer = window.setTimeout(() => node.remove(), 5000);
}

function maybeShowAttachmentWarning() {
  const now = Date.now();
  if (now - attachmentWarningShownAt < 5000) return;
  attachmentWarningShownAt = now;
  showToast("PII Guard does not scan attachments. Preview before sending.");
}

window.addEventListener(
  "paste",
  (event) => {
    if (suppressNextPaste) {
      suppressNextPaste = false;
      return;
    }
    const clipText = event.clipboardData?.getData("text/plain");
    if (!clipText) return;
    const target = findEditableTarget(event);
    if (!target) return;

    // preventDefault must run synchronously; async handlers cannot cancel native paste.
    blockEvent(event);

    void (async () => {
      const config = await getConfig();
      if (!isSiteAllowed(config)) {
        writeTextToEditable(target, clipText);
        return;
      }
      const result = await sanitizeText(clipText, "paste");
      writeTextToEditable(target, result.changed ? result.maskedText : clipText);
      if (!result.changed) return;
      showToastWithUndo(`${result.replacements.length} item(s) redacted`, () => {
        suppressNextPaste = true;
        writeTextToEditable(target, clipText);
      });
    })();
  },
  true
);

window.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (suppressNextSend) {
      suppressNextSend = false;
      return;
    }
    if (Date.now() < allowNextSendUntil) return;
    const target = findEditableTarget(event);
    if (!target) return;

    blockEvent(event);

    void (async () => {
      const config = await getConfig();
      if (!isSiteAllowed(config)) {
        suppressNextSend = true;
        target.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true })
        );
        return;
      }
      const result = await sanitizeComposerForSend(target, "Press Enter");
      if (result.blocked) return;
      if (!result.changed) triggerComposerSend(target);
    })();
  },
  true
);

window.addEventListener(
  "click",
  (event) => {
    const target = event.composedPath?.()[0] || event.target;
    if (!isLikelySendButton(target)) return;
    if (suppressNextSendClick) {
      suppressNextSendClick = false;
      return;
    }
    if (Date.now() < allowNextSendUntil) return;
    const activeComposer = findActiveComposer();
    if (!activeComposer) {
      void updateHealthSignals({ selectorMiss: true, sendObserved: true });
      return;
    }

    blockEvent(event);

    void (async () => {
      const config = await getConfig();
      if (!isSiteAllowed(config)) {
        suppressNextSendClick = true;
        clickSendButton(target);
        return;
      }
      const result = await sanitizeComposerForSend(activeComposer, "Click Send");
      if (result.blocked) return;
      if (!result.changed) {
        suppressNextSendClick = true;
        clickSendButton(target);
      }
    })();
  },
  true
);

window.addEventListener(
  "submit",
  (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (suppressNextSubmit) {
      suppressNextSubmit = false;
      return;
    }
    const activation = navigator.userActivation;
    const hasUserActivation = !activation || activation.isActive;
    if (!event.isTrusted || !hasUserActivation) {
      // Degrade gracefully for programmatic sends; warn user but do not block the send.
      showToast("Programmatic send detected. Review message for unmasked PII.");
      return;
    }
    if (Date.now() < allowNextSendUntil) return;

    blockEvent(event);

    void (async () => {
      const config = await getConfig();
      if (!isSiteAllowed(config)) {
        suppressNextSubmit = true;
        form.requestSubmit();
        return;
      }
      const editable = findActiveComposer();
      const result = await sanitizeComposerForSend(editable, "Submit");
      if (result.blocked) return;
      if (!result.changed) {
        suppressNextSubmit = true;
        form.requestSubmit();
      }
    })();
  },
  true
);

// Best-effort host-level signal for selector drift.
window.addEventListener(
  "keydown",
  async (event) => {
    const config = await getConfig();
    if (!isSiteAllowed(config)) return;
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = findEditableTarget(event);
    if (!target) return;
    if (!findActiveComposer()) {
      await updateHealthSignals({ selectorMiss: true });
    }
  },
  false
);

window.addEventListener(
  "copy",
  async () => {
    const config = await getConfig();
    if (!isSiteAllowed(config)) return;
    const selection = window.getSelection()?.toString() || "";
    const { restored, changed } = await restorePlaceholders(selection);
    if (!changed) return;
    suppressNextPaste = true;
    window.dispatchEvent(new CustomEvent("__ss_resolved", { detail: { text: restored } }));
  },
  true
);

window.addEventListener("__ss_write_request", async (event) => {
  const detail = event?.detail;
  if (!detail || typeof detail.text !== "string") return;
  const config = await getConfig();
  let restored = detail.text;
  if (isSiteAllowed(config)) {
    const result = await restorePlaceholders(detail.text);
    restored = result.restored;
  }
  window.dispatchEvent(
    new CustomEvent("__ss_write_resolved", { detail: { id: detail.id, text: restored } })
  );
});

window.addEventListener(
  "drop",
  async (event) => {
    const config = await getConfig();
    if (!isSiteAllowed(config)) return;
    const dataTransfer = event.dataTransfer;
    if (!dataTransfer) return;
    if ((dataTransfer.files && dataTransfer.files.length > 0) || dataTransfer.types?.includes("Files")) {
      maybeShowAttachmentWarning();
    }
  },
  true
);

window.addEventListener(
  "change",
  async (event) => {
    const config = await getConfig();
    if (!isSiteAllowed(config)) return;
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.type !== "file") return;
    if ((target.files || []).length > 0) maybeShowAttachmentWarning();
  },
  true
);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.config) {
    const next = changes.config.newValue;
    configCache = next
      ? { ...DEFAULT_CONFIG, ...next, entities: { ...DEFAULT_CONFIG.entities, ...(next.entities || {}) } }
      : null;
  }
});
