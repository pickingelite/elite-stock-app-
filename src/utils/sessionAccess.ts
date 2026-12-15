import {
  AppUser,
  StocktakeSession,
  SystemStockItem,
  UserLocationMode,
  UserSystemStockDataset,
} from '../types/stocktaking';
import { expandBarcodeCandidates } from './gs1';
import { inviteDocIdForEmail } from './cloudSync';

export function extractUniqueShelves(items: SystemStockItem[]): string[] {
  const seen = new Map<string, string>();
  for (const item of items) {
    const clean = (item.shelf || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, clean);
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );
}

export function resolveUserAssignedShelves(
  user: AppUser | null,
  session: StocktakeSession | null,
  teamAccounts: AppUser[]
): { locationMode: UserLocationMode; shelves: string[] } {
  if (!user || user.role === 'owner') {
    return { locationMode: 'unrestricted', shelves: [] };
  }

  const liveAcc = teamAccounts.find((a) => a.id === user.id) ?? user;
  const sessionBoundShelves =
    session?.userShelfMap && Array.isArray(session.userShelfMap[user.id])
      ? session.userShelfMap[user.id].map((s) => s.trim()).filter(Boolean)
      : [];

  const accountShelves = Array.isArray(liveAcc.assignedShelves)
    ? liveAcc.assignedShelves.map((s) => s.trim()).filter(Boolean)
    : [];

  const mode: UserLocationMode =
    liveAcc.locationMode === 'restricted' || sessionBoundShelves.length > 0
      ? 'restricted'
      : 'unrestricted';

  if (mode === 'unrestricted') {
    return { locationMode: 'unrestricted', shelves: [] };
  }

  const merged = sessionBoundShelves.length > 0 ? sessionBoundShelves : accountShelves;
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const s of merged) {
    const k = s.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      deduped.push(s);
    }
  }
  return { locationMode: 'restricted', shelves: deduped };
}

export function resolveUserDedicatedStock(
  user: AppUser | null,
  userSystemStocks?: Record<string, UserSystemStockDataset>
): UserSystemStockDataset | null {
  if (!user || user.role === 'owner' || !userSystemStocks) return null;
  const direct = userSystemStocks[user.id];
  if (direct && Array.isArray(direct.items) && direct.items.length > 0) {
    return direct;
  }
  const emailLower = user.email?.trim().toLowerCase() || '';
  if (emailLower) {
    const inviteHit = userSystemStocks[inviteDocIdForEmail(emailLower)];
    if (inviteHit && Array.isArray(inviteHit.items) && inviteHit.items.length > 0) {
      return inviteHit;
    }
  }
  return null;
}

