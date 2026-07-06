export async function getCustomRules() {
    const res = await chrome.storage.local.get(["customRules"]);
    return Array.isArray(res.customRules) ? res.customRules : [];
}

export async function saveCustomRule(rule) {
    // rule: { id, label, pattern, flags, enabled, mode, sites }
    const list = await getCustomRules();
    const next = [...list];
    const idx = next.findIndex((r) => r.id === rule.id);
    if (idx >= 0) next[idx] = rule;
    else next.push(rule);
    await chrome.storage.local.set({ customRules: next });
    return rule;
}

export async function deleteCustomRule(id) {
    const list = await getCustomRules();
    const next = list.filter((r) => r.id !== id);
    await chrome.storage.local.set({ customRules: next });
    return true;
}

export function validateRegex(pattern, flags) {
    try {
        // eslint-disable-next-line no-new
        new RegExp(pattern, flags || "");
        return true;
    } catch (_e) {
        return false;
    }
}
