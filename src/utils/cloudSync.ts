import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AppUser,
  CatalogItem,
  CountedItem,
  OwnerInvite,
  ProductCategory,
  StocktakeSession,
  SystemStockItem,
  UserRole,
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
  getPendingOutbox,
  removeOutboxMutations,
} from './syncOutbox';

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
          barcode: String(d.barcode || ''),
          name: String(d.name || ''),
          category: String(d.category || 'other'),
          shelf: typeof d.shelf === 'string' ? d.shelf : '',
          expiryDate: String(d.expiryDate || ''),
          batchNumber: typeof d.batchNumber === 'string' ? d.batchNumber : '',
          quantity: Number(d.quantity || 1),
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

export function subscribeToSessionSystemStock(
  sessionId: string,
  onUpdate: (data: { fileName: string; items: SystemStockItem[] }) => void
): () => void {
  if (!auth.currentUser || !sessionId) return () => {};
  const path = `sessions/${sessionId}/system/baseline`;
  return onSnapshot(
    doc(db, 'sessions', sessionId, 'system', 'baseline'),
    (docSnap) => {
      if (!docSnap.exists()) {
        onUpdate({ fileName: '', items: [] });
        return;
      }
      const d = docSnap.data();
      try {
        const parsed = JSON.parse(String(d.itemsJson || '[]')) as SystemStockItem[];
        onUpdate({
          fileName: String(d.systemFileName || ''),
          items: Array.isArray(parsed) ? parsed : [],
        });
      } catch {
        onUpdate({ fileName: String(d.systemFileName || ''), items: [] });
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Logged
      }
    }
  );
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
  onUpdate: (items: CatalogItem[]) => void
): () => void {
  if (!auth.currentUser) return () => {};
  const path = 'catalogItems';
  return onSnapshot(
    query(collection(db, path), limit(2500)),
    (snap) => {
      const rows: CatalogItem[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        rows.push({
          barcode: String(d.barcode || ''),
          gtin14: typeof d.gtin14 === 'string' ? d.gtin14 : '',
          nameAr: String(d.nameAr || ''),
          nameEn: String(d.nameEn || ''),
          category: String(d.category || 'other'),
          shelf: typeof d.shelf === 'string' ? d.shelf : '',
          source: d.source === 'learned' ? 'learned' : 'imported',
          updatedAt: Number(d.clientUpdatedAt || Date.now()),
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

// --- Direct Mutations + Outbox Flush ---

async function writeSessionToCloud(session: StocktakeSession): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const sessionId = sanitizeFirestoreId(session.id);
  const ref = doc(db, 'sessions', sessionId);
  const existing = await getDoc(ref);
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
    name: (item.name || '').slice(0, 200),
    category: (item.category || 'other').slice(0, 80),
    shelf: (item.shelf || '').slice(0, 80),
    expiryDate: (item.expiryDate || '').slice(0, 20),
    batchNumber: (item.batchNumber || '').slice(0, 80),
    quantity: Math.min(1000000, Math.max(1, Math.round(item.quantity || 1))),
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
  items: SystemStockItem[]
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
    updatedByUid: sanitizeFirestoreId(uid),
    updatedAt: serverTimestamp(),
  });
}

async function writeCatalogToCloud(item: CatalogItem): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const docId = catalogDocIdForBarcode(item.barcode);
  const nameAr = (item.nameAr || item.nameEn || item.barcode).slice(0, 200);
  const nameEn = (item.nameEn || item.nameAr || item.barcode).slice(0, 200);

  await setDoc(doc(db, 'catalogItems', docId), {
    barcode: item.barcode.slice(0, 128),
    gtin14: (item.gtin14 || '').slice(0, 32),
    nameAr,
    nameEn,
    category: (item.category || 'other').slice(0, 80),
    shelf: (item.shelf || '').slice(0, 80),
    source: item.source === 'learned' ? 'learned' : 'imported',
    updatedByUid: sanitizeFirestoreId(uid),
    clientUpdatedAt: item.updatedAt || Date.now(),
    updatedAt: serverTimestamp(),
  });
}

async function writeTeamAccountToCloud(account: AppUser): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const accountId = sanitizeFirestoreId(account.id);
  const ref = doc(db, 'teamAccounts', accountId);
  const existing = await getDoc(ref);
  await setDoc(ref, {
    id: accountId,
    name: account.name.slice(0, 100),
    role: account.role === 'owner' ? 'owner' : 'counter',
    pin: account.pin.slice(0, 64),
    isActive: Boolean(account.isActive),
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
      };
      await writeSystemStockToCloud(p.sessionId, p.fileName, p.items);
      return;
    }
    case 'upsert-catalog':
      await writeCatalogToCloud(mutation.payload as CatalogItem);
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
  for (const mut of pending) {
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