export function mergeSessionSystemStocks(
  baseline: SystemStockItem[],
  userSystemStocks?: Record<string, UserSystemStockDataset>
): SystemStockItem[] {
  const normPart = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const makeKey = (item: Pick<SystemStockItem, 'barcode' | 'actualLocation' | 'traxLocation' | 'shelf' | 'bin' | 'pn' | 'sn'>) =>
    [
      item.barcode.trim(),
      normPart(item.actualLocation || ''),
      normPart(item.traxLocation || ''),
      normPart(item.bin || item.shelf || ''),
      normPart(item.pn || ''),
      normPart(item.sn || ''),
    ].join('::');

  const cloneWithTrimmed = (item: SystemStockItem, qty: number): SystemStockItem => ({
    ...item,
    barcode: item.barcode.trim(),
    name: item.name || '',
    shelf: (item.shelf || item.bin || item.traxLocation || item.actualLocation || '').trim(),
    category: item.category || '',
    systemQty: qty,
  });

  const baselineMap = new Map<string, SystemStockItem>();
  const baselineByBarcode = new Map<string, SystemStockItem[]>();

  for (const item of baseline || []) {
    const code = item.barcode.trim();
    if (!code) continue;
    const key = makeKey(item);
    const existing = baselineMap.get(key);
    if (!existing) {
      const created = cloneWithTrimmed(item, Number(item.systemQty) || 0);
      baselineMap.set(key, created);
      for (const cand of expandBarcodeCandidates(code)) {
        const list = baselineByBarcode.get(cand);
        if (list) list.push(created);
        else baselineByBarcode.set(cand, [created]);
      }
    } else {
      existing.systemQty += Number(item.systemQty) || 0;
      if (existing.allQty !== undefined) existing.allQty = existing.systemQty;
      if (!existing.name && item.name) existing.name = item.name;
      if (!existing.category && item.category) existing.category = item.category;
      if (!existing.actualCategory && item.actualCategory) existing.actualCategory = item.actualCategory;
      if (!existing.imageUrl && item.imageUrl) existing.imageUrl = item.imageUrl;
    }
  }

  const userEntries = Object.values(userSystemStocks || {});
  if (userEntries.length === 0) {
    return Array.from(baselineMap.values());
  }

  const perUserMerged = new Map<string, SystemStockItem>();
  for (const ds of userEntries) {
    if (!ds || !Array.isArray(ds.items)) continue;
    for (const item of ds.items) {
      const code = item.barcode.trim();
      if (!code) continue;
      const key = makeKey(item);
      const existing = perUserMerged.get(key);
      const qty = Number(item.systemQty) || 0;
      if (!existing) {
        perUserMerged.set(key, cloneWithTrimmed(item, qty));
      } else {
        existing.systemQty = Math.max(existing.systemQty, qty);
        if (!existing.name && item.name) existing.name = item.name;
        if (!existing.category && item.category) existing.category = item.category;
        if (!existing.actualCategory && item.actualCategory) existing.actualCategory = item.actualCategory;
        if (!existing.imageUrl && item.imageUrl) existing.imageUrl = item.imageUrl;
      }
    }
  }

  const perUserBarcodeCounts = new Map<string, number>();
  for (const uItem of perUserMerged.values()) {
    const code = uItem.barcode.trim();
    perUserBarcodeCounts.set(code, (perUserBarcodeCounts.get(code) || 0) + 1);
  }

  for (const [key, uItem] of perUserMerged.entries()) {
    const baseHit = baselineMap.get(key);
    if (baseHit) {
      if (!baseHit.name && uItem.name) baseHit.name = uItem.name;
      if (!baseHit.category && uItem.category) baseHit.category = uItem.category;
      if (!baseHit.actualCategory && uItem.actualCategory) baseHit.actualCategory = uItem.actualCategory;
      if (!baseHit.actualLocation && uItem.actualLocation) baseHit.actualLocation = uItem.actualLocation;
      if (!baseHit.traxLocation && uItem.traxLocation) baseHit.traxLocation = uItem.traxLocation;
      if (!baseHit.bin && uItem.bin) baseHit.bin = uItem.bin;
      continue;
    }

    // Check if authoritative baseline already has an entry for this barcode
    const matchingBaseList =
      baselineByBarcode.get(uItem.barcode.trim()) ??
      expandBarcodeCandidates(uItem.barcode.trim())
        .map((c) => baselineByBarcode.get(c))
        .find((arr) => arr && arr.length > 0);

    if (matchingBaseList && matchingBaseList.length > 0) {
      const userCountForBarcode = perUserBarcodeCounts.get(uItem.barcode.trim()) || 0;
      if (
        matchingBaseList.length === 1 &&
        !matchingBaseList[0].shelf &&
        uItem.shelf &&
        ((Number(uItem.systemQty) || 0) === 0 || userCountForBarcode === 1)
      ) {
        const oldKey = makeKey(matchingBaseList[0]);
        baselineMap.delete(oldKey);
        matchingBaseList[0].shelf = uItem.shelf;
        if (!matchingBaseList[0].name && uItem.name) matchingBaseList[0].name = uItem.name;
        if (!matchingBaseList[0].category && uItem.category) matchingBaseList[0].category = uItem.category;
        if (!matchingBaseList[0].actualCategory && uItem.actualCategory) matchingBaseList[0].actualCategory = uItem.actualCategory;
        if (!matchingBaseList[0].actualLocation && uItem.actualLocation) matchingBaseList[0].actualLocation = uItem.actualLocation;
        if (!matchingBaseList[0].traxLocation && uItem.traxLocation) matchingBaseList[0].traxLocation = uItem.traxLocation;
        if (!matchingBaseList[0].bin && uItem.bin) matchingBaseList[0].bin = uItem.bin;
        baselineMap.set(makeKey(matchingBaseList[0]), matchingBaseList[0]);
        continue;
      }
      if ((Number(uItem.systemQty) || 0) === 0) {
        continue;
      }
    }

    baselineMap.set(key, uItem);
  }

  return Array.from(baselineMap.values());
}

