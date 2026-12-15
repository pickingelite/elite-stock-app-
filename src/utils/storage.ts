import { BUILTIN_CATEGORIES } from '../data/categories';
import {
  AppTab,
  AppUser,
  ComparisonReview,
  CountedItem,
  Locale,
  OutboxMutation,
  OwnerInvite,
  ProductCategory,
  StocktakeNotification,
  StocktakeSession,
  SystemStockItem,
  ThemeMode,
  UserSystemStockDataset,
} from '../types/stocktaking';
import {
  loadSessionItemsIdb,
  loadSessionReviewsIdb,
  loadSessionSystemStockIdb,
  loadSessionUserSystemStocksIdb,
  removeSessionIdb,
  saveSessionItemsIdb,
  saveSessionReviewsIdb,
  saveSessionSystemStockIdb,
  saveSessionUserSystemStocksIdb,
} from './sessionDb';

const STORAGE_KEYS = {
  locale: 'elite_stock_lang',
  theme: 'elite_stock_theme',
  activeTab: 'elite_stock_active_tab',
  currentUser: 'elite_stock_current_user',
  deviceUid: 'elite_stock_device_uid',
  teamAccounts: 'elite_stock_team_accounts',
  categories: 'elite_stock_categories',
  sessions: 'elite_stock_sessions',
  activeSessionId: 'elite_stock_active_session_id',
  countedItemsPrefix: 'elite_stock_items_',
  systemStockPrefix: 'elite_stock_system_',
  userSystemStockPrefix: 'elite_stock_user_system_',
  sessionReviewsPrefix: 'elite_stock_reviews_',
  batchCompletedPrefix: 'elite_stock_batch_done_',
  stocktakeNotifications: 'elite_stock_notifications',
  outbox: 'elite_stock_sync_outbox',
  cachedOwnerInvites: 'elite_stock_cached_invites_v1',
  catalogMeta: 'elite_stock_catalog_meta_v1',
} as const;

export const DEFAULT_TEAM_ACCOUNTS: AppUser[] = [];

export function isLegacyDemoAccount(acc: Partial<AppUser> | null | undefined): boolean {
  if (!acc) return false;
  const id = String(acc.id || '').trim();
  const name = String(acc.name || '').trim();
  const pin = String(acc.pin || '').trim();
  if (id === 'team_counter_1' && name === 'أحمد' && pin === '1111') return true;
  if (id === 'team_counter_2' && name === 'سارة' && pin === '2222') return true;
  return false;
}

export function stripLegacyDemoAccounts(accounts: AppUser[]): AppUser[] {
  return accounts.filter((acc) => !isLegacyDemoAccount(acc));
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeSetJson(key: string, value: unknown): void {
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length > 900_000) {
      localStorage.removeItem(key);
      return;
    }
    localStorage.setItem(key, serialized);
  } catch {
    // Ignore quota errors (IndexedDB holds full datasets)
  }
}

export function loadLocale(): Locale {
  try {
    return localStorage.getItem(STORAGE_KEYS.locale) === 'en' ? 'en' : 'ar';
  } catch {
    return 'ar';
  }
}

export function saveLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEYS.locale, locale);
  } catch {
    // Ignore
  }
}

export function loadTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(STORAGE_KEYS.theme);
    if (val === 'dark' || val === 'light') return val;
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // Ignore
  }
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(STORAGE_KEYS.theme, theme);
  } catch {
    // Ignore
  }
}

export function loadActiveTab(): AppTab {
  try {
    const val = localStorage.getItem(STORAGE_KEYS.activeTab);
    if (val === 'comparison' || val === 'owner') return val;
  } catch {
    // Ignore
  }
  return 'quick-count';
}

export function saveActiveTab(tab: AppTab): void {
  try {
    localStorage.setItem(STORAGE_KEYS.activeTab, tab);
  } catch {
    // Ignore
  }
}

export function getOrCreateDeviceUid(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEYS.deviceUid);
    if (existing && /^[a-zA-Z0-9_-]{4,128}$/.test(existing)) return existing;
    const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(STORAGE_KEYS.deviceUid, created);
    return created;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

export function loadCurrentUser(): AppUser | null {
  try {
    return safeParseJson<AppUser | null>(localStorage.getItem(STORAGE_KEYS.currentUser), null);
  } catch {
    return null;
  }
}

export function saveCurrentUser(user: AppUser | null): void {
  try {
    if (!user) {
      localStorage.removeItem(STORAGE_KEYS.currentUser);
    } else {
      localStorage.setItem(STORAGE_KEYS.currentUser, JSON.stringify(user));
    }
  } catch {
    // Ignore
  }
}

export function loadTeamAccounts(): AppUser[] {
  try {
    const parsed = safeParseJson<AppUser[]>(localStorage.getItem(STORAGE_KEYS.teamAccounts), []);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return stripLegacyDemoAccounts(parsed);
    }
    return DEFAULT_TEAM_ACCOUNTS;
  } catch {
    return DEFAULT_TEAM_ACCOUNTS;
  }
}

