import { LEGACY_DUMMY_BARCODES, PRELOADED_CATALOG } from '../data/preloadedCatalog';
import { CatalogItem } from '../types/stocktaking';
import { expandBarcodeCandidates } from './gs1';

const DB_NAME = 'elite_stock_catalog_v1';
const DB_VERSION = 1;
const STORE_NAME = 'catalog_items';
const SEEDED_FLAG_KEY = 'elite_stock_catalog_seeded_v2';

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

    // Remove any legacy dummy test barcodes (00001-00004) from prior builds
    await deleteCatalogItemsByBarcodes(LEGACY_DUMMY_BARCODES);

    const existing = await getAllCatalogItems();
    const existingSet = new Set(existing.map((i) => i.barcode.trim()));
    const missingReal = PRELOADED_CATALOG.filter((item) => !existingSet.has(item.barcode.trim()));
    if (missingReal.length > 0) {
      await upsertCatalogItems(missingReal);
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
  const valid = items.filter((i) => i.barcode?.trim());
  if (valid.length === 0) return;
  const db = await openCatalogDb();
  const CHUNK_SIZE = 5000;
  for (let i = 0; i < valid.length; i += CHUNK_SIZE) {
    const chunk = valid.slice(i, i + CHUNK_SIZE);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of chunk) {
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
  const clean = barcode.trim();
  if (!clean) return;
  const db = await openCatalogDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(clean);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCatalogItemsByBarcodes(barcodes: string[]): Promise<void> {
  const cleaned = barcodes.map((b) => b.trim()).filter(Boolean);
  if (cleaned.length === 0) return;
  const db = await openCatalogDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const code of cleaned) {
      store.delete(code);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function syncCatalogFromCloudSnapshot(params: {
  cloudItems: CatalogItem[];
  pendingUpserts: CatalogItem[];
  pendingDeletes: Set<string>;
}): Promise<void> {
  const { cloudItems, pendingUpserts, pendingDeletes } = params;
  const existingLocal = await getAllCatalogItems().catch(() => [] as CatalogItem[]);
  const localByBarcode = new Map<string, CatalogItem>();
  for (const localItem of existingLocal) {
    const code = localItem.barcode.trim();
    if (code) localByBarcode.set(code, localItem);
  }

  const mergePreservingAviation = (incoming: CatalogItem): CatalogItem => {
    const code = incoming.barcode.trim();
    const prev = localByBarcode.get(code);
    if (!prev) return incoming;
    return {
      ...prev,
      ...incoming,
      actualCategory: incoming.actualCategory || prev.actualCategory,
      actualLocation: incoming.actualLocation || prev.actualLocation,
      traxLocation: incoming.traxLocation || prev.traxLocation,
      traxCategory: incoming.traxCategory || prev.traxCategory,
      bin: incoming.bin || prev.bin,
      batchBarcode: incoming.batchBarcode || prev.batchBarcode,
      pn: incoming.pn || prev.pn,
      description: incoming.description || prev.description,
      sn: incoming.sn || prev.sn,
      allQty: incoming.allQty !== undefined ? incoming.allQty : prev.allQty,
      actualQty: incoming.actualQty !== undefined ? incoming.actualQty : prev.actualQty,
      variance: incoming.variance !== undefined ? incoming.variance : prev.variance,
      note: incoming.note || prev.note,
    };
  };

  const merged = new Map<string, CatalogItem>();

  for (const item of cloudItems) {
    const code = item.barcode.trim();
    if (!code || pendingDeletes.has(code)) continue;
    merged.set(code, mergePreservingAviation(item));
  }
  for (const item of pendingUpserts) {
    const code = item.barcode.trim();
    if (!code || pendingDeletes.has(code)) continue;
    merged.set(code, mergePreservingAviation(item));
  }

  const deleteList = Array.from(pendingDeletes).filter(Boolean);
  const putList = Array.from(merged.values());
  if (deleteList.length === 0 && putList.length === 0) return;

  const db = await openCatalogDb();
  if (deleteList.length > 0) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const code of deleteList) {
        store.delete(code);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  const CHUNK_SIZE = 5000;
  for (let i = 0; i < putList.length; i += CHUNK_SIZE) {
    const chunk = putList.slice(i, i + CHUNK_SIZE);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of chunk) {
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
