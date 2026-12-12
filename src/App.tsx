import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { AppHeader } from './components/AppHeader';
import { ComparisonTab } from './components/ComparisonTab';
import { LoginScreen } from './components/LoginScreen';
import { OwnerDashboard } from './components/OwnerDashboard';
import { QuickCountTab } from './components/QuickCountTab';
import { BUILTIN_CATEGORIES } from './data/categories';
import { STOCKTAKING_STRINGS } from './data/stocktakingStrings';
import {
  AppTab,
  AppUser,
  CatalogItem,
  CountedItem,
  Locale,
  OwnerInvite,
  ProductCategory,
  StocktakeSession,
  SyncStatus,
  SystemStockItem,
  ThemeMode,
  UnknownItemMode,
  UserRole,
} from './types/stocktaking';
import { ensurePreloadedCatalogSeeded, upsertCatalogItems } from './utils/catalogDb';
import {
  deleteOwnerInviteCloud,
  flushPendingOutbox,
  subscribeToCatalogItems,
  subscribeToCategories,
  subscribeToOwnerInvites,
  subscribeToSessionItems,
  subscribeToSessions,
  subscribeToSessionSystemStock,
  subscribeToTeamAccounts,
  syncOrQueueMutation,
  upsertOwnerInviteCloud,
} from './utils/cloudSync';
import {
  auth,
  ensureAnonymousFirebaseAuth,
  signOutFirebase,
  testConnection,
} from './utils/firebase';
import {
  loadActiveSessionId,
  loadActiveTab,
  loadCategories,
  loadCurrentUser,
  loadLocale,
  loadSessionItems,
  loadSessions,
  loadSessionSystemStock,
  loadTeamAccounts,
  loadTheme,
  removeSessionStorage,
  saveActiveSessionId,
  saveActiveTab,
  saveCategories,
  saveCurrentUser,
  saveLocale,
  saveSessionItems,
  saveSessions,
  saveSessionSystemStock,
  saveTeamAccounts,
  saveTheme,
} from './utils/storage';
import { getPendingOutbox } from './utils/syncOutbox';

interface ToastState {
  id: number;
  message: string;
  variant: 'success' | 'error' | 'info';
}