export function saveTeamAccounts(accounts: AppUser[]): void {
  safeSetJson(STORAGE_KEYS.teamAccounts, stripLegacyDemoAccounts(accounts));
}

export function loadCachedOwnerInvites(): OwnerInvite[] {
  try {
    const parsed = safeParseJson<OwnerInvite[]>(
      localStorage.getItem(STORAGE_KEYS.cachedOwnerInvites),
      []
    );
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCachedOwnerInvites(invites: OwnerInvite[]): void {
  safeSetJson(STORAGE_KEYS.cachedOwnerInvites, invites);
}

export interface CatalogLockMeta {
  fileName: string;
  itemCount: number;
  lockedAtMs: number;
}

export function loadCatalogMeta(): CatalogLockMeta | null {
  try {
    const parsed = safeParseJson<CatalogLockMeta | null>(
      localStorage.getItem(STORAGE_KEYS.catalogMeta),
      null
    );
    if (parsed && typeof parsed.fileName === 'string' && parsed.fileName.trim()) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCatalogMeta(meta: CatalogLockMeta | null): void {
  try {
    if (!meta) {
      localStorage.removeItem(STORAGE_KEYS.catalogMeta);
    } else {
      localStorage.setItem(STORAGE_KEYS.catalogMeta, JSON.stringify(meta));
    }
  } catch {
    // Ignore
  }
}

export function loadCategories(): ProductCategory[] {
  try {
    const parsed = safeParseJson<ProductCategory[]>(
      localStorage.getItem(STORAGE_KEYS.categories),
      []
    );
    if (Array.isArray(parsed) && parsed.length > 0) {
      const map = new Map<string, ProductCategory>();
      for (const c of BUILTIN_CATEGORIES) map.set(c.id, c);
      for (const c of parsed) map.set(c.id, c);
      return Array.from(map.values());
    }
  } catch {
    // Ignore
  }
  return BUILTIN_CATEGORIES;
}

export function saveCategories(categories: ProductCategory[]): void {
  safeSetJson(STORAGE_KEYS.categories, categories);
}

export function loadSessions(): StocktakeSession[] {
  try {
    const list = safeParseJson<StocktakeSession[]>(
      localStorage.getItem(STORAGE_KEYS.sessions),
      []
    );
    const now = Date.now();
    return Array.isArray(list)
      ? list.filter((s) => !(s.status === 'archived' && s.expiresAt && s.expiresAt < now))
      : [];
  } catch {
    return [];
  }
}

export function saveSessions(sessions: StocktakeSession[]): void {
  safeSetJson(STORAGE_KEYS.sessions, sessions);
}

export function loadActiveSessionId(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.activeSessionId) ?? '';
  } catch {
    return '';
  }
}

export function saveActiveSessionId(sessionId: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.activeSessionId, sessionId);
  } catch {
    // Ignore
  }
}

