import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { AppHeader } from './components/AppHeader';
import { ComparisonTab, SessionComparisonDataset } from './components/ComparisonTab';
import { LoginScreen } from './components/LoginScreen';
import { OwnerDashboard } from './components/OwnerDashboard';
import { QuickCountTab } from './components/QuickCountTab';
import { BUILTIN_CATEGORIES } from './data/categories';
import { LEGACY_DUMMY_BARCODES, PRELOADED_CATALOG } from './data/preloadedCatalog';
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
import {
  deleteCatalogItemsByBarcodes,
  ensurePreloadedCatalogSeeded,
  syncCatalogFromCloudSnapshot,
  upsertCatalogItems,
} from './utils/catalogDb';
import {
  batchDeleteCatalogFromCloud,
  batchWriteCatalogToCloud,
  deleteOwnerInviteCloud,
  fetchSessionDataFromCloud,
  flushPendingOutbox,
  queueCatalogBatchDeletes,
  queueCatalogBatchUpserts,
  seedPreloadedCatalogToCloudOnce,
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
import { isUserAssignedToSession } from './utils/sessionAccess';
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
  const [catalogVersion, setCatalogVersion] = useState<number>(0);
  const [otherSessionsData, setOtherSessionsData] = useState<
    Record<string, SessionComparisonDataset>
  >({});
  const [isLoadingAllStores, setIsLoadingAllStores] = useState<boolean>(false);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);
  const inFlightCatalogUpsertsRef = useRef<Map<string, CatalogItem>>(new Map());
  const inFlightCatalogDeletesRef = useRef<Set<string>>(new Set());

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
    void ensurePreloadedCatalogSeeded().then(() => setCatalogVersion((v) => v + 1));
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

  // Network & Firebase Auth readiness (ensure anonymous session on login screen too for live store preview)
  useEffect(() => {
    const goOnline = () => {
      setIsOnline(true);
      if (!auth.currentUser && !currentUser?.isCloudAccount) {
        void ensureAnonymousFirebaseAuth().catch(() => {});
      }
    };
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    if (!auth.currentUser && !currentUser?.isCloudAccount && navigator.onLine) {
      void ensureAnonymousFirebaseAuth().catch(() => {});
    }
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      setAuthUid(fbUser?.uid ?? null);
      if (!fbUser && !currentUser?.isCloudAccount && navigator.onLine) {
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

  const visibleSessions = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'owner') return sessions;
    return sessions.filter((s) => isUserAssignedToSession(currentUser, s));
  }, [currentUser, sessions]);

  const effectiveActiveSessionId = useMemo(() => {
    if (!currentUser) return '';
    if (currentUser.role === 'counter') {
      if (visibleSessions.length === 0) return '';
      if (visibleSessions.length === 1) return visibleSessions[0].id;
      if (activeSessionId && visibleSessions.some((s) => s.id === activeSessionId)) {
        return activeSessionId;
      }
      return visibleSessions[0].id;
    }
    if (activeSessionId && sessions.some((s) => s.id === activeSessionId)) {
      return activeSessionId;
    }
    const firstActive = sessions.find((s) => s.status === 'active');
    return firstActive?.id || sessions[0]?.id || '';
  }, [currentUser, visibleSessions, sessions, activeSessionId]);

  const effectiveActiveSession = useMemo(
    () => visibleSessions.find((s) => s.id === effectiveActiveSessionId) ?? null,
    [visibleSessions, effectiveActiveSessionId]
  );

  // Keep persisted activeSessionId aligned with role-restricted effectiveActiveSessionId
  useEffect(() => {
    if (!currentUser) return;
    if (effectiveActiveSessionId !== activeSessionId) {
      setActiveSessionId(effectiveActiveSessionId);
    }
  }, [currentUser, effectiveActiveSessionId, activeSessionId]);

  // Load session local cache when switching effectiveActiveSessionId
  useEffect(() => {
    if (!effectiveActiveSessionId) {
      setCountedItems([]);
      setSystemStock([]);
      setSystemFileName('');
      return;
    }
    setCountedItems(loadSessionItems(effectiveActiveSessionId));
    const localSys = loadSessionSystemStock(effectiveActiveSessionId);
    setSystemStock(localSys.items);
    setSystemFileName(localSys.fileName);
  }, [effectiveActiveSessionId]);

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
    });

    const unsubTeam = subscribeToTeamAccounts((cloudTeam) => {
      const pending = getPendingOutbox();
      const hasTeamOutbox = pending.some(
        (m) => m.type === 'upsert-team-account' || m.type === 'delete-team-account'
      );
      if (cloudTeam.length === 0 && !hasTeamOutbox) return;
      const map = new Map<string, AppUser>();
      for (const acc of cloudTeam) map.set(acc.id, acc);
      for (const mut of pending) {
        if (mut.type === 'upsert-team-account') {
          const acc = mut.payload as AppUser;
          map.set(acc.id, acc);
        } else if (mut.type === 'delete-team-account') {
          map.delete(mut.docId);
        }
      }
      setTeamAccounts(Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt));
    });

    let unsubCats: (() => void) | undefined;
    let unsubCatalog: (() => void) | undefined;
    let unsubInvites: (() => void) | undefined;

    if (currentUser) {
      unsubCats = subscribeToCategories((cloudCats) => {
        const map = new Map<string, ProductCategory>();
        for (const b of BUILTIN_CATEGORIES) map.set(b.id, b);
        for (const c of cloudCats) map.set(c.id, c);
        setCategories(Array.from(map.values()));
      });

      void seedPreloadedCatalogToCloudOnce(PRELOADED_CATALOG, LEGACY_DUMMY_BARCODES);

      unsubCatalog = subscribeToCatalogItems((cloudCatalog, fromCache) => {
        const cloudSeeded =
          localStorage.getItem('elite_stock_catalog_cloud_seeded_v2') === '1';
        if (!fromCache || cloudCatalog.length > 0 || cloudSeeded) {
          const pending = getPendingOutbox();
          const pendingUpsertsMap = new Map<string, CatalogItem>();
          for (const m of pending) {
            if (m.type === 'upsert-catalog') {
              const it = m.payload as CatalogItem;
              if (it?.barcode?.trim()) pendingUpsertsMap.set(it.barcode.trim(), it);
            }
          }
          for (const [code, it] of inFlightCatalogUpsertsRef.current.entries()) {
            pendingUpsertsMap.set(code, it);
          }
          const pendingDeletes = new Set(
            pending.filter((m) => m.type === 'delete-catalog').map((m) => m.docId.trim())
          );
          for (const code of inFlightCatalogDeletesRef.current) {
            pendingDeletes.add(code);
          }
          if (cloudCatalog.length > 0 || cloudSeeded) {
            void syncCatalogFromCloudSnapshot({
              cloudItems: cloudCatalog,
              pendingUpserts: Array.from(pendingUpsertsMap.values()),
              pendingDeletes,
            }).then(() => setCatalogVersion((v) => v + 1));
          }
        }
      });

      const isVerifiedOwner = Boolean(
        currentUser.role === 'owner' &&
          currentUser.isCloudAccount &&
          auth.currentUser?.emailVerified
      );
      unsubInvites = subscribeToOwnerInvites(isVerifiedOwner, setOwnerInvites);
    }

    return () => {
      unsubSessions();
      unsubTeam();
      unsubCats?.();
      unsubCatalog?.();
      unsubInvites?.();
    };
  }, [authUid, currentUser]);

  // Subscribe to effective active session's counted items & pre-stocktake system stock
  useEffect(() => {
    if (!authUid || !effectiveActiveSessionId) return;

    const unsubItems = subscribeToSessionItems(effectiveActiveSessionId, (items) => {
      const pending = getPendingOutbox().filter(
        (m) => m.sessionId === effectiveActiveSessionId
      );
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
      saveSessionItems(effectiveActiveSessionId, merged);
    });

    const unsubSys = subscribeToSessionSystemStock(effectiveActiveSessionId, (data) => {
      if (data.items.length > 0 || data.fileName) {
        setSystemStock(data.items);
        setSystemFileName(data.fileName);
        saveSessionSystemStock(effectiveActiveSessionId, data.fileName, data.items);
      }
    });

    return () => {
      unsubItems();
      unsubSys();
    };
  }, [authUid, effectiveActiveSessionId]);

  const loadAllSessionsForComparison = useCallback(async () => {
    const scopeSessions =
      currentUser?.role === 'owner'
        ? sessions
        : currentUser?.role === 'counter' && visibleSessions.length > 1
          ? visibleSessions
          : [];
    if (!currentUser || scopeSessions.length === 0) return;

    // Seed from local cache immediately so offline/instant switch works right away
    const localSnapshot: Record<string, SessionComparisonDataset> = {};
    const pendingAll = getPendingOutbox();

    for (const s of scopeSessions) {
      if (s.id === effectiveActiveSessionId) continue;
      const localItems = loadSessionItems(s.id);
      const localSys = loadSessionSystemStock(s.id);
      localSnapshot[s.id] = {
        countedItems: localItems,
        systemStock: localSys.items,
        systemFileName: localSys.fileName || s.systemFileName || '',
      };
    }
    setOtherSessionsData(localSnapshot);

    if (!auth.currentUser || !navigator.onLine) return;

    setIsLoadingAllStores(true);
    try {
      const results = await Promise.all(
        scopeSessions
          .filter((s) => s.id !== effectiveActiveSessionId)
          .map(async (s) => {
            try {
              const cloud = await fetchSessionDataFromCloud(s.id);
              const pending = pendingAll.filter((m) => m.sessionId === s.id);
              const itemMap = new Map<string, CountedItem>();
              for (const it of cloud.items) itemMap.set(it.id, it);
              for (const mut of pending) {
                if (mut.type === 'upsert-item') {
                  const it = mut.payload as CountedItem;
                  itemMap.set(it.id, it);
                } else if (mut.type === 'delete-item') {
                  itemMap.delete(mut.docId);
                }
              }
              const mergedItems = Array.from(itemMap.values()).sort(
                (a, b) => b.updatedAt - a.updatedAt
              );
              saveSessionItems(s.id, mergedItems);

              let sysStock = cloud.systemStock;
              let sysFile = cloud.systemFileName || s.systemFileName || '';
              const pendingSys = pending
                .filter((m) => m.type === 'upsert-system-stock')
                .pop();
              if (pendingSys) {
                const p = pendingSys.payload as {
                  fileName: string;
                  items: SystemStockItem[];
                };
                sysStock = p.items;
                sysFile = p.fileName;
              }
              if (sysStock.length > 0 || sysFile) {
                saveSessionSystemStock(s.id, sysFile, sysStock);
              } else {
                const fallbackLocal = loadSessionSystemStock(s.id);
                if (fallbackLocal.items.length > 0) {
                  sysStock = fallbackLocal.items;
                  sysFile = fallbackLocal.fileName;
                }
              }

              return [
                s.id,
                {
                  countedItems: mergedItems,
                  systemStock: sysStock,
                  systemFileName: sysFile,
                },
              ] as const;
            } catch {
              const fallbackLocal = loadSessionSystemStock(s.id);
              return [
                s.id,
                {
                  countedItems: loadSessionItems(s.id),
                  systemStock: fallbackLocal.items,
                  systemFileName: fallbackLocal.fileName || s.systemFileName || '',
                },
              ] as const;
            }
          })
      );

      const nextMap: Record<string, SessionComparisonDataset> = {};
      for (const [id, data] of results) {
        nextMap[id] = data;
      }
      setOtherSessionsData(nextMap);
    } finally {
      setIsLoadingAllStores(false);
    }
  }, [currentUser, sessions, visibleSessions, effectiveActiveSessionId]);

  useEffect(() => {
    if (!currentUser) return;
    if (
      (currentUser.role === 'owner' &&
        (activeTab === 'comparison' || activeTab === 'quick-count')) ||
      (currentUser.role === 'counter' &&
        activeTab === 'quick-count' &&
        visibleSessions.length > 1)
    ) {
      void loadAllSessionsForComparison();
    }
  }, [
    currentUser,
    activeTab,
    authUid,
    sessions.length,
    visibleSessions.length,
    loadAllSessionsForComparison,
  ]);

  const sessionDatasets = useMemo<Record<string, SessionComparisonDataset>>(() => {
    const merged: Record<string, SessionComparisonDataset> = { ...otherSessionsData };
    if (effectiveActiveSessionId) {
      merged[effectiveActiveSessionId] = {
        countedItems,
        systemStock,
        systemFileName,
      };
    }
    return merged;
  }, [
    otherSessionsData,
    effectiveActiveSessionId,
    countedItems,
    systemStock,
    systemFileName,
  ]);

  // Handlers
  const handleSignOut = async () => {
    setCurrentUser(null);
    setOtherSessionsData({});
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
    assignedUserIds: string[];
    assignedUserNames: string[];
    newUsers: Array<{ name: string; pin: string; role: UserRole }>;
  }) => {
    if (!currentUser) return;
    const now = Date.now();
    const sessionId = `sess_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const createdUsers: AppUser[] = payload.newUsers.map((u, idx) => ({
      id: `team_${now.toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      name: u.name.trim(),
      pin: u.pin.trim(),
      role: u.role || 'counter',
      isActive: true,
      sessionId,
      createdAt: now + idx,
    }));

    const combinedIds = Array.from(
      new Set([...payload.assignedUserIds, ...createdUsers.map((u) => u.id)])
    );
    const combinedNames = Array.from(
      new Set([...payload.assignedUserNames, ...createdUsers.map((u) => u.name)])
    );

    const newSession: StocktakeSession = {
      id: sessionId,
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
      assignedUserIds: combinedIds,
      assignedUserNames: combinedNames,
      updatedAt: now,
    };

    if (createdUsers.length > 0) {
      setTeamAccounts((prev) => [...prev, ...createdUsers]);
      for (const acc of createdUsers) {
        void syncOrQueueMutation({
          type: 'upsert-team-account',
          docId: acc.id,
          payload: acc,
        });
      }
    }

    setSessions((prev) => [newSession, ...prev]);
    setActiveSessionId(newSession.id);
    void syncOrQueueMutation({
      type: 'upsert-session',
      docId: newSession.id,
      payload: newSession,
    }).then(() => void runFlush());
    notify(
      createdUsers.length > 0
        ? locale === 'ar'
          ? `تم إنشاء الجلسة "${newSession.clientName}" مع ${createdUsers.length} مستخدم مرتبط بها`
          : `Created session "${newSession.clientName}" with ${createdUsers.length} linked user(s)`
        : locale === 'ar'
          ? `تم إنشاء وتفعيل الجلسة: ${newSession.clientName}`
          : `Created session: ${newSession.clientName}`,
      'success'
    );
  };

  const handleUpdateSession = (updatedSession: StocktakeSession) => {
    const withTimestamp: StocktakeSession = {
      ...updatedSession,
      updatedAt: Date.now(),
    };
    setSessions((prev) =>
      prev.map((s) => (s.id === withTimestamp.id ? withTimestamp : s))
    );
    void syncOrQueueMutation({
      type: 'upsert-session',
      docId: withTimestamp.id,
      payload: withTimestamp,
    }).then(() => void runFlush());
    notify(
      locale === 'ar'
        ? `تم تحديث الجلسة والمستخدمين المعيّنين: ${withTimestamp.clientName}`
        : `Updated session assignments: ${withTimestamp.clientName}`,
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
    const sessionOwnedAccounts = teamAccounts.filter((acc) => acc.sessionId === sessionId);
    if (sessionOwnedAccounts.length > 0) {
      setTeamAccounts((prev) => prev.filter((acc) => acc.sessionId !== sessionId));
      for (const acc of sessionOwnedAccounts) {
        void syncOrQueueMutation({
          type: 'delete-team-account',
          docId: acc.id,
          payload: null,
        });
      }
    }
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

  const handleUploadSystemStockForSession = (
    targetSessionId: string,
    items: SystemStockItem[],
    fileName: string
  ) => {
    if (!targetSessionId) return;
    saveSessionSystemStock(targetSessionId, fileName, items);

    if (targetSessionId === effectiveActiveSessionId) {
      setSystemStock(items);
      setSystemFileName(fileName);
    }
    setOtherSessionsData((prev) => {
      const existing = prev[targetSessionId] || {
        countedItems: loadSessionItems(targetSessionId),
        systemStock: [],
        systemFileName: '',
      };
      return {
        ...prev,
        [targetSessionId]: {
          ...existing,
          systemStock: items,
          systemFileName: fileName,
        },
      };
    });

    const targetSess = sessions.find((s) => s.id === targetSessionId);
    if (targetSess) {
      const updatedSession: StocktakeSession = {
        ...targetSess,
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
      sessionId: targetSessionId,
      docId: 'baseline',
      payload: { sessionId: targetSessionId, fileName, items },
    }).then(() => void runFlush());
  };

  const handleClearSystemStockForSession = (targetSessionId: string) => {
    if (!targetSessionId) return;
    saveSessionSystemStock(targetSessionId, '', []);
    if (targetSessionId === effectiveActiveSessionId) {
      setSystemStock([]);
      setSystemFileName('');
    }
    setOtherSessionsData((prev) => {
      const existing = prev[targetSessionId];
      if (!existing) return prev;
      return {
        ...prev,
        [targetSessionId]: {
          ...existing,
          systemStock: [],
          systemFileName: '',
        },
      };
    });

    const targetSess = sessions.find((s) => s.id === targetSessionId);
    if (targetSess) {
      const updatedSession: StocktakeSession = {
        ...targetSess,
        systemFileName: '',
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
      sessionId: targetSessionId,
      docId: 'baseline',
      payload: { sessionId: targetSessionId, fileName: '', items: [] },
    }).then(() => void runFlush());
  };

  const handleUploadSystemStock = (items: SystemStockItem[], fileName: string) => {
    handleUploadSystemStockForSession(effectiveActiveSessionId, items, fileName);
  };

  const handleClearSystemStock = () => {
    handleClearSystemStockForSession(effectiveActiveSessionId);
  };

  const handleUpsertCountedItem = (item: CountedItem, learnedCatalog?: CatalogItem) => {
    if (item.sessionId === effectiveActiveSessionId) {
      setCountedItems((prev) => {
        const idx = prev.findIndex((i) => i.id === item.id);
        const next =
          idx !== -1
            ? [item, ...prev.filter((_, index) => index !== idx)]
            : [item, ...prev];
        saveSessionItems(item.sessionId, next);
        return next;
      });
    } else {
      setOtherSessionsData((prev) => {
        const existingDs = prev[item.sessionId] || {
          countedItems: loadSessionItems(item.sessionId),
          systemStock: loadSessionSystemStock(item.sessionId).items,
          systemFileName: loadSessionSystemStock(item.sessionId).fileName,
        };
        const idx = existingDs.countedItems.findIndex((i) => i.id === item.id);
        const nextItems =
          idx !== -1
            ? [item, ...existingDs.countedItems.filter((_, index) => index !== idx)]
            : [item, ...existingDs.countedItems];
        saveSessionItems(item.sessionId, nextItems);
        return {
          ...prev,
          [item.sessionId]: {
            ...existingDs,
            countedItems: nextItems,
          },
        };
      });
    }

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

  const handleDeleteCountedItem = (itemId: string, sessionId?: string) => {
    const targetSessionId = sessionId || effectiveActiveSessionId;
    if (!targetSessionId) return;
    if (targetSessionId === effectiveActiveSessionId) {
      setCountedItems((prev) => {
        const next = prev.filter((i) => i.id !== itemId);
        saveSessionItems(targetSessionId, next);
        return next;
      });
    } else {
      setOtherSessionsData((prev) => {
        const existingDs = prev[targetSessionId];
        const baseItems = existingDs
          ? existingDs.countedItems
          : loadSessionItems(targetSessionId);
        const nextItems = baseItems.filter((i) => i.id !== itemId);
        saveSessionItems(targetSessionId, nextItems);
        if (!existingDs) return prev;
        return {
          ...prev,
          [targetSessionId]: {
            ...existingDs,
            countedItems: nextItems,
          },
        };
      });
    }
    void syncOrQueueMutation({
      type: 'delete-item',
      sessionId: targetSessionId,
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
    const targetAcc = teamAccounts.find((a) => a.id === accountId);
    setTeamAccounts((prev) => prev.filter((a) => a.id !== accountId));
    if (targetAcc?.sessionId) {
      const targetSess = sessions.find((s) => s.id === targetAcc.sessionId);
      if (targetSess) {
        const nextIds = (targetSess.assignedUserIds || []).filter((id) => id !== accountId);
        const nextNames = (targetSess.assignedUserNames || []).filter(
          (n) => n.trim().toLowerCase() !== targetAcc.name.trim().toLowerCase()
        );
        const updatedSess: StocktakeSession = {
          ...targetSess,
          assignedUserIds: nextIds,
          assignedUserNames: nextNames,
          updatedAt: Date.now(),
        };
        setSessions((prev) =>
          prev.map((s) => (s.id === updatedSess.id ? updatedSess : s))
        );
        void syncOrQueueMutation({
          type: 'upsert-session',
          docId: updatedSess.id,
          payload: updatedSess,
        });
      }
    }
    void syncOrQueueMutation({
      type: 'delete-team-account',
      docId: accountId,
      payload: null,
    }).then(() => void runFlush());
  };

  const handleSyncCatalogItems = async (items: CatalogItem[]) => {
    const validItems = items.filter((i) => i.barcode?.trim());
    if (validItems.length === 0) return;

    for (const item of validItems) {
      const code = item.barcode.trim();
      inFlightCatalogDeletesRef.current.delete(code);
      inFlightCatalogUpsertsRef.current.set(code, item);
    }
    setCatalogVersion((v) => v + 1);

    try {
      if (!navigator.onLine || !auth.currentUser) {
        queueCatalogBatchUpserts(validItems);
        setPendingCount(getPendingOutbox().length);
        setSyncStatus(!navigator.onLine ? 'offline' : 'pending');
        return;
      }
      await batchWriteCatalogToCloud(validItems);
      setPendingCount(getPendingOutbox().length);
      setSyncStatus(getPendingOutbox().length > 0 ? 'pending' : 'synced');
    } catch {
      queueCatalogBatchUpserts(validItems);
      setPendingCount(getPendingOutbox().length);
      setSyncStatus('pending');
    } finally {
      for (const item of validItems) {
        inFlightCatalogUpsertsRef.current.delete(item.barcode.trim());
      }
    }
  };

  const handleDeleteCatalogItems = async (barcodes: string[]) => {
    const cleaned = Array.from(new Set(barcodes.map((b) => b.trim()).filter(Boolean)));
    if (cleaned.length === 0) return;

    for (const code of cleaned) {
      inFlightCatalogUpsertsRef.current.delete(code);
      inFlightCatalogDeletesRef.current.add(code);
    }

    await deleteCatalogItemsByBarcodes(cleaned);
    setCatalogVersion((v) => v + 1);

    try {
      if (!navigator.onLine || !auth.currentUser) {
        queueCatalogBatchDeletes(cleaned);
        setPendingCount(getPendingOutbox().length);
        setSyncStatus(!navigator.onLine ? 'offline' : 'pending');
        return;
      }
      await batchDeleteCatalogFromCloud(cleaned);
      setPendingCount(getPendingOutbox().length);
      setSyncStatus(getPendingOutbox().length > 0 ? 'pending' : 'synced');
    } catch {
      queueCatalogBatchDeletes(cleaned);
      setPendingCount(getPendingOutbox().length);
      setSyncStatus('pending');
    } finally {
      for (const code of cleaned) {
        inFlightCatalogDeletesRef.current.delete(code);
      }
    }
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
        sessions={sessions}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onLoginSuccess={(user, preferredSessionId) => {
          setCurrentUser(user);
          if (preferredSessionId) {
            setActiveSessionId(preferredSessionId);
          }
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
        activeSession={effectiveActiveSession}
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
            activeSession={effectiveActiveSession}
            allSessions={sessions}
            sessionDatasets={sessionDatasets}
            assignedSessions={visibleSessions}
            onSelectAssignedSession={(id) => setActiveSessionId(id)}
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
            activeSession={effectiveActiveSession}
            allSessions={sessions}
            sessionDatasets={sessionDatasets}
            isLoadingAllStores={isLoadingAllStores}
            onRefreshAllStores={() => void loadAllSessionsForComparison()}
            categories={categories}
            countedItems={countedItems}
            systemStock={systemStock}
            systemFileName={systemFileName}
            onUploadSystemStock={handleUploadSystemStock}
            onClearSystemStock={handleClearSystemStock}
            onUploadSystemStockForSession={handleUploadSystemStockForSession}
            onClearSystemStockForSession={handleClearSystemStockForSession}
            onNotify={notify}
          />
        )}

        {effectiveTab === 'owner' && currentUser.role === 'owner' && (
          <OwnerDashboard
            locale={locale}
            strings={strings}
            currentUser={currentUser}
            sessions={sessions}
            activeSession={effectiveActiveSession}
            countedItems={countedItems}
            systemStock={systemStock}
            systemFileName={systemFileName}
            teamAccounts={teamAccounts}
            ownerInvites={ownerInvites}
            categories={categories}
            onCreateSession={handleCreateSession}
            onUpdateSession={handleUpdateSession}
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
            onDeleteCatalogItems={handleDeleteCatalogItems}
            catalogVersion={catalogVersion}
            onSaveCategory={handleSaveCategory}
            onDeleteCategory={handleDeleteCategory}
            onNotify={notify}
          />
        )}
      </main>
    </div>
  );
}
