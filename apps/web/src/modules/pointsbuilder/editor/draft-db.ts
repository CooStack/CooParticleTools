export type DraftRecord = { key: string; payloadJson: string; ts: number };

const storeName = 'drafts';
let connection: Promise<IDBDatabase> | undefined;

function openDatabase() {
  if (!globalThis.indexedDB) return;
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('coo-particles-points-builder-v1', 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB unavailable'));
    request.onblocked = () => reject(new Error('IndexedDB blocked'));
  }).catch(error => {
    connection = undefined;
    throw error;
  });
  return connection;
}

async function write(operation: (store: IDBObjectStore) => void) {
  const db = await openDatabase();
  if (!db) throw new Error('IndexedDB unavailable');
  return new Promise<boolean>((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    transaction.oncomplete = () => resolve(true);
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB write aborted'));
    operation(transaction.objectStore(storeName));
  });
}

export function putDraftRecord(record: DraftRecord) {
  return write(store => store.put(record));
}

export function deleteDraftRecord(key: string) {
  return write(store => store.delete(key));
}

export async function readDraftRecord(key: string): Promise<DraftRecord | null> {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error('IndexedDB read failed'));
  });
}
