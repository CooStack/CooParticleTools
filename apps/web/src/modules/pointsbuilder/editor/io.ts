import { putDraftRecord, readDraftRecord, type DraftRecord } from './draft-db.ts';

export const PROJECT_NAME_KEY = "pb_project_name_v1";
export const KOTLIN_END_KEY = "pb_kotlin_end_v1";
export const STATE_STORAGE_KEY = "pb_state_v1";
export const COMPOSITION_BUILDER_RETURN_KEY = "cpb_builder_return_v2";
export const PRESET_STORAGE_KEY = "pb_presets_v1";
export const PRESET_GROUPS_KEY = "pb_preset_groups_v1";

// Keep Composition Builder drafts isolated per card and target. The legacy
// shared slot remains available for standalone PointsBuilder pages.
export function getAutoStateStorageKey(context = null, storageKey = STATE_STORAGE_KEY) {
    const base = String(storageKey || STATE_STORAGE_KEY);
    const normalized = getAutoStateContext(context);
    if (!normalized) return base;
    const suffix = `:${encodeURIComponent(normalized.cardId)}:${encodeURIComponent(normalized.target)}`;
    return base.endsWith(suffix) ? base : `${base}${suffix}`;
}

type DraftWrite = DraftRecord & { localKey: string; localSaved: boolean };
let autoStatePendingRecord: DraftWrite | null = null;
let autoStateWriterPromise: Promise<boolean> | null = null;
let lastDraftTimestamp = 0;

function getAutoStateContext(raw = null) {
    const source = raw && typeof raw === "object"
        ? raw
        : globalThis.__PB_EDITOR_CONTEXT;
    if (!source || typeof source !== "object") return null;
    const cardId = String(source.cardId || "").trim();
    if (!cardId) return null;
    return {
        cardId,
        target: String(source.target || "root"),
        compositionRevision: String(source.compositionRevision || "")
    };
}

function autoStateContextMatches(actual, expected) {
    const left = getAutoStateContext(actual);
    const right = getAutoStateContext(expected);
    if (!right) return true;
    if (!left) return false;
    if (left.cardId !== right.cardId || left.target !== right.target) return false;
    if (!right.compositionRevision) return true;
    return left.compositionRevision === right.compositionRevision;
}

function autoStateContextKey(context, emitterScope = globalThis.__PB_EMITTER_SCOPE) {
    const normalized = getAutoStateContext(context);
    if (!normalized) return emitterScope ? `emitter:${emitterScope}` : "standalone";
    return `composition:${normalized.cardId}:${normalized.target}`;
}

function parseAutoStatePayload(raw) {
    if (!raw) return null;
    try {
        const payload = typeof raw === "string" ? JSON.parse(raw) : raw;
        const state = payload?.state || payload;
        if (!state || !state.root || !Array.isArray(state.root.children)) return null;
        return {
            state,
            context: getAutoStateContext(payload?.context),
            ts: Number(payload?.ts) || 0
        };
    } catch {
        return null;
    }
}

async function drainAutoStateWrites(): Promise<boolean> {
    while (autoStatePendingRecord) {
        const record = autoStatePendingRecord;
        autoStatePendingRecord = null;
        try {
            const { key, payloadJson, ts } = record;
            await putDraftRecord({ key, payloadJson, ts });
        } catch (error) {
            if (autoStatePendingRecord || record.localSaved) continue;
            autoStatePendingRecord = record;
            globalThis.dispatchEvent?.(new CustomEvent("pb-auto-save-error", {
                detail: { error, ts: record.ts }
            }));
            autoStateWriterPromise = null;
            return false;
        }
    }
    autoStateWriterPromise = null;
    return true;
}

export function flushAutoStateSave(): Promise<boolean> {
    if (autoStateWriterPromise) return autoStateWriterPromise;
    if (!autoStatePendingRecord) return Promise.resolve(true);
    // With no writer running, a pending record is a failed attempt. Retry both stores.
    autoStatePendingRecord.localSaved = writeLocalDraft(autoStatePendingRecord);
    autoStateWriterPromise = drainAutoStateWrites();
    return autoStateWriterPromise;
}

export function sanitizeFileBase(name) {
    const raw = String(name || "").trim();
    if (!raw) return "";
    return raw.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60).trim();
}

export function loadProjectName() {
    try {
        const raw = localStorage.getItem(PROJECT_NAME_KEY);
        return sanitizeFileBase(raw || "");
    } catch {
        return "";
    }
}

export function saveProjectName(name) {
    try {
        localStorage.setItem(PROJECT_NAME_KEY, name || "");
    } catch {
    }
}

export function loadKotlinEndMode() {
    try {
        const raw = localStorage.getItem(KOTLIN_END_KEY) || "";
        if (raw === "list" || raw === "clone" || raw === "builder") return raw;
    } catch {
    }
    return "builder";
}

export function saveKotlinEndMode(mode) {
    try {
        localStorage.setItem(KOTLIN_END_KEY, mode || "builder");
    } catch {
    }
}

