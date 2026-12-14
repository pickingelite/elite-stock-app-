import {
  ComparisonReview,
  CountedItem,
  SystemStockItem,
  UserSystemStockDataset,
} from '../types/stocktaking';

const DB_NAME = 'elite_stock_sessions_v1';
const DB_VERSION = 1;

const STORES = {
  countedItems: 'counted_items',
  systemStock: 'system_stock',
  userSystemStocks: 'user_system_stocks',
  sessionReviews: 'session_reviews',
  meta: 'meta',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openSessionDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.countedItems)) {
        db.createObjectStore(STORES.countedItems, { keyPath: 'sessionId' });
      }
      if (!db.objectStoreNames.contains(STORES.systemStock)) {
        db.createObjectStore(STORES.systemStock, { keyPath: 'sessionId' });
      }
      if (!db.objectStoreNames.contains(STORES.userSystemStocks)) {
        db.createObjectStore(STORES.userSystemStocks, { keyPath: 'sessionId' });
      }
      if (!db.objectStoreNames.contains(STORES.sessionReviews)) {
        db.createObjectStore(STORES.sessionReviews, { keyPath: 'sessionId' });
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function readRecord<T>(storeName: string, key: string): Promise<T | null> {
  return openSessionDb()
    .then(
      (db) =>
        new Promise<T | null>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).get(key);
          req.onsuccess = () => resolve((req.result as T) ?? null);
          req.onerror = () => reject(req.error);
        })
    )
    .catch(() => null);
}

function writeRecord(storeName: string, value: unknown): Promise<void> {
  return openSessionDb()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).put(value);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        })
    )
    .catch(() => {
      // Ignore IndexedDB write failures gracefully
    });
}

function deleteRecord(storeName: string, key: string): Promise<void> {
  return openSessionDb()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).delete(key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        })
    )
    .catch(() => {
      // Ignore
    });
}

export async function loadSessionItemsIdb(sessionId: string): Promise<CountedItem[] | null> {
  if (!sessionId) return null;
  const rec = await readRecord<{ sessionId: string; items: CountedItem[] }>(
    STORES.countedItems,
    sessionId
  );
  return rec && Array.isArray(rec.items) ? rec.items : null;
}

export async function saveSessionItemsIdb(
  sessionId: string,
  items: CountedItem[]
): Promise<void> {
  if (!sessionId) return;
  await writeRecord(STORES.countedItems, { sessionId, items, updatedAt: Date.now() });
}

export async function loadSessionSystemStockIdb(sessionId: string): Promise<{
  fileName: string;
  items: SystemStockItem[];
  uploadedAtMs?: number;
} | null> {
  if (!sessionId) return null;
  const rec = await readRecord<{
    sessionId: string;
    fileName: string;
    items: SystemStockItem[];
    uploadedAtMs?: number;
  }>(STORES.systemStock, sessionId);
  if (!rec || !Array.isArray(rec.items)) return null;
  return {
    fileName: rec.fileName || '',
    items: rec.items,
    ...(typeof rec.uploadedAtMs === 'number' ? { uploadedAtMs: rec.uploadedAtMs } : {}),
  };
}

export async function saveSessionSystemStockIdb(
  sessionId: string,
  fileName: string,
  items: SystemStockItem[],
  uploadedAtMs?: number
): Promise<void> {
  if (!sessionId) return;
  await writeRecord(STORES.systemStock, {
    sessionId,
    fileName,
    items,
    ...(typeof uploadedAtMs === 'number' ? { uploadedAtMs } : {}),
    updatedAt: Date.now(),
  });
}

export async function loadSessionUserSystemStocksIdb(
  sessionId: string
): Promise<Record<string, UserSystemStockDataset> | null> {
  if (!sessionId) return null;
  const rec = await readRecord<{
    sessionId: string;
    datasets: Record<string, UserSystemStockDataset>;
  }>(STORES.userSystemStocks, sessionId);
  return rec && rec.datasets && typeof rec.datasets === 'object' ? rec.datasets : null;
}

export async function saveSessionUserSystemStocksIdb(
  sessionId: string,
  datasets: Record<string, UserSystemStockDataset>
): Promise<void> {
  if (!sessionId) return;
  await writeRecord(STORES.userSystemStocks, {
    sessionId,
    datasets,
    updatedAt: Date.now(),
  });
}

export async function loadSessionReviewsIdb(
  sessionId: string
): Promise<Record<string, ComparisonReview> | null> {
  if (!sessionId) return null;
  const rec = await readRecord<{
    sessionId: string;
    reviews: Record<string, ComparisonReview>;
  }>(STORES.sessionReviews, sessionId);
  return rec && rec.reviews && typeof rec.reviews === 'object' ? rec.reviews : null;
}

export async function saveSessionReviewsIdb(
  sessionId: string,
  reviews: Record<string, ComparisonReview>
): Promise<void> {
  if (!sessionId) return;
  await writeRecord(STORES.sessionReviews, {
    sessionId,
    reviews,
    updatedAt: Date.now(),
  });
}

export async function removeSessionIdb(sessionId: string): Promise<void> {
  if (!sessionId) return;
  await Promise.all([
    deleteRecord(STORES.countedItems, sessionId),
    deleteRecord(STORES.systemStock, sessionId),
    deleteRecord(STORES.userSystemStocks, sessionId),
    deleteRecord(STORES.sessionReviews, sessionId),
  ]);
}