export function loadSessionItems(sessionId: string): CountedItem[] {
  if (!sessionId) return [];
  try {
    const list = safeParseJson<CountedItem[]>(
      localStorage.getItem(`${STORAGE_KEYS.countedItemsPrefix}${sessionId}`),
      []
    );
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveSessionItems(sessionId: string, items: CountedItem[]): void {
  if (!sessionId) return;
  safeSetJson(`${STORAGE_KEYS.countedItemsPrefix}${sessionId}`, items);
  void saveSessionItemsIdb(sessionId, items);
}

export async function loadSessionItemsOfflineAsync(sessionId: string): Promise<CountedItem[]> {
  if (!sessionId) return [];
  const idb = await loadSessionItemsIdb(sessionId);
  if (idb) return idb;
  return loadSessionItems(sessionId);
}

export function removeSessionStorage(sessionId: string): void {
  if (!sessionId) return;
  void removeSessionIdb(sessionId);
  try {
    localStorage.removeItem(`${STORAGE_KEYS.countedItemsPrefix}${sessionId}`);
    localStorage.removeItem(`${STORAGE_KEYS.systemStockPrefix}${sessionId}`);
    localStorage.removeItem(`${STORAGE_KEYS.userSystemStockPrefix}${sessionId}`);
    localStorage.removeItem(`${STORAGE_KEYS.sessionReviewsPrefix}${sessionId}`);
    const batchPrefix = `${STORAGE_KEYS.batchCompletedPrefix}${sessionId}_`;
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(batchPrefix)) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore
  }
}

export function loadBatchCompletedAt(sessionId: string, userId: string): number | null {
  if (!sessionId || !userId) return null;
  try {
    const raw = localStorage.getItem(`${STORAGE_KEYS.batchCompletedPrefix}${sessionId}_${userId}`);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function saveBatchCompletedAt(
  sessionId: string,
  userId: string,
  completedAtMs: number | null
): void {
  if (!sessionId || !userId) return;
  const key = `${STORAGE_KEYS.batchCompletedPrefix}${sessionId}_${userId}`;
  try {
    if (completedAtMs && completedAtMs > 0) {
      localStorage.setItem(key, String(completedAtMs));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }
}

export function loadSessionSystemStock(sessionId: string): {
  fileName: string;
  items: SystemStockItem[];
  uploadedAtMs?: number;
} {
  if (!sessionId) return { fileName: '', items: [] };
  try {
    const data = safeParseJson<{
      fileName: string;
      items: SystemStockItem[];
      uploadedAtMs?: number;
    }>(
      localStorage.getItem(`${STORAGE_KEYS.systemStockPrefix}${sessionId}`),
      { fileName: '', items: [] }
    );
    return {
      fileName: data.fileName || '',
      items: Array.isArray(data.items) ? data.items : [],
      ...(typeof data.uploadedAtMs === 'number' ? { uploadedAtMs: data.uploadedAtMs } : {}),
    };
  } catch {
    return { fileName: '', items: [] };
  }
}

export function saveSessionSystemStock(
  sessionId: string,
  fileName: string,
  items: SystemStockItem[],
  uploadedAtMs?: number
): void {
  if (!sessionId) return;
  safeSetJson(`${STORAGE_KEYS.systemStockPrefix}${sessionId}`, {
    fileName,
    items,
    ...(typeof uploadedAtMs === 'number' ? { uploadedAtMs } : {}),
  });
  void saveSessionSystemStockIdb(sessionId, fileName, items, uploadedAtMs);
}

export async function loadSessionSystemStockOfflineAsync(sessionId: string): Promise<{
  fileName: string;
  items: SystemStockItem[];
  uploadedAtMs?: number;
}> {
  if (!sessionId) return { fileName: '', items: [] };
  const idb = await loadSessionSystemStockIdb(sessionId);
  if (idb) return idb;
  return loadSessionSystemStock(sessionId);
}

export function loadSessionUserSystemStocks(
  sessionId: string
): Record<string, UserSystemStockDataset> {
  if (!sessionId) return {};
  try {
    const raw = safeParseJson<Record<string, UserSystemStockDataset>>(
      localStorage.getItem(`${STORAGE_KEYS.userSystemStockPrefix}${sessionId}`),
      {}
    );
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, UserSystemStockDataset> = {};
    for (const [uid, ds] of Object.entries(raw)) {
      if (ds && Array.isArray(ds.items)) {
        out[uid] = {
          fileName: ds.fileName || '',
          items: ds.items,
          ...(typeof ds.uploadedAtMs === 'number' ? { uploadedAtMs: ds.uploadedAtMs } : {}),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSessionUserSystemStocks(
  sessionId: string,
  map: Record<string, UserSystemStockDataset>
): void {
  if (!sessionId) return;
  safeSetJson(`${STORAGE_KEYS.userSystemStockPrefix}${sessionId}`, map);
  void saveSessionUserSystemStocksIdb(sessionId, map);
}

export async function loadSessionUserSystemStocksOfflineAsync(
  sessionId: string
): Promise<Record<string, UserSystemStockDataset>> {
  if (!sessionId) return {};
  const idb = await loadSessionUserSystemStocksIdb(sessionId);
  if (idb) return idb;
  return loadSessionUserSystemStocks(sessionId);
}

export function loadSessionReviews(
  sessionId: string
): Record<string, ComparisonReview> {
  if (!sessionId) return {};
  try {
    const raw = safeParseJson<Record<string, ComparisonReview>>(
      localStorage.getItem(`${STORAGE_KEYS.sessionReviewsPrefix}${sessionId}`),
      {}
    );
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

export function saveSessionReviews(
  sessionId: string,
  reviews: Record<string, ComparisonReview>
): void {
  if (!sessionId) return;
  safeSetJson(`${STORAGE_KEYS.sessionReviewsPrefix}${sessionId}`, reviews);
  void saveSessionReviewsIdb(sessionId, reviews);
}

export async function loadSessionReviewsOfflineAsync(
  sessionId: string
): Promise<Record<string, ComparisonReview>> {
  if (!sessionId) return {};
  const idb = await loadSessionReviewsIdb(sessionId);
  if (idb) return idb;
  return loadSessionReviews(sessionId);
}

export function loadStocktakeNotifications(): StocktakeNotification[] {
  try {
    const list = safeParseJson<StocktakeNotification[]>(
      localStorage.getItem(STORAGE_KEYS.stocktakeNotifications),
      []
    );
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveStocktakeNotifications(list: StocktakeNotification[]): void {
  safeSetJson(STORAGE_KEYS.stocktakeNotifications, list.slice(0, 120));
}

export function loadOutbox(): OutboxMutation[] {
  try {
    const list = safeParseJson<OutboxMutation[]>(
      localStorage.getItem(STORAGE_KEYS.outbox),
      []
    );
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveOutbox(mutations: OutboxMutation[]): void {
  safeSetJson(STORAGE_KEYS.outbox, mutations);
}
