import { deleteDraftRecord, putDraftRecord, readDraftRecord, type DraftRecord } from './draft-db';

function displayDraftKey(scope: string) {
  return `display-points-draft:${scope}`;
}

function readLocal(key: string): DraftRecord | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('读取排列草稿的本地副本失败', error);
    return null;
  }
}

export async function readDisplayPointsDraft(scope: string): Promise<string | null> {
  const key = displayDraftKey(scope);
  const local = readLocal(key);
  const backup = await readDraftRecord(key).catch(error => {
    if (!local) throw error;
    return null;
  });
  return (local && local.ts >= (backup?.ts ?? 0) ? local : backup)?.payloadJson || null;
}

let lastTimestamp = 0;

export async function writeDisplayPointsDraft(scope: string, payloadJson: string): Promise<void> {
  const key = displayDraftKey(scope);
  const ts = lastTimestamp = Math.max(Date.now(), lastTimestamp + 1);
  const record = { key, ts, payloadJson };
  try { localStorage.setItem(key, JSON.stringify(record)); }
  catch { await putDraftRecord(record); }
}

export async function clearDisplayPointsDraft(scope: string): Promise<void> {
  const key = displayDraftKey(scope);
  // An empty record also supersedes an older fallback if the database is temporarily unavailable.
  await writeDisplayPointsDraft(scope, '');
  if (!globalThis.indexedDB) return;
  try { await deleteDraftRecord(key); }
  catch { return; }
  if (readLocal(key)?.payloadJson === '') localStorage.removeItem(key);
}