export function isUserAssignedToSession(
  user: AppUser | null,
  session: StocktakeSession
): boolean {
  if (!user) return false;
  if (user.role === 'owner') return true;
  if (session.status !== 'active') return false;

  // Users created specifically inside a session belong strictly to that session
  if (user.sessionId && user.sessionId.trim()) {
    return user.sessionId.trim() === session.id;
  }

  const assignedIds = Array.isArray(session.assignedUserIds)
    ? session.assignedUserIds
    : [];
  const assignedNames = Array.isArray(session.assignedUserNames)
    ? session.assignedUserNames
    : [];

  if (assignedIds.length === 0 && assignedNames.length === 0) {
    return false;
  }

  if (assignedIds.includes(user.id)) return true;
  const emailLower = user.email?.trim().toLowerCase() || '';
  if (emailLower && assignedIds.includes(inviteDocIdForEmail(emailLower))) {
    return true;
  }

  const nameLower = user.name.trim().toLowerCase();
  if (nameLower && assignedNames.some((n) => n.trim().toLowerCase() === nameLower)) {
    return true;
  }
  if (emailLower && assignedNames.some((n) => n.trim().toLowerCase() === emailLower)) {
    return true;
  }
  return false;
}

export function findMatchingTeamAccount(
  teamAccounts: AppUser[],
  usernameInput: string,
  pinInput: string
): { matched: AppUser | null; reason: 'empty' | 'not-found' | 'inactive' | 'ok' } {
  const cleanPin = pinInput.trim();
  const cleanName = usernameInput.trim().toLowerCase();
  if (!cleanPin) return { matched: null, reason: 'empty' };

  const candidates = teamAccounts.filter((acc) => {
    if (acc.pin.trim() !== cleanPin) return false;
    if (!cleanName) return true;
    return acc.name.trim().toLowerCase() === cleanName;
  });

  if (candidates.length === 0) {
    return { matched: null, reason: 'not-found' };
  }

  // If username was omitted and multiple accounts share the exact same PIN,
  // require username to avoid leaking or entering the wrong user's assigned session.
  const activeCandidates = candidates.filter((acc) => acc.isActive);
  if (!cleanName && activeCandidates.length > 1) {
    return { matched: null, reason: 'not-found' };
  }

  const chosen = activeCandidates[0] ?? candidates[0];
  if (!chosen.isActive) {
    return { matched: chosen, reason: 'inactive' };
  }
  return { matched: chosen, reason: 'ok' };
}

export function isSessionCompletedForUser(
  user: AppUser | null,
  session: StocktakeSession,
  localCompletedAtMs?: number | null
): boolean {
  if (!user || user.role !== 'counter') return false;
  const map = session.completedByUserMap;
  if (map && typeof map === 'object') {
    const directTs = Number(map[user.id] || 0);
    if (Number.isFinite(directTs) && directTs > 0) return true;
    const emailLower = user.email?.trim().toLowerCase() || '';
    if (emailLower) {
      const inviteTs = Number(map[inviteDocIdForEmail(emailLower)] || 0);
      if (Number.isFinite(inviteTs) && inviteTs > 0) return true;
    }
  }
  if (typeof localCompletedAtMs === 'number' && localCompletedAtMs > 0) {
    return true;
  }
  return false;
}
