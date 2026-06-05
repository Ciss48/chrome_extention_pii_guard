import { ENTITY_LABELS } from "../patterns.js";
import { getVaultUsage, listVaultEntries, revealVaultTrace } from "../vault.js";
import { detectLocal } from "../detector/local-detector.js";

const defaults = {
  detector: "local",
  entities: Object.fromEntries(ENTITY_LABELS.map((k) => [k, true])),
  vaultTtlMinutes: 15,
  nerEnabled: true,
  blockOnUncertain: false,
  sites: ["chatgpt.com", "claude.ai", "gemini.google.com", "grok.com"]
};

async function getConfig() {
  const data = await chrome.storage.local.get(["config", "stats", "healthSignals"]);
  return {
    config: { ...defaults, ...(data.config || {}), entities: { ...defaults.entities, ...(data.config?.entities || {}) } },
    stats: data.stats || { totalBlocked: 0, today: {}, patternStats: {} },
    healthSignals: data.healthSignals || { hosts: {} }
  };
}

async function setConfig(config) {
  await chrome.storage.local.set({ config });
}

async function setHealthSignals(healthSignals) {
  await chrome.storage.local.set({ healthSignals });
}

function normalizeHost(raw) {
  if (!raw) return null;
  let value = raw.trim().toLowerCase();
  value = value.replace(/^https?:\/\//, "");
  value = value.replace(/\/.*$/, "");
  value = value.replace(/^\*\./, "");
  if (!value) return null;
  if (!/^[a-z0-9.-]+$/.test(value)) return null;
  if (!value.includes(".")) return null;
  if (value.startsWith(".") || value.endsWith(".")) return null;
  return value;
}

function normalizeSitesList(list) {
  const normalized = [];
  const invalid = [];
  const seen = new Set();
  for (const raw of list) {
    const host = normalizeHost(raw);
    if (!host) {
      if (String(raw || "").trim()) invalid.push(raw);
      continue;
    }
    if (seen.has(host)) continue;
    seen.add(host);
    normalized.push(host);
  }
  return { normalized, invalid };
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
  const counters = new Map();
  for (const span of spans) {
    output += text.slice(cursor, span.start);
    const count = counters.get(span.label) || 0;
    const placeholder = `[${span.label}_${count}]`;
    counters.set(span.label, count + 1);
    output += placeholder;
    cursor = span.end;
  }
  output += text.slice(cursor);
  return output;
}

async function renderNerStatusLine(config) {
  const nerStatusLine = document.getElementById("nerStatusLine");
  const modeText = config.nerEnabled !== false ? "enabled" : "disabled";
  const paranoiaText = config.blockOnUncertain ? "paranoid" : "fail-open";
  try {
    const status = await chrome.runtime.sendMessage({ action: "ner:status" });
    const lastRunText = status?.lastRunAt ? new Date(status.lastRunAt).toLocaleTimeString() : "never";
    const countText = Number.isFinite(status?.lastEntityCount) ? status.lastEntityCount : 0;
    nerStatusLine.textContent = `NER status: ${status?.modelStatus || "unknown"} (${modeText}, ${paranoiaText}) • last run: ${lastRunText}, entities: ${countText}`;
  } catch (_error) {
    nerStatusLine.textContent = `NER status: unavailable (${modeText}, ${paranoiaText})`;
  }
}

function exportConfigFile(config) {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    config
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pii-guard-config-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function importConfigFile(file) {
  const text = await file.text();
  const payload = JSON.parse(text);
  const rawConfig = payload?.config || payload;
  if (!rawConfig || typeof rawConfig !== "object") {
    throw new Error("Invalid config file");
  }
  const normalized = {
    ...defaults,
    ...rawConfig,
    entities: { ...defaults.entities, ...(rawConfig.entities || {}) }
  };
  const { normalized: sites } = normalizeSitesList(rawConfig.sites || defaults.sites);
  normalized.sites = sites.length > 0 ? sites : [...defaults.sites];
  await setConfig(normalized);
}

function createEntityRows(config) {
  const container = document.getElementById("entities");
  container.textContent = "";
  for (const label of ENTITY_LABELS) {
    const row = document.createElement("label");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = Boolean(config.entities[label]);
    check.addEventListener("change", async () => {
      config.entities[label] = check.checked;
      await setConfig(config);
    });
    row.append(check, ` ${label}`);
    container.appendChild(row);
  }
}

async function renderVault() {
  const list = document.getElementById("vaultList");
  list.textContent = "";
  const entries = await listVaultEntries();
  if (entries.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No active entries";
    list.appendChild(li);
    return;
  }
  for (const entry of entries.slice(0, 20)) {
    const li = document.createElement("li");
    const revealBtn = document.createElement("button");
    revealBtn.type = "button";
    revealBtn.textContent = `Reveal ${entry.traceId.slice(-6)} (5s)`;
    let revealArmedUntil = 0;
    const text = document.createElement("span");
    text.textContent = ` ${entry.replacementCount} replacement(s)`;
    revealBtn.addEventListener("click", async () => {
      if (Date.now() > revealArmedUntil) {
        revealArmedUntil = Date.now() + 2000;
        revealBtn.textContent = `Confirm reveal ${entry.traceId.slice(-6)}`;
        setTimeout(() => {
          if (Date.now() > revealArmedUntil) {
            revealBtn.textContent = `Reveal ${entry.traceId.slice(-6)} (5s)`;
          }
        }, 2100);
        return;
      }
      revealArmedUntil = 0;
      revealBtn.textContent = `Reveal ${entry.traceId.slice(-6)} (5s)`;
      const rows = await revealVaultTrace(entry.traceId);
      if (!rows || rows.length === 0) return;
      text.textContent = ` ${rows.map((r) => `${r.placeholder} -> ${r.original}`).join(" | ")}`;
      setTimeout(() => {
        text.textContent = ` ${entry.replacementCount} replacement(s)`;
      }, 5000);
    });
    li.append(revealBtn, text);
    list.appendChild(li);
  }
}

async function init() {
  const { config, stats, healthSignals } = await getConfig();
  createEntityRows(config);
  const healthBanner = document.getElementById("healthBanner");
  const dismissHealthBanner = document.getElementById("dismissHealthBanner");

  document.querySelectorAll('input[name="detector"]').forEach((input) => {
    input.checked = input.value === config.detector;
    input.addEventListener("change", async () => {
      if (!input.checked) return;
      config.detector = input.value;
      await setConfig(config);
    });
  });

  const ttl = document.getElementById("vaultTtl");
  ttl.value = String(config.vaultTtlMinutes || 15);
  ttl.addEventListener("change", async () => {
    config.vaultTtlMinutes = Number(ttl.value);
    await setConfig(config);
  });

  const nerEnabled = document.getElementById("nerEnabled");
  nerEnabled.checked = config.nerEnabled !== false;
  nerEnabled.addEventListener("change", async () => {
    config.nerEnabled = nerEnabled.checked;
    await setConfig(config);
    await renderNerStatusLine(config);
  });
  await renderNerStatusLine(config);

  const blockOnUncertain = document.getElementById("blockOnUncertain");
  blockOnUncertain.checked = config.blockOnUncertain === true;
  blockOnUncertain.addEventListener("change", async () => {
    config.blockOnUncertain = blockOnUncertain.checked;
    await setConfig(config);
    await renderNerStatusLine(config);
  });

  const usage = await getVaultUsage();
  document.getElementById("statsLine").textContent = `${stats.totalBlocked || 0} blocked total • vault ${usage.entryCount}/${usage.maxEntries}`;
  let staleHost = null;
  let staleHostState = null;
  if (usage.nearLimit) {
    healthBanner.textContent = "Vault is near capacity, older items may be evicted.";
    dismissHealthBanner.hidden = true;
  } else {
    const hostEntries = Object.entries(healthSignals.hosts || {});
    hostEntries.sort((a, b) => {
      const missDiff = (b[1].selectorMissCount || 0) - (a[1].selectorMissCount || 0);
      if (missDiff !== 0) return missDiff;
      return (b[1].sendsObserved || 0) - (a[1].sendsObserved || 0);
    });
    [staleHost, staleHostState] = hostEntries[0] || [];
    const snoozedUntil = Number(staleHostState?.staleBannerDismissedAt || 0) + 24 * 60 * 60 * 1000;
    const isSnoozed = Date.now() < snoozedUntil;
    if (!isSnoozed && staleHostState && staleHostState.selectorMissCount >= 10) {
      healthBanner.textContent = `High selector misses on ${staleHost} (${staleHostState.selectorMissCount}). Site selectors may be stale.`;
      dismissHealthBanner.hidden = false;
    } else if (!isSnoozed && staleHostState && staleHostState.sendsObserved > 50 && staleHostState.lastRedactionAt < Date.now() - 7 * 24 * 60 * 60 * 1000) {
      healthBanner.textContent = `No recent redactions on ${staleHost}. Selectors may be stale.`;
      dismissHealthBanner.hidden = false;
    } else {
      healthBanner.textContent = "";
      dismissHealthBanner.hidden = true;
    }
  }
  document.getElementById("refreshVault").addEventListener("click", renderVault);
  document.getElementById("runPreview").addEventListener("click", async () => {
    const input = document.getElementById("previewInput").value || "";
    const output = document.getElementById("previewOutput");
    if (!input.trim()) {
      output.textContent = "Enter text to preview.";
      return;
    }
    const enabledEntities = Object.entries(config.entities || {})
      .filter(([, enabled]) => Boolean(enabled))
      .map(([label]) => label);
    const spans = await detectLocal(input, enabledEntities, { enableEntropy: true });
    const resolved = overlapResolver(spans);
    if (resolved.length === 0) {
      output.textContent = "No entities detected.";
      return;
    }
    const masked = buildMaskedText(input, resolved);
    output.textContent = `Detected: ${resolved.length}\n\n${masked}`;
  });
  const sitesInput = document.getElementById("sitesInput");
  sitesInput.value = (config.sites || defaults.sites).join("\n");
  document.getElementById("saveSites").addEventListener("click", async () => {
    const { normalized, invalid } = normalizeSitesList(sitesInput.value.split(/\r?\n/));
    config.sites = normalized.length > 0 ? normalized : [...defaults.sites];
    await setConfig(config);
    sitesInput.value = config.sites.join("\n");
    healthBanner.textContent = invalid.length > 0 ? `Sites updated (${invalid.length} invalid ignored).` : "Sites updated.";
  });
  document.getElementById("exportConfig").addEventListener("click", () => exportConfigFile(config));
  const importInput = document.getElementById("importConfigFile");
  document.getElementById("importConfig").addEventListener("click", () => importInput.click());
  importInput.addEventListener("change", async () => {
    const [file] = importInput.files || [];
    if (!file) return;
    try {
      await importConfigFile(file);
      window.location.reload();
    } catch (_error) {
      healthBanner.textContent = "Import failed: invalid config file.";
    } finally {
      importInput.value = "";
    }
  });

  dismissHealthBanner.addEventListener("click", async () => {
    if (!staleHost || !staleHostState) return;
    const nextSignals = { ...healthSignals, hosts: { ...(healthSignals.hosts || {}) } };
    nextSignals.hosts[staleHost] = { ...staleHostState, staleBannerDismissedAt: Date.now() };
    await setHealthSignals(nextSignals);
    healthBanner.textContent = "Warning dismissed for 24 hours.";
    dismissHealthBanner.hidden = true;
  });

  window.addEventListener("blur", () => {
    // Immediately re-render to hide any revealed plaintext rows.
    renderVault();
  });
  await renderVault();
}

init();