export default function App() {
  const [locale, setLocale] = useState<Locale>(() => loadLocale());
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [activeTab, setActiveTab] = useState<AppTab>(() => loadActiveTab());
  const [currentUser, setCurrentUser] = useState<AppUser | null>(() => loadCurrentUser());

  const [teamAccounts, setTeamAccounts] = useState<AppUser[]>(() => loadTeamAccounts());
  const [ownerInvites, setOwnerInvites] = useState<OwnerInvite[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>(() => loadCategories());
  const [sessions, setSessions] = useState<StocktakeSession[]>(() => loadSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(() =>
    loadActiveSessionId()
  );

  const [countedItems, setCountedItems] = useState<CountedItem[]>(() =>
    loadSessionItems(loadActiveSessionId())
  );
  const [systemStock, setSystemStock] = useState<SystemStockItem[]>(
    () => loadSessionSystemStock(loadActiveSessionId()).items
  );
  const [systemFileName, setSystemFileName] = useState<string>(
    () => loadSessionSystemStock(loadActiveSessionId()).fileName
  );

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [authUid, setAuthUid] = useState<string | null>(() => auth.currentUser?.uid ?? null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
  const [pendingCount, setPendingCount] = useState<number>(() => getPendingOutbox().length);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);

  const strings = STOCKTAKING_STRINGS[locale];

  const notify = useCallback(
    (message: string, variant: 'success' | 'error' | 'info' = 'info') => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      setToast({ id: Date.now(), message, variant });
      toastTimer.current = window.setTimeout(() => setToast(null), 3400);
    },
    []
  );

  // Boot tasks: test Firestore connection, seed preloaded catalog, sync HTML lang/dir/theme
  useEffect(() => {
    void testConnection();
    void ensurePreloadedCatalogSeeded();
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    document.title = `${strings.appName} | Elite Stock`;
    saveLocale(locale);
  }, [locale, strings.appName]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    saveTheme(theme);
  }, [theme]);

  useEffect(() => saveActiveTab(activeTab), [activeTab]);
  useEffect(() => saveCurrentUser(currentUser), [currentUser]);
  useEffect(() => saveTeamAccounts(teamAccounts), [teamAccounts]);
  useEffect(() => saveCategories(categories), [categories]);
  useEffect(() => saveSessions(sessions), [sessions]);
  useEffect(() => saveActiveSessionId(activeSessionId), [activeSessionId]);

  // Network & Firebase Auth readiness
  useEffect(() => {
    const goOnline = () => {
      setIsOnline(true);
      if (!auth.currentUser && currentUser && !currentUser.isCloudAccount) {
        void ensureAnonymousFirebaseAuth().catch(() => {});
      }
    };
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      setAuthUid(fbUser?.uid ?? null);
      if (!fbUser && currentUser && !currentUser.isCloudAccount && navigator.onLine) {
        void ensureAnonymousFirebaseAuth().catch(() => {});
      }
    });
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      unsubAuth();
    };
  }, [currentUser]);

  // Flush pending outbox immediately whenever online & Firebase auth is active
  const runFlush = useCallback(async () => {
    if (!isOnline || !auth.currentUser) {
      setPendingCount(getPendingOutbox().length);
      setSyncStatus(!isOnline ? 'offline' : getPendingOutbox().length > 0 ? 'pending' : 'synced');
      return;
    }
    const before = getPendingOutbox().length;
    if (before > 0) setSyncStatus('syncing');
    const remaining = await flushPendingOutbox();
    setPendingCount(remaining);
    setSyncStatus(remaining > 0 ? 'pending' : 'synced');
  }, [isOnline]);

  useEffect(() => {
    void runFlush();
  }, [authUid, isOnline, runFlush]);

  // Load session local cache when switching activeSessionId
  useEffect(() => {
    if (!activeSessionId) {
      setCountedItems([]);
      setSystemStock([]);
      setSystemFileName('');
      return;
    }
    setCountedItems(loadSessionItems(activeSessionId));
    const localSys = loadSessionSystemStock(activeSessionId);
    setSystemStock(localSys.items);
    setSystemFileName(localSys.fileName);
  }, [activeSessionId]);

  // Subscribe to global Firestore collections when signed in
  useEffect(() => {
    if (!authUid) return;

    const unsubSessions = subscribeToSessions((cloudSessions) => {
      const pending = getPendingOutbox();
      const map = new Map<string, StocktakeSession>();
      for (const s of cloudSessions) map.set(s.id, s);
      for (const mut of pending) {
        if (mut.type === 'upsert-session') {
          const s = mut.payload as StocktakeSession;
          map.set(s.id, s);
        } else if (mut.type === 'delete-session') {
          map.delete(mut.docId);
        }
      }
      const merged = Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
      setSessions(merged);
      setActiveSessionId((prev) => {
        if (prev && merged.some((s) => s.id === prev)) return prev;
        const firstActive = merged.find((s) => s.status === 'active');
        return firstActive?.id || merged[0]?.id || '';
      });
    });

    const unsubTeam = subscribeToTeamAccounts((cloudTeam) => {
      if (cloudTeam.length > 0) {
        setTeamAccounts(cloudTeam);
      }
    });

    const unsubCats = subscribeToCategories((cloudCats) => {
      const map = new Map<string, ProductCategory>();
      for (const b of BUILTIN_CATEGORIES) map.set(b.id, b);
      for (const c of cloudCats) map.set(c.id, c);
      setCategories(Array.from(map.values()));
    });

    const unsubCatalog = subscribeToCatalogItems((cloudCatalog) => {
      if (cloudCatalog.length > 0) {
        void upsertCatalogItems(cloudCatalog);
      }
    });

    const isVerifiedOwner = Boolean(
      currentUser?.role === 'owner' &&
        currentUser?.isCloudAccount &&
        auth.currentUser?.emailVerified
    );
    const unsubInvites = subscribeToOwnerInvites(isVerifiedOwner, setOwnerInvites);

    return () => {
      unsubSessions();
      unsubTeam();
      unsubCats();
      unsubCatalog();
      unsubInvites();
    };
  }, [authUid, currentUser?.role, currentUser?.isCloudAccount]);

  // Subscribe to active session's counted items & pre-stocktake system stock
  useEffect(() => {
    if (!authUid || !activeSessionId) return;

    const unsubItems = subscribeToSessionItems(activeSessionId, (items) => {
      const pending = getPendingOutbox().filter((m) => m.sessionId === activeSessionId);
      const map = new Map<string, CountedItem>();
      for (const item of items) map.set(item.id, item);
      for (const mut of pending) {
        if (mut.type === 'upsert-item') {
          const it = mut.payload as CountedItem;
          map.set(it.id, it);
        } else if (mut.type === 'delete-item') {
          map.delete(mut.docId);
        }
      }
      const merged = Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      setCountedItems(merged);
      saveSessionItems(activeSessionId, merged);
    });

    const unsubSys = subscribeToSessionSystemStock(activeSessionId, (data) => {
      if (data.items.length > 0 || data.fileName) {
        setSystemStock(data.items);
        setSystemFileName(data.fileName);
        saveSessionSystemStock(activeSessionId, data.fileName, data.items);
      }
    });

    return () => {
      unsubItems();
      unsubSys();
    };
  }, [authUid, activeSessionId]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  // Handlers
  const handleSignOut = async () => {
    setCurrentUser(null);
    setActiveTab('quick-count');
    try {
      await signOutFirebase();
    } catch {
      // Ignore
    }
  };

  const handleCreateSession = (payload: {
    clientName: string;
    requireExpiryDate: boolean;
    unknownItemMode: UnknownItemMode;
    defaultCategory: string;
  }) => {
    if (!currentUser) return;
    const now = Date.now();
    const newSession: StocktakeSession = {
      id: `sess_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      clientName: payload.clientName,
      requireExpiryDate: payload.requireExpiryDate,
      unknownItemMode: payload.unknownItemMode,
      defaultCategory: payload.defaultCategory,
      status: 'active',
      createdAt: now,
      finishedAt: null,
      expiresAt: null,
      ownerId: auth.currentUser?.uid || currentUser.id,
      createdByName: currentUser.name,
      systemFileName: '',
      updatedAt: now,
    };
    setSessions((prev) => [newSession, ...prev]);
    setActiveSessionId(newSession.id);
    setActiveTab('quick-count');
    void syncOrQueueMutation({
      type: 'upsert-session',
      docId: newSession.id,
      payload: newSession,
    }).then(() => void runFlush());
    notify(
      locale === 'ar'
        ? `تم إنشاء وتفعيل الجلسة: ${newSession.clientName}`
        : `Created session: ${newSession.clientName}`,
      'success'
    );
  };

  const handleArchiveSession = (session: StocktakeSession) => {
    const now = Date.now();
    const updated: StocktakeSession = {
      ...session,
      status: 'archived',
      finishedAt: now,
      expiresAt: now + 7 * 24 * 60 * 60 * 1000,
      updatedAt: now,
    };
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    void syncOrQueueMutation({
      type: 'upsert-session',
      docId: updated.id,
      payload: updated,
    }).then(() => void runFlush());
  };

  const handleReopenSession = (session: StocktakeSession) => {
    const updated: StocktakeSession = {
      ...session,
      status: 'active',
      finishedAt: null,
      expiresAt: null,
      updatedAt: Date.now(),
    };
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    void syncOrQueueMutation({
      type: 'upsert-session',
      docId: updated.id,
      payload: updated,
    }).then(() => void runFlush());
  };

  const handleDeleteSession = (sessionId: string) => {
    removeSessionStorage(sessionId);
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== sessionId);
      if (activeSessionId === sessionId) {
        setActiveSessionId(next[0]?.id || '');
      }
      return next;
    });
    void syncOrQueueMutation({
      type: 'delete-session',
      docId: sessionId,
      payload: null,
    }).then(() => void runFlush());
  };

  const handleUploadSystemStock = (items: SystemStockItem[], fileName: string) => {
    if (!activeSessionId) return;
    setSystemStock(items);
    setSystemFileName(fileName);
    saveSessionSystemStock(activeSessionId, fileName, items);

    if (activeSession) {
      const updatedSession: StocktakeSession = {
        ...activeSession,
        systemFileName: fileName,
        updatedAt: Date.now(),
      };
      setSessions((prev) => prev.map((s) => (s.id === updatedSession.id ? updatedSession : s)));
      void syncOrQueueMutation({
        type: 'upsert-session',
        docId: updatedSession.id,
        payload: updatedSession,
      });
    }

    void syncOrQueueMutation({
      type: 'upsert-system-stock',
      sessionId: activeSessionId,
      docId: 'baseline',
      payload: { sessionId: activeSessionId, fileName, items },
    }).then(() => void runFlush());
  };

  const handleClearSystemStock = () => {
    if (!activeSessionId) return;
    setSystemStock([]);
    setSystemFileName('');
    saveSessionSystemStock(activeSessionId, '', []);
    void syncOrQueueMutation({
      type: 'upsert-system-stock',
      sessionId: activeSessionId,
      docId: 'baseline',
      payload: { sessionId: activeSessionId, fileName: '', items: [] },
    }).then(() => void runFlush());
  };

  const handleUpsertCountedItem = (item: CountedItem, learnedCatalog?: CatalogItem) => {
    setCountedItems((prev) => {
      const idx = prev.findIndex((i) => i.id === item.id);
      const next =
        idx !== -1
          ? [item, ...prev.filter((_, index) => index !== idx)]
          : [item, ...prev];
      saveSessionItems(item.sessionId, next);
      return next;
    });

    void syncOrQueueMutation({
      type: 'upsert-item',
      sessionId: item.sessionId,
      docId: item.id,
      payload: item,
    }).then(() => void runFlush());

    if (learnedCatalog) {
      void upsertCatalogItems([learnedCatalog]);
      void syncOrQueueMutation({
        type: 'upsert-catalog',
        docId: learnedCatalog.barcode,
        payload: learnedCatalog,
      }).then(() => void runFlush());
    }
  };

  const handleDeleteCountedItem = (itemId: string) => {
    if (!activeSessionId) return;
    setCountedItems((prev) => {
      const next = prev.filter((i) => i.id !== itemId);
      saveSessionItems(activeSessionId, next);
      return next;
    });
    void syncOrQueueMutation({
      type: 'delete-item',
      sessionId: activeSessionId,
      docId: itemId,
      payload: null,
    }).then(() => void runFlush());
  };

  const handleSaveTeamAccount = (account: AppUser) => {
    setTeamAccounts((prev) => {
      const exists = prev.some((a) => a.id === account.id);
      return exists ? prev.map((a) => (a.id === account.id ? account : a)) : [...prev, account];
    });
    void syncOrQueueMutation({
      type: 'upsert-team-account',
      docId: account.id,
      payload: account,
    }).then(() => void runFlush());
  };

  const handleDeleteTeamAccount = (accountId: string) => {
    setTeamAccounts((prev) => prev.filter((a) => a.id !== accountId));
    void syncOrQueueMutation({
      type: 'delete-team-account',
      docId: accountId,
      payload: null,
    }).then(() => void runFlush());
  };

  const handleSyncCatalogItems = (items: CatalogItem[]) => {
    for (const item of items) {
      void syncOrQueueMutation({
        type: 'upsert-catalog',
        docId: item.barcode,
        payload: item,
      });
    }
    void runFlush();
  };

  const handleSaveCategory = (cat: ProductCategory) => {
    setCategories((prev) => {
      const exists = prev.some((c) => c.id === cat.id);
      return exists ? prev.map((c) => (c.id === cat.id ? cat : c)) : [...prev, cat];
    });
    void syncOrQueueMutation({
      type: 'upsert-category',
      docId: cat.id,
      payload: cat,
    }).then(() => void runFlush());
  };

  const handleDeleteCategory = (catId: string) => {
    setCategories((prev) => prev.filter((c) => c.id !== catId));
    void syncOrQueueMutation({
      type: 'delete-category',
      docId: catId,
      payload: null,
    }).then(() => void runFlush());
  };

  if (!currentUser) {
    return (
      <LoginScreen
        locale={locale}
        theme={theme}
        strings={strings}
        teamAccounts={teamAccounts}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          setActiveTab('quick-count');
        }}
      />
    );
  }

  const effectiveTab: AppTab =
    currentUser.role === 'owner' ? activeTab : 'quick-count';

  return (
    <div className="min-h-screen bg-neutral-100/80 dark:bg-neutral-950 text-neutral-900 dark:text-white flex flex-col">
      <AppHeader
        locale={locale}
        theme={theme}
        strings={strings}
        currentUser={currentUser}
        activeTab={effectiveTab}
        activeSession={activeSession}
        isOnline={isOnline}
        syncStatus={syncStatus}
        pendingCount={pendingCount}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onSelectTab={setActiveTab}
        onSignOut={handleSignOut}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 inset-x-3 sm:inset-x-auto sm:end-5 z-50 sm:max-w-md"
        >
          <div
            className={`rounded-xl border px-4 py-3 shadow-lg flex items-center justify-between gap-3 text-xs sm:text-sm font-bold ${
              toast.variant === 'success'
                ? 'bg-emerald-700 text-white border-emerald-600'
                : toast.variant === 'error'
                  ? 'bg-rose-700 text-white border-rose-600'
                  : 'bg-neutral-900 text-white border-neutral-700'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {toast.variant === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : toast.variant === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <Info className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate">{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 hover:opacity-80 cursor-pointer shrink-0"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6">
        {effectiveTab === 'quick-count' && (
          <QuickCountTab
            locale={locale}
            strings={strings}
            currentUser={currentUser}
            teamAccounts={teamAccounts}
            activeSession={activeSession}
            categories={categories}
            countedItems={countedItems}
            systemStock={systemStock}
            systemFileName={systemFileName}
            onUploadSystemStock={handleUploadSystemStock}
            onUpsertCountedItem={handleUpsertCountedItem}
            onDeleteCountedItem={handleDeleteCountedItem}
            onNotify={notify}
          />
        )}

        {effectiveTab === 'comparison' && currentUser.role === 'owner' && (
          <ComparisonTab
            locale={locale}
            strings={strings}
            activeSession={activeSession}
            categories={categories}
            countedItems={countedItems}
            systemStock={systemStock}
            systemFileName={systemFileName}
            onUploadSystemStock={handleUploadSystemStock}
            onClearSystemStock={handleClearSystemStock}
            onNotify={notify}
          />
        )}

        {effectiveTab === 'owner' && currentUser.role === 'owner' && (
          <OwnerDashboard
            locale={locale}
            strings={strings}
            currentUser={currentUser}
            sessions={sessions}
            activeSession={activeSession}
            countedItems={countedItems}
            systemStock={systemStock}
            systemFileName={systemFileName}
            teamAccounts={teamAccounts}
            ownerInvites={ownerInvites}
            categories={categories}
            onCreateSession={handleCreateSession}
            onSelectSession={(id) => setActiveSessionId(id)}
            onArchiveSession={handleArchiveSession}
            onReopenSession={handleReopenSession}
            onDeleteSession={handleDeleteSession}
            onUploadSystemStock={handleUploadSystemStock}
            onClearSystemStock={handleClearSystemStock}
            onSaveTeamAccount={handleSaveTeamAccount}
            onDeleteTeamAccount={handleDeleteTeamAccount}
            onSaveInvite={async (inv) => {
              await upsertOwnerInviteCloud(inv);
            }}
            onDeleteInvite={async (id) => {
              await deleteOwnerInviteCloud(id);
            }}
            onSyncCatalogItems={handleSyncCatalogItems}
            onSaveCategory={handleSaveCategory}
            onDeleteCategory={handleDeleteCategory}
            onNotify={notify}
          />
        )}
      </main>
    </div>
  );
}
