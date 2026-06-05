import { cleanupVault } from "./vault.js";
import { ENTITY_LABELS } from "./patterns.js";

const DEFAULT_CONFIG = {
  detector: "local",
  entities: Object.fromEntries(ENTITY_LABELS.map((label) => [label, true])),
  vaultTtlMinutes: 15,
  nerEnabled: true,
  blockOnUncertain: false,
  sites: ["chatgpt.com", "claude.ai", "gemini.google.com", "grok.com"]
};

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(["config", "stats"]);
  if (!existing.config) {
    await chrome.storage.local.set({ config: DEFAULT_CONFIG });
  }
  if (!existing.stats) {
    await chrome.storage.local.set({ stats: { totalBlocked: 0, today: {}, patternStats: {} } });
  }
  chrome.alarms.create("vault-gc", { periodInMinutes: 5 });
  chrome.alarms.create("weekly-summary", { periodInMinutes: 60 * 24 * 7 });
  await updateBadgeFromStats();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "vault-gc") {
    await cleanupVault();
  }
});

async function ensureOffscreen() {
  const hasDocument = await chrome.offscreen.hasDocument?.();
  if (hasDocument) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [chrome.offscreen.Reason.DOM_PARSER],
    justification: "Run local NER model for PII Guard"
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.action === "stats:updated") {
    updateBadgeFromStats().then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message?.action === "ner:status") {
    (async () => {
      await ensureOffscreen();
      const response = await chrome.runtime.sendMessage({ action: "offscreen:status" });
      sendResponse(response || { modelStatus: "unknown" });
    })().catch(() => sendResponse({ modelStatus: "unavailable" }));
    return true;
  }
  if (message?.action !== "ner") return undefined;
  (async () => {
    await ensureOffscreen();
    const response = await chrome.runtime.sendMessage({
      action: "offscreen:ner",
      text: message.text || "",
      mode: message.mode || "paste"
    });
    sendResponse(response);
  })().catch((error) => {
    sendResponse({ entities: [], error: String(error?.message || error) });
  });
  return true;
});

function getTodayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

async function updateBadgeFromStats() {
  const { stats } = await chrome.storage.local.get(["stats"]);
  const todayKey = getTodayKey();
  const todayCount = Number(stats?.today?.[todayKey] || 0);
  if (todayCount > 0) {
    await chrome.action.setBadgeBackgroundColor({ color: "#1f2937" });
    await chrome.action.setBadgeText({ text: String(todayCount) });
  } else {
    await chrome.action.setBadgeText({ text: "" });
  }
}