export function loadAutoState() {
    try {
        const context = getAutoStateContext(globalThis.__PB_EDITOR_CONTEXT);
        const storageKey = getAutoStateStorageKey(context, STATE_STORAGE_KEY);
        const raw = localStorage.getItem(storageKey);
        if (!raw) return null;
        const obj = JSON.parse(raw);
        const state = (obj && obj.state) ? obj.state : obj;
        if (state && state.root && Array.isArray(state.root.children)) return state;
    } catch {
    }
    return null;
}

export async function loadLatestAutoStatePayload({ storageKey = STATE_STORAGE_KEY, expectedContext = null, emitterScope = globalThis.__PB_EMITTER_SCOPE } = {}) {
    const resolvedStorageKey = getAutoStateStorageKey(
        expectedContext || globalThis.__PB_EDITOR_CONTEXT,
        storageKey
    );
    const local = (() => {
        try {
            return parseAutoStatePayload(localStorage.getItem(resolvedStorageKey));
        } catch {
            return null;
        }
    })();
    const expected = getAutoStateContext(expectedContext);
    const key = autoStateContextKey(expected || local?.context, emitterScope);
    const stored = await readDraftRecord(key).catch(() => null);
    const indexed = parseAutoStatePayload(stored?.payloadJson || null);
    const candidates = [local, indexed]
        .filter((candidate) => candidate && autoStateContextMatches(candidate.context, expected))
        .sort((a, b) => Number(b.ts) - Number(a.ts));
    if (candidates.length) lastDraftTimestamp = Math.max(lastDraftTimestamp, candidates[0].ts);
    return candidates[0] || null;
}

function writeLocalDraft({ localKey, payloadJson }: DraftWrite) {
    try {
        localStorage.setItem(localKey, payloadJson);
    } catch {
        return false;
    }
    if (localKey !== STATE_STORAGE_KEY) {
        try {
            localStorage.removeItem(STATE_STORAGE_KEY);
        } catch (error) {
            console.warn("PointsBuilder legacy draft cleanup failed", error);
        }
    }
    return true;
}

export function saveAutoState(state, serializedState = "") {
    if (!state) return false;
    let stateJson = String(serializedState || "");
    if (!stateJson) {
        try {
            stateJson = JSON.stringify(state);
        } catch {
            return false;
        }
    }
    if (!stateJson) return false;
    const context = getAutoStateContext();
    const ts = Math.max(Date.now(), lastDraftTimestamp + 1);
    lastDraftTimestamp = ts;
    const payloadJson = context
        ? `{"state":${stateJson},"context":${JSON.stringify(context)},"ts":${ts}}`
        : `{"state":${stateJson},"ts":${ts}}`;
    const record: DraftWrite = {
        key: autoStateContextKey(context), localKey: getAutoStateStorageKey(context),
        payloadJson, ts, localSaved: false
    };
    record.localSaved = writeLocalDraft(record);
    autoStatePendingRecord = record;
    if (!autoStateWriterPromise) autoStateWriterPromise = drainAutoStateWrites();
    // Only localStorage is confirmed synchronously. Await flush for both.
    return record.localSaved;
}

export function clearAutoState() {
    try {
        const contextKey = getAutoStateStorageKey(globalThis.__PB_EDITOR_CONTEXT, STATE_STORAGE_KEY);
        localStorage.removeItem(contextKey);
        if (contextKey !== STATE_STORAGE_KEY) localStorage.removeItem(STATE_STORAGE_KEY);
        return true;
    } catch {
        return false;
    }
}

export function loadPresetList() {
    try {
        const raw = localStorage.getItem(PRESET_STORAGE_KEY);
        if (!raw) return [];
        const obj = JSON.parse(raw);
        const list = Array.isArray(obj) ? obj : (Array.isArray(obj?.presets) ? obj.presets : []);
        return list.filter((it) => it && typeof it === "object");
    } catch {
        return [];
    }
}

export function hasPresetList() {
    try {
        return localStorage.getItem(PRESET_STORAGE_KEY) !== null;
    } catch {
        return false;
    }
}

export function savePresetList(presets, groups) {
    try {
        const list = Array.isArray(presets) ? presets : [];
        const groupList = Array.isArray(groups) ? groups : loadPresetGroups();
        localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify({
            presets: list,
            groups: groupList,
            ts: Date.now()
        }));
        return true;
    } catch {
        return false;
    }
}

export function loadPresetGroups() {
    try {
        const raw = localStorage.getItem(PRESET_GROUPS_KEY);
        let obj = raw ? JSON.parse(raw) : null;
        let list = Array.isArray(obj) ? obj : (Array.isArray(obj?.groups) ? obj.groups : []);
        if (!list.length) {
            const presetRaw = localStorage.getItem(PRESET_STORAGE_KEY);
            const presetObj = presetRaw ? JSON.parse(presetRaw) : null;
            list = Array.isArray(presetObj?.groups) ? presetObj.groups : list;
        }
        return list.map((it) => String(it || "").trim()).filter(Boolean);
    } catch {
        return [];
    }
}

export function savePresetGroups(groups) {
    try {
        const list = Array.isArray(groups) ? groups : [];
        localStorage.setItem(PRESET_GROUPS_KEY, JSON.stringify({ groups: list, ts: Date.now() }));
        return true;
    } catch {
        return false;
    }
}

export function downloadText(filename, text, mime = "text/plain") {
    const blob = new Blob([text], {type: `${mime};charset=utf-8`});
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename || "download.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 200);
}
