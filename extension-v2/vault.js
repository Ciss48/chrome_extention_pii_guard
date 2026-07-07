import { isExtensionContextValid } from "./common.js";

const VAULT_KEY = "vault.entries";
const META_KEY = "vault.meta";
const MAX_ENTRIES = 200;
const MAX_BYTES = 2 * 1024 * 1024;
let storageQueue = Promise.resolve();

const EMPTY_STORE = {
  entries: {},
  meta: { lastSweepAt: 0, approximateBytes: 0 }
};

const EMPTY_USAGE = {
  entryCount: 0,
  approximateBytes: 0,
  nearLimit: false
};

async function deriveKey() {
  const extensionId = chrome.runtime.id;
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(`${extensionId}:vault-key`),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: enc.encode(extensionId),
      iterations: 100000,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptJson(payload) {
  const key = await deriveKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new TextEncoder().encode(JSON.stringify(payload));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc);
  return {
    iv: Array.from(iv),
    data: Array.from(new Uint8Array(cipher))
  };
}

async function decryptJson(blob) {
  if (!blob?.iv || !blob?.data) return null;
  const key = await deriveKey();
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(blob.iv) },
    key,
    new Uint8Array(blob.data)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

function approxBytes(entries) {
  return new Blob([JSON.stringify(entries)]).size;
}

async function getStore() {
  if (!isExtensionContextValid()) return { ...EMPTY_STORE, entries: {}, meta: { ...EMPTY_STORE.meta } };
  try {
    const result = await chrome.storage.local.get([VAULT_KEY, META_KEY]);
    return {
      entries: result[VAULT_KEY] || {},
      meta: result[META_KEY] || { lastSweepAt: 0, approximateBytes: 0 }
    };
  } catch {
    return { ...EMPTY_STORE, entries: {}, meta: { ...EMPTY_STORE.meta } };
  }
}

async function setStore(entries) {
  if (!isExtensionContextValid()) return;
  try {
    await chrome.storage.local.set({
      [VAULT_KEY]: entries,
      [META_KEY]: { lastSweepAt: Date.now(), approximateBytes: approxBytes(entries) }
    });
  } catch {
    // Extension context invalidated or storage unavailable.
  }
}

function withStorageQueue(task) {
  const next = storageQueue.then(task, task);
  storageQueue = next.catch(() => { });
  return next;
}

export async function saveToVault(traceId, replacements, ttlMs = 15 * 60 * 1000) {
  if (!isExtensionContextValid()) return { ...EMPTY_USAGE };
  return withStorageQueue(async () => {
    const { entries } = await getStore();
    const expiresAt = Date.now() + ttlMs;
    const payload = await encryptJson({ traceId, replacements, expiresAt });
    entries[traceId] = { createdAt: Date.now(), expiresAt, payload };

    const sorted = Object.entries(entries).sort((a, b) => a[1].createdAt - b[1].createdAt);
    while (sorted.length > MAX_ENTRIES) {
      const [oldest] = sorted.shift();
      delete entries[oldest];
    }
    while (approxBytes(entries) > MAX_BYTES && sorted.length > 0) {
      const [oldest] = sorted.shift();
      delete entries[oldest];
    }

    const approximateBytes = approxBytes(entries);
    await setStore(entries);
    return {
      entryCount: Object.keys(entries).length,
      approximateBytes,
      nearLimit: Object.keys(entries).length >= Math.floor(MAX_ENTRIES * 0.8) || approximateBytes >= Math.floor(MAX_BYTES * 0.8)
    };
  });
}

export async function resolvePlaceholder(placeholder) {
  if (!isExtensionContextValid()) return null;
  const { entries } = await getStore();
  for (const traceId of Object.keys(entries)) {
    const entry = entries[traceId];
    if (entry.expiresAt < Date.now()) continue;
    try {
      const decrypted = await decryptJson(entry.payload);
      const found = decrypted?.replacements?.find((r) => r.placeholder === placeholder);
      if (found) return found.original;
    } catch (_error) {
      // Skip corrupted entry.
    }
  }
  return null;
}

export async function cleanupVault() {
  if (!isExtensionContextValid()) return;
  return withStorageQueue(async () => {
    const { entries } = await getStore();
    let changed = false;
    for (const traceId of Object.keys(entries)) {
      if (entries[traceId].expiresAt < Date.now()) {
        delete entries[traceId];
        changed = true;
      }
    }
    if (changed) await setStore(entries);
  });
}

export async function listVaultEntries() {
  if (!isExtensionContextValid()) return [];
  const { entries } = await getStore();
  const rows = [];
  for (const [traceId, entry] of Object.entries(entries)) {
    if (entry.expiresAt < Date.now()) continue;
    let replacementCount = 0;
    try {
      const decrypted = await decryptJson(entry.payload);
      replacementCount = decrypted?.replacements?.length || 0;
    } catch (_error) { }
    rows.push({
      traceId,
      createdAt: entry.createdAt,
      expiresAt: entry.expiresAt,
      replacementCount
    });
  }
  rows.sort((a, b) => b.createdAt - a.createdAt);
  return rows;
}

export async function revealVaultTrace(traceId) {
  if (!isExtensionContextValid()) return null;
  const { entries } = await getStore();
  const entry = entries[traceId];
  if (!entry || entry.expiresAt < Date.now()) return null;
  const decrypted = await decryptJson(entry.payload);
  return decrypted?.replacements || [];
}

export async function clearVault() {
  if (!isExtensionContextValid()) return;
  return withStorageQueue(async () => {
    await setStore({});
  });
}

export async function getVaultUsage() {
  if (!isExtensionContextValid()) {
    return { entryCount: 0, approximateBytes: 0, maxEntries: MAX_ENTRIES, maxBytes: MAX_BYTES, nearLimit: false };
  }
  const { entries, meta } = await getStore();
  const approximateBytes = meta.approximateBytes || approxBytes(entries);
  const entryCount = Object.keys(entries).length;
  return {
    entryCount,
    approximateBytes,
    maxEntries: MAX_ENTRIES,
    maxBytes: MAX_BYTES,
    nearLimit: entryCount >= Math.floor(MAX_ENTRIES * 0.8) || approximateBytes >= Math.floor(MAX_BYTES * 0.8)
  };
}
