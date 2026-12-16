import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AlertCircle, Bell, CheckCircle2, ExternalLink, Info, RefreshCw, X } from 'lucide-react';
import { AppHeader } from './components/AppHeader';
import { ComparisonTab, SessionComparisonDataset } from './components/ComparisonTab';
import { LoginScreen } from './components/LoginScreen';
import { OwnerDashboard } from './components/OwnerDashboard';
import { QuickCountTab } from './components/QuickCountTab';
import { BUILTIN_CATEGORIES } from './data/categories';
import { STOCKTAKING_STRINGS } from './data/stocktakingStrings';
import {
  AppTab,
  AppUser,
  CatalogItem,
  ComparisonReview,
  ComparisonRow,
  CountedItem,
  Locale,
  OwnerInvite,
  ProductCategory,
  StocktakeNotification,
  StocktakeSession,
  SyncStatus,
  SystemStockItem,
  ThemeMode,
  UnknownItemMode,
  UserLocationMode,
  UserRole,
  UserSystemStockDataset,
} from './types/stocktaking';
import {
  clearCatalogDb,
  deleteCatalogItemsByBarcodes,
  ensurePreloadedCatalogSeeded,
  getAllCatalogItems,
  syncCatalogFromCloudSnapshot,
  upsertCatalogItems,
} from './utils/catalogDb';
import {
  batchDeleteComparisonReviewsCloud,
  batchDeleteCountedItemsCloud,
  clearFirestoreQuotaPause,
  deleteOwnerInviteCloud,
  fetchSessionDataFromCloud,
  fetchSessionFromCloud,
  flushPendingOutbox,
  isFirestoreQuotaPaused,
  purgeLegacyCatalogOutboxMutations,
  queueChunkedMutation,
  saveSecuritySettingsCloud,
  subscribeQuotaExceeded,
  subscribeToCatalogItems,
  subscribeToCategories,
  subscribeToOwnerInvites,
  subscribeToSecuritySettings,
  subscribeToSessionItems,
  subscribeToSessionReviews,
  subscribeToSessions,
  subscribeToSessionSystemAll,
  subscribeToStocktakeNotifications,
  subscribeToTeamAccounts,
  syncOrQueueMutation,
  upsertOwnerInviteCloud,
} from './utils/cloudSync';
import {
  catalogItemsToSystemStock,
  groupItemsByTraxHierarchy,
  systemStockToCatalogItems,
} from './utils/excelData';
import { unwrapBarcodeText } from './utils/excelHelper';
import {
  auth,
  ensureAnonymousFirebaseAuth,
  FIRESTORE_UPGRADE_URL,
  signOutFirebase,
  testConnection,
} from './utils/firebase';
import { expandBarcodeCandidates } from './utils/gs1';
import { resolveUserPermissions } from './utils/permissions';
import {
  createSaltedPasswordRecord,
  loadLocalSecurityConfig,
  loadLockedBaselineMeta,
  LockedBaselineMetadata,
  saveLocalSecurityConfig,
  saveLockedBaselineMeta,
  SecurityPasswordRecord,
} from './utils/securityCrypto';
import { sessionMatchesAssignedScope } from './utils/hierarchyScope';
import {
  isSessionCompletedForUser,
  isUserAssignedToSession,
  resolveUserAssignedShelves,
} from './utils/sessionAccess';
import {
  loadActiveSessionId,
  loadActiveTab,
  loadBatchCompletedAt,
  loadCategories,
  loadCurrentUser,
  loadLocale,
  loadSessionItems,
  loadSessionItemsOfflineAsync,
  loadSessionReviews,
  loadSessionReviewsOfflineAsync,
  loadSessions,
  loadSessionSystemStock,
  loadSessionSystemStockOfflineAsync,
  loadSessionUserSystemStocks,
  loadSessionUserSystemStocksOfflineAsync,
  loadStocktakeNotifications,
  loadTeamAccounts,
  loadTheme,
  removeSessionStorage,
  saveActiveSessionId,
  saveActiveTab,
  saveBatchCompletedAt,
  saveCategories,
  saveCurrentUser,
  saveLocale,
  saveSessionItems,
  saveSessionReviews,
  saveSessions,
  saveSessionSystemStock,
  saveSessionUserSystemStocks,
  saveStocktakeNotifications,
  saveTeamAccounts,
  saveTheme,
} from './utils/storage';
import { enqueueOutboxMutations, getPendingOutbox } from './utils/syncOutbox';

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
  const [systemUploadedAtMs, setSystemUploadedAtMs] = useState<number | undefined>(
    () => loadSessionSystemStock(loadActiveSessionId()).uploadedAtMs
  );
  const [userSystemStocks, setUserSystemStocks] = useState<
    Record<string, UserSystemStockDataset>
  >(() => loadSessionUserSystemStocks(loadActiveSessionId()));
  const [sessionReviews, setSessionReviews] = useState<Record<string, ComparisonReview>>(
    () => loadSessionReviews(loadActiveSessionId())
  );
  const [notifications, setNotifications] = useState<StocktakeNotification[]>(() =>
    loadStocktakeNotifications()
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
  const [securityConfig, setSecurityConfig] = useState<SecurityPasswordRecord | null>(() =>
    loadLocalSecurityConfig()
  );
  const [lockedBaseline, setLockedBaseline] = useState<LockedBaselineMetadata | null>(() =>
    loadLockedBaselineMeta()
  );
  const updateLockedBaseline = useCallback((meta: LockedBaselineMetadata | null) => {
    setLockedBaseline(meta);
    saveLockedBaselineMeta(meta);
  }, []);
  const [quotaExceeded, setQuotaExceeded] = useState<boolean>(() => isFirestoreQuotaPaused());
  const [quotaBannerDismissed, setQuotaBannerDismissed] = useState<boolean>(false);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);
  const inFlightCatalogUpsertsRef = useRef<Map<string, CatalogItem>>(new Map());
  const inFlightCatalogDeletesRef = useRef<Set<string>>(new Set());
  const inFlightBaselineStockRef = useRef<
    Map<string, { fileName: string; items: SystemStockItem[]; uploadedAtMs?: number }>
  >(new Map());
  const inFlightUserStockRef = useRef<
    Map<string, Record<string, UserSystemStockDataset | null>>
  >(new Map());
  const seenNotifIdsRef = useRef<Set<string>>(
    new Set(loadStocktakeNotifications().map((n) => n.id))
  );
  const hasNotifSnapshotRef = useRef<boolean>(false);

  const strings = STOCKTAKING_STRINGS[locale];
  const currentUserPerms = useMemo(
    () => (currentUser ? resolveUserPermissions(currentUser) : null),
    [currentUser]
  );

  const notify = useCallback(
    (message: string, variant: 'success' | 'error' | 'info' = 'info') => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      setToast({ id: Date.now(), message, variant });
      toastTimer.current = window.setTimeout(() => setToast(null), 3400);
    },
    []
  );

  const hasAutoSplitCatalogRef = useRef<boolean>(false);

  // Boot tasks: purge legacy per-item catalog outbox entries, test Firestore read, seed local IndexedDB catalog
  useEffect(() => {
    const cleanedPending = purgeLegacyCatalogOutboxMutations();
    setPendingCount(cleanedPending);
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
  useEffect(() => saveStocktakeNotifications(notifications), [notifications]);

  const isCloudAccount = Boolean(currentUser?.isCloudAccount);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const completedBannerTextRef = useRef(strings.header.completedBannerText);
  completedBannerTextRef.current = strings.header.completedBannerText;

  // Listen for Firestore daily quota circuit breaker events
  useEffect(() => {
    return subscribeQuotaExceeded((paused) => {
      setQuotaExceeded(paused);
      if (paused) {
        setQuotaBannerDismissed(false);
        const pendingLen = getPendingOutbox().length;
        setPendingCount(pendingLen);
        setSyncStatus(pendingLen > 0 ? 'pending' : 'synced');
      }
    });
  }, []);

  // Network & Firebase Auth readiness (ensure anonymous session on login screen too for live store preview)
  useEffect(() => {
    const goOnline = () => {
      setIsOnline(true);
      if (!auth.currentUser && !isCloudAccount) {
        void ensureAnonymousFirebaseAuth().catch(() => {});
      }
    };
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    if (!auth.currentUser && !isCloudAccount && navigator.onLine) {
      void ensureAnonymousFirebaseAuth().catch(() => {});
    }
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      setAuthUid(fbUser?.uid ?? null);
      if (!fbUser && !isCloudAccount && navigator.onLine) {
        void ensureAnonymousFirebaseAuth().catch(() => {});
      }
    });
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      unsubAuth();
    };
  }, [isCloudAccount]);

  // Flush pending outbox whenever online, Firebase auth is active, and quota is not paused
  const runFlush = useCallback(async () => {
    const currentPending = getPendingOutbox().length;
    if (!isOnline || !auth.currentUser || isFirestoreQuotaPaused()) {
      setPendingCount(currentPending);
      setSyncStatus(!isOnline ? 'offline' : currentPending > 0 ? 'pending' : 'synced');
      return;
    }
    if (currentPending === 0) {
      setPendingCount(0);
      setSyncStatus('synced');
      return;
    }
    setSyncStatus('syncing');
    const remaining = await flushPendingOutbox();
    setPendingCount(remaining);
    setSyncStatus(remaining > 0 ? 'pending' : 'synced');
  }, [isOnline]);

  const finishMutationSync = useCallback(
    (synced: boolean) => {
      const pendingLen = getPendingOutbox().length;
      setPendingCount(pendingLen);
      if (!isOnline) {
        setSyncStatus('offline');
        return;
      }
      if (isFirestoreQuotaPaused()) {
        setSyncStatus(pendingLen > 0 ? 'pending' : 'synced');
        return;
      }
      if (synced && pendingLen > 0) {
        void runFlush();
      } else {
        setSyncStatus(pendingLen > 0 ? 'pending' : 'synced');
      }
    },
    [isOnline, runFlush]
  );

  useEffect(() => {
    void runFlush();
  }, [authUid, isOnline, runFlush]);

  // Keep active PIN/team user's permissions and role live-synced if Owner edits them
  useEffect(() => {
    if (!currentUser || currentUser.isCloudAccount || currentUser.isBootstrappedOwner) return;
    const matched = teamAccounts.find((a) => a.id === currentUser.id);
    if (!matched) return;
    if (!matched.isActive) {
      setCurrentUser(null);
      return;
    }
    const nextPermsJson = JSON.stringify(matched.permissions || {});
    const curPermsJson = JSON.stringify(currentUser.permissions || {});
    const nextShelvesJson = JSON.stringify(matched.assignedShelves || []);
    const curShelvesJson = JSON.stringify(currentUser.assignedShelves || []);
    if (
      matched.role !== currentUser.role ||
      Boolean(matched.canUploadExcel) !== Boolean(currentUser.canUploadExcel) ||
      (matched.locationMode || 'unrestricted') !== (currentUser.locationMode || 'unrestricted') ||
      nextShelvesJson !== curShelvesJson ||
      nextPermsJson !== curPermsJson
    ) {
      setCurrentUser((prev) =>
        prev
          ? {
              ...prev,
              role: matched.role,
              locationMode: matched.locationMode || 'unrestricted',
              assignedShelves: matched.assignedShelves ? [...matched.assignedShelves] : [],
              canUploadExcel: matched.canUploadExcel,
              permissions: matched.permissions,
            }
          : prev
      );
    }
  }, [currentUser, teamAccounts]);

  // Fetch session and session data from cloud immediately if currentUser has a sessionId
  useEffect(() => {
    if (!currentUser?.sessionId || !authUid) return;
    const targetSessionId = currentUser.sessionId.trim();
    if (!targetSessionId) return;

    let cancelled = false;
    const foundSess = sessions.find((s) => s.id === targetSessionId);
    if (!foundSess) {
      void fetchSessionFromCloud(targetSessionId).then((cloudSess) => {
        if (cancelled || !cloudSess) return;
        setSessions((prev) => {
          if (prev.some((s) => s.id === cloudSess.id)) return prev;
          return [cloudSess, ...prev];
        });
      });
    }

    void fetchSessionDataFromCloud(targetSessionId, false).then((data) => {
      if (cancelled) return;
      if (data.systemStock.length > 0 || data.systemFileName) {
        setSystemStock(data.systemStock);
        setSystemFileName(data.systemFileName);
        saveSessionSystemStock(targetSessionId, data.systemFileName, data.systemStock);
      }
      if (data.items.length > 0) {
        setCountedItems(data.items);
        saveSessionItems(targetSessionId, data.items);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentUser?.sessionId, authUid, sessions]);

  const visibleSessions = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'owner' || currentUserPerms?.viewOwnerDashboard) return sessions;
    const assigned = sessions.filter((s) => isUserAssignedToSession(currentUser, s));
    if (currentUser.sessionId?.trim() && assigned.length === 0) {
      const existing = sessions.find((s) => s.id === currentUser.sessionId);
      if (existing) return [existing];
      return [{
        id: currentUser.sessionId.trim(),
        clientName: currentUser.name ? `الجلسة المخصصة (${currentUser.name})` : 'الجلسة المخصصة',
        requireExpiryDate: false,
        unknownItemMode: 'skip-name',
        defaultCategory: 'other',
        status: 'active',
        createdAt: Date.now(),
        finishedAt: null,
        expiresAt: null,
        ownerId: '',
        createdByName: '',
      } as StocktakeSession];
    }
    if (currentUser.role === 'counter') {
      const { locationMode, shelves: scopeTokens } = resolveUserAssignedShelves(
        currentUser,
        null,
        teamAccounts
      );
      const isGlobalCounter = !currentUser.sessionId?.trim();
      // Include active hierarchical Trax sessions for global counters so newly added/restricted members immediately see their matching category sessions
      const candidateMap = new Map<string, StocktakeSession>();
      for (const s of assigned) candidateMap.set(s.id, s);
      if (isGlobalCounter) {
        for (const s of sessions) {
          if (s.status === 'active' && s.id.startsWith('sess_trax_')) {
            candidateMap.set(s.id, s);
          }
        }
      }
      const activeNotCompleted = Array.from(candidateMap.values()).filter(
        (s) =>
          s.status === 'active' &&
          !isSessionCompletedForUser(
            currentUser,
            s,
            loadBatchCompletedAt(s.id, currentUser.id)
          )
      );
      if (locationMode === 'restricted' && scopeTokens.length > 0) {
        return activeNotCompleted.filter((s) => {
          const sessItems =
            s.id === activeSessionId && systemStock.length > 0
              ? systemStock
              : otherSessionsData[s.id]?.systemStock ?? loadSessionSystemStock(s.id).items;
          if (
            sessItems.length === 0 &&
            !s.id.startsWith('sess_trax_') &&
            isUserAssignedToSession(currentUser, s)
          ) {
            return true;
          }
          return sessionMatchesAssignedScope(s, sessItems, scopeTokens);
        });
      }
      return activeNotCompleted;
    }
    if (
      (currentUser.role === 'supervisor' ||
        currentUser.role === 'viewer' ||
        currentUserPerms?.viewComparison) &&
      !currentUser.sessionId?.trim() &&
      assigned.length === 0
    ) {
      return sessions.filter((s) => s.status === 'active');
    }
    return assigned;
  }, [
    currentUser,
    currentUserPerms,
    sessions,
    teamAccounts,
    activeSessionId,
    systemStock,
    otherSessionsData,
  ]);

  const effectiveActiveSessionId = useMemo(() => {
    if (!currentUser) return '';
    if (currentUser.sessionId?.trim()) {
      return currentUser.sessionId.trim();
    }
    if (currentUser.role !== 'owner' && !currentUserPerms?.viewOwnerDashboard) {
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
  }, [currentUser, currentUserPerms, visibleSessions, sessions, activeSessionId]);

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

  // Load session local + IndexedDB cache when switching effectiveActiveSessionId
  useEffect(() => {
    if (!effectiveActiveSessionId) {
      setCountedItems([]);
      setSystemStock([]);
      setSystemFileName('');
      setSystemUploadedAtMs(undefined);
      setUserSystemStocks({});
      setSessionReviews({});
      return;
    }
    let cancelled = false;
    setCountedItems(loadSessionItems(effectiveActiveSessionId));
    const localSys = loadSessionSystemStock(effectiveActiveSessionId);
    setSystemStock(localSys.items);
    setSystemFileName(localSys.fileName);
    setSystemUploadedAtMs(localSys.uploadedAtMs);
    setUserSystemStocks(loadSessionUserSystemStocks(effectiveActiveSessionId));
    setSessionReviews(loadSessionReviews(effectiveActiveSessionId));

    void Promise.all([
      loadSessionItemsOfflineAsync(effectiveActiveSessionId),
      loadSessionSystemStockOfflineAsync(effectiveActiveSessionId),
      loadSessionUserSystemStocksOfflineAsync(effectiveActiveSessionId),
      loadSessionReviewsOfflineAsync(effectiveActiveSessionId),
    ]).then(([idbItems, idbSys, idbUserSys, idbReviews]) => {
      if (cancelled) return;
      if (idbItems.length > 0) setCountedItems(idbItems);
      if (idbSys.items.length > 0 || idbSys.fileName) {
        setSystemStock(idbSys.items);
        setSystemFileName(idbSys.fileName);
        setSystemUploadedAtMs(idbSys.uploadedAtMs);
      }
      if (Object.keys(idbUserSys).length > 0) setUserSystemStocks(idbUserSys);
      if (Object.keys(idbReviews).length > 0) setSessionReviews(idbReviews);
    });

    return () => {
      cancelled = true;
    };
  }, [effectiveActiveSessionId]);

  // Subscribe to global Firestore collections when signed in
  useEffect(() => {
    if (!authUid) return;

    const unsubSessions = subscribeToSessions((cloudSessions) => {
      const pending = getPendingOutbox();
      const map = new Map<string, StocktakeSession>();
      // Preserve locally generated hierarchical Trax sessions (stored in IndexedDB without Firestore write spam)
      for (const localSess of loadSessions()) {
        if (localSess.id.startsWith('sess_trax_')) {
          map.set(localSess.id, localSess);
        }
      }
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
    let unsubNotifications: (() => void) | undefined;
    let unsubSecurity: (() => void) | undefined;

    if (currentUser) {
      unsubCats = subscribeToCategories((cloudCats) => {
        const map = new Map<string, ProductCategory>();
        for (const b of BUILTIN_CATEGORIES) map.set(b.id, b);
        for (const c of cloudCats) map.set(c.id, c);
        setCategories(Array.from(map.values()));
      });

      // Read-only cloud catalog sync merged non-destructively into local IndexedDB (zero per-item uploads)
      unsubCatalog = subscribeToCatalogItems((cloudCatalog, fromCache) => {
        if (!fromCache && cloudCatalog.length > 0) {
          const pendingDeletes = new Set<string>(inFlightCatalogDeletesRef.current);
          const pendingUpserts = Array.from(inFlightCatalogUpsertsRef.current.values());
          void syncCatalogFromCloudSnapshot({
            cloudItems: cloudCatalog,
            pendingUpserts,
            pendingDeletes,
          }).then(() => setCatalogVersion((v) => v + 1));
        }
      });

      const isVerifiedOwner = Boolean(
        currentUser.role === 'owner' &&
          currentUser.isCloudAccount &&
          auth.currentUser
      );
      unsubInvites = subscribeToOwnerInvites(isVerifiedOwner, setOwnerInvites);

      if (currentUser.role === 'owner' || currentUserPerms?.canCancelSessions) {
        unsubSecurity = subscribeToSecuritySettings((cfg) => {
          if (cfg) {
            setSecurityConfig(cfg);
            saveLocalSecurityConfig(cfg);
          }
        });
      }

      if (currentUser.role === 'owner' || currentUserPerms?.viewOwnerDashboard) {
        unsubNotifications = subscribeToStocktakeNotifications(true, (cloudNotifs) => {
          const pending = getPendingOutbox();
          const map = new Map<string, StocktakeNotification>();
          if (!auth.currentUser?.emailVerified) {
            for (const localN of loadStocktakeNotifications()) {
              map.set(localN.id, localN);
            }
          }
          for (const n of cloudNotifs) map.set(n.id, n);
          for (const mut of pending) {
            if (mut.type === 'upsert-notification') {
              const n = mut.payload as StocktakeNotification;
              map.set(n.id, n);
            } else if (mut.type === 'mark-notification-read') {
              const existing = map.get(mut.docId);
              if (existing) map.set(mut.docId, { ...existing, readByOwner: true });
            }
          }
          const merged = Array.from(map.values())
            .sort((a, b) => b.completedAtMs - a.completedAtMs)
            .slice(0, 120);

          const newlyArrived = merged.filter(
            (n) => !n.readByOwner && !seenNotifIdsRef.current.has(n.id)
          );
          for (const n of merged) seenNotifIdsRef.current.add(n.id);
          if (newlyArrived.length > 0 && (hasNotifSnapshotRef.current || Date.now() - newlyArrived[0].completedAtMs < 120000)) {
            const latest = newlyArrived[0];
            notifyRef.current(
              completedBannerTextRef.current(latest.userName, latest.storeName),
              'success'
            );
          }
          hasNotifSnapshotRef.current = true;
          setNotifications(merged);
        });
      }
    }

    return () => {
      unsubSessions();
      unsubTeam();
      unsubCats?.();
      unsubCatalog?.();
      unsubInvites?.();
      unsubNotifications?.();
      unsubSecurity?.();
    };
  }, [
    authUid,
    currentUser?.id,
    currentUser?.role,
    currentUser?.isCloudAccount,
    currentUserPerms?.viewOwnerDashboard,
    currentUserPerms?.canCancelSessions,
  ]);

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

    const unsubSys = subscribeToSessionSystemAll(effectiveActiveSessionId, (data) => {
      const pending = getPendingOutbox().filter(
        (m) => m.sessionId === effectiveActiveSessionId
      );
      const inFlightBase = inFlightBaselineStockRef.current.get(effectiveActiveSessionId);
      const inFlightUsers = inFlightUserStockRef.current.get(effectiveActiveSessionId);

      let nextSysItems = data.items;
      let nextSysFile = data.fileName;
      let nextSysUploadedAtMs = data.baselineUploadedAtMs;
      let hasAuthoritativeBaseOverride = false;

      if (inFlightBase) {
        nextSysItems = inFlightBase.items;
        nextSysFile = inFlightBase.fileName;
        nextSysUploadedAtMs = inFlightBase.uploadedAtMs;
        hasAuthoritativeBaseOverride = true;
      }

      const pendingBase = pending.filter((m) => m.type === 'upsert-system-stock').pop();
      if (pendingBase) {
        const p = pendingBase.payload as {
          fileName: string;
          items: SystemStockItem[];
          uploadedAtMs?: number;
        };
        nextSysItems = p.items;
        nextSysFile = p.fileName;
        nextSysUploadedAtMs = p.uploadedAtMs;
        hasAuthoritativeBaseOverride = true;
      }

      if (nextSysItems.length > 0 || nextSysFile) {
        setSystemStock(nextSysItems);
        setSystemFileName(nextSysFile);
        setSystemUploadedAtMs(nextSysUploadedAtMs);
        saveSessionSystemStock(
          effectiveActiveSessionId,
          nextSysFile,
          nextSysItems,
          nextSysUploadedAtMs
        );
      } else if (
        (!data.fromCache || hasAuthoritativeBaseOverride) &&
        !effectiveActiveSessionId.startsWith('sess_trax_')
      ) {
        setSystemStock([]);
        setSystemFileName('');
        setSystemUploadedAtMs(undefined);
        saveSessionSystemStock(effectiveActiveSessionId, '', []);
      }

      const localUserStocks = loadSessionUserSystemStocks(effectiveActiveSessionId);
      const nextUserStocks: Record<string, UserSystemStockDataset> =
        data.fromCache && Object.keys(data.userSystemStocks).length === 0
          ? { ...localUserStocks }
          : { ...data.userSystemStocks };

      if (inFlightUsers) {
        for (const [uidKey, ds] of Object.entries(inFlightUsers)) {
          if (ds && (ds.items.length > 0 || ds.fileName)) {
            nextUserStocks[uidKey] = ds;
          } else {
            delete nextUserStocks[uidKey];
          }
        }
      }

      for (const mut of pending) {
        if (mut.type === 'upsert-user-system-stock') {
          const p = mut.payload as {
            targetUserId?: string;
            userId?: string;
            fileName: string;
            items: SystemStockItem[];
            uploadedAtMs?: number;
          };
          const targetUid = p.targetUserId || p.userId || '';
          if (targetUid) {
            if (p.items.length > 0) {
              nextUserStocks[targetUid] = {
                fileName: p.fileName,
                items: p.items,
                ...(typeof p.uploadedAtMs === 'number' ? { uploadedAtMs: p.uploadedAtMs } : {}),
              };
            } else {
              delete nextUserStocks[targetUid];
            }
          }
        }
      }
      setUserSystemStocks(nextUserStocks);
      saveSessionUserSystemStocks(effectiveActiveSessionId, nextUserStocks);
    });

    let unsubReviews: (() => void) | undefined;
    const canViewComparison = Boolean(
      currentUserPerms?.viewComparison || currentUserPerms?.viewOwnerDashboard
    );
    if (canViewComparison) {
      unsubReviews = subscribeToSessionReviews(effectiveActiveSessionId, (cloudReviews) => {
        const pending = getPendingOutbox().filter(
          (m) =>
            m.sessionId === effectiveActiveSessionId &&
            (m.type === 'upsert-comparison-review' || m.type === 'delete-comparison-review')
        );
        const merged: Record<string, ComparisonReview> = { ...cloudReviews };
        for (const mut of pending) {
          if (mut.type === 'upsert-comparison-review') {
            const rev = mut.payload as ComparisonReview;
            if (rev?.rowKey) merged[rev.rowKey] = rev;
          } else if (mut.type === 'delete-comparison-review') {
            delete merged[mut.docId];
          }
        }
        setSessionReviews(merged);
        saveSessionReviews(effectiveActiveSessionId, merged);
      });
    }

    return () => {
      unsubItems();
      unsubSys();
      unsubReviews?.();
    };
  }, [authUid, effectiveActiveSessionId, currentUserPerms?.viewComparison, currentUserPerms?.viewOwnerDashboard]);

  const loadAllSessionsForComparison = useCallback(async () => {
    const canViewComp = Boolean(
      currentUserPerms?.viewComparison || currentUserPerms?.viewOwnerDashboard
    );
    const scopeSessions =
      currentUser?.role === 'owner' || currentUserPerms?.viewOwnerDashboard
        ? sessions
        : canViewComp || (currentUser?.role === 'counter' && visibleSessions.length > 1)
          ? visibleSessions
          : [];
    if (!currentUser || scopeSessions.length === 0) return;

    // Seed from IndexedDB / localStorage cache immediately so offline/instant switch works
    const localSnapshot: Record<string, SessionComparisonDataset> = {};
    const pendingAll = getPendingOutbox();

    await Promise.all(
      scopeSessions
        .filter((s) => s.id !== effectiveActiveSessionId)
        .map(async (s) => {
          const [localItems, localSys, localUserSys, localReviews] = await Promise.all([
            loadSessionItemsOfflineAsync(s.id),
            loadSessionSystemStockOfflineAsync(s.id),
            loadSessionUserSystemStocksOfflineAsync(s.id),
            canViewComp ? loadSessionReviewsOfflineAsync(s.id) : Promise.resolve({}),
          ]);
          localSnapshot[s.id] = {
            countedItems: localItems,
            systemStock: localSys.items,
            systemFileName: localSys.fileName || s.systemFileName || '',
            userSystemStocks: localUserSys,
            reviews: localReviews,
          };
        })
    );
    setOtherSessionsData(localSnapshot);

    if (!auth.currentUser || !navigator.onLine) return;

    setIsLoadingAllStores(true);
    try {
      const includeReviews = canViewComp;
      const results = await Promise.all(
        scopeSessions
          .filter((s) => s.id !== effectiveActiveSessionId)
          .map(async (s) => {
            try {
              const cloud = await fetchSessionDataFromCloud(s.id, includeReviews);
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
                const fallbackLocal = await loadSessionSystemStockOfflineAsync(s.id);
                if (fallbackLocal.items.length > 0) {
                  sysStock = fallbackLocal.items;
                  sysFile = fallbackLocal.fileName || s.systemFileName || '';
                }
              }

              const mergedUserStocks: Record<string, UserSystemStockDataset> = {
                ...cloud.userSystemStocks,
              };
              for (const mut of pending) {
                if (mut.type === 'upsert-user-system-stock') {
                  const p = mut.payload as {
                    targetUserId: string;
                    fileName: string;
                    items: SystemStockItem[];
                  };
                  if (p.targetUserId) {
                    if (p.items.length > 0) {
                      mergedUserStocks[p.targetUserId] = {
                        fileName: p.fileName,
                        items: p.items,
                      };
                    } else {
                      delete mergedUserStocks[p.targetUserId];
                    }
                  }
                }
              }
              saveSessionUserSystemStocks(s.id, mergedUserStocks);

              const mergedReviews: Record<string, ComparisonReview> = includeReviews
                ? { ...cloud.reviews }
                : {};
              if (includeReviews) {
                for (const mut of pending) {
                  if (mut.type === 'upsert-comparison-review') {
                    const rev = mut.payload as ComparisonReview;
                    if (rev?.rowKey) mergedReviews[rev.rowKey] = rev;
                  }
                }
                saveSessionReviews(s.id, mergedReviews);
              }

              return [
                s.id,
                {
                  countedItems: mergedItems,
                  systemStock: sysStock,
                  systemFileName: sysFile,
                  userSystemStocks: mergedUserStocks,
                  reviews: mergedReviews,
                },
              ] as const;
            } catch {
              const [fallbackLocal, fallbackItems, fallbackUserStocks, fallbackReviews] =
                await Promise.all([
                  loadSessionSystemStockOfflineAsync(s.id),
                  loadSessionItemsOfflineAsync(s.id),
                  loadSessionUserSystemStocksOfflineAsync(s.id),
                  includeReviews ? loadSessionReviewsOfflineAsync(s.id) : Promise.resolve({}),
                ]);
              return [
                s.id,
                {
                  countedItems: fallbackItems,
                  systemStock: fallbackLocal.items,
                  systemFileName: fallbackLocal.fileName || s.systemFileName || '',
                  userSystemStocks: fallbackUserStocks,
                  reviews: fallbackReviews,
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
  }, [currentUser, currentUserPerms, sessions, visibleSessions, effectiveActiveSessionId]);

  useEffect(() => {
    if (!currentUser) return;
    const isCompRole = Boolean(
      currentUserPerms?.viewComparison || currentUserPerms?.viewOwnerDashboard
    );
    if (
      (isCompRole &&
        (activeTab === 'comparison' ||
          activeTab === 'quick-count' ||
          activeTab === 'owner')) ||
      (currentUser.role === 'counter' &&
        activeTab === 'quick-count' &&
        visibleSessions.length > 1)
    ) {
      void loadAllSessionsForComparison();
    }
  }, [
    currentUser,
    currentUserPerms,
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
        userSystemStocks,
        reviews: sessionReviews,
      };
    }
    return merged;
  }, [
    otherSessionsData,
    effectiveActiveSessionId,
    countedItems,
    systemStock,
    systemFileName,
    userSystemStocks,
    sessionReviews,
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

  const handleCreateSession = async (payload: {
    clientName: string;
    requireExpiryDate: boolean;
    unknownItemMode: UnknownItemMode;
    defaultCategory: string;
    assignedUserIds: string[];
    assignedUserNames: string[];
    newUsers: Array<{
      name: string;
      pin: string;
      role: UserRole;
      locationMode: UserLocationMode;
      assignedShelves: string[];
      canUploadExcel: boolean;
      dedicatedStock?: UserSystemStockDataset;
    }>;
    assignedUserStocks?: Record<string, UserSystemStockDataset>;
    assignedUserUploadExcel?: Record<string, boolean>;
    initialSystemStock?: { fileName: string; items: SystemStockItem[] };
  }) => {
    if (!currentUser) return;
    const now = Date.now();
    const sessionId = `sess_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const userStocksMap: Record<string, UserSystemStockDataset> = {};
    const userFileMap: Record<string, string> = {};
    const userUploadExcelMap: Record<string, boolean> = {};

    const createdUsers: AppUser[] = payload.newUsers.map((u, idx) => {
      const cleanedShelves =
        u.locationMode === 'restricted'
          ? Array.from(new Set(u.assignedShelves.map((s) => s.trim()).filter(Boolean)))
          : [];
      const userId = `team_${now.toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      if (u.dedicatedStock && u.dedicatedStock.items.length > 0) {
        userStocksMap[userId] = { ...u.dedicatedStock, uploadedAtMs: now };
        userFileMap[userId] = u.dedicatedStock.fileName;
      }
      userUploadExcelMap[userId] = Boolean(u.canUploadExcel);
      return {
        id: userId,
        name: u.name.trim(),
        pin: u.pin.trim(),
        role: u.role || 'counter',
        isActive: true,
        sessionId,
        locationMode: u.locationMode || 'unrestricted',
        assignedShelves: cleanedShelves,
        canUploadExcel: Boolean(u.canUploadExcel),
        createdAt: now + idx,
      };
    });

    if (payload.assignedUserStocks) {
      for (const [uid, ds] of Object.entries(payload.assignedUserStocks)) {
        if (ds && ds.items.length > 0) {
          userStocksMap[uid] = { ...ds, uploadedAtMs: now };
          userFileMap[uid] = ds.fileName;
        }
      }
    }

    if (payload.assignedUserUploadExcel) {
      for (const [uid, allowed] of Object.entries(payload.assignedUserUploadExcel)) {
        userUploadExcelMap[uid] = Boolean(allowed);
      }
    }

    const userShelfMap: Record<string, string[]> = {};
    for (const acc of createdUsers) {
      if (acc.locationMode === 'restricted' && (acc.assignedShelves?.length || 0) > 0) {
        userShelfMap[acc.id] = acc.assignedShelves!;
      }
    }

    const combinedIds = Array.from(
      new Set([...payload.assignedUserIds, ...createdUsers.map((u) => u.id)])
    );
    const combinedNames = Array.from(
      new Set([...payload.assignedUserNames, ...createdUsers.map((u) => u.name)])
    );

    const attachedItems = payload.initialSystemStock?.items ?? [];
    const attachedFileName =
      attachedItems.length > 0 ? payload.initialSystemStock?.fileName || '' : '';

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
      systemFileName: attachedFileName,
      assignedUserIds: combinedIds,
      assignedUserNames: combinedNames,
      ...(Object.keys(userShelfMap).length > 0 ? { userShelfMap } : {}),
      ...(Object.keys(userFileMap).length > 0 ? { userFileMap } : {}),
      ...(Object.keys(userUploadExcelMap).length > 0 ? { userUploadExcelMap } : {}),
      updatedAt: now,
    };

    if (createdUsers.length > 0) {
      setTeamAccounts((prev) => [...prev, ...createdUsers]);
    }

    if (attachedItems.length > 0) {
      inFlightBaselineStockRef.current.set(sessionId, {
        fileName: attachedFileName,
        items: attachedItems,
        uploadedAtMs: now,
      });
      saveSessionSystemStock(sessionId, attachedFileName, attachedItems, now);
      setSystemStock(attachedItems);
      setSystemFileName(attachedFileName);
      setSystemUploadedAtMs(now);
    }

    if (Object.keys(userStocksMap).length > 0) {
      inFlightUserStockRef.current.set(sessionId, { ...userStocksMap });
      saveSessionUserSystemStocks(sessionId, userStocksMap);
      setUserSystemStocks(userStocksMap);
    }

    setSessions((prev) => [newSession, ...prev]);
    setActiveSessionId(newSession.id);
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

    try {
      // Ensure parent session doc exists in Firestore before subcollection writes (rules check exists(session))
      await syncOrQueueMutation({
        type: 'upsert-session',
        docId: newSession.id,
        payload: newSession,
      });

      const followUpWrites: Promise<boolean>[] = [];
      for (const acc of createdUsers) {
        followUpWrites.push(
          syncOrQueueMutation({
            type: 'upsert-team-account',
            docId: acc.id,
            payload: acc,
          })
        );
      }
      if (attachedItems.length > 0) {
        followUpWrites.push(
          syncOrQueueMutation({
            type: 'upsert-system-stock',
            sessionId,
            docId: 'baseline',
            payload: {
              sessionId,
              fileName: attachedFileName,
              items: attachedItems,
              uploadedAtMs: now,
            },
          })
        );
      }
      for (const [targetUid, ds] of Object.entries(userStocksMap)) {
        followUpWrites.push(
          syncOrQueueMutation({
            type: 'upsert-user-system-stock',
            sessionId,
            docId: `user_${targetUid}`,
            payload: {
              sessionId,
              targetUserId: targetUid,
              fileName: ds.fileName,
              items: ds.items,
              uploadedAtMs: ds.uploadedAtMs ?? now,
            },
          })
        );
      }
      await Promise.all(followUpWrites);
      await runFlush();
    } finally {
      inFlightBaselineStockRef.current.delete(sessionId);
      inFlightUserStockRef.current.delete(sessionId);
    }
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
    }).then(finishMutationSync);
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
    }).then(finishMutationSync);
  };

  const handleReopenSession = (session: StocktakeSession) => {
    const updated: StocktakeSession = {
      ...session,
      status: 'active',
      finishedAt: null,
      expiresAt: null,
      completedByUserMap: {},
      updatedAt: Date.now(),
    };
    if (currentUser) {
      saveBatchCompletedAt(session.id, currentUser.id, null);
    }
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    void syncOrQueueMutation({
      type: 'upsert-session',
      docId: updated.id,
      payload: updated,
    }).then(finishMutationSync);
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
    }).then(finishMutationSync);
  };

  const handleUploadSystemStockForSession = async (
    targetSessionId: string,
    items: SystemStockItem[],
    fileName: string
  ) => {
    if (!targetSessionId) return;
    const uploadedAt = Date.now();
    inFlightBaselineStockRef.current.set(targetSessionId, {
      fileName,
      items,
      uploadedAtMs: uploadedAt,
    });
    saveSessionSystemStock(targetSessionId, fileName, items, uploadedAt);

    if (targetSessionId === effectiveActiveSessionId) {
      setSystemStock(items);
      setSystemFileName(fileName);
      setSystemUploadedAtMs(uploadedAt);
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

    try {
      const targetSess = sessions.find((s) => s.id === targetSessionId);
      if (targetSess) {
        const updatedSession: StocktakeSession = {
          ...targetSess,
          systemFileName: fileName,
          ...(items.length > 0 ? { completedByUserMap: {} } : {}),
          updatedAt: uploadedAt,
        };
        if (items.length > 0 && currentUser) {
          saveBatchCompletedAt(targetSessionId, currentUser.id, null);
        }
        setSessions((prev) =>
          prev.map((s) => (s.id === updatedSession.id ? updatedSession : s))
        );
        await syncOrQueueMutation({
          type: 'upsert-session',
          docId: updatedSession.id,
          payload: updatedSession,
        });
      }

      const ok = await syncOrQueueMutation({
        type: 'upsert-system-stock',
        sessionId: targetSessionId,
        docId: 'baseline',
        payload: { sessionId: targetSessionId, fileName, items, uploadedAtMs: uploadedAt },
      });
      finishMutationSync(ok);
    } finally {
      inFlightBaselineStockRef.current.delete(targetSessionId);
    }
  };

  const handleClearSystemStockForSession = async (targetSessionId: string) => {
    if (!targetSessionId) return;
    inFlightBaselineStockRef.current.set(targetSessionId, { fileName: '', items: [] });
    saveSessionSystemStock(targetSessionId, '', []);
    if (targetSessionId === effectiveActiveSessionId) {
      setSystemStock([]);
      setSystemFileName('');
      setSystemUploadedAtMs(undefined);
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

    try {
      const targetSess = sessions.find((s) => s.id === targetSessionId);
      if (targetSess) {
        const updatedSession: StocktakeSession = {
          ...targetSess,
          systemFileName: '',
          updatedAt: Date.now(),
        };
        setSessions((prev) =>
          prev.map((s) => (s.id === updatedSession.id ? updatedSession : s))
        );
        await syncOrQueueMutation({
          type: 'upsert-session',
          docId: updatedSession.id,
          payload: updatedSession,
        });
      }

      await syncOrQueueMutation({
        type: 'upsert-system-stock',
        sessionId: targetSessionId,
        docId: 'baseline',
        payload: { sessionId: targetSessionId, fileName: '', items: [] },
      });
      await runFlush();
    } finally {
      inFlightBaselineStockRef.current.delete(targetSessionId);
    }
  };

  const handleUploadUserSystemStockForSession = async (
    targetSessionId: string,
    targetUserId: string,
    items: SystemStockItem[],
    fileName: string
  ) => {
    if (!targetSessionId || !targetUserId) return;
    const uploadedAt = Date.now();
    const prevInFlight = inFlightUserStockRef.current.get(targetSessionId) || {};
    inFlightUserStockRef.current.set(targetSessionId, {
      ...prevInFlight,
      [targetUserId]: items.length > 0 ? { fileName, items, uploadedAtMs: uploadedAt } : null,
    });

    const currentMap = loadSessionUserSystemStocks(targetSessionId);
    const nextMap: Record<string, UserSystemStockDataset> = { ...currentMap };
    if (items.length > 0) {
      nextMap[targetUserId] = { fileName, items, uploadedAtMs: uploadedAt };
    } else {
      delete nextMap[targetUserId];
    }
    saveSessionUserSystemStocks(targetSessionId, nextMap);

    if (targetSessionId === effectiveActiveSessionId) {
      setUserSystemStocks(nextMap);
    }
    setOtherSessionsData((prev) => {
      const existing = prev[targetSessionId] || {
        countedItems: loadSessionItems(targetSessionId),
        systemStock: loadSessionSystemStock(targetSessionId).items,
        systemFileName: loadSessionSystemStock(targetSessionId).fileName,
      };
      return {
        ...prev,
        [targetSessionId]: {
          ...existing,
          userSystemStocks: nextMap,
        },
      };
    });

    try {
      const targetSess = sessions.find((s) => s.id === targetSessionId);
      if (targetSess) {
        const nextFileMap = { ...(targetSess.userFileMap || {}) };
        const nextCompletedMap = { ...(targetSess.completedByUserMap || {}) };
        if (items.length > 0 && fileName) {
          nextFileMap[targetUserId] = fileName;
          delete nextCompletedMap[targetUserId];
          saveBatchCompletedAt(targetSessionId, targetUserId, null);
        } else {
          delete nextFileMap[targetUserId];
        }
        const updatedSession: StocktakeSession = {
          ...targetSess,
          userFileMap: nextFileMap,
          completedByUserMap: nextCompletedMap,
          updatedAt: uploadedAt,
        };
        setSessions((prev) =>
          prev.map((s) => (s.id === updatedSession.id ? updatedSession : s))
        );
        const canMutateSessionDoc =
          currentUser?.role === 'owner' ||
          (auth.currentUser?.uid && targetSess.ownerId === auth.currentUser.uid);
        if (canMutateSessionDoc) {
          await syncOrQueueMutation({
            type: 'upsert-session',
            docId: updatedSession.id,
            payload: updatedSession,
          });
        }
      }

      await syncOrQueueMutation({
        type: 'upsert-user-system-stock',
        sessionId: targetSessionId,
        docId: `user_${targetUserId}`,
        payload: {
          sessionId: targetSessionId,
          targetUserId,
          fileName,
          items,
          ...(items.length > 0 ? { uploadedAtMs: uploadedAt } : {}),
        },
      });
      await runFlush();
    } finally {
      const cur = inFlightUserStockRef.current.get(targetSessionId);
      if (cur) {
        delete cur[targetUserId];
        if (Object.keys(cur).length === 0) {
          inFlightUserStockRef.current.delete(targetSessionId);
        }
      }
    }
  };

  const handleUploadSystemStock = (items: SystemStockItem[], fileName: string) => {
    handleUploadSystemStockForSession(effectiveActiveSessionId, items, fileName);
  };

  const handleClearSystemStock = () => {
    handleClearSystemStockForSession(effectiveActiveSessionId);
  };

  const handleUpdateSystemItemImage = (barcode: string, shelf: string, imageUrl: string) => {
    if (!effectiveActiveSessionId) return;
    const cleanBarcode = barcode.trim();
    if (!cleanBarcode) return;
    const normShelf = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
    const targetShelf = normShelf(shelf);
    const cleanUrl = imageUrl.trim();

    const applyImagePatch = (list: SystemStockItem[]): { changed: boolean; next: SystemStockItem[] } => {
      let changed = false;
      const hasShelfMatch =
        Boolean(targetShelf) &&
        list.some(
          (i) => i.barcode.trim() === cleanBarcode && normShelf(i.shelf) === targetShelf
        );

      const next = list.map((item) => {
        if (item.barcode.trim() !== cleanBarcode) return item;
        const itemShelf = normShelf(item.shelf);
        const matches = hasShelfMatch
          ? itemShelf === targetShelf
          : !targetShelf || !itemShelf || itemShelf === targetShelf;
        if (!matches) return item;
        changed = true;
        if (cleanUrl) {
          return { ...item, imageUrl: cleanUrl };
        }
        const copy = { ...item };
        delete copy.imageUrl;
        return copy;
      });
      return { changed, next };
    };

    const myDs = currentUser ? userSystemStocks[currentUser.id] : undefined;
    if (currentUser && myDs && myDs.items.length > 0) {
      const patchedUser = applyImagePatch(myDs.items);
      if (patchedUser.changed) {
        void handleUploadUserSystemStockForSession(
          effectiveActiveSessionId,
          currentUser.id,
          patchedUser.next,
          myDs.fileName || 'UserStock.xlsx'
        );
        return;
      }
    }

    const patchedSys = applyImagePatch(systemStock);
    if (patchedSys.changed) {
      void handleUploadSystemStockForSession(
        effectiveActiveSessionId,
        patchedSys.next,
        systemFileName || 'System.xlsx'
      );
    }
  };

  const handleUpsertCountedItem = (item: CountedItem, learnedCatalog?: CatalogItem) => {
    // 1. Save immediately to React state & local IndexedDB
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

    // 2. Sync to Firestore in debounced compressed batch chunks (or keep safely queued when quota paused)
    const pendingNow = queueChunkedMutation(
      {
        type: 'upsert-item',
        sessionId: item.sessionId,
        docId: item.id,
        payload: item,
      },
      (remaining) => {
        setPendingCount(remaining);
        setSyncStatus(!navigator.onLine ? 'offline' : remaining > 0 ? 'pending' : 'synced');
      }
    );
    setPendingCount(pendingNow);
    setSyncStatus(!isOnline ? 'offline' : pendingNow > 0 ? 'pending' : 'synced');

    // 3. Learned SKU stays in local IndexedDB catalog only (no individual Firestore doc writes)
    if (learnedCatalog) {
      void upsertCatalogItems([learnedCatalog]).then(() => setCatalogVersion((v) => v + 1));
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
    }).then(finishMutationSync);
  };

  const handleDeleteCountedItemsBatch = async (
    targets: Array<{ id: string; sessionId: string }>
  ) => {
    if (targets.length === 0) return;
    const idsBySession = new Map<string, Set<string>>();
    for (const t of targets) {
      const sId = t.sessionId || effectiveActiveSessionId;
      if (!sId || !t.id) continue;
      let set = idsBySession.get(sId);
      if (!set) {
        set = new Set<string>();
        idsBySession.set(sId, set);
      }
      set.add(t.id);
    }
    if (idsBySession.size === 0) return;

    const activeIdsToRemove = idsBySession.get(effectiveActiveSessionId);
    if (activeIdsToRemove && activeIdsToRemove.size > 0) {
      setCountedItems((prev) => {
        const next = prev.filter((i) => !activeIdsToRemove.has(i.id));
        saveSessionItems(effectiveActiveSessionId, next);
        return next;
      });
    }

    const otherEntries = Array.from(idsBySession.entries()).filter(
      ([sId]) => sId !== effectiveActiveSessionId
    );
    if (otherEntries.length > 0) {
      setOtherSessionsData((prev) => {
        const next = { ...prev };
        for (const [sId, idSet] of otherEntries) {
          const existingDs = next[sId];
          const baseItems = existingDs
            ? existingDs.countedItems
            : loadSessionItems(sId);
          const filtered = baseItems.filter((i) => !idSet.has(i.id));
          saveSessionItems(sId, filtered);
          if (existingDs) {
            next[sId] = { ...existingDs, countedItems: filtered };
          }
        }
        return next;
      });
    }

    const cloudTargets: Array<{ sessionId: string; itemId: string }> = [];
    for (const [sId, idSet] of idsBySession.entries()) {
      for (const itemId of idSet) {
        cloudTargets.push({ sessionId: sId, itemId });
      }
    }

    if (navigator.onLine && auth.currentUser && !isFirestoreQuotaPaused()) {
      try {
        await batchDeleteCountedItemsCloud(cloudTargets);
        return;
      } catch {
        // Fall through to queued offline deletes without per-item retry storm
      }
    }

    enqueueOutboxMutations(
      cloudTargets.map((entry) => ({
        type: 'delete-item' as const,
        sessionId: entry.sessionId,
        docId: entry.itemId,
        payload: null,
      }))
    );
    finishMutationSync(false);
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
    }).then(finishMutationSync);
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
    }).then(finishMutationSync);
  };

  // Catalog updates stay strictly in local IndexedDB (zero individual Firestore doc writes)
  const handleSyncCatalogItems = async (items: CatalogItem[]) => {
    const validItems = items.filter((i) => i.barcode?.trim());
    if (validItems.length === 0) return;
    await upsertCatalogItems(validItems);
    setCatalogVersion((v) => v + 1);
  };

  const handleDeleteCatalogItems = async (barcodes: string[]) => {
    const cleaned = Array.from(new Set(barcodes.map((b) => b.trim()).filter(Boolean)));
    if (cleaned.length === 0) return;
    await deleteCatalogItemsByBarcodes(cleaned);
    setCatalogVersion((v) => v + 1);
  };

  const handleClearLocalCatalog = async () => {
    await clearCatalogDb();
    setCatalogVersion((v) => v + 1);
    updateLockedBaseline(null);
  };

  /**
   * Splits items (from IndexedDB Catalog or uploaded Excel) into hierarchical sessions
   * ordered by Actual Category -> Actual Location -> Trax location -> bin.
   * Persists immediately to localStorage + IndexedDB with ZERO individual Firestore doc uploads.
   */
  const handleSplitItemsIntoHierarchicalSessions = useCallback(
    (
      items: SystemStockItem[],
      sourceName: string,
      options?: { silent?: boolean; skipCatalogSync?: boolean }
    ): number => {
      if (!currentUser || items.length === 0) return 0;
      const groups = groupItemsByTraxHierarchy(items);
      if (groups.length === 0) return 0;

      const now = Date.now();
      const allActiveUserIds = teamAccounts
        .filter((acc) => acc.isActive)
        .map((acc) => acc.id);
      const allActiveUserNames = teamAccounts
        .filter((acc) => acc.isActive)
        .map((acc) => acc.name);

      const createdOrUpdatedSessions: StocktakeSession[] = [];
      const nextOtherData: Record<string, SessionComparisonDataset> = {};

      groups.forEach((group, idx) => {
        const existing = sessions.find((s) => s.id === group.sessionId);
        const sess: StocktakeSession = existing
          ? {
              ...existing,
              clientName: group.actualCategory,
              defaultCategory: group.actualCategory,
              systemFileName: sourceName,
              status: 'active',
              updatedAt: now,
            }
          : {
              id: group.sessionId,
              clientName: group.actualCategory,
              requireExpiryDate: false,
              unknownItemMode: 'skip-name',
              defaultCategory: group.actualCategory,
              status: 'active',
              createdAt: now - idx,
              finishedAt: null,
              expiresAt: null,
              ownerId: auth.currentUser?.uid || currentUser.id,
              createdByName: currentUser.name,
              systemFileName: sourceName,
              assignedUserIds: allActiveUserIds,
              assignedUserNames: allActiveUserNames,
              updatedAt: now,
            };

        createdOrUpdatedSessions.push(sess);
        saveSessionSystemStock(sess.id, sourceName, group.items, now);
        nextOtherData[sess.id] = {
          countedItems: loadSessionItems(sess.id),
          systemStock: group.items,
          systemFileName: sourceName,
          userSystemStocks: loadSessionUserSystemStocks(sess.id),
          reviews: loadSessionReviews(sess.id),
        };
      });

      setSessions((prev) => {
        const map = new Map<string, StocktakeSession>();
        for (const s of prev) map.set(s.id, s);
        for (const s of createdOrUpdatedSessions) map.set(s.id, s);
        return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
      });

      setOtherSessionsData((prev) => ({
        ...prev,
        ...nextOtherData,
      }));

      const targetActive =
        createdOrUpdatedSessions.find((s) => s.id === effectiveActiveSessionId) ||
        createdOrUpdatedSessions[0];
      if (targetActive) {
        const targetGroup = groups.find((g) => g.sessionId === targetActive.id);
        setActiveSessionId(targetActive.id);
        if (targetGroup) {
          setSystemStock(targetGroup.items);
          setSystemFileName(sourceName);
          setSystemUploadedAtMs(now);
        }
      }

      // Sync to local IndexedDB catalog automatically so scanner & Catalog tab stay 100% aligned
      if (!options?.skipCatalogSync) {
        const catalogRows = systemStockToCatalogItems(items);
        if (catalogRows.length > 0) {
          void upsertCatalogItems(catalogRows).then(() => {
            setCatalogVersion((v) => v + 1);
          });
        }
      }

      // Mark and lock baseline metadata with Owner PIN protection
      updateLockedBaseline({
        fileName: sourceName,
        approvedAtMs: now,
        itemCount: items.length,
        categoriesCount: groups.length,
        approvedBy: currentUser.name,
      });

      if (!options?.silent) {
        notify(
          locale === 'ar'
            ? `تم تنظيم ${items.length.toLocaleString('en-US')} صنف تلقائياً في ${groups.length} جلسة هرمية وقفله بكود المالك 🔒`
            : `Automatically organized ${items.length.toLocaleString('en-US')} items into ${groups.length} hierarchical session(s) and locked with Owner PIN 🔒`,
          'success'
        );
      }
      return groups.length;
    },
    [
      currentUser,
      teamAccounts,
      sessions,
      effectiveActiveSessionId,
      locale,
      notify,
      updateLockedBaseline,
    ]
  );

  // Auto-organize existing IndexedDB catalog items into hierarchical sessions once on boot if none exist yet
  useEffect(() => {
    if (!currentUser || hasAutoSplitCatalogRef.current) return;
    const alreadyHasTraxSessions = sessions.some((s) => s.id.startsWith('sess_trax_'));
    if (alreadyHasTraxSessions) {
      hasAutoSplitCatalogRef.current = true;
      return;
    }
    let cancelled = false;
    void getAllCatalogItems().then((all) => {
      if (cancelled) return;
      const hasImportedOrTrax = all.some(
        (i) =>
          i.actualCategory ||
          i.actualLocation ||
          i.traxLocation ||
          i.source === 'imported'
      );
      if (all.length > 0 && (hasImportedOrTrax || all.length > 10)) {
        hasAutoSplitCatalogRef.current = true;
        const sysItems = catalogItemsToSystemStock(all);
        handleSplitItemsIntoHierarchicalSessions(
          sysItems,
          locale === 'ar' ? 'الكتالوج المحلي (IndexedDB)' : 'Local IndexedDB Catalog',
          { silent: true, skipCatalogSync: true }
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser, sessions, catalogVersion, handleSplitItemsIntoHierarchicalSessions, locale]);

  const handleSaveCategory = (cat: ProductCategory) => {
    setCategories((prev) => {
      const exists = prev.some((c) => c.id === cat.id);
      return exists ? prev.map((c) => (c.id === cat.id ? cat : c)) : [...prev, cat];
    });
    void syncOrQueueMutation({
      type: 'upsert-category',
      docId: cat.id,
      payload: cat,
    }).then(finishMutationSync);
  };

  const handleDeleteCategory = (catId: string) => {
    setCategories((prev) => prev.filter((c) => c.id !== catId));
    void syncOrQueueMutation({
      type: 'delete-category',
      docId: catId,
      payload: null,
    }).then(finishMutationSync);
  };

  const handleUpsertComparisonReview = (review: ComparisonReview) => {
    if (
      !currentUser ||
      (!currentUserPerms?.canReviewComparison && !currentUserPerms?.canCountItems)
    ) {
      return;
    }
    // Counters can save row notes immediately to IndexedDB, while matched toggle stays review-gated
    const existingMap =
      review.sessionId === effectiveActiveSessionId
        ? sessionReviews
        : otherSessionsData[review.sessionId]?.reviews || loadSessionReviews(review.sessionId);
    const prevReview = existingMap[review.rowKey];
    const safeReview: ComparisonReview = currentUserPerms?.canReviewComparison
      ? review
      : {
          ...review,
          matched: Boolean(prevReview?.matched),
          matchedByName: prevReview?.matchedByName || '',
          matchedAt: prevReview?.matchedAt,
        };

    if (safeReview.sessionId === effectiveActiveSessionId) {
      setSessionReviews((prev) => {
        const next = { ...prev, [safeReview.rowKey]: safeReview };
        saveSessionReviews(safeReview.sessionId, next);
        return next;
      });
    } else {
      setOtherSessionsData((prev) => {
        const existingDs = prev[safeReview.sessionId] || {
          countedItems: loadSessionItems(safeReview.sessionId),
          systemStock: loadSessionSystemStock(safeReview.sessionId).items,
          systemFileName: loadSessionSystemStock(safeReview.sessionId).fileName,
          userSystemStocks: loadSessionUserSystemStocks(safeReview.sessionId),
          reviews: loadSessionReviews(safeReview.sessionId),
        };
        const nextReviews = { ...(existingDs.reviews || {}), [safeReview.rowKey]: safeReview };
        saveSessionReviews(safeReview.sessionId, nextReviews);
        return {
          ...prev,
          [safeReview.sessionId]: {
            ...existingDs,
            reviews: nextReviews,
          },
        };
      });
    }

    const pendingNow = queueChunkedMutation(
      {
        type: 'upsert-comparison-review',
        sessionId: safeReview.sessionId,
        docId: safeReview.rowKey,
        payload: safeReview,
      },
      (remaining) => {
        setPendingCount(remaining);
        setSyncStatus(!navigator.onLine ? 'offline' : remaining > 0 ? 'pending' : 'synced');
      }
    );
    setPendingCount(pendingNow);
    setSyncStatus(!isOnline ? 'offline' : pendingNow > 0 ? 'pending' : 'synced');
  };

  const handleUpdateComparisonRowImage = (row: ComparisonRow, imageUrl: string) => {
    const sId = row.sessionId || effectiveActiveSessionId;
    if (!sId) return;
    const cleanBarcode = unwrapBarcodeText(row.barcode);
    const normShelf = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
    const targetShelf = normShelf(row.shelf || '');
    const cleanUrl = imageUrl.trim();
    const isActive = sId === effectiveActiveSessionId;

    // 1. Update SystemStock locally in IndexedDB immediately
    const curSys = isActive
      ? systemStock
      : otherSessionsData[sId]?.systemStock ?? loadSessionSystemStock(sId).items;
    const curFile = isActive
      ? systemFileName
      : otherSessionsData[sId]?.systemFileName ?? loadSessionSystemStock(sId).fileName;

    let sysChanged = false;
    const nextSys = curSys.map((it) => {
      if (unwrapBarcodeText(it.barcode) !== cleanBarcode) return it;
      if (targetShelf && normShelf(it.shelf || '') !== targetShelf) return it;
      sysChanged = true;
      if (cleanUrl) return { ...it, imageUrl: cleanUrl };
      const copy = { ...it };
      delete copy.imageUrl;
      return copy;
    });

    if (sysChanged) {
      const now = Date.now();
      saveSessionSystemStock(sId, curFile || 'Inventory', nextSys, now);
      if (isActive) {
        setSystemStock(nextSys);
      } else {
        setOtherSessionsData((prev) => ({
          ...prev,
          [sId]: {
            ...(prev[sId] || {
              countedItems: loadSessionItems(sId),
              systemStock: [],
              systemFileName: curFile || '',
            }),
            systemStock: nextSys,
          },
        }));
      }
    }

    // 2. Also update matching CountedItem if present (saved to IndexedDB + chunked sync)
    const curCounted = isActive
      ? countedItems
      : otherSessionsData[sId]?.countedItems ?? loadSessionItems(sId);
    const hitCounted = curCounted.find(
      (c) =>
        unwrapBarcodeText(c.barcode) === cleanBarcode &&
        (!targetShelf || normShelf(c.shelf || '') === targetShelf)
    );
    if (hitCounted) {
      handleUpsertCountedItem({
        ...hitCounted,
        imageUrl: cleanUrl,
        updatedAt: Date.now(),
      });
    }
  };

  const handleDeleteComparisonRowsBatch = async (rows: ComparisonRow[]) => {
    if (!currentUser || !currentUserPerms?.canDeleteComparisonRows || rows.length === 0) {
      return;
    }
    const normShelf = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

    const rowsBySession = new Map<string, ComparisonRow[]>();
    for (const r of rows) {
      const sId = r.sessionId || effectiveActiveSessionId;
      if (!sId) continue;
      const list = rowsBySession.get(sId);
      if (list) list.push(r);
      else rowsBySession.set(sId, [r]);
    }

    const countedTargets: Array<{ id: string; sessionId: string }> = [];
    const reviewTargets: Array<{ sessionId: string; rowKey: string }> = [];

    for (const [sId, targetRows] of rowsBySession.entries()) {
      const isActive = sId === effectiveActiveSessionId;
      const ds = isActive
        ? {
            countedItems,
            systemStock,
            systemFileName,
            userSystemStocks,
            reviews: sessionReviews,
          }
        : otherSessionsData[sId] || {
            countedItems: loadSessionItems(sId),
            systemStock: loadSessionSystemStock(sId).items,
            systemFileName: loadSessionSystemStock(sId).fileName,
            userSystemStocks: loadSessionUserSystemStocks(sId),
            reviews: loadSessionReviews(sId),
          };

      const rowMatchers = targetRows.map((tr) => {
        const cleanCode = unwrapBarcodeText(tr.barcode);
        const candidates = new Set(expandBarcodeCandidates(cleanCode));
        const rawShelf = (tr.shelf || '').trim();
        const splitShelves = rawShelf
          .split(/،|,/)
          .map((x) => normShelf(x))
          .filter(Boolean);
        const shelfSet = new Set<string>(splitShelves);
        if (normShelf(rawShelf)) shelfSet.add(normShelf(rawShelf));
        const isCombined = (tr.rowKey || '').endsWith('::__combined__');
        return { tr, candidates, shelfSet, isCombined };
      });

      const matchesSystemItem = (sysItem: SystemStockItem): boolean => {
        const code = unwrapBarcodeText(sysItem.barcode);
        if (!code) return false;
        const codeCands = expandBarcodeCandidates(code);
        const sNorm = normShelf(sysItem.shelf || '');
        for (const m of rowMatchers) {
          const codeHit = codeCands.some((c) => m.candidates.has(c));
          if (!codeHit) continue;
          if (m.isCombined) return true;
          if (m.shelfSet.size === 0 && !sNorm) return true;
          if (m.shelfSet.has(sNorm)) return true;
          // Handle single system SKU that had empty shelf and adopted counted shelf
          if (!sNorm) {
            const totalForBarcode = (ds.systemStock || []).filter((it) =>
              expandBarcodeCandidates(unwrapBarcodeText(it.barcode)).some((c) =>
                m.candidates.has(c)
              )
            ).length;
            if (totalForBarcode === 1) return true;
          }
        }
        return false;
      };

      const matchesCountedItem = (cItem: CountedItem): boolean => {
        const code = unwrapBarcodeText(cItem.barcode);
        if (!code) return false;
        const codeCands = expandBarcodeCandidates(code);
        const cNorm = normShelf(cItem.shelf || '');
        for (const m of rowMatchers) {
          const codeHit = codeCands.some((c) => m.candidates.has(c));
          if (!codeHit) continue;
          if (m.isCombined) return true;
          if (m.shelfSet.size === 0 && !cNorm) return true;
          if (m.shelfSet.has(cNorm)) return true;
          if (!cNorm) {
            const sysHitsForCode = (ds.systemStock || []).filter((it) =>
              expandBarcodeCandidates(unwrapBarcodeText(it.barcode)).some((c) =>
                m.candidates.has(c)
              )
            );
            if (
              sysHitsForCode.length === 1 &&
              m.shelfSet.has(normShelf(sysHitsForCode[0].shelf || ''))
            ) {
              return true;
            }
          }
        }
        return false;
      };

      for (const it of ds.countedItems || []) {
        if (matchesCountedItem(it)) {
          countedTargets.push({ id: it.id, sessionId: sId });
        }
      }

      const nextBaseSys = (ds.systemStock || []).filter((it) => !matchesSystemItem(it));
      const baseChanged = nextBaseSys.length !== (ds.systemStock || []).length;

      const nextUserStocks: Record<string, UserSystemStockDataset> = {};
      const changedUserIds: string[] = [];
      for (const [uidKey, uDs] of Object.entries(ds.userSystemStocks || {})) {
        const filteredUserItems = (uDs.items || []).filter((it) => !matchesSystemItem(it));
        if (filteredUserItems.length !== (uDs.items || []).length) {
          changedUserIds.push(uidKey);
        }
        if (filteredUserItems.length > 0) {
          nextUserStocks[uidKey] = { ...uDs, items: filteredUserItems };
        }
      }

      const nextReviews = { ...(ds.reviews || {}) };
      let reviewsChanged = false;
      for (const tr of targetRows) {
        if (tr.rowKey) {
          reviewTargets.push({ sessionId: sId, rowKey: tr.rowKey });
          if (tr.rowKey in nextReviews) {
            delete nextReviews[tr.rowKey];
            reviewsChanged = true;
          }
        }
      }

      if (reviewsChanged) {
        saveSessionReviews(sId, nextReviews);
        if (isActive) {
          setSessionReviews(nextReviews);
        } else {
          setOtherSessionsData((prev) => ({
            ...prev,
            [sId]: { ...(prev[sId] || ds), reviews: nextReviews },
          }));
        }
      }

      if (baseChanged) {
        await handleUploadSystemStockForSession(
          sId,
          nextBaseSys,
          nextBaseSys.length > 0 ? ds.systemFileName || 'System.xlsx' : ''
        );
      }

      for (const uidKey of changedUserIds) {
        const remaining = nextUserStocks[uidKey]?.items || [];
        const fname = nextUserStocks[uidKey]?.fileName || '';
        await handleUploadUserSystemStockForSession(sId, uidKey, remaining, fname);
      }
    }

    if (countedTargets.length > 0) {
      await handleDeleteCountedItemsBatch(countedTargets);
    }

    if (reviewTargets.length > 0) {
      if (navigator.onLine && auth.currentUser && !isFirestoreQuotaPaused()) {
        try {
          await batchDeleteComparisonReviewsCloud(reviewTargets);
          return;
        } catch {
          // Fall through to queued offline deletions without per-item retry storm
        }
      }
      enqueueOutboxMutations(
        reviewTargets.map((rt) => ({
          type: 'delete-comparison-review' as const,
          sessionId: rt.sessionId,
          docId: rt.rowKey,
          payload: null,
        }))
      );
      finishMutationSync(false);
    }
  };

  const handleDeleteComparisonRow = async (row: ComparisonRow) => {
    await handleDeleteComparisonRowsBatch([row]);
  };

  const handleInlineEditComparisonQty = async (row: ComparisonRow, newQty: number) => {
    if (!currentUser || !currentUserPerms?.canEditDeleteCounts) return;
    const safeQty = Math.max(0, Math.round(Number(newQty) || 0));
    const sId = row.sessionId || effectiveActiveSessionId;
    if (!sId) return;

    const normShelf = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
    const cleanCode = unwrapBarcodeText(row.barcode);
    const candidates = new Set(expandBarcodeCandidates(cleanCode));
    const rawShelf = (row.shelf || '').trim();
    const splitShelves = rawShelf
      .split(/،|,/)
      .map((x) => normShelf(x))
      .filter(Boolean);
    const shelfSet = new Set<string>(splitShelves);
    if (normShelf(rawShelf)) shelfSet.add(normShelf(rawShelf));
    const isCombined = (row.rowKey || '').endsWith('::__combined__');

    const isActive = sId === effectiveActiveSessionId;
    const sessionItemsList = isActive
      ? countedItems
      : otherSessionsData[sId]?.countedItems ?? loadSessionItems(sId);
    const sessionSysList = isActive
      ? systemStock
      : otherSessionsData[sId]?.systemStock ?? loadSessionSystemStock(sId).items;

    const matchedItems = sessionItemsList.filter((cItem) => {
      const code = unwrapBarcodeText(cItem.barcode);
      if (!code) return false;
      const codeCands = expandBarcodeCandidates(code);
      if (!codeCands.some((c) => candidates.has(c))) return false;
      if (isCombined) return true;
      const cNorm = normShelf(cItem.shelf || '');
      if (shelfSet.size === 0 && !cNorm) return true;
      if (shelfSet.has(cNorm)) return true;
      if (!cNorm) {
        const sysHitsForCode = sessionSysList.filter((it) =>
          expandBarcodeCandidates(unwrapBarcodeText(it.barcode)).some((c) =>
            candidates.has(c)
          )
        );
        if (
          sysHitsForCode.length === 1 &&
          shelfSet.has(normShelf(sysHitsForCode[0].shelf || ''))
        ) {
          return true;
        }
      }
      return false;
    });

    const now = Date.now();
    const targetSessionObj = sessions.find((s) => s.id === sId);

    if (matchedItems.length > 0) {
      const primary = matchedItems[0];
      const updatedItem: CountedItem = {
        ...primary,
        quantity: safeQty,
        countedById: currentUser.id,
        countedByName: currentUser.name,
        deviceUid: auth.currentUser?.uid || currentUser.id,
        userBreakdown: { [currentUser.name]: safeQty },
        updatedAt: now,
      };
      handleUpsertCountedItem(updatedItem);

      if (matchedItems.length > 1) {
        await handleDeleteCountedItemsBatch(
          matchedItems.slice(1).map((extra) => ({ id: extra.id, sessionId: sId }))
        );
      }
    } else {
      const newItemId = `item_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const createdItem: CountedItem = {
        id: newItemId,
        sessionId: sId,
        storeName: row.storeName || targetSessionObj?.clientName || '',
        barcode: cleanCode || row.barcode,
        name: row.name || '',
        category: row.category || targetSessionObj?.defaultCategory || 'other',
        shelf: rawShelf,
        expiryDate: '',
        quantity: safeQty,
        countedById: currentUser.id,
        countedByName: currentUser.name,
        deviceUid: auth.currentUser?.uid || currentUser.id,
        userBreakdown: { [currentUser.name]: safeQty },
        ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
        updatedAt: now,
      };
      handleUpsertCountedItem(createdItem);
    }
  };

  const handleSaveSecurityPassword = async (password: string): Promise<boolean> => {
    const clean = password.trim();
    if (clean.length < 4) return false;
    const record = await createSaltedPasswordRecord(clean);
    saveLocalSecurityConfig(record);
    setSecurityConfig(record);
    if (navigator.onLine && auth.currentUser) {
      try {
        await saveSecuritySettingsCloud(
          record.cancelPasswordHash,
          record.cancelPasswordSalt
        );
      } catch {
        // Local record remains saved; verified owners can sync later
      }
    }
    return true;
  };

  const handleCompleteUserStocktake = async (summary: {
    sessionId: string;
    storeName: string;
    countedRowsCount: number;
    totalUnits: number;
    fileName: string;
  }) => {
    if (!currentUser) return;
    const now = Date.now();
    const notif: StocktakeNotification = {
      id: `notif_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      sessionId: summary.sessionId,
      storeName: summary.storeName || 'Store',
      userId: currentUser.id,
      userName: currentUser.name,
      countedRowsCount: summary.countedRowsCount,
      totalUnits: summary.totalUnits,
      fileName: summary.fileName,
      completedAtMs: now,
      readByOwner: false,
      submittedByUid: auth.currentUser?.uid || currentUser.id,
    };

    setNotifications((prev) => {
      const next = [notif, ...prev.filter((n) => n.id !== notif.id)].slice(0, 120);
      saveStocktakeNotifications(next);
      return next;
    });

    await syncOrQueueMutation({
      type: 'upsert-notification',
      sessionId: notif.sessionId,
      docId: notif.id,
      payload: notif,
    });

    if (currentUser.role === 'counter') {
      saveBatchCompletedAt(summary.sessionId, currentUser.id, now);
      const targetSess = sessions.find((s) => s.id === summary.sessionId);
      if (targetSess) {
        const updatedSess: StocktakeSession = {
          ...targetSess,
          completedByUserMap: {
            ...(targetSess.completedByUserMap || {}),
            [currentUser.id]: now,
          },
          updatedAt: now,
        };
        setSessions((prev) =>
          prev.map((s) => (s.id === updatedSess.id ? updatedSess : s))
        );
        await syncOrQueueMutation({
          type: 'upsert-session',
          docId: updatedSess.id,
          payload: updatedSess,
        });
      }
    }
    await runFlush();

    notify(
      strings.quickCount.completeStocktakeDoneMsg(currentUser.name, notif.storeName),
      'success'
    );
  };

  const handleMarkNotificationRead = (notifId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, readByOwner: true } : n))
    );
    void syncOrQueueMutation({
      type: 'mark-notification-read',
      docId: notifId,
      payload: { id: notifId },
    }).then(finishMutationSync);
  };

  const handleMarkAllNotificationsRead = () => {
    const unreadIds = notifications.filter((n) => !n.readByOwner).map((n) => n.id);
    if (unreadIds.length === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, readByOwner: true })));
    for (const id of unreadIds) {
      void syncOrQueueMutation({
        type: 'mark-notification-read',
        docId: id,
        payload: { id },
      });
    }
    finishMutationSync(false);
  };

  const handleOpenNotificationSession = (sessionId: string) => {
    if (sessionId && sessions.some((s) => s.id === sessionId)) {
      setActiveSessionId(sessionId);
    }
    setActiveTab('comparison');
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

  const allowedAppTabs: AppTab[] = [];
  if (currentUserPerms?.viewQuickCount) allowedAppTabs.push('quick-count');
  if (currentUserPerms?.viewComparison) allowedAppTabs.push('comparison');
  if (currentUserPerms?.viewOwnerDashboard) allowedAppTabs.push('owner');
  if (allowedAppTabs.length === 0) allowedAppTabs.push('quick-count');

  const effectiveTab: AppTab = allowedAppTabs.includes(activeTab)
    ? activeTab
    : allowedAppTabs[0];
  const unreadOwnerNotifications =
    currentUser.role === 'owner' || currentUserPerms?.viewOwnerDashboard
      ? notifications.filter((n) => !n.readByOwner)
      : [];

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
        notifications={notifications}
        onMarkNotificationRead={handleMarkNotificationRead}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        onOpenNotificationSession={handleOpenNotificationSession}
        onToggleLocale={() => setLocale((l) => (l === 'ar' ? 'en' : 'ar'))}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onSelectTab={setActiveTab}
        onSignOut={handleSignOut}
      />

      {quotaExceeded && !quotaBannerDismissed && (
        <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-3">
          <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50/95 dark:bg-amber-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <AlertCircle
                className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs sm:text-sm font-extrabold text-amber-950 dark:text-amber-100">
                  {locale === 'ar'
                    ? 'تم الوصول إلى الحد اليومي المجاني لعمليات الحفظ في Firestore'
                    : 'Daily free-tier Firestore write quota reached'}
                </p>
                <p className="text-[11px] font-medium text-amber-900/90 dark:text-amber-200/90">
                  {locale === 'ar'
                    ? 'تبقى بياناتك محفوظة بأمان محلياً على الجهاز وستتم المزامنة تلقائياً بعد تجدد الحصة (منتصف الليل بتوقيت المحيط الهادئ) أو بعد الترقية.'
                    : 'Your changes remain safely saved locally on this device and will sync once the daily quota resets (midnight Pacific) or the database is upgraded.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={FIRESTORE_UPGRADE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] px-3 rounded-xl bg-[#F75D08] hover:bg-[#e05206] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{locale === 'ar' ? 'ترقية قاعدة البيانات' : 'Upgrade Database'}</span>
              </a>
              <button
                type="button"
                onClick={async () => {
                  await clearFirestoreQuotaPause();
                  void runFlush();
                }}
                className="min-h-[34px] px-3 rounded-xl border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{locale === 'ar' ? 'إعادة المحاولة' : 'Retry Sync'}</span>
              </button>
              <button
                type="button"
                onClick={() => setQuotaBannerDismissed(true)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {(currentUser.role === 'owner' || currentUserPerms?.viewOwnerDashboard) &&
        unreadOwnerNotifications.length > 0 && (
        <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-3">
          <div className="rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <Bell className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs sm:text-sm font-extrabold text-emerald-950 dark:text-emerald-100">
                  {strings.header.completedBannerText(
                    unreadOwnerNotifications[0].userName,
                    unreadOwnerNotifications[0].storeName
                  )}
                </p>
                {unreadOwnerNotifications.length > 1 && (
                  <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                    {locale === 'ar'
                      ? `يوجد ${unreadOwnerNotifications.length} إشعارات جرد جديدة بانتظار المراجعة`
                      : `${unreadOwnerNotifications.length} unread completion alerts`}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const latest = unreadOwnerNotifications[0];
                  handleMarkNotificationRead(latest.id);
                  handleOpenNotificationSession(latest.sessionId);
                }}
                className="min-h-[34px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer"
              >
                {strings.tabs.comparison}
              </button>
              <button
                type="button"
                onClick={handleMarkAllNotificationsRead}
                className="min-h-[34px] px-3 rounded-xl border border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/40 cursor-pointer"
              >
                {strings.header.markAllRead}
              </button>
            </div>
          </div>
        </div>
      )}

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
            systemUploadedAtMs={systemUploadedAtMs}
            userSystemStocks={userSystemStocks}
            onUploadSystemStock={handleUploadSystemStock}
            onUploadMySystemStock={(items, fileName) => {
              if (!effectiveActiveSessionId || !currentUser) return;
              void handleUploadUserSystemStockForSession(
                effectiveActiveSessionId,
                currentUser.id,
                items,
                fileName
              );
            }}
            onUpsertCountedItem={handleUpsertCountedItem}
            onUpdateSystemItemImage={handleUpdateSystemItemImage}
            sessionReviews={sessionReviews}
            onUpsertComparisonReview={handleUpsertComparisonReview}
            onDeleteCountedItem={handleDeleteCountedItem}
            onDeleteCountedItemsBatch={handleDeleteCountedItemsBatch}
            onCompleteStocktake={handleCompleteUserStocktake}
            securityConfig={securityConfig}
            lockedBaseline={lockedBaseline}
            onNotify={notify}
          />
        )}

        {effectiveTab === 'comparison' && currentUserPerms?.viewComparison && (
          <ComparisonTab
            locale={locale}
            strings={strings}
            isOwner={currentUser.role === 'owner' || Boolean(currentUserPerms?.viewOwnerDashboard)}
            userRole={currentUser.role}
            permissions={currentUserPerms}
            currentUserName={currentUser.name}
            activeSession={effectiveActiveSession}
            allSessions={visibleSessions}
            sessionDatasets={sessionDatasets}
            isLoadingAllStores={isLoadingAllStores}
            onRefreshAllStores={() => void loadAllSessionsForComparison()}
            categories={categories}
            countedItems={countedItems}
            systemStock={systemStock}
            systemFileName={systemFileName}
            sessionReviews={sessionReviews}
            onUpsertComparisonReview={handleUpsertComparisonReview}
            onInlineEditCountedQty={handleInlineEditComparisonQty}
            onUpdateRowImage={handleUpdateComparisonRowImage}
            onDeleteComparisonRow={handleDeleteComparisonRow}
            onDeleteComparisonRowsBatch={handleDeleteComparisonRowsBatch}
            onUploadSystemStock={handleUploadSystemStock}
            onClearSystemStock={handleClearSystemStock}
            onUploadSystemStockForSession={handleUploadSystemStockForSession}
            onClearSystemStockForSession={handleClearSystemStockForSession}
            securityConfig={securityConfig}
            lockedBaseline={lockedBaseline}
            onNotify={notify}
          />
        )}

        {effectiveTab === 'owner' && currentUserPerms?.viewOwnerDashboard && (
          <OwnerDashboard
            locale={locale}
            strings={strings}
            currentUser={currentUser}
            sessions={sessions}
            activeSession={effectiveActiveSession}
            sessionDatasets={sessionDatasets}
            countedItems={countedItems}
            systemStock={systemStock}
            systemFileName={systemFileName}
            userSystemStocks={userSystemStocks}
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
            onUploadSystemStockForSession={handleUploadSystemStockForSession}
            onUploadUserSystemStockForSession={handleUploadUserSystemStockForSession}
            onClearSystemStock={handleClearSystemStock}
            onSplitExcelIntoHierarchicalSessions={(items, fileName) =>
              handleSplitItemsIntoHierarchicalSessions(items, fileName)
            }
            sessionReviews={sessionReviews}
            onUpsertComparisonReview={handleUpsertComparisonReview}
            onInlineEditCountedQty={handleInlineEditComparisonQty}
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
            onClearLocalCatalog={handleClearLocalCatalog}
            catalogVersion={catalogVersion}
            onSaveCategory={handleSaveCategory}
            onDeleteCategory={handleDeleteCategory}
            securityConfig={securityConfig}
            lockedBaseline={lockedBaseline}
            onSaveSecurityPassword={handleSaveSecurityPassword}
            onNotify={notify}
          />
        )}
      </main>
    </div>
  );
}
