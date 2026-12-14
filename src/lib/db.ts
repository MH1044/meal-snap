import type { CustomFood, DayNote, Entry, PhotoRecord } from './types';

export const DB_NAME = 'ladlelog';
export const DB_VERSION = 1;

export interface StoreMap {
  entries: Entry;
  dayNotes: DayNote;
  customFoods: CustomFood;
  photos: PhotoRecord;
  offCache: { key: string; data: unknown; fetchedAt: number };
  kv: { key: string; value: unknown };
}
export type StoreName = keyof StoreMap;
export const STORES: StoreName[] = ['entries', 'dayNotes', 'customFoods', 'photos', 'offCache', 'kv'];

let dbPromise: Promise<IDBDatabase> | null = null;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('entries')) {
        const s = db.createObjectStore('entries', { keyPath: 'id' });
        s.createIndex('date', 'date');
      }
      if (!db.objectStoreNames.contains('dayNotes')) db.createObjectStore('dayNotes', { keyPath: 'date' });
      if (!db.objectStoreNames.contains('customFoods')) db.createObjectStore('customFoods', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('offCache')) db.createObjectStore('offCache', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('The database is open in another tab with an older version. Close other tabs and reload.'));
  });
  return dbPromise;
}

/** Closes the cached connection (used before deleting the database and in tests). */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  db?.close();
  dbPromise = null;
}

async function store<K extends StoreName>(name: K, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const db = await openDb();
  return db.transaction(name, mode).objectStore(name);
}

export async function put<K extends StoreName>(name: K, value: StoreMap[K]): Promise<void> {
  const s = await store(name, 'readwrite');
  await req(s.put(value));
}

export async function get<K extends StoreName>(name: K, key: IDBValidKey): Promise<StoreMap[K] | undefined> {
  const s = await store(name, 'readonly');
  return (await req(s.get(key))) as StoreMap[K] | undefined;
}

export async function del<K extends StoreName>(name: K, key: IDBValidKey): Promise<void> {
  const s = await store(name, 'readwrite');
  await req(s.delete(key));
}

export async function all<K extends StoreName>(name: K): Promise<StoreMap[K][]> {
  const s = await store(name, 'readonly');
  return (await req(s.getAll())) as StoreMap[K][];
}

export async function count<K extends StoreName>(name: K): Promise<number> {
  const s = await store(name, 'readonly');
  return req(s.count());
}

export async function clear<K extends StoreName>(name: K): Promise<void> {
  const s = await store(name, 'readwrite');
  await req(s.clear());
}

export async function entriesBetween(from: string, to: string): Promise<Entry[]> {
  const s = await store('entries', 'readonly');
  const list = (await req(s.index('date').getAll(IDBKeyRange.bound(from, to)))) as Entry[];
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

export async function entriesOn(date: string): Promise<Entry[]> {
  return entriesBetween(date, date);
}

/** Writes many records in one transaction (used by import). */
export async function bulkPut<K extends StoreName>(name: K, values: StoreMap[K][]): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(name, 'readwrite');
    const s = tx.objectStore(name);
    for (const v of values) s.put(v);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Empties every store. */
export async function clearAll(): Promise<void> {
  for (const s of STORES) await clear(s);
}

export function newId(): string {
  return crypto.randomUUID();
}
