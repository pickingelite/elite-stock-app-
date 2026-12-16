import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type CollectionReference,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  AppUser,
  CatalogItem,
  ComparisonReview,
  CountedItem,
  OwnerInvite,
  ProductCategory,
  StocktakeNotification,
  StocktakeSession,
  SystemStockItem,
  UserPermissions,
  UserRole,
  UserSystemStockDataset,
} from '../types/stocktaking';
import { sanitizePermissionsMap } from './permissions';
import {
  auth,
  db,
  handleFirestoreError,
  isBootstrappedOwnerEmail,
  isFirestoreQuotaError,
  OperationType,
  pauseFirestoreNetwork,
  resumeFirestoreNetwork,
} from './firebase';
import {
  enqueueOutboxMutation,
  enqueueOutboxMutations,
  getPendingOutbox,
  removeOutboxMutations,
} from './syncOutbox';
import { sanitizeItemImageUrl } from './imageHelper';

const catalogDocIdsByBarcode = new Map<string, Set<string>>();

// Persistent circuit breaker to stop hammering Firestore once daily free-tier write quota is exhausted
const QUOTA_PAUSE_STORAGE_KEY = 'elite_stock_firestore_quota_until';
const MIN_QUOTA_PAUSE_MS = 60 * 60 * 1000; // 1 hour minimum
let isFlushingOutbox = false;
let scheduledFlushTimer: number | null = null;
const quotaListeners = new Set<(paused: boolean) => void>();

function computeNextMidnightPacificMs(): number {
  const now = Date.now();
  // Approximate next midnight Pacific (UTC-8 = +8h offset), capped between 1h and 24h from now
  const pacificOffsetMs = 8 * 60 * 60 * 1000;
  const shifted = new Date(now - pacificOffsetMs);
  shifted.setUTCHours(24, 5, 0, 0);
  const nextReset = shifted.getTime() + pacificOffsetMs;
  return Math.max(now + MIN_QUOTA_PAUSE_MS, Math.min(now + 24 * 60 * 60 * 1000, nextReset));
}

function readPersistedQuotaPauseMs(): number {
  try {
    const raw = localStorage.getItem(QUOTA_PAUSE_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > Date.now() ? parsed : 0;
  } catch {
    return 0;
  }
}

let quotaPausedUntilMs = readPersistedQuotaPauseMs();

export function isFirestoreQuotaPaused(): boolean {
  if (quotaPausedUntilMs === 0) return false;
  if (Date.now() >= quotaPausedUntilMs) {
    quotaPausedUntilMs = 0;
    try {
      localStorage.removeItem(QUOTA_PAUSE_STORAGE_KEY);
    } catch {
      // Ignore
    }
    return false;
  }
  return true;
}

export async function clearFirestoreQuotaPause(): Promise<void> {
  quotaPausedUntilMs = 0;
  try {
    localStorage.removeItem(QUOTA_PAUSE_STORAGE_KEY);
  } catch {
    // Ignore
  }
  await resumeFirestoreNetwork();
  quotaListeners.forEach((cb) => {
    try {
      cb(false);
    } catch {
      // Ignore listener errors
    }
  });
}

function tripFirestoreQuotaPause(): void {
  const wasPaused = isFirestoreQuotaPaused();
  quotaPausedUntilMs = computeNextMidnightPacificMs();
  try {
    localStorage.setItem(QUOTA_PAUSE_STORAGE_KEY, String(quotaPausedUntilMs));
  } catch {
    // Ignore
  }
  if (scheduledFlushTimer !== null) {
    window.clearTimeout(scheduledFlushTimer);
    scheduledFlushTimer = null;
  }
  // Terminate Firestore's PersistentWriteStream backoff loop immediately
  void pauseFirestoreNetwork();
  if (!wasPaused) {
    quotaListeners.forEach((cb) => {
      try {
        cb(true);
      } catch {
        // Ignore listener errors
      }
    });
  }
}

export function reportFirestoreQuotaExceeded(error: unknown): boolean {
  if (!isFirestoreQuotaError(error)) return false;
  tripFirestoreQuotaPause();
  return true;
}

// Firestore Web SDK keeps setDoc/batch.commit promises pending during RESOURCE_EXHAUSTED
// backoff retries (up to 60s) instead of rejecting immediately. This watchdog detects
// stalled online writes within 8s, trips the circuit breaker, and shuts down WriteStream.
const FIRESTORE_WRITE_WATCHDOG_MS = 8000;

async function runFirestoreWrite<T>(operation: () => Promise<T>): Promise<T> {
  if (isFirestoreQuotaPaused()) {
    throw new Error('resource-exhausted');
  }
  let timerId: number | null = null;
  try {
    return await Promise.race<T>([
      operation(),
      new Promise<never>((_, reject) => {
        timerId = window.setTimeout(() => {
          reject(new Error('firestore-write-timeout-quota'));
        }, FIRESTORE_WRITE_WATCHDOG_MS);
      }),
    ]);
  } catch (err) {
    if (
      isFirestoreQuotaError(err) ||
      (err instanceof Error &&
        err.message === 'firestore-write-timeout-quota' &&
        navigator.onLine)
    ) {
      tripFirestoreQuotaPause();
    }
    throw err;
  } finally {
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
  }
}

export function subscribeQuotaExceeded(
  listener: (paused: boolean) => void
): () => void {
  quotaListeners.add(listener);
  if (isFirestoreQuotaPaused()) {
    listener(true);
  }
  return () => {
    quotaListeners.delete(listener);
  };
}

/**
 * Purges legacy individual catalog doc mutations from the outbox so they never
 * trigger per-item Firestore write storms. Catalog stays in IndexedDB locally.
 */
export function purgeLegacyCatalogOutboxMutations(): number {
  const pending = getPendingOutbox();
  const legacyIds = pending
    .filter((m) => m.type === 'upsert-catalog' || m.type === 'delete-catalog')
    .map((m) => m.id);
  if (legacyIds.length === 0) return pending.length;
  return removeOutboxMutations(legacyIds).length;
}

const FIRESTORE_MAX_QUERY_LIMIT = 10000;

async function fetchCollectionDocsPaginated(
  colRef: CollectionReference<DocumentData>,
  startAfterDoc?: QueryDocumentSnapshot<DocumentData> | null,
  pageSize = FIRESTORE_MAX_QUERY_LIMIT
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const safeLimit = Math.min(FIRESTORE_MAX_QUERY_LIMIT, Math.max(1, pageSize));
  const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = startAfterDoc ?? null;

  while (true) {
    const q = cursor
      ? query(colRef, orderBy(documentId()), startAfter(cursor), limit(safeLimit))
      : query(colRef, orderBy(documentId()), limit(safeLimit));
    const snap = await getDocs(q);
    snap.forEach((docSnap) => allDocs.push(docSnap));
    if (snap.size < safeLimit) break;
    cursor = snap.docs[snap.docs.length - 1] ?? null;
    if (!cursor) break;
  }

  return allDocs;
}

function mapCountedItemDoc(
  docSnap: QueryDocumentSnapshot<DocumentData>,
  fallbackSessionId: string
): CountedItem {
  const d = docSnap.data();
  return {
    id: String(d.id || docSnap.id),
    sessionId: String(d.sessionId || fallbackSessionId),
    storeName: typeof d.storeName === 'string' ? d.storeName : '',
    barcode: String(d.barcode || ''),
    name: String(d.name || ''),
    category: String(d.category || 'other'),
    shelf: typeof d.shelf === 'string' ? d.shelf : '',
    expiryDate: String(d.expiryDate || ''),
    batchNumber: typeof d.batchNumber === 'string' ? d.batchNumber : '',
    quantity: Number(d.quantity ?? 0),
    countedById: String(d.countedById || ''),
    countedByName: String(d.countedByName || ''),
    deviceUid: typeof d.deviceUid === 'string' ? d.deviceUid : '',
    userBreakdown:
      d.userBreakdown && typeof d.userBreakdown === 'object'
        ? (d.userBreakdown as Record<string, number>)
        : {},
    imageUrl: sanitizeItemImageUrl(d.imageUrl),
    updatedAt: Number(d.clientUpdatedAt || Date.now()),
  };
}

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || 'doc').slice(0, 120);
}

export function inviteDocIdForEmail(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 120);
}

export function catalogDocIdForBarcode(barcode: string): string {
  return `cat_${sanitizeFirestoreId(barcode)}`.slice(0, 120);
}

