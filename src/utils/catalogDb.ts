import { LEGACY_DUMMY_BARCODES, PRELOADED_CATALOG } from '../data/preloadedCatalog';
import { CatalogItem } from '../types/stocktaking';
import { expandBarcodeCandidates } from './gs1';

const DB_NAME = 'elite_stock_catalog_v1';
const DB_VERSION = 2;
const STORE_NAME = 'catalog_items';
const SEEDED_FLAG_KEY = 'elite_stock_catalog_seeded_v2';

let dbPromise: Promise<IDBDatabase> | null = null;

function normIdPart(raw?: string): string {
  return (raw || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function computeCatalogItemId(
  item: Pick<
    CatalogItem,
    | 'id'
    | 'barcode'
    | 'actualCategory'
    | 'actualLocation'
    | 'traxLocation'
    | 'bin'
    | 'shelf'
    | 'pn'
    | 'sn'
  >
): string {
  const explicitId = item.id?.trim();
  if (explicitId) return explicitId;

  const barcode = (item.barcode || '').trim();
  const extraParts = [
    normIdPart(item.actualCategory),
    normIdPart(item.actualLocation),
    normIdPart(item.traxLocation),
    normIdPart(item.bin || item.shelf),
    normIdPart(item.pn),
    normIdPart(item.sn),
  ];

  if (extraParts.some(Boolean)) {
    return `${barcode}::${extraParts.join('::')}`;
  }
  return barcode;
}

function openCatalogDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      const upgradeTx = request.transaction;

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('barcode', 'barcode', { unique: false });
        store.createIndex('gtin14', 'gtin14', { unique: false });
        store.createIndex('category', 'category', { unique: false });
        return;
      }

      if (event.oldVersion < 2 && upgradeTx) {
        const oldStore = upgradeTx.objectStore(STORE_NAME);
        const getAllReq = oldStore.getAll();
        getAllReq.onsuccess = () => {
          const existingRows = (getAllReq.result as CatalogItem[]) || [];
          db.deleteObjectStore(STORE_NAME);
          const newStore = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          newStore.createIndex('barcode', 'barcode', { unique: false });
          newStore.createIndex('gtin14', 'gtin14', { unique: false });
          newStore.createIndex('category', 'category', { unique: false });

          const seen = new Map<string, number>();
          for (const row of existingRows) {
            const cleanBarcode = (row.barcode || '').trim();
            if (!cleanBarcode) continue;
            const baseId = computeCatalogItemId({ ...row, id: undefined, barcode: cleanBarcode });
            const occ = (seen.get(baseId) || 0) + 1;
            seen.set(baseId, occ);
            const id = row.id?.trim() || (occ === 1 ? baseId : `${baseId}::#${occ}`);
            newStore.put({
              ...row,
              id,
              barcode: cleanBarcode,
              shelf: row.shelf?.trim() || '',
            });
          }
        };
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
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
    if (existing.length > 0) return;

    try {
      const res = await fetch('/catalog.json');
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json) && json.length > 0) {
          await upsertCatalogItems(json);
          return;
        }
      }
    } catch {
      // Ignore fetch error
    }

    const existingSet = new Set(existing.map((i) => i.barcode.trim()));
    const missingReal = PRELOADED_CATALOG.filter((item) => !existingSet.has(item.barcode.trim()));
    if (missingReal.length > 0) {
      await upsertCatalogItems(missingReal);
    }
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
    const barcodeIdx = store.index('barcode');
    const gtinIdx = store.index('gtin14');
    let idx = 0;

    const tryNext = () => {
      if (idx >= candidates.length) {
        resolve(null);
        return;
      }
      const code = candidates[idx];
      idx += 1;

      const bReq = barcodeIdx.get(code);
      bReq.onsuccess = () => {
        if (bReq.result) {
          resolve(bReq.result as CatalogItem);
          return;
        }
        const directReq = store.get(code);
        directReq.onsuccess = () => {
          if (directReq.result) {
            resolve(directReq.result as CatalogItem);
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
        directReq.onerror = () => tryNext();
      };
      bReq.onerror = () => tryNext();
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
        const cleanBarcode = item.barcode.trim();
        const id = computeCatalogItemId({ ...item, barcode: cleanBarcode });
        store.put({
          ...item,
          id,
          barcode: cleanBarcode,
          shelf: item.shelf?.trim() || '',
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export async function replaceImportedCatalogItems(items: CatalogItem[]): Promise<void> {
  const valid = items.filter((i) => i.barcode?.trim());
  if (valid.length === 0) return;

  const existing = await getAllCatalogItems().catch(() => [] as CatalogItem[]);
  const learnedToKeep = existing.filter((i) => i.source === 'learned');

  await clearCatalogDb();

  const combined = learnedToKeep.length > 0 ? [...valid, ...learnedToKeep] : valid;
  await upsertCatalogItems(combined);
}

export async function updateCatalogItemShelf(
  idOrBarcode: string,
  shelf: string
): Promise<void> {
  const cleanCode = idOrBarcode.trim();
  if (!cleanCode) return;

  const db = await openCatalogDb();
  const byId = await new Promise<CatalogItem | null>((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(cleanCode);
    req.onsuccess = () => resolve((req.result as CatalogItem) || null);
    req.onerror = () => resolve(null);
  });

  const existing = byId || (await getCatalogItemByBarcode(cleanCode));
  if (!existing) return;

  await upsertCatalogItems([
    {
      ...existing,
      id: computeCatalogItemId(existing),
      shelf: shelf.trim(),
      updatedAt: Date.now(),
    },
  ]);
}

export async function bulkUpdateCatalogShelf(
  keysOrBarcodes: string[],
  shelf: string
): Promise<void> {
  if (keysOrBarcodes.length === 0) return;
  const cleanShelf = shelf.trim();
  const db = await openCatalogDb();
  const all = await getAllCatalogItems();
  const targetSet = new Set(keysOrBarcodes.map((b) => b.trim()).filter(Boolean));
  const updates = all
    .filter((item) => {
      const id = computeCatalogItemId(item);
      return targetSet.has(id) || targetSet.has(item.barcode.trim());
    })
    .map((item) => ({
      ...item,
      id: computeCatalogItemId(item),
      shelf: cleanShelf,
      updatedAt: Date.now(),
    }));
  if (updates.length === 0) return;

  const CHUNK_SIZE = 5000;
  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of chunk) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export async function deleteCatalogItemByBarcode(barcode: string): Promise<void> {
  await deleteCatalogItemsByBarcodes([barcode]);
}

export async function deleteCatalogItemsByBarcodes(keysOrBarcodes: string[]): Promise<void> {
  const cleaned = Array.from(new Set(keysOrBarcodes.map((b) => b.trim()).filter(Boolean)));
  if (cleaned.length === 0) return;
  const db = await openCatalogDb();
  const CHUNK_SIZE = 2000;
  for (let i = 0; i < cleaned.length; i += CHUNK_SIZE) {
    const chunk = cleaned.slice(i, i + CHUNK_SIZE);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const barcodeIdx = store.index('barcode');
      for (const target of chunk) {
        store.delete(target);
        const keyReq = barcodeIdx.getAllKeys(target);
        keyReq.onsuccess = () => {
          const matchedKeys = keyReq.result || [];
          for (const pk of matchedKeys) {
            store.delete(pk);
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export async function syncCatalogFromCloudSnapshot(params: {
  cloudItems: CatalogItem[];
  pendingUpserts: CatalogItem[];
  pendingDeletes: Set<string>;
}): Promise<void> {
  const { cloudItems, pendingUpserts, pendingDeletes } = params;
  const existingLocal = await getAllCatalogItems().catch(() => [] as CatalogItem[]);

  const localById = new Map<string, CatalogItem>();
  const localByBarcode = new Map<string, CatalogItem[]>();
  for (const localItem of existingLocal) {
    const id = computeCatalogItemId(localItem);
    const code = localItem.barcode.trim();
    if (id) localById.set(id, { ...localItem, id });
    if (code) {
      const arr = localByBarcode.get(code);
      if (arr) arr.push({ ...localItem, id });
      else localByBarcode.set(code, [{ ...localItem, id }]);
    }
  }

  const mergeWithLocal = (incoming: CatalogItem, prev: CatalogItem): CatalogItem => ({
    ...prev,
    ...incoming,
    id: computeCatalogItemId(prev),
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
  });

  const mergedById = new Map<string, CatalogItem>();
  const applyIncoming = (incoming: CatalogItem) => {
    const code = incoming.barcode.trim();
    if (!code || pendingDeletes.has(code)) return;

    const incomingId = incoming.id?.trim();
    if (incomingId && localById.has(incomingId)) {
      const prev = localById.get(incomingId)!;
      mergedById.set(incomingId, mergeWithLocal(incoming, prev));
      return;
    }

    const matchingLocal = localByBarcode.get(code);
    if (matchingLocal && matchingLocal.length > 0) {
      for (const prev of matchingLocal) {
        const pid = computeCatalogItemId(prev);
        if (!pendingDeletes.has(pid)) {
          mergedById.set(pid, mergeWithLocal(incoming, prev));
        }
      }
      return;
    }

    const computedId = computeCatalogItemId(incoming);
    if (!pendingDeletes.has(computedId)) {
      mergedById.set(computedId, { ...incoming, id: computedId });
    }
  };

  for (const item of cloudItems) applyIncoming(item);
  for (const item of pendingUpserts) applyIncoming(item);

  const deleteList = Array.from(pendingDeletes).filter(Boolean);
  if (deleteList.length > 0) {
    await deleteCatalogItemsByBarcodes(deleteList);
  }

  const putList = Array.from(mergedById.values());
  if (putList.length > 0) {
    await upsertCatalogItems(putList);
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
