import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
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
  UserRole,
  UserSystemStockDataset,
} from '../types/stocktaking';
import {
  auth,
  BOOTSTRAPPED_OWNER_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  enqueueOutboxMutation,
  enqueueOutboxMutations,
  getPendingOutbox,
  removeOutboxMutations,
} from './syncOutbox';

const catalogDocIdsByBarcode = new Map<string, Set<string>>();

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

export async function resolveAndSyncEmailUser(params: {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}): Promise<{ authorized: boolean; role: UserRole; displayName: string; isBootstrappedOwner: boolean }> {
  const cleanEmail = params.email.trim().toLowerCase();
  const isBootstrapped = cleanEmail === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase();

  let role: UserRole = 'owner';
  let displayName = params.displayName || cleanEmail.split('@')[0];
  let authorized = isBootstrapped;

  if (!isBootstrapped) {
    const inviteId = inviteDocIdForEmail(cleanEmail);
    try {
      const inviteSnap = await getDoc(doc(db, 'ownerInvites', inviteId));
      if (inviteSnap.exists()) {
        const data = inviteSnap.data();
        if (data.isActive === true) {
          authorized = true;
          role = data.role === 'counter' ? 'counter' : 'owner';
          displayName = (data.displayName as string) || displayName;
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
          role = userSnap.data().role === 'counter' ? 'counter' : 'owner';
          displayName = (userSnap.data().displayName as string) || displayName;
        }
      } catch {
        // Not authorized
      }
    }
  }

  if (authorized && params.emailVerified) {
    const profileRef = doc(db, 'users', params.uid);
    try {
      const existing = await getDoc(profileRef);
      if (!existing.exists()) {
        await setDoc(profileRef, {
          uid: params.uid,
          displayName: displayName.slice(0, 100),
          role,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(profileRef, {
          displayName: displayName.slice(0, 100),
          updatedAt: serverTimestamp(),
        });
      }

      const privRef = doc(db, 'users', params.uid, 'private', 'info');
      const privSnap = await getDoc(privRef);
      if (!privSnap.exists()) {
        await setDoc(privRef, {
          uid: params.uid,
          email: cleanEmail.slice(0, 200),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(privRef, {
          email: cleanEmail.slice(0, 200),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${params.uid}`);
    }
  }

  return { authorized, role, displayName, isBootstrappedOwner: isBootstrapped };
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
            updatedAt: Number(d.clientUpdatedAt || Date.now()),
          });
      });
      rows.sort((a, b) => b.createdAt - a.createdAt);
      onUpdate(rows);
    },
    (error) => {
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
  const path = `sessions/${sessionId}/items`;
  const q = query(collection(db, path), limit(1500));
  return onSnapshot(
    q,
    (snap) => {
      const rows: CountedItem[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        rows.push({
          id: String(d.id || docSnap.id),
          sessionId: String(d.sessionId || sessionId),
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
          updatedAt: Number(d.clientUpdatedAt || Date.now()),
        });
      });
      rows.sort((a, b) => b.updatedAt - a.updatedAt);
      onUpdate(rows);
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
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
    query(collection(db, 'sessions', sessionId, 'system'), limit(105)),
    (snap) => {
      let baselineFileName = '';
      let baselineItems: SystemStockItem[] = [];
      let baselineUploadedAtMs: number | undefined;
      const userSystemStocks: Record<string, UserSystemStockDataset> = {};

      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const fileName = String(d.systemFileName || '');
        const uploadedAtMs =
          typeof d.uploadedAtMs === 'number' ? d.uploadedAtMs : undefined;
        let parsedItems: SystemStockItem[] = [];
        try {
          const parsed = JSON.parse(String(d.itemsJson || '[]')) as SystemStockItem[];
          if (Array.isArray(parsed)) parsedItems = parsed;
        } catch {
          parsedItems = [];
        }

        if (docSnap.id === 'baseline') {
          baselineFileName = fileName;
          baselineItems = parsedItems;
          baselineUploadedAtMs = uploadedAtMs;
        } else if (docSnap.id.startsWith('user_') || d.targetUserId) {
          const targetUid =
            typeof d.targetUserId === 'string' && d.targetUserId.trim()
              ? d.targetUserId.trim()
              : docSnap.id.replace(/^user_/, '');
          if (targetUid && (parsedItems.length > 0 || fileName)) {
            userSystemStocks[targetUid] = {
              fileName,
              items: parsedItems,
              ...(uploadedAtMs !== undefined ? { uploadedAtMs } : {}),
            };
          }
        }
      });

      onUpdate({
        fileName: baselineFileName,
        items: baselineItems,
        ...(baselineUploadedAtMs !== undefined ? { baselineUploadedAtMs } : {}),
        userSystemStocks,
        fromCache: snap.metadata.fromCache,
      });
    },
    (error) => {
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
          role: d.role === 'owner' ? 'owner' : 'counter',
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
          createdAt: Number(d.clientCreatedAt || Date.now()),
        });
      });
      rows.sort((a, b) => a.createdAt - b.createdAt);
      onUpdate(rows);
    },
    (error) => {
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
          source: d.source === 'learned' ? 'learned' : 'imported',
          updatedAt: Number(d.clientUpdatedAt || Date.now()),
        });
      });
      onUpdate(rows, snap.metadata.fromCache);
    },
    (error) => {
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
          role: d.role === 'counter' ? 'counter' : 'owner',
          isActive: Boolean(d.isActive),
          addedByUid: String(d.addedByUid || ''),
        });
      });
      onUpdate(rows);
    },
    (error) => {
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
  const path = `sessions/${sessionId}/review`;
  return onSnapshot(
    query(collection(db, 'sessions', sanitizeFirestoreId(sessionId), 'review'), limit(1500)),
    (snap) => {
      const map: Record<string, ComparisonReview> = {};
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const rowKey = String(d.rowKey || '');
        if (!rowKey) return;
        map[rowKey] = {
          rowKey,
          sessionId: String(d.sessionId || sessionId),
          matched: Boolean(d.matched),
          matchedByName: typeof d.matchedByName === 'string' ? d.matchedByName : '',
          matchedAt: typeof d.matchedAtMs === 'number' ? d.matchedAtMs : undefined,
          notes: typeof d.notes === 'string' ? d.notes : '',
          updatedAt: Number(d.clientUpdatedAt || Date.now()),
        };
      });
      onUpdate(map);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export function subscribeToStocktakeNotifications(
  isOwnerRole: boolean,
  onUpdate: (notifications: StocktakeNotification[]) => void
): () => void {
  if (!auth.currentUser || !isOwnerRole) return () => {};
  const path = 'stocktakeNotifications';
  const isVerifiedEmailOwner = Boolean(auth.currentUser.emailVerified);
  const q = isVerifiedEmailOwner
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

  if (!existing.exists()) {
    await setDoc(ref, {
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
      clientCreatedAt: session.createdAt,
      clientUpdatedAt: session.updatedAt ?? Date.now(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    await updateDoc(ref, {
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
      clientUpdatedAt: Date.now(),
      updatedAt: serverTimestamp(),
    });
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
    quantity: Math.min(1000000, Math.max(0, Math.round(Number(item.quantity) || 0))),
    countedById: (item.countedById || uid).slice(0, 128),
    countedByName: (item.countedByName || 'Counter').slice(0, 100),
    deviceUid: sanitizeFirestoreId(uid),
    userBreakdown: item.userBreakdown || {},
    clientUpdatedAt: item.updatedAt || Date.now(),
    updatedAt: serverTimestamp(),
  };

  if (!existing.exists()) {
    await setDoc(ref, {
      id: itemId,
      sessionId,
      barcode: item.barcode.slice(0, 128),
      ...safePayload,
      createdAt: serverTimestamp(),
    });
  } else {
    await updateDoc(ref, safePayload);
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

  let serialized = JSON.stringify(items);
  if (serialized.length > 780000) {
    // Trim conservatively if oversized for single Firestore doc (800KB limit in rules)
    const trimmed = [...items];
    while (trimmed.length > 0 && JSON.stringify(trimmed).length > 780000) {
      trimmed.pop();
    }
    serialized = JSON.stringify(trimmed);
  }

  await setDoc(doc(db, 'sessions', sessionId, 'system', 'baseline'), {
    sessionId,
    systemFileName: fileName.slice(0, 200),
    itemsJson: serialized,
    uploadedAtMs: typeof uploadedAtMs === 'number' ? uploadedAtMs : Date.now(),
    updatedByUid: sanitizeFirestoreId(uid),
    updatedAt: serverTimestamp(),
  });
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
  const targetUserId = sanitizeFirestoreId(targetUserIdRaw).slice(0, 120);
  const docId = `user_${targetUserId}`;
  const docRef = doc(db, 'sessions', sessionId, 'system', docId);

  if (items.length === 0 && !fileName.trim()) {
    try {
      await deleteDoc(docRef);
    } catch {
      // Ignore if doc didn't exist
    }
    return;
  }

  let serialized = JSON.stringify(items);
  if (serialized.length > 780000) {
    const trimmed = [...items];
    while (trimmed.length > 0 && JSON.stringify(trimmed).length > 780000) {
      trimmed.pop();
    }
    serialized = JSON.stringify(trimmed);
  }

  await setDoc(docRef, {
    sessionId,
    targetUserId,
    systemFileName: fileName.slice(0, 200),
    itemsJson: serialized,
    uploadedAtMs: typeof uploadedAtMs === 'number' ? uploadedAtMs : Date.now(),
    updatedByUid: sanitizeFirestoreId(uid),
    updatedAt: serverTimestamp(),
  });
}

export async function batchDeleteCountedItemsCloud(
  targets: Array<{ sessionId: string; itemId: string }>
): Promise<void> {
  if (!auth.currentUser?.uid) throw new Error('Not signed in');
  const deduped = new Map<string, { sessionId: string; itemId: string }>();
  for (const t of targets) {
    const sId = sanitizeFirestoreId(t.sessionId);
    const iId = sanitizeFirestoreId(t.itemId);
    if (sId && iId) deduped.set(`${sId}::${iId}`, { sessionId: sId, itemId: iId });
  }
  const list = Array.from(deduped.values());
  if (list.length === 0) return;

  const CHUNK_SIZE = 350;
  for (let i = 0; i < list.length; i += CHUNK_SIZE) {
    const chunk = list.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      batch.delete(doc(db, 'sessions', entry.sessionId, 'items', entry.itemId));
    }
    await batch.commit();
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
    source: (item.source === 'learned' ? 'learned' : 'imported') as 'learned' | 'imported',
    updatedByUid: sanitizeFirestoreId(uid),
    clientUpdatedAt: item.updatedAt || Date.now(),
    updatedAt: serverTimestamp(),
  };
}

async function writeCatalogToCloud(item: CatalogItem): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const cleanBarcode = item.barcode.trim();
  if (!cleanBarcode) return;
  const docId = catalogDocIdForBarcode(cleanBarcode);
  await setDoc(doc(db, 'catalogItems', docId), buildCatalogCloudPayload(item, uid));
}

export async function batchWriteCatalogToCloud(items: CatalogItem[]): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const validItems = items.filter((i) => i.barcode?.trim());
  if (validItems.length === 0) return;

  const CHUNK_SIZE = 350;
  for (let i = 0; i < validItems.length; i += CHUNK_SIZE) {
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
    await batch.commit();
  }
}

async function deleteCatalogFromCloud(barcode: string): Promise<void> {
  const cleanBarcode = barcode.trim();
  if (!cleanBarcode) return;
  const targetIds = new Set<string>([catalogDocIdForBarcode(cleanBarcode)]);
  const tracked = catalogDocIdsByBarcode.get(cleanBarcode);
  if (tracked) {
    for (const id of tracked) {
      if (id && /^[a-zA-Z0-9_-]{1,128}$/.test(id)) targetIds.add(id);
    }
  }
  for (const docId of targetIds) {
    await deleteDoc(doc(db, 'catalogItems', docId));
  }
}

export async function batchDeleteCatalogFromCloud(barcodes: string[]): Promise<void> {
  if (!auth.currentUser?.uid) throw new Error('Not signed in');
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
  for (let i = 0; i < idList.length; i += CHUNK_SIZE) {
    const chunk = idList.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const docId of chunk) {
      batch.delete(doc(db, 'catalogItems', docId));
    }
    await batch.commit();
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
  if (!navigator.onLine || !auth.currentUser) return false;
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

    for (const dummy of legacyDummyBarcodes) {
      if (existingBarcodes.has(dummy)) {
        try {
          await deleteCatalogFromCloud(dummy);
        } catch {
          // Ignore if non-owner lacks delete permission on legacy doc
        }
      }
    }

    let wroteAny = false;
    for (const item of preloadedItems) {
      if (!existingBarcodes.has(item.barcode.trim())) {
        await writeCatalogToCloud(item);
        wroteAny = true;
      }
    }

    localStorage.setItem(CLOUD_CATALOG_SEEDED_KEY, '1');
    return wroteAny;
  } catch {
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

  await setDoc(ref, {
    id: accountId,
    name: account.name.slice(0, 100),
    role: account.role === 'owner' ? 'owner' : 'counter',
    pin: account.pin.slice(0, 64),
    isActive: Boolean(account.isActive),
    ...(cleanSessionId ? { sessionId: cleanSessionId } : {}),
    locationMode,
    assignedShelves,
    canUploadExcel: Boolean(account.canUploadExcel),
    clientCreatedAt: existing.exists()
      ? Number(existing.data().clientCreatedAt || account.createdAt)
      : account.createdAt,
    clientUpdatedAt: Date.now(),
    updatedByUid: sanitizeFirestoreId(uid),
    createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

async function writeCategoryToCloud(cat: ProductCategory): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const catId = sanitizeFirestoreId(cat.id);
  const ref = doc(db, 'categories', catId);
  const existing = await getDoc(ref);
  await setDoc(ref, {
    id: catId,
    nameAr: cat.nameAr.slice(0, 100),
    nameEn: cat.nameEn.slice(0, 100),
    isBuiltin: Boolean(cat.isBuiltin),
    updatedByUid: sanitizeFirestoreId(uid),
    createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function upsertOwnerInviteCloud(params: {
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const cleanEmail = params.email.trim().toLowerCase();
  const inviteId = inviteDocIdForEmail(cleanEmail);
  const ref = doc(db, 'ownerInvites', inviteId);
  const existing = await getDoc(ref);
  if (!existing.exists()) {
    await setDoc(ref, {
      inviteId,
      email: cleanEmail.slice(0, 200),
      displayName: (params.displayName || cleanEmail.split('@')[0]).slice(0, 100),
      role: params.role === 'counter' ? 'counter' : 'owner',
      isActive: params.isActive,
      addedByUid: sanitizeFirestoreId(uid),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    await updateDoc(ref, {
      displayName: (params.displayName || cleanEmail.split('@')[0]).slice(0, 100),
      role: params.role === 'counter' ? 'counter' : 'owner',
      isActive: params.isActive,
      updatedAt: serverTimestamp(),
    });
  }
}

export async function deleteOwnerInviteCloud(inviteId: string): Promise<void> {
  await deleteDoc(doc(db, 'ownerInvites', sanitizeFirestoreId(inviteId)));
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
    await setDoc(ref, {
      id: reviewId,
      sessionId,
      rowKey: review.rowKey.slice(0, 240),
      ...safeFields,
    });
  } else {
    await updateDoc(ref, safeFields);
  }
}

async function writeStocktakeNotificationToCloud(
  notif: StocktakeNotification
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const notifId = sanitizeFirestoreId(notif.id);
  const ref = doc(db, 'stocktakeNotifications', notifId);
  await setDoc(ref, {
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
  });
}

async function markNotificationReadCloud(notifId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const ref = doc(db, 'stocktakeNotifications', sanitizeFirestoreId(notifId));
  await updateDoc(ref, {
    readByOwner: true,
    updatedAt: serverTimestamp(),
  });
}

export async function syncOrQueueMutation(
  mutation: Parameters<typeof enqueueOutboxMutation>[0]
): Promise<boolean> {
  if (!navigator.onLine || !auth.currentUser) {
    enqueueOutboxMutation(mutation);
    return false;
  }

  try {
    await executeMutation(mutation);
    return true;
  } catch {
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
      await deleteDoc(doc(db, 'sessions', sanitizeFirestoreId(mutation.docId)));
      return;
    case 'upsert-item':
      await writeItemToCloud(mutation.payload as CountedItem);
      return;
    case 'delete-item':
      if (mutation.sessionId) {
        await deleteDoc(
          doc(
            db,
            'sessions',
            sanitizeFirestoreId(mutation.sessionId),
            'items',
            sanitizeFirestoreId(mutation.docId)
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
    case 'upsert-notification':
      await writeStocktakeNotificationToCloud(mutation.payload as StocktakeNotification);
      return;
    case 'mark-notification-read':
      await markNotificationReadCloud(mutation.docId);
      return;
    case 'upsert-catalog':
      await writeCatalogToCloud(mutation.payload as CatalogItem);
      return;
    case 'delete-catalog':
      await deleteCatalogFromCloud(mutation.docId);
      return;
    case 'upsert-team-account':
      await writeTeamAccountToCloud(mutation.payload as AppUser);
      return;
    case 'delete-team-account':
      await deleteDoc(doc(db, 'teamAccounts', sanitizeFirestoreId(mutation.docId)));
      return;
    case 'upsert-category':
      await writeCategoryToCloud(mutation.payload as ProductCategory);
      return;
    case 'delete-category':
      await deleteDoc(doc(db, 'categories', sanitizeFirestoreId(mutation.docId)));
      return;
  }
}

export async function flushPendingOutbox(): Promise<number> {
  if (!navigator.onLine || !auth.currentUser) return getPendingOutbox().length;
  const pending = getPendingOutbox();
  if (pending.length === 0) return 0;

  const succeededIds: string[] = [];
  const catalogUpserts = pending.filter((m) => m.type === 'upsert-catalog');
  const catalogDeletes = pending.filter((m) => m.type === 'delete-catalog');
  const others = pending.filter(
    (m) => m.type !== 'upsert-catalog' && m.type !== 'delete-catalog'
  );

  if (catalogUpserts.length > 0) {
    try {
      await batchWriteCatalogToCloud(catalogUpserts.map((m) => m.payload as CatalogItem));
      for (const m of catalogUpserts) succeededIds.push(m.id);
    } catch {
      for (const m of catalogUpserts) {
        try {
          await executeMutation(m);
          succeededIds.push(m.id);
        } catch {
          // Keep failed mutation for next retry
        }
      }
    }
  }

  if (catalogDeletes.length > 0) {
    try {
      await batchDeleteCatalogFromCloud(catalogDeletes.map((m) => m.docId));
      for (const m of catalogDeletes) succeededIds.push(m.id);
    } catch {
      for (const m of catalogDeletes) {
        try {
          await executeMutation(m);
          succeededIds.push(m.id);
        } catch {
          // Keep failed mutation for next retry
        }
      }
    }
  }

  for (const mut of others) {
    try {
      await executeMutation(mut);
      succeededIds.push(mut.id);
    } catch {
      // Keep failed mutation for next retry
    }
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

  const [itemsSnap, sysCollectionSnap, reviewsSnap] = await Promise.all([
    getDocs(query(collection(db, 'sessions', sessionId, 'items'), limit(1500))),
    getDocs(query(collection(db, 'sessions', sessionId, 'system'), limit(105))),
    includeReviews
      ? getDocs(query(collection(db, 'sessions', sessionId, 'review'), limit(1500))).catch(
          () => null
        )
      : Promise.resolve(null),
  ]);

  const items: CountedItem[] = [];
  itemsSnap.forEach((docSnap) => {
    const d = docSnap.data();
    items.push({
      id: String(d.id || docSnap.id),
      sessionId: String(d.sessionId || sessionId),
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
      updatedAt: Number(d.clientUpdatedAt || Date.now()),
    });
  });

  let systemFileName = '';
  let systemStock: SystemStockItem[] = [];
  const userSystemStocks: Record<string, UserSystemStockDataset> = {};

  sysCollectionSnap.forEach((docSnap) => {
    const d = docSnap.data();
    const fname = String(d.systemFileName || '');
    const uploadedAtMs =
      typeof d.uploadedAtMs === 'number' ? d.uploadedAtMs : undefined;
    let parsedItems: SystemStockItem[] = [];
    try {
      const parsed = JSON.parse(String(d.itemsJson || '[]')) as SystemStockItem[];
      if (Array.isArray(parsed)) parsedItems = parsed;
    } catch {
      parsedItems = [];
    }

    if (docSnap.id === 'baseline') {
      systemFileName = fname;
      systemStock = parsedItems;
    } else if (docSnap.id.startsWith('user_') || d.targetUserId) {
      const targetUid =
        typeof d.targetUserId === 'string' && d.targetUserId.trim()
          ? d.targetUserId.trim()
          : docSnap.id.replace(/^user_/, '');
      if (targetUid && (parsedItems.length > 0 || fname)) {
        userSystemStocks[targetUid] = {
          fileName: fname,
          items: parsedItems,
          ...(uploadedAtMs !== undefined ? { uploadedAtMs } : {}),
        };
      }
    }
  });

  const reviews: Record<string, ComparisonReview> = {};
  if (reviewsSnap) {
    reviewsSnap.forEach((docSnap) => {
      const d = docSnap.data();
      const rowKey = String(d.rowKey || '');
      if (!rowKey) return;
      reviews[rowKey] = {
        rowKey,
        sessionId: String(d.sessionId || sessionId),
        matched: Boolean(d.matched),
        matchedByName: typeof d.matchedByName === 'string' ? d.matchedByName : '',
        matchedAt: typeof d.matchedAtMs === 'number' ? d.matchedAtMs : undefined,
        notes: typeof d.notes === 'string' ? d.notes : '',
        updatedAt: Number(d.clientUpdatedAt || Date.now()),
      };
    });
  }

  return { items, systemFileName, systemStock, userSystemStocks, reviews };
}
