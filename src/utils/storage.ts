import { BUILTIN_CATEGORIES } from '../data/categories';
import {
  AppTab,
  AppUser,
  CountedItem,
  Locale,
  OutboxMutation,
  ProductCategory,
  StocktakeSession,
  SystemStockItem,
  ThemeMode,
} from '../types/stocktaking';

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
  outbox: 'elite_stock_sync_outbox',
} as const;

export const DEFAULT_TEAM_ACCOUNTS: AppUser[] = [
  {
    id: 'team_counter_1',
    name: 'أحمد',
    role: 'counter',
    pin: '1111',
    isActive: true,
    createdAt: 1765500000000,
  },
  {
    id: 'team_counter_2',
    name: 'سارة',
    role: 'counter',
    pin: '2222',
    isActive: true,
    createdAt: 1765500000000,
  },
];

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
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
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
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_TEAM_ACCOUNTS;
  } catch {
    return DEFAULT_TEAM_ACCOUNTS;
  }
}

export function saveTeamAccounts(accounts: AppUser[]): void {
  safeSetJson(STORAGE_KEYS.teamAccounts, accounts);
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
}

export function removeSessionStorage(sessionId: string): void {
  if (!sessionId) return;
  try {
    localStorage.removeItem(`${STORAGE_KEYS.countedItemsPrefix}${sessionId}`);
    localStorage.removeItem(`${STORAGE_KEYS.systemStockPrefix}${sessionId}`);
  } catch {
    // Ignore
  }
}

export function loadSessionSystemStock(sessionId: string): {
  fileName: string;
  items: SystemStockItem[];
} {
  if (!sessionId) return { fileName: '', items: [] };
  try {
    const data = safeParseJson<{ fileName: string; items: SystemStockItem[] }>(
      localStorage.getItem(`${STORAGE_KEYS.systemStockPrefix}${sessionId}`),
      { fileName: '', items: [] }
    );
    return {
      fileName: data.fileName || '',
      items: Array.isArray(data.items) ? data.items : [],
    };
  } catch {
    return { fileName: '', items: [] };
  }
}

export function saveSessionSystemStock(
  sessionId: string,
  fileName: string,
  items: SystemStockItem[]
): void {
  if (!sessionId) return;
  safeSetJson(`${STORAGE_KEYS.systemStockPrefix}${sessionId}`, {
    fileName,
    items,
  });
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
