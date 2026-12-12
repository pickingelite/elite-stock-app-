import { PRELOADED_CATALOG } from '../data/preloadedCatalog';
import { CatalogItem } from '../types/stocktaking';
import { expandBarcodeCandidates } from './gs1';

const DB_NAME = 'elite_stock_catalog_v1';
const DB_VERSION = 1;
const STORE_NAME = 'catalog_items';
const SEEDED_FLAG_KEY = 'elite_stock_catalog_seeded_v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openCatalogDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'barcode' });
        store.createIndex('gtin14', 'gtin14', { unique: false });
        store.createIndex('category', 'category', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

export async function ensurePreloadedCatalogSeeded(): Promise<void> {
  try {
    const already = localStorage.getItem(SEEDED_FLAG_KEY);
    if (already === '1') return;
    const count = await getCatalogCount();
    if (count === 0) {
      await upsertCatalogItems(PRELOADED_CATALOG);
    }
    localStorage.setItem(SEEDED_FLAG_KEY, '1');
  } catch {
    // Ignore IndexedDB unavailability
  }
}

export async function getCatalogCount(): Promise<number> {
  const db = await openCatalogDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllCatalogItems(): Promise<CatalogItem[]> {
  const db = await openCatalogDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as CatalogItem[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function getCatalogItemByBarcode(rawBarcode: string): Promise<CatalogItem | null> {
  const candidates = expandBarcodeCandidates(rawBarcode);
  if (candidates.length === 0) return null;

  const db = await openCatalogDb();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const gtinIdx = store.index('gtin14');
    let idx = 0;

    const tryNext = () => {
      if (idx >= candidates.length) {
        resolve(null);
        return;
      }
      const code = candidates[idx];
      idx += 1;
      const req = store.get(code);
      req.onsuccess = () => {
        if (req.result) {
          resolve(req.result as CatalogItem);
          return;
        }
        const gReq = gtinIdx.get(code);
        gReq.onsuccess = () => {
          if (gReq.result) {
            resolve(gReq.result as CatalogItem);
          } else {
            tryNext();
          }
        };
        gReq.onerror = () => tryNext();
      };
      req.onerror = () => tryNext();
    };

    tryNext();
  });
}

export async function upsertCatalogItems(items: CatalogItem[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openCatalogDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const item of items) {
      if (!item.barcode?.trim()) continue;
      store.put({
        ...item,
        barcode: item.barcode.trim(),
        shelf: item.shelf?.trim() || '',
      });
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateCatalogItemShelf(barcode: string, shelf: string): Promise<void> {
  const cleanCode = barcode.trim();
  if (!cleanCode) return;
  const existing = await getCatalogItemByBarcode(cleanCode);
  if (!existing) return;
  await upsertCatalogItems([
    {
      ...existing,
      shelf: shelf.trim(),
      updatedAt: Date.now(),
    },
  ]);
}

export async function bulkUpdateCatalogShelf(barcodes: string[], shelf: string): Promise<void> {
  if (barcodes.length === 0) return;
  const cleanShelf = shelf.trim();
  const db = await openCatalogDb();
  const all = await getAllCatalogItems();
  const targetSet = new Set(barcodes.map((b) => b.trim()));
  const updates = all
    .filter((item) => targetSet.has(item.barcode.trim()))
    .map((item) => ({
      ...item,
      shelf: cleanShelf,
      updatedAt: Date.now(),
    }));
  if (updates.length === 0) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const item of updates) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCatalogItemByBarcode(barcode: string): Promise<void> {
  const db = await openCatalogDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(barcode.trim());
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearCatalogDb(): Promise<void> {
  const db = await openCatalogDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