export function reviewDocIdForRowKey(rowKey: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < rowKey.length; i += 1) {
    const c = rowKey.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `rev_${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

export function parseUserRole(raw: unknown, fallback: UserRole = 'counter'): UserRole {
  if (raw === 'owner' || raw === 'supervisor' || raw === 'viewer' || raw === 'counter') {
    return raw;
  }
  return fallback;
}

// Keep chunks compact (~120 KiB) so partial edits/image patches only rewrite one small doc
const SYSTEM_CHUNK_CHAR_LIMIT = 120_000;

function chunkSystemStockItems(items: SystemStockItem[]): SystemStockItem[][] {
  if (items.length === 0) return [[]];
  const chunks: SystemStockItem[][] = [];
  let current: SystemStockItem[] = [];
  let currentChars = 2; // []

  for (const rawItem of items) {
    const cleanImg = sanitizeItemImageUrl(rawItem.imageUrl);
    const { imageUrl: _ignored, ...baseItem } = rawItem;
    const item: SystemStockItem = cleanImg ? { ...baseItem, imageUrl: cleanImg } : baseItem;
    const itemLen = JSON.stringify(item).length + 1;
    if (current.length > 0 && currentChars + itemLen > SYSTEM_CHUNK_CHAR_LIMIT) {
      chunks.push(current);
      current = [item];
      currentChars = 2 + itemLen;
    } else {
      current.push(item);
      currentChars += itemLen;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.length > 0 ? chunks : [[]];
}

function parseSystemChunkIndex(docId: string, rawChunkIndex: unknown): number {
  if (typeof rawChunkIndex === 'number' && Number.isFinite(rawChunkIndex)) {
    return rawChunkIndex;
  }
  const m = /_c(\d+)$/.exec(docId);
  return m ? Number(m[1]) : 0;
}

function reassembleSystemCollectionDocs(
  docs: Array<{ id: string; data: Record<string, unknown> }>
): {
  fileName: string;
  items: SystemStockItem[];
  baselineUploadedAtMs?: number;
  userSystemStocks: Record<string, UserSystemStockDataset>;
} {
  let baselineFileName = '';
  let baselineUploadedAtMs: number | undefined;
  const baselineChunks: Array<{ idx: number; items: SystemStockItem[] }> = [];

  const userBuckets = new Map<
    string,
    {
      fileName: string;
      uploadedAtMs?: number;
      chunks: Array<{ idx: number; items: SystemStockItem[] }>;
    }
  >();

  for (const entry of docs) {
    const d = entry.data;
    const fileName = String(d.systemFileName || '');
    const uploadedAtMs =
      typeof d.uploadedAtMs === 'number' ? d.uploadedAtMs : undefined;
    const chunkIdx = parseSystemChunkIndex(entry.id, d.chunkIndex);
    let parsedItems: SystemStockItem[] = [];
    try {
      const parsed = JSON.parse(String(d.itemsJson || '[]')) as SystemStockItem[];
      if (Array.isArray(parsed)) {
        parsedItems = parsed.map((it) => {
          const cleanImg = sanitizeItemImageUrl(it?.imageUrl);
          if (cleanImg) return { ...it, imageUrl: cleanImg };
          if (it && 'imageUrl' in it) {
            const { imageUrl: _drop, ...rest } = it;
            return rest;
          }
          return it;
        });
      }
    } catch {
      parsedItems = [];
    }

    if (entry.id === 'baseline' || /^baseline_c\d+$/.test(entry.id)) {
      if (fileName && (!baselineFileName || chunkIdx === 0)) {
        baselineFileName = fileName;
      }
      if (uploadedAtMs !== undefined && (baselineUploadedAtMs === undefined || chunkIdx === 0)) {
        baselineUploadedAtMs = uploadedAtMs;
      }
      baselineChunks.push({ idx: chunkIdx, items: parsedItems });
    } else if (entry.id.startsWith('user_') || d.targetUserId) {
      const rawTargetUid =
        typeof d.targetUserId === 'string' && d.targetUserId.trim()
          ? d.targetUserId.trim()
          : entry.id.replace(/^user_/, '').replace(/_c\d+$/, '');
      if (!rawTargetUid) continue;
      let bucket = userBuckets.get(rawTargetUid);
      if (!bucket) {
        bucket = { fileName: '', chunks: [] };
        userBuckets.set(rawTargetUid, bucket);
      }
      if (fileName && (!bucket.fileName || chunkIdx === 0)) {
        bucket.fileName = fileName;
      }
      if (uploadedAtMs !== undefined && (bucket.uploadedAtMs === undefined || chunkIdx === 0)) {
        bucket.uploadedAtMs = uploadedAtMs;
      }
      bucket.chunks.push({ idx: chunkIdx, items: parsedItems });
    }
  }

  baselineChunks.sort((a, b) => a.idx - b.idx);
  const baselineItems: SystemStockItem[] = [];
  for (const ch of baselineChunks) {
    for (const item of ch.items) baselineItems.push(item);
  }

  const userSystemStocks: Record<string, UserSystemStockDataset> = {};
  for (const [uid, bucket] of userBuckets.entries()) {
    bucket.chunks.sort((a, b) => a.idx - b.idx);
    const combined: SystemStockItem[] = [];
    for (const ch of bucket.chunks) {
      for (const item of ch.items) combined.push(item);
    }
    if (combined.length > 0 || bucket.fileName) {
      userSystemStocks[uid] = {
        fileName: bucket.fileName,
        items: combined,
        ...(bucket.uploadedAtMs !== undefined ? { uploadedAtMs: bucket.uploadedAtMs } : {}),
      };
    }
  }

  return {
    fileName: baselineFileName,
    items: baselineItems,
    ...(baselineUploadedAtMs !== undefined ? { baselineUploadedAtMs } : {}),
    userSystemStocks,
  };
}

export async function resolveAndSyncEmailUser(params: {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}): Promise<{
  authorized: boolean;
  role: UserRole;
  displayName: string;
  isBootstrappedOwner: boolean;
  permissions?: Partial<UserPermissions>;
}> {
  const cleanEmail = params.email.trim().toLowerCase();
  const isBootstrapped = isBootstrappedOwnerEmail(cleanEmail);

  let role: UserRole = 'owner';
  let displayName = params.displayName || cleanEmail.split('@')[0];
  let authorized = isBootstrapped;
  let permissions: Partial<UserPermissions> | undefined;
  let isProvisionedPasswordAccount = false;

  if (!isBootstrapped) {
    const inviteId = inviteDocIdForEmail(cleanEmail);
    try {
      const inviteSnap = await getDoc(doc(db, 'ownerInvites', inviteId));
      if (inviteSnap.exists()) {
        const data = inviteSnap.data();
        if (data.isActive === true) {
          authorized = true;
          role = parseUserRole(data.role, 'owner');
          displayName = (data.displayName as string) || displayName;
          permissions = sanitizePermissionsMap(data.permissions);
          if (typeof data.provisionedUid === 'string' && data.provisionedUid === params.uid) {
            isProvisionedPasswordAccount = true;
          }
        }
      }
    } catch {
      // Fall through to profile check
    }

    if (!authorized) {
      try {
        const userSnap = await getDoc(doc(db, 'users', params.uid));
        if (userSnap.exists() && userSnap.data().isActive === true) {
          authorized = true;
          role = parseUserRole(userSnap.data().role, 'counter');
          displayName = (userSnap.data().displayName as string) || displayName;
          permissions = sanitizePermissionsMap(userSnap.data().permissions);
        }
      } catch {
        // Not authorized
      }
    }
  }

  if (
    authorized &&
    (params.emailVerified || isProvisionedPasswordAccount) &&
    !isFirestoreQuotaPaused()
  ) {
    const profileRef = doc(db, 'users', params.uid);
    const cleanDisplayName = displayName.slice(0, 100);
    const cleanEmailTrim = cleanEmail.slice(0, 200);
    try {
      const existing = await getDoc(profileRef);
      if (!existing.exists()) {
        await runFirestoreWrite(() =>
          setDoc(profileRef, {
            uid: params.uid,
            displayName: cleanDisplayName,
            role,
            isActive: true,
            ...(permissions ? { permissions } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        const d = existing.data();
        const permsChanged =
          Boolean(permissions) &&
          JSON.stringify(d.permissions || {}) !== JSON.stringify(permissions);
        if (d.displayName !== cleanDisplayName || permsChanged) {
          await runFirestoreWrite(() =>
            updateDoc(profileRef, {
              displayName: cleanDisplayName,
              ...(permissions ? { permissions } : {}),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      const privRef = doc(db, 'users', params.uid, 'private', 'info');
      const privSnap = await getDoc(privRef);
      if (!privSnap.exists()) {
        await runFirestoreWrite(() =>
          setDoc(privRef, {
            uid: params.uid,
            email: cleanEmailTrim,
            updatedAt: serverTimestamp(),
          })
        );
      } else if (privSnap.data().email !== cleanEmailTrim) {
        await runFirestoreWrite(() =>
          updateDoc(privRef, {
            email: cleanEmailTrim,
            updatedAt: serverTimestamp(),
          })
        );
      }
    } catch (err) {
      if (reportFirestoreQuotaExceeded(err)) {
        // Do not block sign-in when Firestore daily write quota is exhausted
      } else {
        handleFirestoreError(err, OperationType.WRITE, `users/${params.uid}`);
      }
    }
  }

  return {
    authorized,
    role,
    displayName,
    isBootstrappedOwner: isBootstrapped,
    permissions,
  };
}

export function subscribeToSessions(
  onUpdate: (sessions: StocktakeSession[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!auth.currentUser) return () => {};
  const path = 'sessions';
  const q = query(
    collection(db, path),
    where('status', 'in', ['active', 'archived']),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const rows: StocktakeSession[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const status = d.status === 'archived' ? 'archived' : 'active';
        const expiresAt = typeof d.expiresAtMs === 'number' ? d.expiresAtMs : null;
        if (status === 'archived' && expiresAt && expiresAt < now) return;
        rows.push({
          id: String(d.id || docSnap.id),
          clientName: String(d.clientName || ''),
          requireExpiryDate: Boolean(d.requireExpiryDate),
          unknownItemMode: d.unknownItemMode === 'prompt-name' ? 'prompt-name' : 'skip-name',
          defaultCategory: String(d.defaultCategory || 'other'),
          status,
          createdAt: Number(d.clientCreatedAt || Date.now()),
          finishedAt: typeof d.finishedAtMs === 'number' ? d.finishedAtMs : null,
          expiresAt,
          ownerId: String(d.ownerId || ''),
          createdByName: String(d.createdByName || ''),
          systemFileName: typeof d.systemFileName === 'string' ? d.systemFileName : '',
          assignedUserIds: Array.isArray(d.assignedUserIds)
            ? d.assignedUserIds.map((v: unknown) => String(v)).filter(Boolean)
            : [],
          assignedUserNames: Array.isArray(d.assignedUserNames)
            ? d.assignedUserNames.map((v: unknown) => String(v)).filter(Boolean)
            : [],
            userShelfMap:
              d.userShelfMap && typeof d.userShelfMap === 'object'
                ? Object.fromEntries(
                    Object.entries(d.userShelfMap as Record<string, unknown>).map(
                      ([uidKey, val]) => [
                        uidKey,
                        Array.isArray(val)
                          ? val.map((s) => String(s).trim()).filter(Boolean)
                          : [],
                      ]
                    )
                  )
                : undefined,
            userFileMap:
              d.userFileMap && typeof d.userFileMap === 'object'
                ? Object.fromEntries(
                    Object.entries(d.userFileMap as Record<string, unknown>)
                      .map(([uidKey, val]) => [uidKey, String(val || '').trim()])
                      .filter(([, v]) => Boolean(v))
                  )
                : undefined,
            userUploadExcelMap:
              d.userUploadExcelMap && typeof d.userUploadExcelMap === 'object'
                ? Object.fromEntries(
                    Object.entries(d.userUploadExcelMap as Record<string, unknown>).map(
                      ([uidKey, val]) => [uidKey, Boolean(val)]
                    )
                  )
                : undefined,
            completedByUserMap:
              d.completedByUserMap && typeof d.completedByUserMap === 'object'
                ? Object.fromEntries(
                    Object.entries(d.completedByUserMap as Record<string, unknown>)
                      .map(([uidKey, val]) => [uidKey, Number(val)])
                      .filter(([, v]) => Number.isFinite(v) && (v as number) > 0)
                  )
                : undefined,
            updatedAt: Number(d.clientUpdatedAt || Date.now()),
          });
      });
      rows.sort((a, b) => b.createdAt - a.createdAt);
      onUpdate(rows);
    },
    (error) => {
      if (reportFirestoreQuotaExceeded(error)) return;
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export function subscribeToSessionItems(
  sessionId: string,
  onUpdate: (items: CountedItem[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!auth.currentUser || !sessionId) return () => {};
  const cleanSessionId = sanitizeFirestoreId(sessionId);
  const path = `sessions/${cleanSessionId}/items`;
  const colRef = collection(db, path);
  const q = query(colRef, orderBy(documentId()), limit(FIRESTORE_MAX_QUERY_LIMIT));
  let cancelled = false;
  let overflowItems: CountedItem[] = [];
  let hasFetchedOverflow = false;

  const emitMerged = (primaryRows: CountedItem[]) => {
    if (cancelled) return;
    if (overflowItems.length === 0) {
      primaryRows.sort((a, b) => b.updatedAt - a.updatedAt);
      onUpdate(primaryRows);
      return;
    }
    const mergedMap = new Map<string, CountedItem>();
    for (const item of overflowItems) mergedMap.set(item.id, item);
    for (const item of primaryRows) mergedMap.set(item.id, item);
    const merged = Array.from(mergedMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    onUpdate(merged);
  };

  const unsub = onSnapshot(
    q,
    (snap) => {
      const rows: CountedItem[] = [];
      snap.forEach((docSnap) => {
        rows.push(mapCountedItemDoc(docSnap, cleanSessionId));
      });
      emitMerged(rows);

      if (snap.size >= FIRESTORE_MAX_QUERY_LIMIT && !snap.metadata.fromCache && !hasFetchedOverflow) {
        hasFetchedOverflow = true;
        const lastDoc = snap.docs[snap.docs.length - 1] ?? null;
        if (lastDoc) {
          void fetchCollectionDocsPaginated(colRef, lastDoc, FIRESTORE_MAX_QUERY_LIMIT)
            .then((extraDocs) => {
              if (cancelled) return;
              overflowItems = extraDocs.map((d) => mapCountedItemDoc(d, cleanSessionId));
              emitMerged(rows);
            })
            .catch(() => {
              hasFetchedOverflow = false;
            });
        }
      }
    },
    (error) => {
      if (reportFirestoreQuotaExceeded(error)) return;
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );

  return () => {
    cancelled = true;
    unsub();
  };
}

export function subscribeToSessionSystemAll(
  sessionId: string,
  onUpdate: (data: {
    fileName: string;
    items: SystemStockItem[];
    baselineUploadedAtMs?: number;
    userSystemStocks: Record<string, UserSystemStockDataset>;
    fromCache: boolean;
  }) => void
): () => void {
  if (!auth.currentUser || !sessionId) return () => {};
  const path = `sessions/${sessionId}/system`;
  return onSnapshot(
    query(collection(db, 'sessions', sessionId, 'system'), limit(300)),
    (snap) => {
      const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
      snap.forEach((docSnap) => {
        docs.push({ id: docSnap.id, data: docSnap.data() as Record<string, unknown> });
      });
      const assembled = reassembleSystemCollectionDocs(docs);
      onUpdate({
        fileName: assembled.fileName,
        items: assembled.items,
        ...(assembled.baselineUploadedAtMs !== undefined
          ? { baselineUploadedAtMs: assembled.baselineUploadedAtMs }
          : {}),
        userSystemStocks: assembled.userSystemStocks,
        fromCache: snap.metadata.fromCache,
      });
    },
    (error) => {
      if (reportFirestoreQuotaExceeded(error)) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export function subscribeToSessionSystemStock(
  sessionId: string,
  onUpdate: (data: { fileName: string; items: SystemStockItem[] }) => void
): () => void {
  return subscribeToSessionSystemAll(sessionId, (data) => {
    onUpdate({ fileName: data.fileName, items: data.items });
  });
}

export function subscribeToTeamAccounts(
  onUpdate: (accounts: AppUser[]) => void
): () => void {
  if (!auth.currentUser) return () => {};
  const path = 'teamAccounts';
  return onSnapshot(
    query(collection(db, path), limit(100)),
    (snap) => {
      const rows: AppUser[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        rows.push({
          id: String(d.id || docSnap.id),
          name: String(d.name || ''),
          role: parseUserRole(d.role, 'counter'),
          pin: String(d.pin || ''),
          isActive: Boolean(d.isActive),
          sessionId:
            typeof d.sessionId === 'string' && d.sessionId.trim()
              ? d.sessionId.trim()
              : undefined,
          locationMode:
            d.locationMode === 'restricted' ? 'restricted' : 'unrestricted',
          assignedShelves: Array.isArray(d.assignedShelves)
            ? d.assignedShelves.map((v: unknown) => String(v).trim()).filter(Boolean)
            : [],
          canUploadExcel: typeof d.canUploadExcel === 'boolean' ? d.canUploadExcel : false,
          permissions: sanitizePermissionsMap(d.permissions),
          createdAt: Number(d.clientCreatedAt || Date.now()),
        });
      });
      rows.sort((a, b) => a.createdAt - b.createdAt);
      onUpdate(rows);
    },
    (error) => {
      if (reportFirestoreQuotaExceeded(error)) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export function subscribeToCategories(
  onUpdate: (categories: ProductCategory[]) => void
): () => void {
  if (!auth.currentUser) return () => {};
  const path = 'categories';
  return onSnapshot(
    query(collection(db, path), limit(100)),
    (snap) => {
      const rows: ProductCategory[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        rows.push({
          id: String(d.id || docSnap.id),
          nameAr: String(d.nameAr || ''),
          nameEn: String(d.nameEn || ''),
          isBuiltin: Boolean(d.isBuiltin),
        });
      });
      onUpdate(rows);
    },
    (error) => {
      if (reportFirestoreQuotaExceeded(error)) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export function subscribeToCatalogItems(
  onUpdate: (items: CatalogItem[], fromCache: boolean) => void
): () => void {
  if (!auth.currentUser) return () => {};
  const path = 'catalogItems';
  return onSnapshot(
    query(collection(db, path), limit(5000)),
    (snap) => {
      const rows: CatalogItem[] = [];
      catalogDocIdsByBarcode.clear();
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const barcode = String(d.barcode || '').trim();
        if (barcode) {
          let set = catalogDocIdsByBarcode.get(barcode);
          if (!set) {
            set = new Set<string>();
            catalogDocIdsByBarcode.set(barcode, set);
          }
          set.add(docSnap.id);
        }
        rows.push({
          barcode,
          gtin14: typeof d.gtin14 === 'string' ? d.gtin14 : '',
          nameAr: String(d.nameAr || ''),
          nameEn: String(d.nameEn || ''),
          category: String(d.category || 'other'),
          shelf: typeof d.shelf === 'string' ? d.shelf : '',
          ...(typeof d.actualCategory === 'string' && d.actualCategory ? { actualCategory: d.actualCategory } : {}),
          ...(typeof d.actualLocation === 'string' && d.actualLocation ? { actualLocation: d.actualLocation } : {}),
          ...(typeof d.traxLocation === 'string' && d.traxLocation ? { traxLocation: d.traxLocation } : {}),
          ...(typeof d.traxCategory === 'string' && d.traxCategory ? { traxCategory: d.traxCategory } : {}),
          ...(typeof d.pn === 'string' && d.pn ? { pn: d.pn } : {}),
          ...(typeof d.sn === 'string' && d.sn ? { sn: d.sn } : {}),
          ...(typeof d.systemQty === 'number' && Number.isFinite(d.systemQty) ? { systemQty: d.systemQty } : {}),
          ...(typeof d.note === 'string' && d.note ? { note: d.note } : {}),
          imageUrl: sanitizeItemImageUrl(d.imageUrl),
          source: d.source === 'learned' ? 'learned' : 'imported',
          updatedAt: Number(d.clientUpdatedAt || Date.now()),
        });
      });
      onUpdate(rows, snap.metadata.fromCache);
    },
    (error) => {
      if (reportFirestoreQuotaExceeded(error)) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export function subscribeToOwnerInvites(
  isOwnerVerified: boolean,
  onUpdate: (invites: OwnerInvite[]) => void
): () => void {
  if (!auth.currentUser || !isOwnerVerified) return () => {};
  const path = 'ownerInvites';
  return onSnapshot(
    query(collection(db, path), limit(100)),
    (snap) => {
      const rows: OwnerInvite[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        rows.push({
          inviteId: String(d.inviteId || docSnap.id),
          email: String(d.email || ''),
          displayName: String(d.displayName || ''),
          role: parseUserRole(d.role, 'owner'),
          isActive: Boolean(d.isActive),
          permissions: sanitizePermissionsMap(d.permissions),
          provisionedUid:
            typeof d.provisionedUid === 'string' && d.provisionedUid.trim()
              ? d.provisionedUid.trim()
              : undefined,
          addedByUid: String(d.addedByUid || ''),
        });
      });
      onUpdate(rows);
    },
    (error) => {
      if (reportFirestoreQuotaExceeded(error)) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export function subscribeToSessionReviews(
  sessionId: string,
  onUpdate: (reviews: Record<string, ComparisonReview>) => void
): () => void {
  if (!auth.currentUser || !sessionId) return () => {};
  const cleanSessionId = sanitizeFirestoreId(sessionId);
  const path = `sessions/${cleanSessionId}/review`;
  const colRef = collection(db, 'sessions', cleanSessionId, 'review');
  let cancelled = false;
  let overflowReviews: Record<string, ComparisonReview> = {};
  let hasFetchedOverflow = false;

  const parseReviewDoc = (
    docSnap: QueryDocumentSnapshot<DocumentData>
  ): ComparisonReview | null => {
    const d = docSnap.data();
    const rowKey = String(d.rowKey || '');
    if (!rowKey) return null;
    return {
      rowKey,
      sessionId: String(d.sessionId || cleanSessionId),
      matched: Boolean(d.matched),
      matchedByName: typeof d.matchedByName === 'string' ? d.matchedByName : '',
      matchedAt: typeof d.matchedAtMs === 'number' ? d.matchedAtMs : undefined,
      notes: typeof d.notes === 'string' ? d.notes : '',
      updatedAt: Number(d.clientUpdatedAt || Date.now()),
    };
  };

  const unsub = onSnapshot(
    query(colRef, orderBy(documentId()), limit(FIRESTORE_MAX_QUERY_LIMIT)),
    (snap) => {
      if (cancelled) return;
      const map: Record<string, ComparisonReview> = { ...overflowReviews };
      snap.forEach((docSnap) => {
        const rev = parseReviewDoc(docSnap);
        if (rev) map[rev.rowKey] = rev;
      });
      onUpdate(map);

      if (snap.size >= FIRESTORE_MAX_QUERY_LIMIT && !snap.metadata.fromCache && !hasFetchedOverflow) {
        hasFetchedOverflow = true;
        const lastDoc = snap.docs[snap.docs.length - 1] ?? null;
        if (lastDoc) {
          void fetchCollectionDocsPaginated(colRef, lastDoc, FIRESTORE_MAX_QUERY_LIMIT)
            .then((extraDocs) => {
              if (cancelled) return;
              const nextOverflow: Record<string, ComparisonReview> = {};
              for (const docSnap of extraDocs) {
                const rev = parseReviewDoc(docSnap);
                if (rev) nextOverflow[rev.rowKey] = rev;
              }
              overflowReviews = nextOverflow;
              onUpdate({ ...overflowReviews, ...map });
            })
            .catch(() => {
              hasFetchedOverflow = false;
            });
        }
      }
    },
    (error) => {
      if (reportFirestoreQuotaExceeded(error)) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );

  return () => {
    cancelled = true;
    unsub();
  };
}

export function subscribeToStocktakeNotifications(
  isOwnerRole: boolean,
  onUpdate: (notifications: StocktakeNotification[]) => void
): () => void {
  if (!auth.currentUser || !isOwnerRole) return () => {};
  const path = 'stocktakeNotifications';
  const isAuthenticatedEmailOwner = Boolean(
    auth.currentUser.emailVerified || !auth.currentUser.isAnonymous
  );
  const q = isAuthenticatedEmailOwner
    ? query(collection(db, path), limit(120))
    : query(
        collection(db, path),
        where('submittedByUid', '==', auth.currentUser.uid),
        limit(120)
      );
  return onSnapshot(
    q,
    (snap) => {
      const rows: StocktakeNotification[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        rows.push({
          id: String(d.id || docSnap.id),
          sessionId: String(d.sessionId || ''),
          storeName: String(d.storeName || ''),
          userId: String(d.userId || ''),
          userName: String(d.userName || ''),
          countedRowsCount: Number(d.countedRowsCount ?? 0),
          totalUnits: Number(d.totalUnits ?? 0),
          fileName: String(d.fileName || ''),
          completedAtMs: Number(d.completedAtMs || Date.now()),
          readByOwner: Boolean(d.readByOwner),
          submittedByUid: typeof d.submittedByUid === 'string' ? d.submittedByUid : '',
        });
      });
      rows.sort((a, b) => b.completedAtMs - a.completedAtMs);
      onUpdate(rows);
    },
    (error) => {
      if (reportFirestoreQuotaExceeded(error)) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

// --- Direct Mutations + Outbox Flush ---

async function writeSessionToCloud(session: StocktakeSession): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const sessionId = sanitizeFirestoreId(session.id);
  const ref = doc(db, 'sessions', sessionId);
  const existing = await getDoc(ref);
  const assignedUserIds = (session.assignedUserIds || [])
    .map((id) => String(id).trim().slice(0, 128))
    .filter(Boolean)
    .slice(0, 100);
  const assignedUserNames = (session.assignedUserNames || [])
    .map((n) => String(n).trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 100);
  const safeUserShelfMap: Record<string, string[]> = {};
  if (session.userShelfMap && typeof session.userShelfMap === 'object') {
    for (const [key, list] of Object.entries(session.userShelfMap).slice(0, 100)) {
      const cleanKey = sanitizeFirestoreId(key);
      if (!cleanKey || !Array.isArray(list)) continue;
      const cleanList = list
        .map((s) => String(s).trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 100);
      if (cleanList.length > 0) {
        safeUserShelfMap[cleanKey] = cleanList;
      }
    }
  }

  const safeUserFileMap: Record<string, string> = {};
  if (session.userFileMap && typeof session.userFileMap === 'object') {
    for (const [key, fname] of Object.entries(session.userFileMap).slice(0, 100)) {
      const cleanKey = sanitizeFirestoreId(key);
      const cleanName = String(fname || '').trim().slice(0, 200);
      if (cleanKey && cleanName) {
        safeUserFileMap[cleanKey] = cleanName;
      }
    }
  }

  const safeUserUploadExcelMap: Record<string, boolean> = {};
  if (session.userUploadExcelMap && typeof session.userUploadExcelMap === 'object') {
    for (const [key, allowed] of Object.entries(session.userUploadExcelMap).slice(0, 100)) {
      const cleanKey = sanitizeFirestoreId(key);
      if (cleanKey && typeof allowed === 'boolean') {
        safeUserUploadExcelMap[cleanKey] = allowed;
      }
    }
  }

  const safeCompletedByUserMap: Record<string, number> = {};
  if (session.completedByUserMap && typeof session.completedByUserMap === 'object') {
    for (const [key, ts] of Object.entries(session.completedByUserMap).slice(0, 100)) {
      const cleanKey = sanitizeFirestoreId(key);
      const numTs = Number(ts);
      if (cleanKey && Number.isFinite(numTs) && numTs > 0) {
        safeCompletedByUserMap[cleanKey] = numTs;
      }
    }
  }

  if (!existing.exists()) {
    await runFirestoreWrite(() =>
      setDoc(ref, {
        id: sessionId,
        clientName: session.clientName.slice(0, 140),
        requireExpiryDate: Boolean(session.requireExpiryDate),
        unknownItemMode: session.unknownItemMode,
        defaultCategory: (session.defaultCategory || 'other').slice(0, 80),
        status: session.status,
        finishedAtMs: session.finishedAt ?? null,
        expiresAtMs: session.expiresAt ?? null,
        ownerId: sanitizeFirestoreId(session.ownerId || uid),
        createdByName: (session.createdByName || 'Owner').slice(0, 100),
        systemFileName: (session.systemFileName || '').slice(0, 200),
        assignedUserIds,
        assignedUserNames,
        userShelfMap: safeUserShelfMap,
        userFileMap: safeUserFileMap,
        userUploadExcelMap: safeUserUploadExcelMap,
        completedByUserMap: safeCompletedByUserMap,
        clientCreatedAt: session.createdAt,
        clientUpdatedAt: session.updatedAt ?? Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } else {
    await runFirestoreWrite(() =>
      updateDoc(ref, {
        clientName: session.clientName.slice(0, 140),
        requireExpiryDate: Boolean(session.requireExpiryDate),
        unknownItemMode: session.unknownItemMode,
        defaultCategory: (session.defaultCategory || 'other').slice(0, 80),
        status: session.status,
        finishedAtMs: session.finishedAt ?? null,
        expiresAtMs: session.expiresAt ?? null,
        systemFileName: (session.systemFileName || '').slice(0, 200),
        assignedUserIds,
        assignedUserNames,
        userShelfMap: safeUserShelfMap,
        userFileMap: safeUserFileMap,
        userUploadExcelMap: safeUserUploadExcelMap,
        completedByUserMap: safeCompletedByUserMap,
        clientUpdatedAt: Date.now(),
        updatedAt: serverTimestamp(),
      })
    );
  }
}

async function writeItemToCloud(item: CountedItem): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const sessionId = sanitizeFirestoreId(item.sessionId);
  const itemId = sanitizeFirestoreId(item.id);
  const ref = doc(db, 'sessions', sessionId, 'items', itemId);
  const existing = await getDoc(ref);

  const safePayload = {
    storeName: (item.storeName || '').slice(0, 140),
    name: (item.name || '').slice(0, 200),
    category: (item.category || 'other').slice(0, 80),
    shelf: (item.shelf || '').slice(0, 80),
    expiryDate: (item.expiryDate || '').slice(0, 20),
    batchNumber: (item.batchNumber || '').slice(0, 80),
    quantity: Math.min(100000000, Math.max(0, Math.round(Number(item.quantity) || 0))),
    countedById: (item.countedById || uid).slice(0, 128),
    countedByName: (item.countedByName || 'Counter').slice(0, 100),
    deviceUid: sanitizeFirestoreId(uid),
    userBreakdown: item.userBreakdown || {},
    imageUrl: sanitizeItemImageUrl(item.imageUrl),
    clientUpdatedAt: item.updatedAt || Date.now(),
    updatedAt: serverTimestamp(),
  };

  if (!existing.exists()) {
    await runFirestoreWrite(() =>
      setDoc(ref, {
        id: itemId,
        sessionId,
        barcode: item.barcode.slice(0, 128),
        ...safePayload,
        createdAt: serverTimestamp(),
      })
    );
  } else {
    await runFirestoreWrite(() => updateDoc(ref, safePayload));
  }
}

async function writeSystemStockToCloud(
  sessionIdRaw: string,
  fileName: string,
  items: SystemStockItem[],
  uploadedAtMs?: number
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const sessionId = sanitizeFirestoreId(sessionIdRaw);
  const chunks = chunkSystemStockItems(items);
  const ts = typeof uploadedAtMs === 'number' ? uploadedAtMs : Date.now();
  const safeUid = sanitizeFirestoreId(uid);
  const cleanFileName = fileName.slice(0, 200);

  const sysSnap = await getDocs(query(collection(db, 'sessions', sessionId, 'system'), limit(300)));
  const staleBaselineDocIds: string[] = [];
  const existingBaselineById = new Map<
    string,
    { itemsJson: string; systemFileName: string; chunkCount: number }
  >();
  const validDocIds = new Set<string>(
    chunks.map((_, idx) => (idx === 0 ? 'baseline' : `baseline_c${idx}`))
  );
  sysSnap.forEach((docSnap) => {
    if (docSnap.id === 'baseline' || /^baseline_c\d+$/.test(docSnap.id)) {
      if (!validDocIds.has(docSnap.id)) {
        staleBaselineDocIds.push(docSnap.id);
      } else {
        const d = docSnap.data();
        existingBaselineById.set(docSnap.id, {
          itemsJson: typeof d.itemsJson === 'string' ? d.itemsJson : '',
          systemFileName: typeof d.systemFileName === 'string' ? d.systemFileName : '',
          chunkCount: typeof d.chunkCount === 'number' ? d.chunkCount : -1,
        });
      }
    }
  });

  const batches: Array<ReturnType<typeof writeBatch>> = [];
  let currentBatch = writeBatch(db);
  let opCount = 0;

  const pushBatchOp = (apply: (b: ReturnType<typeof writeBatch>) => void) => {
    apply(currentBatch);
    opCount += 1;
    if (opCount >= 200) {
      batches.push(currentBatch);
      currentBatch = writeBatch(db);
      opCount = 0;
    }
  };

  chunks.forEach((chunk, idx) => {
    const docId = idx === 0 ? 'baseline' : `baseline_c${idx}`;
    const serialized = JSON.stringify(chunk);
    const prev = existingBaselineById.get(docId);
    // Skip writing unchanged chunks to save Firestore write units (billed per KiB)
    if (
      prev &&
      prev.itemsJson === serialized &&
      prev.systemFileName === cleanFileName &&
      prev.chunkCount === chunks.length
    ) {
      return;
    }
    pushBatchOp((b) =>
      b.set(doc(db, 'sessions', sessionId, 'system', docId), {
        sessionId,
        systemFileName: cleanFileName,
        itemsJson: serialized,
        chunkIndex: idx,
        chunkCount: chunks.length,
        uploadedAtMs: ts,
        updatedByUid: safeUid,
        updatedAt: serverTimestamp(),
      })
    );
  });

  for (const staleId of staleBaselineDocIds) {
    pushBatchOp((b) => b.delete(doc(db, 'sessions', sessionId, 'system', staleId)));
  }

  if (opCount > 0) batches.push(currentBatch);
  for (const batch of batches) {
    await runFirestoreWrite(() => batch.commit());
  }
}

async function writeUserSystemStockToCloud(
  sessionIdRaw: string,
  targetUserIdRaw: string,
  fileName: string,
  items: SystemStockItem[],
  uploadedAtMs?: number
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const sessionId = sanitizeFirestoreId(sessionIdRaw);
  const targetUserId = sanitizeFirestoreId(targetUserIdRaw).slice(0, 100);
  const baseDocId = `user_${targetUserId}`;
  const safeUid = sanitizeFirestoreId(uid);
  const cleanFileName = fileName.slice(0, 200);

  const sysSnap = await getDocs(query(collection(db, 'sessions', sessionId, 'system'), limit(300)));
  const existingUserDocs: string[] = [];
  const existingUserById = new Map<
    string,
    { itemsJson: string; systemFileName: string; chunkCount: number }
  >();
  sysSnap.forEach((docSnap) => {
    if (docSnap.id === baseDocId || docSnap.id.startsWith(`${baseDocId}_c`)) {
      existingUserDocs.push(docSnap.id);
      const d = docSnap.data();
      existingUserById.set(docSnap.id, {
        itemsJson: typeof d.itemsJson === 'string' ? d.itemsJson : '',
        systemFileName: typeof d.systemFileName === 'string' ? d.systemFileName : '',
        chunkCount: typeof d.chunkCount === 'number' ? d.chunkCount : -1,
      });
    }
  });

  if (items.length === 0 && !fileName.trim()) {
    if (existingUserDocs.length === 0) return;
    const batch = writeBatch(db);
    for (const id of existingUserDocs) {
      batch.delete(doc(db, 'sessions', sessionId, 'system', id));
    }
    try {
      await runFirestoreWrite(() => batch.commit());
    } catch (err) {
      if (reportFirestoreQuotaExceeded(err)) throw err;
    }
    return;
  }

  const chunks = chunkSystemStockItems(items);
  const ts = typeof uploadedAtMs === 'number' ? uploadedAtMs : Date.now();
  const validDocIds = new Set<string>(
    chunks.map((_, idx) => (idx === 0 ? baseDocId : `${baseDocId}_c${idx}`))
  );

  const batches: Array<ReturnType<typeof writeBatch>> = [];
  let currentBatch = writeBatch(db);
  let opCount = 0;

  const pushBatchOp = (apply: (b: ReturnType<typeof writeBatch>) => void) => {
    apply(currentBatch);
    opCount += 1;
    if (opCount >= 200) {
      batches.push(currentBatch);
      currentBatch = writeBatch(db);
      opCount = 0;
    }
  };

  chunks.forEach((chunk, idx) => {
    const docId = idx === 0 ? baseDocId : `${baseDocId}_c${idx}`;
    const serialized = JSON.stringify(chunk);
    const prev = existingUserById.get(docId);
    if (
      prev &&
      prev.itemsJson === serialized &&
      prev.systemFileName === cleanFileName &&
      prev.chunkCount === chunks.length
    ) {
      return;
    }
    pushBatchOp((b) =>
      b.set(doc(db, 'sessions', sessionId, 'system', docId), {
        sessionId,
        targetUserId,
        systemFileName: cleanFileName,
        itemsJson: serialized,
        chunkIndex: idx,
        chunkCount: chunks.length,
        uploadedAtMs: ts,
        updatedByUid: safeUid,
        updatedAt: serverTimestamp(),
      })
    );
  });

  for (const staleId of existingUserDocs) {
    if (!validDocIds.has(staleId)) {
      pushBatchOp((b) => b.delete(doc(db, 'sessions', sessionId, 'system', staleId)));
    }
  }

  if (opCount > 0) batches.push(currentBatch);
  for (const batch of batches) {
    await runFirestoreWrite(() => batch.commit());
  }
}

export async function batchDeleteCountedItemsCloud(
  targets: Array<{ sessionId: string; itemId: string }>
): Promise<void> {
  if (!auth.currentUser?.uid) throw new Error('Not signed in');
  if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
  const deduped = new Map<string, { sessionId: string; itemId: string }>();
  for (const t of targets) {
    const sId = sanitizeFirestoreId(t.sessionId);
    const iId = sanitizeFirestoreId(t.itemId);
    if (sId && iId) deduped.set(`${sId}::${iId}`, { sessionId: sId, itemId: iId });
  }
  const list = Array.from(deduped.values());
  if (list.length === 0) return;

  const CHUNK_SIZE = 350;
  try {
    for (let i = 0; i < list.length; i += CHUNK_SIZE) {
      if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
      const chunk = list.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const entry of chunk) {
        batch.delete(doc(db, 'sessions', entry.sessionId, 'items', entry.itemId));
      }
      await runFirestoreWrite(() => batch.commit());
    }
  } catch (err) {
    reportFirestoreQuotaExceeded(err);
    throw err;
  }
}

function buildCatalogCloudPayload(item: CatalogItem, uid: string) {
  const cleanBarcode = item.barcode.trim().slice(0, 128);
  const nameAr = (item.nameAr || item.nameEn || cleanBarcode).slice(0, 200);
  const nameEn = (item.nameEn || item.nameAr || cleanBarcode).slice(0, 200);
  return {
    barcode: cleanBarcode,
    gtin14: (item.gtin14 || '').slice(0, 32),
    nameAr,
    nameEn,
    category: (item.category || 'other').slice(0, 80),
    shelf: (item.shelf || '').slice(0, 80),
    imageUrl: sanitizeItemImageUrl(item.imageUrl),
    source: (item.source === 'learned' ? 'learned' : 'imported') as 'learned' | 'imported',
    updatedByUid: sanitizeFirestoreId(uid),
    clientUpdatedAt: item.updatedAt || Date.now(),
    updatedAt: serverTimestamp(),
  };
}

export async function batchWriteCatalogToCloud(items: CatalogItem[]): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
  const validItems = items.filter((i) => i.barcode?.trim());
  if (validItems.length === 0) return;

  const CHUNK_SIZE = 350;
  try {
    for (let i = 0; i < validItems.length; i += CHUNK_SIZE) {
      if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
      const chunk = validItems.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const cleanBarcode = item.barcode.trim();
        const trackedIds = catalogDocIdsByBarcode.get(cleanBarcode);
        const docId =
          trackedIds && trackedIds.size === 1
            ? Array.from(trackedIds)[0]
            : catalogDocIdForBarcode(cleanBarcode);
        batch.set(doc(db, 'catalogItems', docId), buildCatalogCloudPayload(item, uid));
      }
      await runFirestoreWrite(() => batch.commit());
    }
  } catch (err) {
    reportFirestoreQuotaExceeded(err);
    throw err;
  }
}

export async function batchDeleteCatalogFromCloud(barcodes: string[]): Promise<void> {
  if (!auth.currentUser?.uid) throw new Error('Not signed in');
  if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
  const docIds = new Set<string>();
  for (const raw of barcodes) {
    const clean = raw.trim();
    if (!clean) continue;
    docIds.add(catalogDocIdForBarcode(clean));
    const tracked = catalogDocIdsByBarcode.get(clean);
    if (tracked) {
      for (const id of tracked) {
        if (id && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) docIds.add(id);
      }
    }
  }
  const idList = Array.from(docIds);
  if (idList.length === 0) return;

  const CHUNK_SIZE = 350;
  try {
    for (let i = 0; i < idList.length; i += CHUNK_SIZE) {
      if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
      const chunk = idList.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const docId of chunk) {
        batch.delete(doc(db, 'catalogItems', docId));
      }
      await runFirestoreWrite(() => batch.commit());
    }
  } catch (err) {
    reportFirestoreQuotaExceeded(err);
    throw err;
  }
}

export function queueCatalogBatchUpserts(items: CatalogItem[]): void {
  enqueueOutboxMutations(
    items
      .filter((i) => i.barcode?.trim())
      .map((item) => ({
        type: 'upsert-catalog' as const,
        docId: item.barcode.trim(),
        payload: item,
      }))
  );
}

export function queueCatalogBatchDeletes(barcodes: string[]): void {
  enqueueOutboxMutations(
    barcodes
      .map((b) => b.trim())
      .filter(Boolean)
      .map((code) => ({
        type: 'delete-catalog' as const,
        docId: code,
        payload: null,
      }))
  );
}

const CLOUD_CATALOG_SEEDED_KEY = 'elite_stock_catalog_cloud_seeded_v2';

/**
 * Seeds the real global preloaded catalog items to Firestore ONCE (guarded by persisted flag),
 * and deletes any legacy dummy 00001-00004 barcodes if present. Never re-seeds after deletion.
 */
export async function seedPreloadedCatalogToCloudOnce(
  preloadedItems: CatalogItem[],
  legacyDummyBarcodes: string[]
): Promise<boolean> {
  if (!navigator.onLine || !auth.currentUser || isFirestoreQuotaPaused()) return false;
  try {
    if (localStorage.getItem(CLOUD_CATALOG_SEEDED_KEY) === '1') {
      return false;
    }
    const existingSnap = await getDocs(query(collection(db, 'catalogItems'), limit(50)));
    const existingBarcodes = new Set<string>();
    existingSnap.forEach((docSnap) => {
      const b = String(docSnap.data().barcode || '').trim();
      if (b) existingBarcodes.add(b);
    });

    const dummiesToDelete = legacyDummyBarcodes.filter((d) => existingBarcodes.has(d));
    if (dummiesToDelete.length > 0) {
      try {
        await batchDeleteCatalogFromCloud(dummiesToDelete);
      } catch (err) {
        if (reportFirestoreQuotaExceeded(err)) return false;
        // Ignore if non-owner lacks delete permission on legacy doc
      }
    }

    const itemsToSeed = preloadedItems.filter(
      (item) => !existingBarcodes.has(item.barcode.trim())
    );
    if (itemsToSeed.length > 0) {
      await batchWriteCatalogToCloud(itemsToSeed);
    }

    localStorage.setItem(CLOUD_CATALOG_SEEDED_KEY, '1');
    return itemsToSeed.length > 0;
  } catch (err) {
    reportFirestoreQuotaExceeded(err);
    return false;
  }
}

async function writeTeamAccountToCloud(account: AppUser): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const accountId = sanitizeFirestoreId(account.id);
  const ref = doc(db, 'teamAccounts', accountId);
  const existing = await getDoc(ref);
  const cleanSessionId = account.sessionId?.trim()
    ? sanitizeFirestoreId(account.sessionId)
    : '';
  const locationMode =
    account.locationMode === 'restricted' ? 'restricted' : 'unrestricted';
  const assignedShelves = (account.assignedShelves || [])
    .map((s) => String(s).trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 100);

  const safePermissions = sanitizePermissionsMap(account.permissions);

  await runFirestoreWrite(() =>
    setDoc(ref, {
      id: accountId,
      name: account.name.slice(0, 100),
      role: parseUserRole(account.role, 'counter'),
      pin: account.pin.slice(0, 64),
      isActive: Boolean(account.isActive),
      ...(cleanSessionId ? { sessionId: cleanSessionId } : {}),
      locationMode,
      assignedShelves,
      canUploadExcel: Boolean(account.canUploadExcel),
      ...(safePermissions ? { permissions: safePermissions } : {}),
      clientCreatedAt: existing.exists()
        ? Number(existing.data().clientCreatedAt || account.createdAt)
        : account.createdAt,
      clientUpdatedAt: Date.now(),
      updatedByUid: sanitizeFirestoreId(uid),
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
}

async function writeCategoryToCloud(cat: ProductCategory): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const catId = sanitizeFirestoreId(cat.id);
  const ref = doc(db, 'categories', catId);
  const existing = await getDoc(ref);
  await runFirestoreWrite(() =>
    setDoc(ref, {
      id: catId,
      nameAr: cat.nameAr.slice(0, 100),
      nameEn: cat.nameEn.slice(0, 100),
      isBuiltin: Boolean(cat.isBuiltin),
      updatedByUid: sanitizeFirestoreId(uid),
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
}

export async function upsertOwnerInviteCloud(params: {
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  permissions?: Partial<UserPermissions>;
  provisionedUid?: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const cleanEmail = params.email.trim().toLowerCase();
  const inviteId = inviteDocIdForEmail(cleanEmail);
  const ref = doc(db, 'ownerInvites', inviteId);
  const existing = await getDoc(ref);
  const safeRole = parseUserRole(params.role, 'owner');
  const safePermissions = sanitizePermissionsMap(params.permissions);
  const cleanProvisionedUid = params.provisionedUid?.trim()
    ? sanitizeFirestoreId(params.provisionedUid)
    : undefined;

  if (!existing.exists()) {
    await runFirestoreWrite(() =>
      setDoc(ref, {
        inviteId,
        email: cleanEmail.slice(0, 200),
        displayName: (params.displayName || cleanEmail.split('@')[0]).slice(0, 100),
        role: safeRole,
        isActive: params.isActive,
        ...(safePermissions ? { permissions: safePermissions } : {}),
        ...(cleanProvisionedUid ? { provisionedUid: cleanProvisionedUid } : {}),
        addedByUid: sanitizeFirestoreId(uid),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } else {
    await runFirestoreWrite(() =>
      updateDoc(ref, {
        displayName: (params.displayName || cleanEmail.split('@')[0]).slice(0, 100),
        role: safeRole,
        isActive: params.isActive,
        ...(safePermissions ? { permissions: safePermissions } : {}),
        ...(cleanProvisionedUid ? { provisionedUid: cleanProvisionedUid } : {}),
        updatedAt: serverTimestamp(),
      })
    );
  }
}

export async function deleteOwnerInviteCloud(inviteId: string): Promise<void> {
  await runFirestoreWrite(() =>
    deleteDoc(doc(db, 'ownerInvites', sanitizeFirestoreId(inviteId)))
  );
}

async function writeComparisonReviewToCloud(review: ComparisonReview): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const sessionId = sanitizeFirestoreId(review.sessionId);
  const reviewId = reviewDocIdForRowKey(review.rowKey);
  const ref = doc(db, 'sessions', sessionId, 'review', reviewId);
  const existing = await getDoc(ref);

  const safeFields = {
    matched: Boolean(review.matched),
    matchedByName: (review.matchedByName || '').slice(0, 100),
    matchedAtMs: typeof review.matchedAt === 'number' ? review.matchedAt : null,
    notes: (review.notes || '').slice(0, 500),
    updatedByUid: sanitizeFirestoreId(uid),
    clientUpdatedAt: review.updatedAt || Date.now(),
    updatedAt: serverTimestamp(),
  };

  if (!existing.exists()) {
    await runFirestoreWrite(() =>
      setDoc(ref, {
        id: reviewId,
        sessionId,
        rowKey: review.rowKey.slice(0, 240),
        ...safeFields,
      })
    );
  } else {
    await runFirestoreWrite(() => updateDoc(ref, safeFields));
  }
}

export async function batchDeleteComparisonReviewsCloud(
  targets: Array<{ sessionId: string; rowKey: string }>
): Promise<void> {
  if (!auth.currentUser?.uid) throw new Error('Not signed in');
  if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
  const deduped = new Map<string, { sessionId: string; reviewId: string }>();
  for (const t of targets) {
    const sId = sanitizeFirestoreId(t.sessionId);
    const revId = reviewDocIdForRowKey(t.rowKey);
    if (sId && revId) deduped.set(`${sId}::${revId}`, { sessionId: sId, reviewId: revId });
  }
  const list = Array.from(deduped.values());
  if (list.length === 0) return;

  const CHUNK_SIZE = 350;
  try {
    for (let i = 0; i < list.length; i += CHUNK_SIZE) {
      if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
      const chunk = list.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const entry of chunk) {
        batch.delete(doc(db, 'sessions', entry.sessionId, 'review', entry.reviewId));
      }
      await runFirestoreWrite(() => batch.commit());
    }
  } catch (err) {
    reportFirestoreQuotaExceeded(err);
    throw err;
  }
}

export async function deleteSessionCascadeCloud(sessionIdRaw: string): Promise<void> {
  if (!auth.currentUser?.uid) throw new Error('Not signed in');
  if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
  const sessionId = sanitizeFirestoreId(sessionIdRaw);

  const subcollections = ['items', 'system', 'review'] as const;
  for (const sub of subcollections) {
    const docs = await fetchCollectionDocsPaginated(
      collection(db, 'sessions', sessionId, sub),
      null,
      FIRESTORE_MAX_QUERY_LIMIT
    );
    const ids = docs.map((d) => d.id);
    for (let i = 0; i < ids.length; i += 350) {
      const chunk = ids.slice(i, i + 350);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'sessions', sessionId, sub, id));
      }
      await runFirestoreWrite(() => batch.commit());
    }
  }

  await runFirestoreWrite(() => deleteDoc(doc(db, 'sessions', sessionId)));
}

export function subscribeToSecuritySettings(
  onUpdate: (cfg: { cancelPasswordHash: string; cancelPasswordSalt: string } | null) => void
): () => void {
  if (!auth.currentUser) return () => {};
  const ref = doc(db, 'appSettings', 'security');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const d = snap.data();
      const hash = typeof d.cancelPasswordHash === 'string' ? d.cancelPasswordHash : '';
      const salt = typeof d.cancelPasswordSalt === 'string' ? d.cancelPasswordSalt : '';
      if (hash.length === 64 && salt.length >= 8) {
        onUpdate({ cancelPasswordHash: hash, cancelPasswordSalt: salt });
      } else {
        onUpdate(null);
      }
    },
    () => {
      // Optional settings doc — ignore if not created yet
    }
  );
}

export async function saveSecuritySettingsCloud(
  cancelPasswordHash: string,
  cancelPasswordSalt: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
  try {
    await runFirestoreWrite(() =>
      setDoc(doc(db, 'appSettings', 'security'), {
        id: 'security',
        cancelPasswordHash,
        cancelPasswordSalt,
        updatedByUid: sanitizeFirestoreId(uid),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    reportFirestoreQuotaExceeded(err);
    throw err;
  }
}

async function writeStocktakeNotificationToCloud(
  notif: StocktakeNotification
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const notifId = sanitizeFirestoreId(notif.id);
  const ref = doc(db, 'stocktakeNotifications', notifId);
  await runFirestoreWrite(() =>
    setDoc(ref, {
      id: notifId,
      sessionId: sanitizeFirestoreId(notif.sessionId),
      storeName: (notif.storeName || 'Store').slice(0, 140),
      userId: sanitizeFirestoreId(notif.userId || uid),
      userName: (notif.userName || 'Counter').slice(0, 100),
      countedRowsCount: Math.max(0, Math.round(Number(notif.countedRowsCount) || 0)),
      totalUnits: Math.max(0, Math.round(Number(notif.totalUnits) || 0)),
      fileName: (notif.fileName || '').slice(0, 200),
      completedAtMs: Number(notif.completedAtMs || Date.now()),
      readByOwner: false,
      submittedByUid: sanitizeFirestoreId(uid),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
}

async function markNotificationReadCloud(notifId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const ref = doc(db, 'stocktakeNotifications', sanitizeFirestoreId(notifId));
  await runFirestoreWrite(() =>
    updateDoc(ref, {
      readByOwner: true,
      updatedAt: serverTimestamp(),
    })
  );
}

export async function syncOrQueueMutation(
  mutation: Parameters<typeof enqueueOutboxMutation>[0]
): Promise<boolean> {
  if (!navigator.onLine || !auth.currentUser || isFirestoreQuotaPaused()) {
    enqueueOutboxMutation(mutation);
    return false;
  }

  try {
    await executeMutation(mutation);
    return true;
  } catch (err) {
    reportFirestoreQuotaExceeded(err);
    enqueueOutboxMutation(mutation);
    return false;
  }
}

async function executeMutation(
  mutation: Parameters<typeof enqueueOutboxMutation>[0]
): Promise<void> {
  switch (mutation.type) {
    case 'upsert-session':
      await writeSessionToCloud(mutation.payload as StocktakeSession);
      return;
    case 'delete-session':
      await deleteSessionCascadeCloud(mutation.docId);
      return;
    case 'upsert-item':
      await writeItemToCloud(mutation.payload as CountedItem);
      return;
    case 'delete-item':
      if (mutation.sessionId) {
        await runFirestoreWrite(() =>
          deleteDoc(
            doc(
              db,
              'sessions',
              sanitizeFirestoreId(mutation.sessionId!),
              'items',
              sanitizeFirestoreId(mutation.docId)
            )
          )
        );
      }
      return;
    case 'upsert-system-stock': {
      const p = mutation.payload as {
        sessionId: string;
        fileName: string;
        items: SystemStockItem[];
        uploadedAtMs?: number;
      };
      await writeSystemStockToCloud(p.sessionId, p.fileName, p.items, p.uploadedAtMs);
      return;
    }
    case 'upsert-user-system-stock': {
      const p = mutation.payload as {
        sessionId: string;
        targetUserId?: string;
        userId?: string;
        fileName: string;
        items: SystemStockItem[];
        uploadedAtMs?: number;
      };
      await writeUserSystemStockToCloud(
        p.sessionId,
        p.targetUserId || p.userId || '',
        p.fileName,
        p.items,
        p.uploadedAtMs
      );
      return;
    }
    case 'upsert-comparison-review':
      await writeComparisonReviewToCloud(mutation.payload as ComparisonReview);
      return;
    case 'delete-comparison-review':
      if (mutation.sessionId) {
        await runFirestoreWrite(() =>
          deleteDoc(
            doc(
              db,
              'sessions',
              sanitizeFirestoreId(mutation.sessionId!),
              'review',
              reviewDocIdForRowKey(mutation.docId)
            )
          )
        );
      }
      return;
    case 'upsert-notification':
      await writeStocktakeNotificationToCloud(mutation.payload as StocktakeNotification);
      return;
    case 'mark-notification-read':
      await markNotificationReadCloud(mutation.docId);
      return;
    case 'upsert-catalog':
    case 'delete-catalog':
      // Catalog items are persisted locally in IndexedDB only (no individual Firestore doc uploads)
      return;
    case 'upsert-team-account':
      await writeTeamAccountToCloud(mutation.payload as AppUser);
      return;
    case 'delete-team-account':
      await runFirestoreWrite(() =>
        deleteDoc(doc(db, 'teamAccounts', sanitizeFirestoreId(mutation.docId)))
      );
      return;
    case 'upsert-category':
      await writeCategoryToCloud(mutation.payload as ProductCategory);
      return;
    case 'delete-category':
      await runFirestoreWrite(() =>
        deleteDoc(doc(db, 'categories', sanitizeFirestoreId(mutation.docId)))
      );
      return;
  }
}

/**
 * Queues a mutation locally (coalescing rapid edits to the same docId) and schedules
 * a debounced compressed batch flush to Firestore when online and within quota.
 */
export function queueChunkedMutation(
  mutation: Parameters<typeof enqueueOutboxMutation>[0],
  onFlushed?: (remaining: number) => void,
  debounceMs = 2000
): number {
  if (mutation.type === 'upsert-catalog' || mutation.type === 'delete-catalog') {
    return getPendingOutbox().length;
  }
  const next = enqueueOutboxMutation(mutation);
  if (!navigator.onLine || !auth.currentUser || isFirestoreQuotaPaused()) {
    return next.length;
  }
  if (scheduledFlushTimer !== null) {
    window.clearTimeout(scheduledFlushTimer);
  }
  scheduledFlushTimer = window.setTimeout(() => {
    scheduledFlushTimer = null;
    void flushPendingOutbox().then((rem) => onFlushed?.(rem));
  }, debounceMs);
  return next.length;
}

async function batchUpsertCountedItemsCloud(items: CountedItem[]): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
  if (items.length === 0) return;

  const CHUNK_SIZE = 200;
  try {
    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
      const chunk = items.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const sessionId = sanitizeFirestoreId(item.sessionId);
        const itemId = sanitizeFirestoreId(item.id);
        const ref = doc(db, 'sessions', sessionId, 'items', itemId);
        batch.set(
          ref,
          {
            id: itemId,
            sessionId,
            barcode: item.barcode.slice(0, 128),
            storeName: (item.storeName || '').slice(0, 140),
            name: (item.name || '').slice(0, 200),
            category: (item.category || 'other').slice(0, 80),
            shelf: (item.shelf || '').slice(0, 80),
            expiryDate: (item.expiryDate || '').slice(0, 20),
            batchNumber: (item.batchNumber || '').slice(0, 80),
            quantity: Math.min(100000000, Math.max(0, Math.round(Number(item.quantity) || 0))),
            countedById: (item.countedById || uid).slice(0, 128),
            countedByName: (item.countedByName || 'Counter').slice(0, 100),
            deviceUid: sanitizeFirestoreId(uid),
            userBreakdown: item.userBreakdown || {},
            imageUrl: sanitizeItemImageUrl(item.imageUrl),
            clientUpdatedAt: item.updatedAt || Date.now(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
      await runFirestoreWrite(() => batch.commit());
    }
  } catch (err) {
    reportFirestoreQuotaExceeded(err);
    throw err;
  }
}

async function batchUpsertComparisonReviewsCloud(reviews: ComparisonReview[]): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
  if (reviews.length === 0) return;

  const CHUNK_SIZE = 200;
  try {
    for (let i = 0; i < reviews.length; i += CHUNK_SIZE) {
      if (isFirestoreQuotaPaused()) throw new Error('resource-exhausted');
      const chunk = reviews.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const review of chunk) {
        const sessionId = sanitizeFirestoreId(review.sessionId);
        const reviewId = reviewDocIdForRowKey(review.rowKey);
        const ref = doc(db, 'sessions', sessionId, 'review', reviewId);
        batch.set(
          ref,
          {
            id: reviewId,
            sessionId,
            rowKey: review.rowKey.slice(0, 240),
            matched: Boolean(review.matched),
            matchedByName: (review.matchedByName || '').slice(0, 100),
            matchedAtMs: typeof review.matchedAt === 'number' ? review.matchedAt : null,
            notes: (review.notes || '').slice(0, 500),
            updatedByUid: sanitizeFirestoreId(uid),
            clientUpdatedAt: review.updatedAt || Date.now(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
      await runFirestoreWrite(() => batch.commit());
    }
  } catch (err) {
    reportFirestoreQuotaExceeded(err);
    throw err;
  }
}

export async function flushPendingOutbox(): Promise<number> {
  // Always clear legacy individual catalog mutations so they never cause write quota storms
  purgeLegacyCatalogOutboxMutations();

  if (
    !navigator.onLine ||
    !auth.currentUser ||
    isFirestoreQuotaPaused() ||
    isFlushingOutbox
  ) {
    return getPendingOutbox().length;
  }
  const pending = getPendingOutbox();
  if (pending.length === 0) return 0;

  isFlushingOutbox = true;
  const succeededIds: string[] = [];
  let hitQuota = false;

  try {
    const itemUpserts = pending.filter((m) => m.type === 'upsert-item');
    const reviewUpserts = pending.filter((m) => m.type === 'upsert-comparison-review');
    const others = pending.filter(
      (m) =>
        m.type !== 'upsert-catalog' &&
        m.type !== 'delete-catalog' &&
        m.type !== 'upsert-item' &&
        m.type !== 'upsert-comparison-review'
    );

    // Flush session/parent mutations first so subcollection writes satisfy parent exists() rules
    for (const mut of others) {
      if (hitQuota) break;
      try {
        await executeMutation(mut);
        succeededIds.push(mut.id);
      } catch (err) {
        if (reportFirestoreQuotaExceeded(err)) {
          hitQuota = true;
          break;
        }
      }
    }

    // Flush counted items in compressed writeBatch chunks
    if (itemUpserts.length > 0 && !hitQuota) {
      try {
        await batchUpsertCountedItemsCloud(itemUpserts.map((m) => m.payload as CountedItem));
        for (const m of itemUpserts) succeededIds.push(m.id);
      } catch (err) {
        if (reportFirestoreQuotaExceeded(err)) {
          hitQuota = true;
        }
      }
    }

    // Flush comparison reviews/notes in compressed writeBatch chunks
    if (reviewUpserts.length > 0 && !hitQuota) {
      try {
        await batchUpsertComparisonReviewsCloud(
          reviewUpserts.map((m) => m.payload as ComparisonReview)
        );
        for (const m of reviewUpserts) succeededIds.push(m.id);
      } catch (err) {
        if (reportFirestoreQuotaExceeded(err)) {
          hitQuota = true;
        }
      }
    }
  } finally {
    isFlushingOutbox = false;
  }

  const remaining = removeOutboxMutations(succeededIds);
  return remaining.length;
}

export async function fetchSessionDataFromCloud(
  sessionIdRaw: string,
  includeReviews = false
): Promise<{
  items: CountedItem[];
  systemFileName: string;
  systemStock: SystemStockItem[];
  userSystemStocks: Record<string, UserSystemStockDataset>;
  reviews: Record<string, ComparisonReview>;
}> {
  if (!auth.currentUser || !sessionIdRaw) {
    return {
      items: [],
      systemFileName: '',
      systemStock: [],
      userSystemStocks: {},
      reviews: {},
    };
  }
  const sessionId = sanitizeFirestoreId(sessionIdRaw);

  const [itemDocs, sysCollectionSnap, reviewDocs] = await Promise.all([
    fetchCollectionDocsPaginated(
      collection(db, 'sessions', sessionId, 'items'),
      null,
      FIRESTORE_MAX_QUERY_LIMIT
    ),
    getDocs(query(collection(db, 'sessions', sessionId, 'system'), limit(300))),
    includeReviews
      ? fetchCollectionDocsPaginated(
          collection(db, 'sessions', sessionId, 'review'),
          null,
          FIRESTORE_MAX_QUERY_LIMIT
        ).catch(() => null)
      : Promise.resolve(null),
  ]);

  const items: CountedItem[] = itemDocs.map((docSnap) =>
    mapCountedItemDoc(docSnap, sessionId)
  );

  const sysDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
  sysCollectionSnap.forEach((docSnap) => {
    sysDocs.push({ id: docSnap.id, data: docSnap.data() as Record<string, unknown> });
  });
  const assembledSystem = reassembleSystemCollectionDocs(sysDocs);
  const systemFileName = assembledSystem.fileName;
  const systemStock = assembledSystem.items;
  const userSystemStocks = assembledSystem.userSystemStocks;

  const reviews: Record<string, ComparisonReview> = {};
  if (reviewDocs) {
    for (const docSnap of reviewDocs) {
      const d = docSnap.data();
      const rowKey = String(d.rowKey || '');
      if (!rowKey) continue;
      reviews[rowKey] = {
        rowKey,
        sessionId: String(d.sessionId || sessionId),
        matched: Boolean(d.matched),
        matchedByName: typeof d.matchedByName === 'string' ? d.matchedByName : '',
        matchedAt: typeof d.matchedAtMs === 'number' ? d.matchedAtMs : undefined,
        notes: typeof d.notes === 'string' ? d.notes : '',
        updatedAt: Number(d.clientUpdatedAt || Date.now()),
      };
    }
  }

  return { items, systemFileName, systemStock, userSystemStocks, reviews };
}

export async function fetchSessionFromCloud(sessionIdRaw: string): Promise<StocktakeSession | null> {
  if (!sessionIdRaw) return null;
  const sessionId = sanitizeFirestoreId(sessionIdRaw);
  try {
    const docRef = doc(db, 'sessions', sessionId);
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: String(d.id || snap.id),
      clientName: String(d.clientName || ''),
      requireExpiryDate: Boolean(d.requireExpiryDate),
      unknownItemMode: d.unknownItemMode === 'prompt-name' ? 'prompt-name' : 'skip-name',
      defaultCategory: String(d.defaultCategory || 'other'),
      status: d.status === 'archived' ? 'archived' : 'active',
      createdAt: Number(d.clientCreatedAt || Date.now()),
      finishedAt: typeof d.finishedAtMs === 'number' ? d.finishedAtMs : null,
      expiresAt: typeof d.expiresAtMs === 'number' ? d.expiresAtMs : null,
      ownerId: String(d.ownerId || ''),
      createdByName: String(d.createdByName || ''),
      systemFileName: typeof d.systemFileName === 'string' ? d.systemFileName : '',
      assignedUserIds: Array.isArray(d.assignedUserIds) ? d.assignedUserIds.map((v: unknown) => String(v)).filter(Boolean) : [],
      assignedUserNames: Array.isArray(d.assignedUserNames) ? d.assignedUserNames.map((v: unknown) => String(v)).filter(Boolean) : [],
      userShelfMap:
        d.userShelfMap && typeof d.userShelfMap === 'object'
          ? Object.fromEntries(
              Object.entries(d.userShelfMap as Record<string, unknown>).map(
                ([uidKey, val]) => [
                  uidKey,
                  Array.isArray(val)
                    ? val.map((s) => String(s).trim()).filter(Boolean)
                    : [],
                ]
              )
            )
          : undefined,
      userFileMap:
        d.userFileMap && typeof d.userFileMap === 'object'
          ? Object.fromEntries(
              Object.entries(d.userFileMap as Record<string, unknown>).map(([k, v]) => [k, String(v)])
            )
          : undefined,
      updatedAt: Number(d.updatedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

