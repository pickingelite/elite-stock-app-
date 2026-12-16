import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ImagePlus,
  KeyRound,
  Layers,
  Lock,
  Mail,
  MapPin,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  Tag,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { getCategoryLabel } from '../data/categories';
import { StocktakingStrings } from '../data/stocktakingStrings';
import {
  AppUser,
  CatalogItem,
  ComparisonReview,
  ComparisonRow,
  CountedItem,
  Locale,
  OwnerInvite,
  ProductCategory,
  StocktakeSession,
  SystemStockItem,
  TraxHierarchyFilter,
  UnknownItemMode,
  UserLocationMode,
  UserPermissions,
  UserRole,
  UserSystemStockDataset,
} from '../types/stocktaking';
import {
  bulkUpdateCatalogShelf,
  getAllCatalogItems,
  updateCatalogItemShelf,
  upsertCatalogItems,
} from '../utils/catalogDb';
import { searchCatalogInMemory } from '../utils/catalogSearch';
import {
  downloadSampleSystemStockExcel,
  exportCatalogExcel,
  exportQuickCountExcel,
  parseCatalogExcel,
  parseSystemStockExcel,
  parseSystemStockExcelWithStores,
} from '../utils/excelData';
import {
  provisionEmailPasswordAccount,
  sendResetPassword,
} from '../utils/firebase';
import {
  compressImageFileToDataUrl,
  sanitizeItemImageUrl,
} from '../utils/imageHelper';
import {
  countEnabledPermissions,
  getDefaultPermissionsForRole,
  PERMISSION_KEYS,
  resolveUserPermissions,
} from '../utils/permissions';
import {
  extractUniqueShelves,
  mergeSessionSystemStocks,
} from '../utils/sessionAccess';
import {
  DEFAULT_OWNER_SECURITY_PIN,
  LockedBaselineMetadata,
  SecurityPasswordRecord,
  verifyOwnerSecurityCode,
} from '../utils/securityCrypto';
import {
  computeSessionComparisonRows,
  SessionComparisonDataset,
} from './ComparisonTab';
import { DashboardModal } from './DashboardModal';
import {
  EMPTY_TRAX_HIERARCHY_FILTER,
  HierarchicalFilterBar,
  HierarchicalItemLike,
  matchesTraxHierarchy,
} from './HierarchicalFilterBar';
import { HierarchicalLocationSelector } from './HierarchicalLocationSelector';
import { OwnerPinModal } from './OwnerPinModal';
import { PermissionsMatrix } from './PermissionsMatrix';
import {
  compactHierarchyScopes,
  formatHierarchyScopeTag,
} from '../utils/hierarchyScope';

interface OwnerDashboardProps {
  locale: Locale;
  strings: StocktakingStrings;
  currentUser: AppUser;
  sessions: StocktakeSession[];
  activeSession: StocktakeSession | null;
  sessionDatasets?: Record<string, SessionComparisonDataset>;
  countedItems: CountedItem[];
  systemStock: SystemStockItem[];
  systemFileName: string;
  userSystemStocks?: Record<string, UserSystemStockDataset>;
  teamAccounts: AppUser[];
  ownerInvites: OwnerInvite[];
  categories: ProductCategory[];
  onCreateSession: (payload: {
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
  }) => void;
  onUpdateSession: (session: StocktakeSession) => void;
  onSelectSession: (sessionId: string) => void;
  onArchiveSession: (session: StocktakeSession) => void;
  onReopenSession: (session: StocktakeSession) => void;
  onDeleteSession: (sessionId: string) => void;
  onUploadSystemStock: (items: SystemStockItem[], fileName: string) => void;
  onUploadSystemStockForSession?: (
    sessionId: string,
    items: SystemStockItem[],
    fileName: string
  ) => void;
  onUploadUserSystemStockForSession?: (
    sessionId: string,
    userId: string,
    items: SystemStockItem[],
    fileName: string
  ) => void;
  onClearSystemStock: () => void;
  onSaveTeamAccount: (account: AppUser) => void;
  onDeleteTeamAccount: (accountId: string) => void;
  onSaveInvite: (invite: {
    email: string;
    displayName: string;
    role: UserRole;
    isActive: boolean;
    permissions?: Partial<UserPermissions>;
    provisionedUid?: string;
  }) => Promise<void>;
  onDeleteInvite: (inviteId: string) => Promise<void>;
  onSyncCatalogItems: (items: CatalogItem[]) => Promise<void> | void;
  onDeleteCatalogItems: (barcodes: string[]) => Promise<void> | void;
  onClearLocalCatalog?: () => Promise<void> | void;
  catalogVersion: number;
  onSaveCategory: (category: ProductCategory) => void;
  onDeleteCategory: (categoryId: string) => void;
  securityConfig?: SecurityPasswordRecord | null;
  lockedBaseline?: LockedBaselineMetadata | null;
  onSaveSecurityPassword?: (password: string) => Promise<boolean> | boolean;
  onSplitExcelIntoHierarchicalSessions?: (
    items: SystemStockItem[],
    fileName: string
  ) => number;
  sessionReviews?: Record<string, ComparisonReview>;
  onUpsertComparisonReview?: (review: ComparisonReview) => void;
  onInlineEditCountedQty?: (row: ComparisonRow, newQty: number) => Promise<void> | void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

type OwnerSubTab = 'sessions' | 'team' | 'catalog' | 'categories';

export function OwnerDashboard({
  locale,
  strings,
  currentUser,
  sessions,
  activeSession,
  sessionDatasets = {},
  countedItems,
  systemStock,
  systemFileName,
  userSystemStocks = {},
  teamAccounts,
  ownerInvites,
  categories,
  onCreateSession,
  onUpdateSession,
  onSelectSession,
  onArchiveSession,
  onReopenSession,
  onDeleteSession,
  onUploadSystemStock,
  onUploadSystemStockForSession,
  onUploadUserSystemStockForSession,
  onClearSystemStock,
  onSaveTeamAccount,
  onDeleteTeamAccount,
  onSaveInvite,
  onDeleteInvite,
  onSyncCatalogItems,
  onDeleteCatalogItems,
  onClearLocalCatalog,
  catalogVersion,
  onSaveCategory,
  onDeleteCategory,
  securityConfig = null,
  lockedBaseline = null,
  onSaveSecurityPassword,
  onSplitExcelIntoHierarchicalSessions,
  sessionReviews = {},
  onUpsertComparisonReview,
  onInlineEditCountedQty,
  onNotify,
}: OwnerDashboardProps) {
  const ow = strings.owner;
  const ownerPerms = useMemo(() => resolveUserPermissions(currentUser), [currentUser]);
  const [subTab, setSubTab] = useState<OwnerSubTab>('sessions');
  const CATALOG_PAGE_SIZE = 50;

  // Sessions state
  const [clientName, setClientName] = useState('');
  const [requireExpiry, setRequireExpiry] = useState(false);
  const [unknownMode, setUnknownMode] = useState<UnknownItemMode>('skip-name');
  const [defaultCategory, setDefaultCategory] = useState('other');
  const [assignedUserIds, setAssignedUserIds] = useState<string[]>([]);
  const [createAssignedUserStocks, setCreateAssignedUserStocks] = useState<
    Record<string, UserSystemStockDataset>
  >({});
  const [createAssignedUserUploadExcel, setCreateAssignedUserUploadExcel] = useState<
    Record<string, boolean>
  >({});
  const [createPreStockItems, setCreatePreStockItems] = useState<SystemStockItem[]>([]);
  const [createPreStockFileName, setCreatePreStockFileName] = useState('');
  const [draftUsers, setDraftUsers] = useState<
    Array<{
      tempId: string;
      name: string;
      pin: string;
      locationMode: UserLocationMode;
      assignedShelves: string[];
      canUploadExcel: boolean;
      excelFileName?: string;
      excelItems?: SystemStockItem[];
    }>
  >(() => [
    {
      tempId: `draft_${Date.now().toString(36)}_0`,
      name: '',
      pin: '',
      locationMode: 'unrestricted',
      assignedShelves: [],
      canUploadExcel: false,
    },
  ]);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editClientName, setEditClientName] = useState('');
  const [editAssignedIds, setEditAssignedIds] = useState<string[]>([]);
  const [editNewUserName, setEditNewUserName] = useState('');
  const [editNewUserPin, setEditNewUserPin] = useState('');
  const [editNewLocationMode, setEditNewLocationMode] =
    useState<UserLocationMode>('unrestricted');
  const [editNewAssignedShelves, setEditNewAssignedShelves] = useState<string[]>([]);
  const [editNewCanUploadExcel, setEditNewCanUploadExcel] = useState(false);
  const [editNewUserStock, setEditNewUserStock] =
    useState<UserSystemStockDataset | null>(null);
  const [cancelSessionTarget, setCancelSessionTarget] = useState<StocktakeSession | null>(
    null
  );
  const [cancelPasswordInput, setCancelPasswordInput] = useState('');
  const [cancelPasswordError, setCancelPasswordError] = useState('');
  const [showCancelPassword, setShowCancelPassword] = useState(false);
  const [isVerifyingCancel, setIsVerifyingCancel] = useState(false);
  const preStockInputRef = useRef<HTMLInputElement | null>(null);
  const createPreStockInputRef = useRef<HTMLInputElement | null>(null);
  const editPreStockInputRef = useRef<HTMLInputElement | null>(null);

  const [showCreateSessionModal, setShowCreateSessionModal] = useState(false);
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [showAddInviteModal, setShowAddInviteModal] = useState(false);

  // Team PIN accounts state
  const [memberName, setMemberName] = useState('');
  const [memberPin, setMemberPin] = useState('');
  const [memberRole, setMemberRole] = useState<UserRole>('counter');
  const [memberAssignedScopes, setMemberAssignedScopes] = useState<string[]>([]);
  const [memberPermissions, setMemberPermissions] = useState<UserPermissions>(() =>
    getDefaultPermissionsForRole('counter')
  );
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editingTeamRole, setEditingTeamRole] = useState<UserRole>('counter');
  const [editingTeamAssignedScopes, setEditingTeamAssignedScopes] = useState<string[]>([]);
  const [editingTeamPerms, setEditingTeamPerms] = useState<UserPermissions>(() =>
    getDefaultPermissionsForRole('counter')
  );

  // Security Password state (Cancel Session Protection)
  const [newSecurityPassword, setNewSecurityPassword] = useState('');
  const [showSecurityPassword, setShowSecurityPassword] = useState(false);
  const [isSavingSecurityPassword, setIsSavingSecurityPassword] = useState(false);

  // Owner Invites state (with Password Eye toggle + Password Reset + Granular Permissions!)
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('owner');
  const [invitePermissions, setInvitePermissions] = useState<UserPermissions>(() =>
    getDefaultPermissionsForRole('owner')
  );
  const [invitePassword, setInvitePassword] = useState('');
  const [showInvitePassword, setShowInvitePassword] = useState(false);
  const [editingInviteId, setEditingInviteId] = useState<string | null>(null);
  const [editingInviteRole, setEditingInviteRole] = useState<UserRole>('viewer');
  const [editingInvitePerms, setEditingInvitePerms] = useState<UserPermissions>(() =>
    getDefaultPermissionsForRole('viewer')
  );
  const [editingInvitePassword, setEditingInvitePassword] = useState('');

  // Catalog state
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogPage, setCatalogPage] = useState(1);
  const [selectedBarcodes, setSelectedBarcodes] = useState<string[]>([]);
  const [bulkShelf, setBulkShelf] = useState('');
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);
  const [isCatalogBusy, setIsCatalogBusy] = useState(false);
  const [newSkuBarcode, setNewSkuBarcode] = useState('');
  const [newSkuNameAr, setNewSkuNameAr] = useState('');
  const [newSkuNameEn, setNewSkuNameEn] = useState('');
  const [newSkuShelf, setNewSkuShelf] = useState('');
  const [newSkuCategory, setNewSkuCategory] = useState('other');
  const [newSkuImageUrl, setNewSkuImageUrl] = useState('');
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [showActiveExcelPictures, setShowActiveExcelPictures] = useState(false);
  const [activeExcelPicturesSearch, setActiveExcelPicturesSearch] = useState('');
  const [activeExcelPicturesPage, setActiveExcelPicturesPage] = useState(1);
  const [showCreateExcelPictures, setShowCreateExcelPictures] = useState(false);
  const [createExcelPicturesSearch, setCreateExcelPicturesSearch] = useState('');
  const [sessionHierarchyFilter, setSessionHierarchyFilter] = useState<TraxHierarchyFilter>(
    EMPTY_TRAX_HIERARCHY_FILTER
  );
  const [sessionTableSearch, setSessionTableSearch] = useState('');
  const [sessionTablePage, setSessionTablePage] = useState(1);
  const [sessionQtyDraftByKey, setSessionQtyDraftByKey] = useState<Record<string, string>>({});
  const [sessionNoteDraftByKey, setSessionNoteDraftByKey] = useState<Record<string, string>>({});
  const [savingSessionQtyKey, setSavingSessionQtyKey] = useState<string | null>(null);
  const [pinGuard, setPinGuard] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    danger?: boolean;
    action: () => Promise<void> | void;
  } | null>(null);
  const skipFilterResetOnSessionChangeRef = useRef(false);
  const catalogUploadRef = useRef<HTMLInputElement | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const requestOwnerPin = (cfg: {
    title: string;
    description: string;
    confirmLabel?: string;
    danger?: boolean;
    action: () => Promise<void> | void;
  }) => {
    setPinGuard(cfg);
  };

  // Categories state
  const [catNameAr, setCatNameAr] = useState('');
  const [catNameEn, setCatNameEn] = useState('');

  useEffect(() => {
    if (skipFilterResetOnSessionChangeRef.current) {
      skipFilterResetOnSessionChangeRef.current = false;
      setSessionTablePage(1);
      return;
    }
    setSessionTableSearch('');
    setSessionTablePage(1);
    setSessionQtyDraftByKey({});
    setSessionNoteDraftByKey({});
  }, [activeSession?.id]);

  useEffect(() => {
    if (!cancelSessionTarget && !previewImageUrl) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (previewImageUrl) {
        setPreviewImageUrl(null);
      } else if (cancelSessionTarget && !isVerifyingCancel) {
        setCancelSessionTarget(null);
        setCancelPasswordInput('');
        setCancelPasswordError('');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cancelSessionTarget, isVerifyingCancel, previewImageUrl]);

  const allowedSubTabs = useMemo<OwnerSubTab[]>(() => {
    const tabs: OwnerSubTab[] = [];
    if (ownerPerms.canManageSessions || ownerPerms.canCancelSessions || ownerPerms.viewOwnerDashboard) {
      tabs.push('sessions');
    }
    if (ownerPerms.canManageTeam) {
      tabs.push('team');
    }
    if (ownerPerms.canManageCatalog) {
      tabs.push('catalog');
      tabs.push('categories');
    }
    return tabs.length > 0 ? tabs : ['sessions'];
  }, [ownerPerms]);

  const effectiveSubTab = allowedSubTabs.includes(subTab) ? subTab : allowedSubTabs[0];

  const refreshLocalCatalog = async () => {
    const all = await getAllCatalogItems();
    setCatalogItems(all);
  };

  useEffect(() => {
    void refreshLocalCatalog();
  }, [effectiveSubTab, catalogVersion]);

  const sessionNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sessions) map.set(s.id, s.clientName);
    return map;
  }, [sessions]);

  const activeSessions = useMemo(
    () => sessions.filter((s) => s.status === 'active'),
    [sessions]
  );
  const archivedSessions = useMemo(
    () => sessions.filter((s) => s.status === 'archived'),
    [sessions]
  );

  // Aggregate all hierarchy items from all active sessions (without double-counting activeSession),
  // falling back to local IndexedDB catalog when session datasets are empty.
  const allHierarchySourceItems = useMemo<HierarchicalItemLike[]>(() => {
    const combined: HierarchicalItemLike[] = [];
    const seenSessionIds = new Set<string>();
    const appendStockList = (list?: SystemStockItem[]) => {
      if (!Array.isArray(list)) return;
      for (const it of list) {
        combined.push({
          actualCategory: it.actualCategory,
          category: it.category,
          actualLocation: it.actualLocation,
          traxLocation: it.traxLocation,
          shelf: it.shelf,
        });
      }
    };

    for (const [sessId, sessDs] of Object.entries(sessionDatasets)) {
      seenSessionIds.add(sessId);
      appendStockList(sessDs?.systemStock);
      if (sessDs?.userSystemStocks) {
        for (const uds of Object.values(sessDs.userSystemStocks)) {
          appendStockList(uds?.items);
        }
      }
    }

    if (activeSession && !seenSessionIds.has(activeSession.id)) {
      appendStockList(systemStock);
      for (const ds of Object.values(userSystemStocks)) {
        appendStockList(ds?.items);
      }
    }

    if (combined.length === 0) {
      for (const item of catalogItems) {
        combined.push({
          actualCategory: item.actualCategory,
          category: item.category,
          actualLocation: item.actualLocation,
          traxLocation: item.traxLocation,
          shelf: item.shelf,
        });
      }
    }
    return combined;
  }, [catalogItems, activeSession, systemStock, userSystemStocks, sessionDatasets]);

  const totalBaselineItemCount = useMemo(() => {
    let total = 0;
    const seen = new Set<string>();
    for (const s of activeSessions) {
      seen.add(s.id);
      const count =
        s.id === activeSession?.id
          ? systemStock.length
          : sessionDatasets[s.id]?.systemStock?.length ?? 0;
      total += count;
    }
    if (activeSession && !seen.has(activeSession.id)) {
      total += systemStock.length;
    }
    return total;
  }, [activeSessions, activeSession, systemStock.length, sessionDatasets]);

  const effectiveLockedBaseline = useMemo<LockedBaselineMetadata | null>(() => {
    if (lockedBaseline && lockedBaseline.itemCount > 0) {
      return {
        ...lockedBaseline,
        itemCount: Math.max(lockedBaseline.itemCount, totalBaselineItemCount),
      };
    }
    if (totalBaselineItemCount > 0) {
      return {
        fileName: systemFileName || activeSession?.systemFileName || 'Baseline Catalog',
        approvedAtMs: activeSession?.updatedAt || activeSession?.createdAt || Date.now(),
        itemCount: totalBaselineItemCount,
        categoriesCount: activeSessions.length,
      };
    }
    return null;
  }, [lockedBaseline, totalBaselineItemCount, systemFileName, activeSession, activeSessions.length]);

  const filteredCatalog = useMemo(
    () => searchCatalogInMemory(catalogItems, catalogSearch),
    [catalogItems, catalogSearch]
  );

  const totalCatalogPages = Math.max(
    1,
    Math.ceil(filteredCatalog.length / CATALOG_PAGE_SIZE)
  );
  const safeCatalogPage = Math.min(catalogPage, totalCatalogPages);
  const pagedCatalogItems = useMemo(() => {
    const start = (safeCatalogPage - 1) * CATALOG_PAGE_SIZE;
    return filteredCatalog.slice(start, start + CATALOG_PAGE_SIZE);
  }, [filteredCatalog, safeCatalogPage, CATALOG_PAGE_SIZE]);

  useEffect(() => {
    setCatalogPage(1);
  }, [catalogSearch]);

  const visibleBarcodes = useMemo(
    () => filteredCatalog.map((i) => i.barcode),
    [filteredCatalog]
  );

  const selectedSet = useMemo(() => new Set(selectedBarcodes), [selectedBarcodes]);

  const allVisibleSelected =
    visibleBarcodes.length > 0 && visibleBarcodes.every((b) => selectedSet.has(b));
  const someVisibleSelected =
    visibleBarcodes.some((b) => selectedSet.has(b)) && !allVisibleSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  useEffect(() => {
    if (selectedBarcodes.length === 0) {
      setConfirmDeleteSelected(false);
    }
  }, [selectedBarcodes.length]);

  // General / unscoped users (not bound to a specific session) + counter email invites
  const assignableGlobalUsers = useMemo(() => {
    const list: Array<{ id: string; name: string; role: UserRole; pin?: string }> = [];
    const seen = new Set<string>();
    for (const acc of teamAccounts) {
      if (!acc.isActive) continue;
      if (acc.sessionId && acc.sessionId.trim()) continue;
      if (seen.has(acc.id)) continue;
      seen.add(acc.id);
      list.push({ id: acc.id, name: acc.name, role: acc.role, pin: acc.pin });
    }
    for (const inv of ownerInvites) {
      if (!inv.isActive || inv.role === 'owner') continue;
      if (seen.has(inv.inviteId)) continue;
      seen.add(inv.inviteId);
      list.push({
        id: inv.inviteId,
        name: inv.displayName || inv.email,
        role: inv.role,
      });
    }
    return list.sort((a, b) => (a.role === b.role ? 0 : a.role === 'counter' ? -1 : 1));
  }, [teamAccounts, ownerInvites]);



  const toggleCreateUserId = (uid: string) => {
    setAssignedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const toggleEditUserId = (uid: string) => {
    setEditAssignedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const createExcelSourceItems = createPreStockItems;

  const createAvailableShelves = useMemo(
    () => extractUniqueShelves(createExcelSourceItems),
    [createExcelSourceItems]
  );

  const addDraftUserRow = () => {
    setDraftUsers((prev) => [
      ...prev,
      {
        tempId: `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        pin: '',
        locationMode: 'unrestricted',
        assignedShelves: [],
        canUploadExcel: false,
      },
    ]);
  };

  const updateDraftUserRow = (
    tempId: string,
    patch: {
      name?: string;
      pin?: string;
      locationMode?: UserLocationMode;
      assignedShelves?: string[];
      canUploadExcel?: boolean;
      excelFileName?: string;
      excelItems?: SystemStockItem[];
    }
  ) => {
    setDraftUsers((prev) =>
      prev.map((row) => (row.tempId === tempId ? { ...row, ...patch } : row))
    );
  };

  const toggleDraftUserShelf = (tempId: string, shelf: string) => {
    setDraftUsers((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        const exists = row.assignedShelves.includes(shelf);
        return {
          ...row,
          assignedShelves: exists
            ? row.assignedShelves.filter((s) => s !== shelf)
            : [...row.assignedShelves, shelf],
        };
      })
    );
  };

  const removeDraftUserRow = (tempId: string) => {
    setDraftUsers((prev) => {
      if (prev.length <= 1) {
        return [
          {
            ...prev[0],
            name: '',
            pin: '',
            locationMode: 'unrestricted',
            assignedShelves: [],
            canUploadExcel: false,
            excelFileName: undefined,
            excelItems: undefined,
          },
        ];
      }
      return prev.filter((row) => row.tempId !== tempId);
    });
  };

  const parseUserExcelFile = async (
    e: ChangeEvent<HTMLInputElement>
  ): Promise<UserSystemStockDataset | null> => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return null;
    try {
      const items = await parseSystemStockExcel(file);
      if (items.length === 0) {
        onNotify(
          locale === 'ar' ? 'الملف فارغ أو لا يحتوي على بيانات صالحة.' : 'No valid rows found.',
          'error'
        );
        return null;
      }
      const shelves = extractUniqueShelves(items);
      onNotify(ow.userExcelAttachedBadge(items.length, file.name, shelves.length), 'success');
      return { fileName: file.name, items };
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر قراءة ملف Excel.' : 'Could not read Excel file.',
        'error'
      );
      return null;
    }
  };

  const handleUploadCreatePreStock = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const items = await parseSystemStockExcel(file);
      if (items.length === 0) {
        onNotify(
          locale === 'ar' ? 'الملف فارغ أو لا يحتوي على بيانات صالحة.' : 'No valid rows found.',
          'error'
        );
        return;
      }
      setCreatePreStockItems(items);
      setCreatePreStockFileName(file.name);
      const shelves = extractUniqueShelves(items);
      onNotify(
        ow.excelAttachedForSession(items.length, file.name, shelves.length),
        'success'
      );
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر قراءة ملف Excel.' : 'Could not read Excel file.',
        'error'
      );
    }
  };

  const handleUploadEditSessionPreStock = async (
    sessId: string,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const items = await parseSystemStockExcel(file);
      if (items.length === 0) {
        onNotify(
          locale === 'ar' ? 'الملف فارغ أو لا يحتوي على بيانات صالحة.' : 'No valid rows found.',
          'error'
        );
        return;
      }
      if (onUploadSystemStockForSession) {
        onUploadSystemStockForSession(sessId, items, file.name);
      } else if (activeSession?.id === sessId) {
        onUploadSystemStock(items, file.name);
      }
      const shelves = extractUniqueShelves(items);
      onNotify(
        ow.excelAttachedForSession(items.length, file.name, shelves.length),
        'success'
      );
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر قراءة ملف Excel.' : 'Could not read Excel file.',
        'error'
      );
    }
  };

  const hasExactNamePinCollision = (
    name: string,
    pin: string,
    extraList: Array<{ name: string; pin: string }> = []
  ): boolean => {
    const cleanName = name.trim().toLowerCase();
    const cleanPin = pin.trim();
    if (!cleanName || !cleanPin) return false;
    const hitExisting = teamAccounts.some(
      (acc) => acc.name.trim().toLowerCase() === cleanName && acc.pin.trim() === cleanPin
    );
    if (hitExisting) return true;
    return extraList.some(
      (u) => u.name.trim().toLowerCase() === cleanName && u.pin.trim() === cleanPin
    );
  };

  const handleCreateSessionSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!clientName.trim()) return;

    const nonEmptyDrafts = draftUsers.filter((r) => r.name.trim() || r.pin.trim());
    for (const row of nonEmptyDrafts) {
      if (!row.name.trim() || !row.pin.trim()) {
        onNotify(ow.incompleteUserRowError, 'error');
        return;
      }
    }

    const newUsers: Array<{
      name: string;
      pin: string;
      role: UserRole;
      locationMode: UserLocationMode;
      assignedShelves: string[];
      canUploadExcel: boolean;
      dedicatedStock?: UserSystemStockDataset;
    }> = [];
    for (const row of nonEmptyDrafts) {
      const cleanName = row.name.trim();
      const cleanPin = row.pin.trim();
      if (hasExactNamePinCollision(cleanName, cleanPin, newUsers)) {
        onNotify(ow.duplicateUserError, 'error');
        return;
      }
      newUsers.push({
        name: cleanName,
        pin: cleanPin,
        role: 'counter',
        locationMode: row.locationMode,
        assignedShelves: row.locationMode === 'restricted' ? row.assignedShelves : [],
        canUploadExcel: row.canUploadExcel,
        ...(row.excelItems && row.excelItems.length > 0
          ? {
              dedicatedStock: {
                fileName: row.excelFileName || 'Excel',
                items: row.excelItems,
              },
            }
          : {}),
      });
    }

    const assignedNames = assignedUserIds
      .map((id) => assignableGlobalUsers.find((u) => u.id === id)?.name || '')
      .filter(Boolean);

    const filteredAssignedStocks: Record<string, UserSystemStockDataset> = {};
    const filteredAssignedUploadExcel: Record<string, boolean> = {};
    for (const uid of assignedUserIds) {
      const ds = createAssignedUserStocks[uid];
      if (ds && ds.items.length > 0) {
        filteredAssignedStocks[uid] = ds;
      }
      filteredAssignedUploadExcel[uid] = Boolean(createAssignedUserUploadExcel[uid]);
    }

    onCreateSession({
      clientName: clientName.trim(),
      requireExpiryDate: requireExpiry,
      unknownItemMode: unknownMode,
      defaultCategory,
      assignedUserIds,
      assignedUserNames: assignedNames,
      newUsers,
      ...(Object.keys(filteredAssignedStocks).length > 0
        ? { assignedUserStocks: filteredAssignedStocks }
        : {}),
      ...(Object.keys(filteredAssignedUploadExcel).length > 0
        ? { assignedUserUploadExcel: filteredAssignedUploadExcel }
        : {}),
      ...(createPreStockItems.length > 0
        ? {
            initialSystemStock: {
              fileName: createPreStockFileName,
              items: createPreStockItems,
            },
          }
        : {}),
    });
    setClientName('');
    setAssignedUserIds([]);
    setCreateAssignedUserStocks({});
    setCreateAssignedUserUploadExcel({});
    setCreatePreStockItems([]);
    setCreatePreStockFileName('');
    setDraftUsers([
      {
        tempId: `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        pin: '',
        locationMode: 'unrestricted',
        assignedShelves: [],
        canUploadExcel: false,
      },
    ]);
    setShowCreateSessionModal(false);
  };

  const startEditingSession = (sess: StocktakeSession) => {
    setEditingSessionId(sess.id);
    setEditClientName(sess.clientName);
    setEditNewUserName('');
    setEditNewUserPin('');
    setEditNewLocationMode('unrestricted');
    setEditNewAssignedShelves([]);
    setEditNewCanUploadExcel(false);
    setEditNewUserStock(null);
    const matchedIds = new Set<string>(sess.assignedUserIds || []);
    for (const acc of teamAccounts) {
      if (acc.sessionId === sess.id) matchedIds.add(acc.id);
    }
    for (const name of sess.assignedUserNames || []) {
      const hit = assignableGlobalUsers.find(
        (u) => u.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (hit) matchedIds.add(hit.id);
    }
    setEditAssignedIds(Array.from(matchedIds));
  };

  const handleAddInlineUserToSession = (sess: StocktakeSession) => {
    const cleanName = editNewUserName.trim();
    const cleanPin = editNewUserPin.trim();
    if (!cleanName || !cleanPin) {
      onNotify(ow.incompleteUserRowError, 'error');
      return;
    }
    if (hasExactNamePinCollision(cleanName, cleanPin)) {
      onNotify(ow.duplicateUserError, 'error');
      return;
    }
    const newId = `team_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const shelvesToBind =
      editNewLocationMode === 'restricted' ? editNewAssignedShelves : [];
    const newAccount: AppUser = {
      id: newId,
      name: cleanName,
      pin: cleanPin,
      role: 'counter',
      isActive: true,
      sessionId: sess.id,
      locationMode: editNewLocationMode,
      assignedShelves: shelvesToBind,
      canUploadExcel: editNewCanUploadExcel,
      createdAt: Date.now(),
    };
    onSaveTeamAccount(newAccount);

    const nextIds = Array.from(new Set([...editAssignedIds, newId]));
    setEditAssignedIds(nextIds);

    const nextNames = Array.from(
      new Set([
        ...(sess.assignedUserNames || []),
        cleanName,
      ])
    );
    const nextShelfMap = { ...(sess.userShelfMap || {}) };
    if (editNewLocationMode === 'restricted' && shelvesToBind.length > 0) {
      nextShelfMap[newId] = shelvesToBind;
    } else {
      delete nextShelfMap[newId];
    }

    const nextFileMap = { ...(sess.userFileMap || {}) };
    if (editNewUserStock && editNewUserStock.items.length > 0) {
      nextFileMap[newId] = editNewUserStock.fileName;
    }

    const nextUploadMap = { ...(sess.userUploadExcelMap || {}), [newId]: editNewCanUploadExcel };

    onUpdateSession({
      ...sess,
      clientName: editClientName.trim() || sess.clientName,
      assignedUserIds: nextIds,
      assignedUserNames: nextNames,
      userShelfMap: nextShelfMap,
      userUploadExcelMap: nextUploadMap,
      ...(Object.keys(nextFileMap).length > 0 ? { userFileMap: nextFileMap } : {}),
      updatedAt: Date.now(),
    });

    if (editNewUserStock && editNewUserStock.items.length > 0) {
      onUploadUserSystemStockForSession?.(
        sess.id,
        newId,
        editNewUserStock.items,
        editNewUserStock.fileName
      );
    }

    setEditNewUserName('');
    setEditNewUserPin('');
    setEditNewLocationMode('unrestricted');
    setEditNewAssignedShelves([]);
    setEditNewCanUploadExcel(false);
    setEditNewUserStock(null);
  };

  const handleToggleSessionUserExcelPermission = (
    sess: StocktakeSession,
    userId: string,
    nextAllowed: boolean,
    ownedAccount?: AppUser
  ) => {
    if (ownedAccount) {
      onSaveTeamAccount({ ...ownedAccount, canUploadExcel: nextAllowed });
    }
    onUpdateSession({
      ...sess,
      userUploadExcelMap: {
        ...(sess.userUploadExcelMap || {}),
        [userId]: nextAllowed,
      },
      updatedAt: Date.now(),
    });
  };

  const handleToggleExistingUserLocationMode = (
    sess: StocktakeSession,
    acc: AppUser,
    nextMode: UserLocationMode
  ) => {
    const nextShelves = nextMode === 'restricted' ? acc.assignedShelves || [] : [];
    onSaveTeamAccount({
      ...acc,
      locationMode: nextMode,
      assignedShelves: nextShelves,
    });
    const nextMap = { ...(sess.userShelfMap || {}) };
    if (nextMode === 'restricted' && nextShelves.length > 0) {
      nextMap[acc.id] = nextShelves;
    } else {
      delete nextMap[acc.id];
    }
    onUpdateSession({
      ...sess,
      userShelfMap: nextMap,
      updatedAt: Date.now(),
    });
  };

  const handleToggleExistingUserShelf = (
    sess: StocktakeSession,
    acc: AppUser,
    shelf: string
  ) => {
    const current = acc.assignedShelves || [];
    const nextShelves = current.includes(shelf)
      ? current.filter((s) => s !== shelf)
      : [...current, shelf];
    onSaveTeamAccount({
      ...acc,
      locationMode: 'restricted',
      assignedShelves: nextShelves,
    });
    const nextMap = { ...(sess.userShelfMap || {}) };
    if (nextShelves.length > 0) {
      nextMap[acc.id] = nextShelves;
    } else {
      delete nextMap[acc.id];
    }
    onUpdateSession({
      ...sess,
      userShelfMap: nextMap,
      updatedAt: Date.now(),
    });
  };

  const handleSaveSessionEdit = (sess: StocktakeSession) => {
    const cleanName = editClientName.trim() || sess.clientName;
    const sessionOwnedAccounts = teamAccounts.filter((acc) => acc.sessionId === sess.id);
    const names = editAssignedIds
      .map(
        (id) =>
          sessionOwnedAccounts.find((a) => a.id === id)?.name ||
          assignableGlobalUsers.find((u) => u.id === id)?.name ||
          ''
      )
      .filter(Boolean);
    const nextShelfMap: Record<string, string[]> = {};
    for (const acc of sessionOwnedAccounts) {
      if (acc.locationMode === 'restricted' && acc.assignedShelves?.length) {
        nextShelfMap[acc.id] = acc.assignedShelves;
      }
    }
    onUpdateSession({
      ...sess,
      clientName: cleanName,
      assignedUserIds: editAssignedIds,
      assignedUserNames: Array.from(new Set(names)),
      userShelfMap: nextShelfMap,
      updatedAt: Date.now(),
    });
    setEditingSessionId(null);
  };

  const handleUploadPreStock = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseSystemStockExcelWithStores(file);
      if (parsed.items.length === 0) {
        onNotify(
          locale === 'ar' ? 'الملف فارغ أو لا يحتوي على بيانات صالحة.' : 'No valid rows found.',
          'error'
        );
        return;
      }
      if (parsed.hasTraxHierarchy && onSplitExcelIntoHierarchicalSessions) {
        const createdCount = onSplitExcelIntoHierarchicalSessions(parsed.items, file.name);
        if (createdCount > 0) {
          setSessionHierarchyFilter(EMPTY_TRAX_HIERARCHY_FILTER);
          setSessionTablePage(1);
          return;
        }
      }
      onUploadSystemStock(parsed.items, file.name);
      onNotify(ow.preStockLoadedStatus(parsed.items.length, file.name), 'success');
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر قراءة ملف Excel.' : 'Could not read Excel file.',
        'error'
      );
    }
  };

  // Build rows across ALL active hierarchical sessions (all 4 categories) when Trax sessions exist,
  // so selecting any Actual Category / Actual Location / Trax location / bin filters live across all 41,628 items.
  const hasHierarchicalSessions = useMemo(
    () => activeSessions.some((s) => s.id.startsWith('sess_trax_')),
    [activeSessions]
  );

  const activeSessionTableRows = useMemo<ComparisonRow[]>(() => {
    const targetSessions = hasHierarchicalSessions
      ? activeSessions.filter((s) => s.id.startsWith('sess_trax_'))
      : activeSession
        ? [activeSession]
        : [];
    if (targetSessions.length === 0) return [];

    const allRows: ComparisonRow[] = [];
    for (const sess of targetSessions) {
      const isCurrent = sess.id === activeSession?.id;
      const ds = sessionDatasets[sess.id];
      const baseStock = isCurrent ? systemStock : ds?.systemStock || [];
      const uStocks = isCurrent ? userSystemStocks : ds?.userSystemStocks || {};
      const cItems = isCurrent ? countedItems : ds?.countedItems || [];
      const revs = isCurrent ? sessionReviews : ds?.reviews || {};
      const mergedSys = mergeSessionSystemStocks(baseStock, uStocks);
      if (mergedSys.length === 0 && cItems.length === 0) continue;
      const rows = computeSessionComparisonRows(
        sess,
        cItems,
        mergedSys,
        locale,
        strings.quickCount.unnamedItem,
        revs
      );
      for (const r of rows) {
        allRows.push(r);
      }
    }
    return allRows;
  }, [
    hasHierarchicalSessions,
    activeSessions,
    activeSession,
    sessionDatasets,
    countedItems,
    systemStock,
    userSystemStocks,
    locale,
    strings.quickCount.unnamedItem,
    sessionReviews,
  ]);

  const filteredSessionTableRows = useMemo(() => {
    const q = sessionTableSearch.trim().toLowerCase();
    return activeSessionTableRows.filter((row) => {
      if (!matchesTraxHierarchy(row, sessionHierarchyFilter)) return false;
      if (!q) return true;
      return (
        row.barcode.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        (row.pn || '').toLowerCase().includes(q) ||
        (row.sn || '').toLowerCase().includes(q) ||
        (row.shelf || '').toLowerCase().includes(q) ||
        (row.traxLocation || '').toLowerCase().includes(q) ||
        (row.actualLocation || '').toLowerCase().includes(q) ||
        (row.actualCategory || '').toLowerCase().includes(q) ||
        (row.traxCategory || '').toLowerCase().includes(q) ||
        (row.notes || '').toLowerCase().includes(q)
      );
    });
  }, [activeSessionTableRows, sessionHierarchyFilter, sessionTableSearch]);

  const SESSION_TABLE_PAGE_SIZE = 50;
  const totalSessionTablePages = Math.max(
    1,
    Math.ceil(filteredSessionTableRows.length / SESSION_TABLE_PAGE_SIZE)
  );
  const safeSessionTablePage = Math.min(sessionTablePage, totalSessionTablePages);
  const pagedSessionTableRows = useMemo(() => {
    const start = (safeSessionTablePage - 1) * SESSION_TABLE_PAGE_SIZE;
    return filteredSessionTableRows.slice(start, start + SESSION_TABLE_PAGE_SIZE);
  }, [filteredSessionTableRows, safeSessionTablePage]);

  const handleUpdateRowExcelImage = (row: ComparisonRow, rawUrl: string) => {
    const targetSessionId = row.sessionId || activeSession?.id;
    if (!targetSessionId) return;
    const isCurrent = targetSessionId === activeSession?.id;
    const stockList = isCurrent
      ? systemStock
      : sessionDatasets[targetSessionId]?.systemStock || [];
    const fileName = isCurrent
      ? systemFileName
      : sessionDatasets[targetSessionId]?.systemFileName || '';
    const cleanCode = row.barcode.trim().toLowerCase();
    const cleanShelf = (row.shelf || '').trim().toLowerCase();
    let idx = stockList.findIndex(
      (s) =>
        s.barcode.trim().toLowerCase() === cleanCode &&
        (s.shelf || '').trim().toLowerCase() === cleanShelf &&
        (s.actualLocation || '').trim().toLowerCase() ===
          (row.actualLocation || '').trim().toLowerCase()
    );
    if (idx < 0) {
      idx = stockList.findIndex(
        (s) =>
          s.barcode.trim().toLowerCase() === cleanCode &&
          (s.shelf || '').trim().toLowerCase() === cleanShelf
      );
    }
    if (idx < 0) {
      idx = stockList.findIndex((s) => s.barcode.trim().toLowerCase() === cleanCode);
    }
    if (idx < 0) return;

    const cleanUrl = sanitizeItemImageUrl(rawUrl);
    const updated = stockList.map((item, i) => {
      if (i !== idx) return item;
      const next = { ...item };
      if (cleanUrl) next.imageUrl = cleanUrl;
      else delete next.imageUrl;
      return next;
    });
    if (isCurrent) {
      onUploadSystemStock(updated, fileName);
    } else if (onUploadSystemStockForSession) {
      onUploadSystemStockForSession(targetSessionId, updated, fileName);
    }
  };

  const commitSessionRowQty = async (row: ComparisonRow) => {
    if (!onInlineEditCountedQty) return;
    if (!Object.prototype.hasOwnProperty.call(sessionQtyDraftByKey, row.key)) return;
    const raw = (sessionQtyDraftByKey[row.key] ?? '').trim();
    setSessionQtyDraftByKey((prev) => {
      const copy = { ...prev };
      delete copy[row.key];
      return copy;
    });
    if (!raw) return;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 0 || parsed === row.countedQty) return;
    setSavingSessionQtyKey(row.key);
    try {
      await onInlineEditCountedQty(row, parsed);
      onNotify(
        locale === 'ar'
          ? `تم حفظ الكمية المجرودة (${parsed}) محلياً ومزامنتها.`
          : `Saved Actual Quantity (${parsed}) locally & queued chunk sync.`,
        'success'
      );
    } finally {
      setSavingSessionQtyKey((cur) => (cur === row.key ? null : cur));
    }
  };

  const commitSessionRowNote = (row: ComparisonRow) => {
    if (!onUpsertComparisonReview || !row.sessionId) return;
    if (!Object.prototype.hasOwnProperty.call(sessionNoteDraftByKey, row.key)) return;
    const nextNotes = (sessionNoteDraftByKey[row.key] ?? '').trim();
    const existingNotes = (row.notes ?? '').trim();
    setSessionNoteDraftByKey((prev) => {
      const copy = { ...prev };
      delete copy[row.key];
      return copy;
    });
    if (nextNotes === existingNotes) return;
    const rowKey = row.rowKey || row.key.slice(row.sessionId.length + 2);
    onUpsertComparisonReview({
      rowKey,
      sessionId: row.sessionId,
      matched: Boolean(row.matched),
      matchedByName: row.matchedByName || '',
      matchedAt: row.matchedAt,
      notes: nextNotes,
      updatedAt: Date.now(),
    });
  };

  const handleMemberRoleSelectChange = (nextRole: UserRole) => {
    setMemberRole(nextRole);
    setMemberPermissions(getDefaultPermissionsForRole(nextRole));
  };

  const handleInviteRoleSelectChange = (nextRole: UserRole) => {
    setInviteRole(nextRole);
    setInvitePermissions(getDefaultPermissionsForRole(nextRole));
  };

  const handleAddTeamMember = (e: FormEvent) => {
    e.preventDefault();
    if (!memberName.trim() || !memberPin.trim()) return;
    const cleanedScopes = compactHierarchyScopes(memberAssignedScopes);
    onSaveTeamAccount({
      id: `team_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: memberName.trim(),
      pin: memberPin.trim(),
      role: memberRole,
      isActive: true,
      locationMode: cleanedScopes.length > 0 ? 'restricted' : 'unrestricted',
      assignedShelves: cleanedScopes,
      canUploadExcel: Boolean(memberPermissions.canUploadExcel),
      permissions: { ...memberPermissions },
      createdAt: Date.now(),
    });
    setMemberName('');
    setMemberPin('');
    setMemberAssignedScopes([]);
    setMemberPermissions(getDefaultPermissionsForRole(memberRole));
    setShowAddMemberModal(false);
  };

  const handleSaveSecurityPasswordForm = async (e: FormEvent) => {
    e.preventDefault();
    const clean = newSecurityPassword.trim();
    if (clean.length < 4) {
      onNotify(ow.securityPasswordMinLengthError, 'error');
      return;
    }
    if (!onSaveSecurityPassword || isSavingSecurityPassword) return;
    setIsSavingSecurityPassword(true);
    try {
      const ok = await onSaveSecurityPassword(clean);
      if (ok) {
        setNewSecurityPassword('');
        onNotify(ow.securityPasswordSavedToast, 'success');
      }
    } finally {
      setIsSavingSecurityPassword(false);
    }
  };

  const handleConfirmCancelSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!cancelSessionTarget || isVerifyingCancel) return;
    const clean = cancelPasswordInput.trim();
    if (!clean) {
      setCancelPasswordError(ow.cancelSessionWrongPassword);
      return;
    }
    setIsVerifyingCancel(true);
    setCancelPasswordError('');
    try {
      const authorized = await verifyOwnerSecurityCode(clean, securityConfig);
      if (!authorized) {
        setCancelPasswordError(ow.cancelSessionWrongPassword);
        return;
      }
      onDeleteSession(cancelSessionTarget.id);
      setCancelSessionTarget(null);
      setCancelPasswordInput('');
      setCancelPasswordError('');
    } finally {
      setIsVerifyingCancel(false);
    }
  };

  const handleAddInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) return;
    const cleanPass = invitePassword.trim();
    if (cleanPass.length > 0 && cleanPass.length < 6) {
      onNotify(ow.invitePasswordMinError, 'error');
      return;
    }
    try {
      let provisionedUid: string | undefined;
      if (cleanPass.length >= 6) {
        try {
          provisionedUid = await provisionEmailPasswordAccount(
            cleanEmail,
            cleanPass,
            inviteName.trim() || undefined
          );
        } catch (authErr) {
          const msg = authErr instanceof Error ? authErr.message : '';
          if (
            msg.includes('wrong-password') ||
            msg.includes('invalid-credential')
          ) {
            onNotify(ow.inviteAuthWrongPasswordError, 'error');
          } else {
            onNotify(
              locale === 'ar'
                ? 'تعذر إنشاء كلمة المرور لهذا البريد.'
                : 'Could not provision password for this email.',
              'error'
            );
          }
          return;
        }
      }
      await onSaveInvite({
        email: cleanEmail,
        displayName: inviteName.trim() || cleanEmail.split('@')[0],
        role: inviteRole,
        isActive: true,
        permissions: { ...invitePermissions },
        ...(provisionedUid ? { provisionedUid } : {}),
      });
      onNotify(
        locale === 'ar' ? `تمت إضافة/تحديث ${cleanEmail}` : `Saved invite for ${cleanEmail}`,
        'success'
      );
      setInviteEmail('');
      setInviteName('');
      setInvitePassword('');
      setInvitePermissions(getDefaultPermissionsForRole(inviteRole));
      setShowAddInviteModal(false);
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر حفظ الدعوة.' : 'Failed to save invite.',
        'error'
      );
    }
  };

  const handleSaveInvitePermissionsEdit = async (inv: OwnerInvite) => {
    const cleanPass = editingInvitePassword.trim();
    if (cleanPass.length > 0 && cleanPass.length < 6) {
      onNotify(ow.invitePasswordMinError, 'error');
      return;
    }
    try {
      let provisionedUid = inv.provisionedUid;
      if (cleanPass.length >= 6) {
        try {
          provisionedUid = await provisionEmailPasswordAccount(
            inv.email,
            cleanPass,
            inv.displayName
          );
        } catch (authErr) {
          const msg = authErr instanceof Error ? authErr.message : '';
          if (msg.includes('wrong-password') || msg.includes('invalid-credential')) {
            onNotify(ow.inviteAuthWrongPasswordError, 'error');
            return;
          }
        }
      }
      await onSaveInvite({
        email: inv.email,
        displayName: inv.displayName,
        role: editingInviteRole,
        isActive: inv.isActive,
        permissions: { ...editingInvitePerms },
        ...(provisionedUid ? { provisionedUid } : {}),
      });
      setEditingInviteId(null);
      setEditingInvitePassword('');
      onNotify(
        locale === 'ar'
          ? `تم تحديث صلاحيات ${inv.displayName}`
          : `Updated permissions for ${inv.displayName}`,
        'success'
      );
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر تحديث صلاحيات الدعوة.' : 'Failed to update invite permissions.',
        'error'
      );
    }
  };

  const handleSendInviteReset = async (email: string) => {
    try {
      await sendResetPassword(email);
      onNotify(strings.login.resetSentMsg(email), 'success');
    } catch {
      onNotify(strings.login.resetErrorMsg, 'error');
    }
  };

  const handleImportCatalog = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsedSys = await parseSystemStockExcelWithStores(file);
      if (parsedSys.hasTraxHierarchy && parsedSys.items.length > 0 && onSplitExcelIntoHierarchicalSessions) {
        const createdCount = onSplitExcelIntoHierarchicalSessions(parsedSys.items, file.name);
        if (createdCount > 0) {
          await refreshLocalCatalog();
          return;
        }
      }

      const parsed = await parseCatalogExcel(file);
      if (parsed.length === 0) {
        onNotify(
          locale === 'ar' ? 'لم يتم العثور على أصناف صالحة.' : 'No valid catalog items.',
          'error'
        );
        return;
      }
      await upsertCatalogItems(parsed);
      await onSyncCatalogItems(parsed);
      await refreshLocalCatalog();
      onNotify(
        locale === 'ar'
          ? `تم استيراد ${parsed.length.toLocaleString('en-US')} صنف إلى الكتالوج.`
          : `Imported ${parsed.length.toLocaleString('en-US')} SKUs to catalog.`,
        'success'
      );
    } catch {
      onNotify(locale === 'ar' ? 'تعذر قراءة ملف الكتالوج.' : 'Failed to import catalog.', 'error');
    }
  };

  const handleApplyBulkShelf = async () => {
    if (selectedBarcodes.length === 0 || isCatalogBusy) return;
    setIsCatalogBusy(true);
    try {
      const cleanShelf = bulkShelf.trim();
      await bulkUpdateCatalogShelf(selectedBarcodes, cleanShelf);
      const targetSet = new Set(selectedBarcodes.map((b) => b.trim()));
      const updated = catalogItems
        .filter((i) => targetSet.has(i.barcode.trim()))
        .map((i) => ({ ...i, shelf: cleanShelf, updatedAt: Date.now() }));
      await onSyncCatalogItems(updated);
      await refreshLocalCatalog();
      setSelectedBarcodes([]);
      setBulkShelf('');
      onNotify(
        locale === 'ar'
          ? `تم تحديث الرف لـ ${updated.length} صنف.`
          : `Updated shelf for ${updated.length} SKUs.`,
        'success'
      );
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر تحديث الرف للأصناف المحددة.' : 'Failed to update shelf.',
        'error'
      );
    } finally {
      setIsCatalogBusy(false);
    }
  };

  const handleToggleSelectAllVisible = () => {
    if (visibleBarcodes.length === 0 || isCatalogBusy) return;
    if (allVisibleSelected) {
      const visSet = new Set(visibleBarcodes);
      setSelectedBarcodes((prev) => prev.filter((b) => !visSet.has(b)));
    } else {
      setSelectedBarcodes((prev) => {
        const next = new Set(prev);
        for (const b of visibleBarcodes) next.add(b);
        return Array.from(next);
      });
    }
  };

  const handleDeleteSelectedCatalog = async () => {
    if (selectedBarcodes.length === 0 || isCatalogBusy) return;
    setIsCatalogBusy(true);
    try {
      const count = selectedBarcodes.length;
      await onDeleteCatalogItems(selectedBarcodes);
      await refreshLocalCatalog();
      setSelectedBarcodes([]);
      setConfirmDeleteSelected(false);
      onNotify(ow.deletedSelectedToast(count), 'success');
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر حذف الأصناف المحددة.' : 'Failed to delete selected items.',
        'error'
      );
    } finally {
      setIsCatalogBusy(false);
    }
  };

  const handlePickCompressedImage = async (
    file: File | undefined,
    onLoaded: (dataUrl: string) => void
  ) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      onLoaded(dataUrl);
    } catch {
      onNotify(strings.picture.compressError, 'error');
    }
  };

  const handleUpdateCatalogItemImage = async (item: CatalogItem, rawUrl: string) => {
    const cleanUrl = sanitizeItemImageUrl(rawUrl);
    const updated: CatalogItem = {
      ...item,
      updatedAt: Date.now(),
    };
    if (cleanUrl) {
      updated.imageUrl = cleanUrl;
    } else {
      delete updated.imageUrl;
    }
    await upsertCatalogItems([updated]);
    await onSyncCatalogItems([updated]);
    await refreshLocalCatalog();
    onNotify(strings.picture.updatedToast, 'success');
  };

  const handleUpdateActiveExcelItemImage = (targetIndex: number, rawUrl: string) => {
    if (targetIndex < 0 || targetIndex >= systemStock.length) return;
    const cleanUrl = sanitizeItemImageUrl(rawUrl);
    const nextItems = systemStock.map((item, idx) => {
      if (idx !== targetIndex) return item;
      if (cleanUrl) return { ...item, imageUrl: cleanUrl };
      const copy = { ...item };
      delete copy.imageUrl;
      return copy;
    });
    onUploadSystemStock(nextItems, systemFileName || 'System.xlsx');
    onNotify(strings.picture.updatedToast, 'success');
  };

  const handleUpdateCreateExcelItemImage = (targetIndex: number, rawUrl: string) => {
    const cleanUrl = sanitizeItemImageUrl(rawUrl);
    setCreatePreStockItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== targetIndex) return item;
        if (cleanUrl) return { ...item, imageUrl: cleanUrl };
        const copy = { ...item };
        delete copy.imageUrl;
        return copy;
      })
    );
    onNotify(strings.picture.updatedToast, 'success');
  };

  const handleSingleShelfSave = async (item: CatalogItem, shelf: string) => {
    await updateCatalogItemShelf(item.barcode, shelf);
    await onSyncCatalogItems([{ ...item, shelf: shelf.trim(), updatedAt: Date.now() }]);
    await refreshLocalCatalog();
  };

  const handleAddSingleSku = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSkuBarcode.trim() || (!newSkuNameAr.trim() && !newSkuNameEn.trim())) return;
    const cleanImg = sanitizeItemImageUrl(newSkuImageUrl);
    const item: CatalogItem = {
      barcode: newSkuBarcode.trim(),
      nameAr: newSkuNameAr.trim() || newSkuNameEn.trim(),
      nameEn: newSkuNameEn.trim() || newSkuNameAr.trim(),
      shelf: newSkuShelf.trim(),
      category: newSkuCategory || 'other',
      ...(cleanImg ? { imageUrl: cleanImg } : {}),
      source: 'imported',
      updatedAt: Date.now(),
    };
    await upsertCatalogItems([item]);
    onSyncCatalogItems([item]);
    await refreshLocalCatalog();
    setNewSkuBarcode('');
    setNewSkuNameAr('');
    setNewSkuNameEn('');
    setNewSkuShelf('');
    setNewSkuImageUrl('');
    onNotify(locale === 'ar' ? 'تم حفظ الصنف في الكتالوج.' : 'Saved catalog SKU.', 'success');
  };

  const handleAddCategorySubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!catNameAr.trim() || !catNameEn.trim()) return;
    onSaveCategory({
      id: `cat_${Date.now().toString(36)}`,
      nameAr: catNameAr.trim(),
      nameEn: catNameEn.trim(),
      isBuiltin: false,
    });
    setCatNameAr('');
    setCatNameEn('');
  };

  return (
    <div className="space-y-5">
      {/* Owner Sub-Tabs */}
      <div
        className={`grid gap-2 ${
          allowedSubTabs.length >= 4
            ? 'grid-cols-2 sm:grid-cols-4'
            : allowedSubTabs.length === 3
              ? 'grid-cols-3'
              : allowedSubTabs.length === 2
                ? 'grid-cols-2'
                : 'grid-cols-1'
        }`}
      >
        {(
          [
            { id: 'sessions', label: ow.sessionsTab, icon: Layers },
            { id: 'team', label: ow.teamTab, icon: Users },
            { id: 'catalog', label: ow.catalogTab, icon: FileSpreadsheet },
            { id: 'categories', label: ow.categoriesTab, icon: Tag },
          ] as Array<{ id: OwnerSubTab; label: string; icon: typeof Layers }>
        )
          .filter((t) => allowedSubTabs.includes(t.id))
          .map((tab) => {
            const Icon = tab.icon;
            const active = effectiveSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                    : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-[#F75D08]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
      </div>

      {/* Sub-tab 1: Sessions & Pre-Stocktake Excel */}
      {effectiveSubTab === 'sessions' && (
        <div className="space-y-5">
          {/* Upload Pre-Stocktake Excel for Active Session */}
          {activeSession && (ownerPerms.canManageSessions || ownerPerms.canUploadExcel) && (
            <section className="rounded-2xl border border-amber-300/80 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20 p-4 sm:p-5 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-[#F75D08]" />
                    <span>{ow.preStockSectionTitle}</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300">
                    {ow.preStockSectionDesc}
                  </p>
                  <p
                    className={`text-xs font-bold pt-0.5 ${
                      systemStock.length > 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-neutral-500'
                    }`}
                  >
                    {systemStock.length > 0
                      ? ow.preStockLoadedStatus(systemStock.length, systemFileName)
                      : ow.preStockNoneStatus}
                  </p>
                  {effectiveLockedBaseline && (
                    <div className="pt-1.5 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold">
                        <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {locale === 'ar'
                            ? 'كتالوج معتمد ومقفل بكود المالك 🔒'
                            : 'Approved & Locked Baseline (Owner PIN 🔒)'}
                        </span>
                      </span>
                      <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                        {effectiveLockedBaseline.fileName} ·{' '}
                        {effectiveLockedBaseline.itemCount.toLocaleString('en-US')}{' '}
                        {locale === 'ar' ? 'صنف' : 'items'} ·{' '}
                        {new Date(effectiveLockedBaseline.approvedAtMs).toLocaleString(
                          locale === 'ar' ? 'ar-JO' : 'en-US'
                        )}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    ref={preStockInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleUploadPreStock}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveLockedBaseline) {
                        requestOwnerPin({
                          title:
                            locale === 'ar'
                              ? 'استبدال / تحديث ملف الجرد المعتمد'
                              : 'Replace / Update Approved Baseline Excel',
                          description:
                            locale === 'ar'
                              ? `الملف الحالي (${effectiveLockedBaseline.fileName}) معتمد ومقفل بكود المالك (${effectiveLockedBaseline.itemCount.toLocaleString('en-US')} صنف). أدخل الكود السري للمالك للموافقة على رفع ملف جديد.`
                              : `Current baseline (${effectiveLockedBaseline.fileName}, ${effectiveLockedBaseline.itemCount.toLocaleString('en-US')} items) is locked. Enter the Owner secret code to upload a new Excel file.`,
                          confirmLabel:
                            locale === 'ar' ? 'فتح اختيار ملف الإكسل' : 'Unlock & Choose Excel',
                          danger: false,
                          action: () => {
                            preStockInputRef.current?.click();
                          },
                        });
                      } else {
                        preStockInputRef.current?.click();
                      }
                    }}
                    className="min-h-[44px] px-4 inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{ow.uploadPreStockExcelBtn}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      downloadSampleSystemStockExcel(locale, activeSession?.clientName || '')
                    }
                    className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#F75D08]" />
                    <span>{ow.downloadSampleExcelBtn}</span>
                  </button>

                  {systemStock.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setShowActiveExcelPictures((v) => !v);
                          setActiveExcelPicturesPage(1);
                        }}
                        className={`min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border cursor-pointer ${
                          showActiveExcelPictures
                            ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950'
                            : 'bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 hover:border-[#F75D08]'
                        }`}
                      >
                        <ImagePlus className="w-4 h-4 text-[#F75D08]" />
                        <span>
                          {strings.picture.excelPicturesBtn(
                            systemStock.filter((i) => Boolean(sanitizeItemImageUrl(i.imageUrl))).length,
                            systemStock.length
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          requestOwnerPin({
                            title:
                              locale === 'ar'
                                ? 'مسح بيانات ملف قبل الجرد'
                                : 'Clear Pre-Stocktake Baseline Data',
                            description:
                              locale === 'ar'
                                ? `سيتم مسح بيانات ملف الجرد (${systemStock.length.toLocaleString('en-US')} صنف) من الجلسة الحالية (${activeSession?.clientName || ''}). يتطلب كود المالك السري.`
                                : `This will clear ${systemStock.length.toLocaleString('en-US')} baseline items from (${activeSession?.clientName || ''}). Owner secret code required.`,
                            confirmLabel: locale === 'ar' ? 'تأكيد المسح' : 'Confirm Clear',
                            danger: true,
                            action: () => onClearSystemStock(),
                          })
                        }
                        className="min-h-[44px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-xl border border-rose-300 text-rose-600 bg-white dark:bg-neutral-900 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>{ow.clearPreStockBtn}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {showActiveExcelPictures && systemStock.length > 0 && (() => {
                const q = activeExcelPicturesSearch.trim().toLowerCase();
                const indexed = systemStock
                  .map((item, idx) => ({ item, idx }))
                  .filter(({ item }) => {
                    if (!q) return true;
                    return (
                      item.barcode.toLowerCase().includes(q) ||
                      item.name.toLowerCase().includes(q) ||
                      (item.shelf || '').toLowerCase().includes(q)
                    );
                  });
                const PIC_PAGE_SIZE = 20;
                const totalPicPages = Math.max(1, Math.ceil(indexed.length / PIC_PAGE_SIZE));
                const safePicPage = Math.min(activeExcelPicturesPage, totalPicPages);
                const paged = indexed.slice(
                  (safePicPage - 1) * PIC_PAGE_SIZE,
                  safePicPage * PIC_PAGE_SIZE
                );
                return (
                  <div className="pt-3 border-t border-amber-200/80 dark:border-amber-800/70 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-neutral-900 dark:text-white">
                          {strings.picture.excelPicturesTitle}
                        </p>
                        <p className="text-[11px] text-neutral-600 dark:text-neutral-300">
                          {strings.picture.excelPicturesHint}
                        </p>
                      </div>
                      <div className="relative sm:w-64">
                        <Search className="w-3.5 h-3.5 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-2.5" />
                        <input
                          type="text"
                          value={activeExcelPicturesSearch}
                          onChange={(e) => {
                            setActiveExcelPicturesSearch(e.target.value);
                            setActiveExcelPicturesPage(1);
                          }}
                          placeholder={strings.picture.searchPicturesPlaceholder}
                          className="w-full min-h-[36px] ps-8 pe-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-96 overflow-y-auto pe-1">
                      {paged.map(({ item, idx }) => {
                        const imgUrl = sanitizeItemImageUrl(item.imageUrl);
                        return (
                          <div
                            key={`${item.barcode}::${item.shelf}::${idx}`}
                            className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {imgUrl ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewImageUrl(imgUrl)}
                                  className="w-10 h-10 rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0 cursor-pointer"
                                >
                                  <img
                                    src={imgUrl}
                                    alt={item.name}
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ) : (
                                <span className="w-10 h-10 rounded-lg border border-dashed border-neutral-300 dark:border-neutral-700 text-neutral-400 inline-flex items-center justify-center shrink-0">
                                  <ImagePlus className="w-4 h-4" />
                                </span>
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-bold truncate text-neutral-900 dark:text-white">
                                  {item.name || item.barcode}
                                </p>
                                <p className="text-[11px] font-mono text-neutral-500 truncate">
                                  {item.barcode}
                                  {item.shelf ? ` · ${item.shelf}` : ''}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <label className="min-h-[32px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] text-[11px] font-bold cursor-pointer">
                                <ImagePlus className="w-3.5 h-3.5 text-[#F75D08]" />
                                <span>
                                  {imgUrl ? strings.picture.changeBtn : strings.picture.uploadBtn}
                                </span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    void handlePickCompressedImage(file, (url) =>
                                      handleUpdateActiveExcelItemImage(idx, url)
                                    );
                                  }}
                                  className="sr-only"
                                />
                              </label>
                              {imgUrl && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateActiveExcelItemImage(idx, '')}
                                  title={strings.picture.removeBtn}
                                  aria-label={strings.picture.removeBtn}
                                  className="w-8 h-8 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {totalPicPages > 1 && (
                      <div className="flex items-center justify-between text-[11px] font-bold pt-1">
                        <span>
                          {strings.quickCount.paginationPageOf(
                            safePicPage,
                            totalPicPages,
                            indexed.length
                          )}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={safePicPage <= 1}
                            onClick={() => setActiveExcelPicturesPage((p) => Math.max(1, p - 1))}
                            className="min-h-[30px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                          >
                            {strings.quickCount.paginationPrev}
                          </button>
                          <button
                            type="button"
                            disabled={safePicPage >= totalPicPages}
                            onClick={() =>
                              setActiveExcelPicturesPage((p) => Math.min(totalPicPages, p + 1))
                            }
                            className="min-h-[30px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                          >
                            {strings.quickCount.paginationNext}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </section>
          )}

          {/* Auto Hierarchical Sessions (Actual Category -> Actual Location -> Trax location -> bin) */}
          {(ownerPerms.canManageSessions || ownerPerms.canUploadExcel) && (
            <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-3.5 shadow-xs">
              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
                  <Layers className="w-5 h-5 text-[#F75D08]" aria-hidden="true" />
                  <span>
                    {locale === 'ar'
                      ? 'التقسيم الهرمي التلقائي للجلسات (Actual Category ➔ Actual Location ➔ Trax location ➔ bin)'
                      : 'Auto Hierarchical Sessions (Actual Category ➔ Actual Location ➔ Trax location ➔ bin)'}
                  </span>
                </h3>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  {locale === 'ar'
                    ? `يتم قراءة وتنظيم جميع التصنيفات الأربعة والمواقع والرفوف تلقائياً فور رفع ملف الإكسل (${totalBaselineItemCount.toLocaleString('en-US')} صنف محفوظ محلياً في IndexedDB بدون استهلاك حصة Firestore).`
                    : `All 4 categories, locations, and bins are parsed and organized automatically on Excel upload (${totalBaselineItemCount.toLocaleString('en-US')} items stored locally in IndexedDB with zero Firestore write cost).`}
                </p>
              </div>

              {/* Quick Hierarchical Category Session Switcher */}
              {activeSessions.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {activeSessions.map((sess) => {
                    const isSelectedSess = activeSession?.id === sess.id;
                    const dsCount =
                      sess.id === activeSession?.id
                        ? systemStock.length
                        : sessionDatasets[sess.id]?.systemStock?.length ?? 0;
                    return (
                      <button
                        key={sess.id}
                        type="button"
                        onClick={() => {
                          skipFilterResetOnSessionChangeRef.current = true;
                          onSelectSession(sess.id);
                          setSessionHierarchyFilter(EMPTY_TRAX_HIERARCHY_FILTER);
                          setSessionTablePage(1);
                        }}
                        className={`min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-xl border text-xs font-extrabold transition-colors cursor-pointer ${
                          isSelectedSess
                            ? 'bg-[#F75D08] text-white border-[#F75D08]'
                            : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-[#F75D08]'
                        }`}
                      >
                        <span dir="ltr">{sess.clientName}</span>
                        {dsCount > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${
                              isSelectedSess
                                ? 'bg-white/20 text-white'
                                : 'bg-neutral-200/80 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                            }`}
                          >
                            {dsCount.toLocaleString('en-US')}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Hierarchical Cascading Filter + English Data Table */}
              {activeSessionTableRows.length > 0 && (
                <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
                  <HierarchicalFilterBar
                    items={activeSessionTableRows}
                    value={sessionHierarchyFilter}
                    onChange={(next) => {
                      setSessionHierarchyFilter(next);
                      setSessionTablePage(1);
                    }}
                    locale={locale}
                  />

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="relative flex-1 max-w-md">
                      <Search
                        className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={sessionTableSearch}
                        onChange={(e) => {
                          setSessionTableSearch(e.target.value);
                          setSessionTablePage(1);
                        }}
                        placeholder={
                          locale === 'ar'
                            ? 'بحث شامل (batch/barcod، pn، description، sn، bin، location...)'
                            : 'Search batch/barcode, pn, description, sn, bin, location...'
                        }
                        className="w-full min-h-[40px] ps-9 pe-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs sm:text-sm focus:outline-none focus:border-[#F75D08]"
                      />
                    </div>
                    <p className="text-xs font-bold text-neutral-600 dark:text-neutral-400">
                      {locale === 'ar'
                        ? `المعروض: ${filteredSessionTableRows.length.toLocaleString('en-US')} من ${activeSessionTableRows.length.toLocaleString('en-US')} صنف`
                        : `Showing ${filteredSessionTableRows.length.toLocaleString('en-US')} of ${activeSessionTableRows.length.toLocaleString('en-US')} items`}
                    </p>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
                    <table dir="ltr" className="w-full text-xs text-left border-collapse">
                      <thead className="bg-neutral-50 dark:bg-neutral-950 text-[11px] font-extrabold text-neutral-700 dark:text-neutral-300 border-b border-neutral-200 dark:border-neutral-800">
                        <tr>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">Actual Category</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">Actual Location</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">Trax location</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">Trax category</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">bin</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">batch/ barcod</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">pn</th>
                          <th className="py-2.5 px-2.5 min-w-[200px]">description</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">sn</th>
                          {ownerPerms.viewSystemQty && (
                            <th className="py-2.5 px-2.5 text-center whitespace-nowrap">All QTY</th>
                          )}
                          <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Actual Quantity</th>
                          {ownerPerms.viewSystemQty && (
                            <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Variance</th>
                          )}
                          <th className="py-2.5 px-2.5 min-w-[150px]">Note</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">
                            Picture {locale === 'ar' ? '(رفع / تصوير صورة)' : '(Upload / Camera)'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {pagedSessionTableRows.map((row) => {
                          const imgUrl = sanitizeItemImageUrl(row.imageUrl);
                          const draftNote = Object.prototype.hasOwnProperty.call(
                            sessionNoteDraftByKey,
                            row.key
                          )
                            ? sessionNoteDraftByKey[row.key]
                            : row.notes || '';
                          return (
                            <tr
                              key={row.key}
                              className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30"
                            >
                              <td className="py-2 px-2.5 whitespace-nowrap font-semibold text-neutral-800 dark:text-neutral-200">
                                {row.actualLocation || activeSession?.clientName || '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                                {row.actualLocation || '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                                {row.traxLocation || '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                                {row.traxCategory || '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap font-bold text-amber-800 dark:text-amber-300">
                                {row.shelf || '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap font-mono font-bold text-neutral-900 dark:text-white">
                                {row.barcode}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap font-mono text-neutral-700 dark:text-neutral-300">
                                {row.pn || '—'}
                              </td>
                              <td className="py-2 px-2.5 font-semibold text-neutral-900 dark:text-white">
                                {row.name}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap font-mono text-neutral-700 dark:text-neutral-300">
                                {row.sn || '—'}
                              </td>
                              {ownerPerms.viewSystemQty && (
                                <td className="py-2 px-2.5 text-center font-mono font-bold tabular-nums">
                                  {row.systemQty}
                                </td>
                              )}
                              <td className="py-2 px-2.5 text-center">
                                {onInlineEditCountedQty && ownerPerms.canEditDeleteCounts ? (
                                  <input
                                    type="number"
                                    min={0}
                                    step={1}
                                    disabled={savingSessionQtyKey === row.key}
                                    value={
                                      Object.prototype.hasOwnProperty.call(
                                        sessionQtyDraftByKey,
                                        row.key
                                      )
                                        ? sessionQtyDraftByKey[row.key]
                                        : String(row.countedQty)
                                    }
                                    onChange={(e) =>
                                      setSessionQtyDraftByKey((prev) => ({
                                        ...prev,
                                        [row.key]: e.target.value,
                                      }))
                                    }
                                    onBlur={() => void commitSessionRowQty(row)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') e.currentTarget.blur();
                                      else if (e.key === 'Escape') {
                                        setSessionQtyDraftByKey((prev) => {
                                          const copy = { ...prev };
                                          delete copy[row.key];
                                          return copy;
                                        });
                                        e.currentTarget.blur();
                                      }
                                    }}
                                    className="w-20 min-h-[32px] px-2 text-center font-mono font-extrabold tabular-nums rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 focus:outline-none focus:border-[#F75D08]"
                                  />
                                ) : (
                                  <span className="font-mono font-extrabold tabular-nums">
                                    {row.countedQty}
                                  </span>
                                )}
                              </td>
                              {ownerPerms.viewSystemQty && (
                                <td
                                  className={`py-2 px-2.5 text-center font-mono font-extrabold tabular-nums ${
                                    row.difference < 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : row.difference > 0
                                        ? 'text-blue-600 dark:text-blue-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {row.difference > 0 ? `+${row.difference}` : row.difference}
                                </td>
                              )}
                              <td className="py-2 px-2.5">
                                <input
                                  type="text"
                                  maxLength={500}
                                  disabled={!onUpsertComparisonReview}
                                  value={draftNote}
                                  onChange={(e) =>
                                    setSessionNoteDraftByKey((prev) => ({
                                      ...prev,
                                      [row.key]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => commitSessionRowNote(row)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') e.currentTarget.blur();
                                  }}
                                  placeholder="Note..."
                                  className="w-full min-h-[32px] px-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs focus:outline-none focus:border-[#F75D08]"
                                />
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  {imgUrl ? (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewImageUrl(imgUrl)}
                                      title={strings.picture.previewTitle}
                                      className="w-9 h-9 rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0 cursor-pointer hover:ring-2 hover:ring-[#F75D08]"
                                    >
                                      <img
                                        src={imgUrl}
                                        alt={row.name}
                                        className="w-full h-full object-cover"
                                      />
                                    </button>
                                  ) : (
                                    <span className="w-9 h-9 rounded-lg border border-dashed border-neutral-300 dark:border-neutral-700 text-neutral-400 inline-flex items-center justify-center shrink-0">
                                      <ImagePlus className="w-4 h-4" aria-hidden="true" />
                                    </span>
                                  )}

                                  <>
                                    <label
                                      title={locale === 'ar' ? 'تصوير بالكاميرا' : 'Take Photo'}
                                      className="min-h-[30px] px-2 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] text-[11px] font-bold cursor-pointer"
                                    >
                                      <Camera className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                                      <input
                                        type="file"
                                        accept="image/*"
                                        capture="environment"
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          e.target.value = '';
                                          void handlePickCompressedImage(file, (url) =>
                                            handleUpdateRowExcelImage(row, url)
                                          );
                                        }}
                                        className="sr-only"
                                      />
                                    </label>
                                    <label
                                      title={strings.picture.uploadBtn}
                                      className="min-h-[30px] px-2 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] text-[11px] font-bold cursor-pointer"
                                    >
                                      <ImagePlus className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                                      <span>{imgUrl ? strings.picture.changeBtn : 'Upload'}</span>
                                      <input
                                        type="file"
                                        accept="image/*"
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          e.target.value = '';
                                          void handlePickCompressedImage(file, (url) =>
                                            handleUpdateRowExcelImage(row, url)
                                          );
                                        }}
                                        className="sr-only"
                                      />
                                    </label>
                                    {imgUrl && (
                                      <button
                                        type="button"
                                        onClick={() => handleUpdateRowExcelImage(row, '')}
                                        title={strings.picture.removeBtn}
                                        aria-label={strings.picture.removeBtn}
                                        className="w-7 h-7 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                      >
                                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                                      </button>
                                    )}
                                  </>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {totalSessionTablePages > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-bold">
                      <span className="text-neutral-600 dark:text-neutral-400">
                        {strings.quickCount.paginationPageOf(
                          safeSessionTablePage,
                          totalSessionTablePages,
                          filteredSessionTableRows.length
                        )}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={safeSessionTablePage <= 1}
                          onClick={() => setSessionTablePage((p) => Math.max(1, p - 1))}
                          className="min-h-[34px] px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                        >
                          {strings.quickCount.paginationPrev}
                        </button>
                        <button
                          type="button"
                          disabled={safeSessionTablePage >= totalSessionTablePages}
                          onClick={() =>
                            setSessionTablePage((p) => Math.min(totalSessionTablePages, p + 1))
                          }
                          className="min-h-[34px] px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                        >
                          {strings.quickCount.paginationNext}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Create Session Modal */}
          {ownerPerms.canManageSessions && (
          <DashboardModal
            isOpen={showCreateSessionModal}
            title={ow.createSessionTitle}
            maxWidthClass="max-w-4xl"
            onClose={() => setShowCreateSessionModal(false)}
          >
            <form onSubmit={handleCreateSessionSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {ow.clientNameLabel}
                  </label>
                  <input
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder={ow.clientNamePlaceholder}
                    required
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    {ow.defaultCategoryLabel}
                  </label>
                  <select
                    value={defaultCategory}
                    onChange={(e) => setDefaultCategory(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {locale === 'ar' ? cat.nameAr : cat.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireExpiry}
                    onChange={(e) => setRequireExpiry(e.target.checked)}
                    className="w-4 h-4 accent-[#F75D08]"
                  />
                  <span className="text-xs sm:text-sm font-bold">{ow.requireExpiryLabel}</span>
                </label>

                <div className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-1.5">
                  <p className="text-xs font-bold">{ow.unknownModeLabel}</p>
                  <div className="flex flex-col gap-1 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={unknownMode === 'skip-name'}
                        onChange={() => setUnknownMode('skip-name')}
                        className="accent-[#F75D08]"
                      />
                      <span>{ow.unknownModeSkip}</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={unknownMode === 'prompt-name'}
                        onChange={() => setUnknownMode('prompt-name')}
                        className="accent-[#F75D08]"
                      />
                      <span>{ow.unknownModePrompt}</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Create Session-Scoped Users Inline + Optional General Users */}
              <div className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs sm:text-sm font-extrabold flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-[#F75D08]" aria-hidden="true" />
                      <span>{ow.sessionUsersCreateTitle}</span>
                    </p>
                    <p className="text-[11px] text-neutral-500">{ow.sessionUsersCreateHint}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={createPreStockInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleUploadCreatePreStock}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => createPreStockInputRef.current?.click()}
                      className="min-h-[34px] px-3 inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] text-xs font-bold cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                      <span>{ow.uploadExcelForShelvesBtn}</span>
                    </button>

                    <button
                      type="button"
                      onClick={addDraftUserRow}
                      className="min-h-[34px] px-3 inline-flex items-center gap-1 rounded-xl border border-[#F75D08]/50 bg-[#F75D08]/10 hover:bg-[#F75D08] text-[#F75D08] hover:text-white text-xs font-extrabold transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{ow.addSessionUserRowBtn.replace(/^\+\s*/, '')}</span>
                    </button>
                  </div>
                </div>

                {createPreStockItems.length > 0 && (
                  <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 space-y-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {ow.excelAttachedForSession(
                          createPreStockItems.length,
                          createPreStockFileName,
                          createAvailableShelves.length
                        )}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowCreateExcelPictures((v) => !v)}
                          className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-emerald-400/70 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 hover:border-[#F75D08] cursor-pointer"
                        >
                          <ImagePlus className="w-3.5 h-3.5 text-[#F75D08]" />
                          <span>
                            {strings.picture.excelPicturesBtn(
                              createPreStockItems.filter((i) => Boolean(sanitizeItemImageUrl(i.imageUrl)))
                                .length,
                              createPreStockItems.length
                            )}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCreatePreStockItems([]);
                            setCreatePreStockFileName('');
                            setShowCreateExcelPictures(false);
                          }}
                          className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          {ow.cancelAction}
                        </button>
                      </div>
                    </div>

                    {showCreateExcelPictures && (() => {
                      const q = createExcelPicturesSearch.trim().toLowerCase();
                      const filteredCreate = createPreStockItems
                        .map((item, idx) => ({ item, idx }))
                        .filter(({ item }) => {
                          if (!q) return true;
                          return (
                            item.barcode.toLowerCase().includes(q) ||
                            item.name.toLowerCase().includes(q) ||
                            (item.shelf || '').toLowerCase().includes(q)
                          );
                        })
                        .slice(0, 30);
                      return (
                        <div className="pt-2 border-t border-emerald-300/60 dark:border-emerald-800/70 space-y-2 text-neutral-900 dark:text-neutral-100">
                          <input
                            type="text"
                            value={createExcelPicturesSearch}
                            onChange={(e) => setCreateExcelPicturesSearch(e.target.value)}
                            placeholder={strings.picture.searchPicturesPlaceholder}
                            className="w-full min-h-[34px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-normal"
                          />
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto">
                            {filteredCreate.map(({ item, idx }) => {
                              const imgUrl = sanitizeItemImageUrl(item.imageUrl);
                              return (
                                <div
                                  key={`${item.barcode}::${item.shelf}::${idx}`}
                                  className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-2 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    {imgUrl ? (
                                      <button
                                        type="button"
                                        onClick={() => setPreviewImageUrl(imgUrl)}
                                        className="w-8 h-8 rounded-md overflow-hidden border border-neutral-200 shrink-0 cursor-pointer"
                                      >
                                        <img
                                          src={imgUrl}
                                          alt={item.name}
                                          className="w-full h-full object-cover"
                                        />
                                      </button>
                                    ) : (
                                      <span className="w-8 h-8 rounded-md border border-dashed border-neutral-300 text-neutral-400 inline-flex items-center justify-center shrink-0">
                                        <ImagePlus className="w-3.5 h-3.5" />
                                      </span>
                                    )}
                                    <div className="min-w-0">
                                      <p className="text-[11px] font-bold truncate">
                                        {item.name || item.barcode}
                                      </p>
                                      <p className="text-[10px] font-mono text-neutral-500 truncate">
                                        {item.barcode}
                                        {item.shelf ? ` · ${item.shelf}` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <label className="min-h-[28px] px-2 inline-flex items-center gap-1 rounded-md border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-[10px] font-bold cursor-pointer">
                                      <ImagePlus className="w-3 h-3 text-[#F75D08]" />
                                      <span>
                                        {imgUrl ? strings.picture.changeBtn : strings.picture.uploadBtn}
                                      </span>
                                      <input
                                        type="file"
                                        accept="image/*"
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          e.target.value = '';
                                          void handlePickCompressedImage(file, (url) =>
                                            handleUpdateCreateExcelItemImage(idx, url)
                                          );
                                        }}
                                        className="sr-only"
                                      />
                                    </label>
                                    {imgUrl && (
                                      <button
                                        type="button"
                                        onClick={() => handleUpdateCreateExcelItemImage(idx, '')}
                                        aria-label={strings.picture.removeBtn}
                                        className="w-7 h-7 rounded-md border border-rose-200 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                <div className="space-y-2.5">
                  {draftUsers.map((row, idx) => {
                    const cleanPin = row.pin.trim();
                    const cleanName = row.name.trim().toLowerCase();
                    const pinSharedWithOther =
                      Boolean(cleanPin) &&
                      (teamAccounts.some(
                        (a) =>
                          a.pin.trim() === cleanPin &&
                          (!cleanName || a.name.trim().toLowerCase() !== cleanName)
                      ) ||
                        draftUsers.some(
                          (other) =>
                            other.tempId !== row.tempId && other.pin.trim() === cleanPin
                        ));

                    const rowHasExcel = Boolean(row.excelItems && row.excelItems.length > 0);
                    const rowExcelShelves = rowHasExcel
                      ? extractUniqueShelves(row.excelItems || [])
                      : createAvailableShelves;
                    const rowExcelSourceCount = rowHasExcel
                      ? (row.excelItems || []).length
                      : createExcelSourceItems.length;

                    return (
                      <div
                        key={row.tempId}
                        className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr_auto_auto] gap-2 items-center">
                          <input
                            type="text"
                            value={row.name}
                            onChange={(e) =>
                              updateDraftUserRow(row.tempId, { name: e.target.value })
                            }
                            placeholder={`${ow.sessionUserNamePlaceholder} (${idx + 1})`}
                            className="min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs sm:text-sm focus:outline-none focus:border-[#F75D08]"
                          />
                          <input
                            type="text"
                            dir="ltr"
                            value={row.pin}
                            onChange={(e) =>
                              updateDraftUserRow(row.tempId, { pin: e.target.value })
                            }
                            placeholder={ow.sessionUserPinPlaceholder}
                            className="min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs sm:text-sm font-mono focus:outline-none focus:border-[#F75D08]"
                          />

                          {/* Location Mode Toggle: Unrestricted vs Specific Location */}
                          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950">
                            <button
                              type="button"
                              onClick={() =>
                                updateDraftUserRow(row.tempId, {
                                  locationMode: 'unrestricted',
                                })
                              }
                              className={`min-h-[34px] px-2.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                row.locationMode === 'unrestricted'
                                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                              }`}
                            >
                              {ow.locationUnrestricted}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateDraftUserRow(row.tempId, {
                                  locationMode: 'restricted',
                                })
                              }
                              className={`min-h-[34px] px-2.5 inline-flex items-center justify-center gap-1 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                row.locationMode === 'restricted'
                                  ? 'bg-[#F75D08] text-white'
                                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                              }`}
                            >
                              <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>{ow.locationRestricted}</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeDraftUserRow(row.tempId)}
                            aria-label={ow.deleteSessionBtn}
                            className="min-h-[42px] px-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 hover:border-rose-400 text-neutral-400 hover:text-rose-600 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>

                        {/* Dedicated Per-User Excel File Picker + Upload Permission Toggle */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="min-h-[32px] px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] text-[11px] font-bold text-neutral-800 dark:text-neutral-200 cursor-pointer">
                              <FileSpreadsheet
                                className="w-3.5 h-3.5 text-[#F75D08]"
                                aria-hidden="true"
                              />
                              <span>
                                {rowHasExcel ? ow.replaceUserExcelBtn : ow.uploadUserExcelBtn}
                              </span>
                              <input
                                type="file"
                                accept=".xlsx,.xls,.csv"
                                className="hidden"
                                onChange={async (e) => {
                                  const ds = await parseUserExcelFile(e);
                                  if (ds) {
                                    updateDraftUserRow(row.tempId, {
                                      excelFileName: ds.fileName,
                                      excelItems: ds.items,
                                    });
                                  }
                                }}
                              />
                            </label>

                            {rowHasExcel && (
                              <>
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                                  {ow.userExcelAttachedBadge(
                                    row.excelItems!.length,
                                    row.excelFileName || '',
                                    extractUniqueShelves(row.excelItems!).length
                                  )}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateDraftUserRow(row.tempId, {
                                      excelFileName: undefined,
                                      excelItems: undefined,
                                    })
                                  }
                                  className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                                >
                                  {ow.removeUserExcelBtn}
                                </button>
                              </>
                            )}
                          </div>

                          <div className="inline-flex items-center gap-2">
                            <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                              {ow.canUploadExcelLabel}:
                            </span>
                            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950">
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraftUserRow(row.tempId, { canUploadExcel: false })
                                }
                                className={`min-h-[26px] px-2.5 rounded-md text-[11px] font-extrabold cursor-pointer ${
                                  !row.canUploadExcel
                                    ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                    : 'text-neutral-500'
                                }`}
                              >
                                {ow.noLabel}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraftUserRow(row.tempId, { canUploadExcel: true })
                                }
                                className={`min-h-[26px] px-2.5 rounded-md text-[11px] font-extrabold cursor-pointer ${
                                  row.canUploadExcel
                                    ? 'bg-emerald-600 text-white'
                                    : 'text-neutral-500'
                                }`}
                              >
                                {ow.yesLabel}
                              </button>
                            </div>
                          </div>
                        </div>

                        {pinSharedWithOther && (
                          <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                            {locale === 'ar'
                              ? 'تنبيه: هذا الرمز مستخدم لحساب آخر — سيحتاج الجارد إدخال الاسم مع الرمز عند الدخول.'
                              : 'Note: PIN is shared with another account — counter must enter username + PIN to sign in.'}
                          </p>
                        )}

                        {row.locationMode === 'restricted' && (
                          <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/20 p-2.5 space-y-2">
                            {rowExcelSourceCount === 0 ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 font-semibold">
                                <span>{ow.noExcelShelvesNotice}</span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => createPreStockInputRef.current?.click()}
                                    className="min-h-[30px] px-2.5 rounded-lg bg-[#F75D08] text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    {ow.uploadExcelForShelvesBtn}
                                  </button>
                                  {systemStock.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCreatePreStockItems(systemStock);
                                        setCreatePreStockFileName(systemFileName);
                                      }}
                                      className="min-h-[30px] px-2.5 rounded-lg border border-amber-400 bg-white dark:bg-neutral-900 text-amber-900 dark:text-amber-200 text-[11px] font-bold hover:border-[#F75D08] cursor-pointer"
                                    >
                                      {ow.copyActiveExcelBtn(systemStock.length, systemFileName)}
                                    </button>
                                  )}
                                </div>
                              </div>
                            ) : rowExcelShelves.length === 0 ? (
                              <p className="text-xs text-amber-800 dark:text-amber-300 font-semibold">
                                {ow.noShelvesInExcelNotice}
                              </p>
                            ) : (
                              <>
                                <p className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                                  {ow.selectUserShelvesHint}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {rowExcelShelves.map((shelf) => {
                                    const picked = row.assignedShelves.includes(shelf);
                                    return (
                                      <button
                                        key={shelf}
                                        type="button"
                                        onClick={() => toggleDraftUserShelf(row.tempId, shelf)}
                                        className={`min-h-[32px] px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                                          picked
                                            ? 'bg-[#F75D08] text-white border-[#F75D08]'
                                            : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700 hover:border-[#F75D08]'
                                        }`}
                                      >
                                        <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                                        <span>{shelf}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {assignableGlobalUsers.length > 0 && (
                  <div className="pt-2.5 border-t border-neutral-200/80 dark:border-neutral-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-neutral-600 dark:text-neutral-300">
                        {ow.existingGlobalUsersLabel}
                      </p>
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            setAssignedUserIds(assignableGlobalUsers.map((u) => u.id))
                          }
                          className="font-bold text-[#F75D08] hover:underline cursor-pointer"
                        >
                          {ow.selectAllLabel}
                        </button>
                        {assignedUserIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setAssignedUserIds([])}
                            className="font-semibold text-neutral-500 hover:text-neutral-800 cursor-pointer"
                          >
                            {ow.cancelAction}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {assignableGlobalUsers.map((u) => {
                        const checked = assignedUserIds.includes(u.id);
                        const globalExcel = createAssignedUserStocks[u.id];
                        const globalCanUpload = Boolean(createAssignedUserUploadExcel[u.id]);
                        return (
                          <div
                            key={u.id}
                            className={`inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                              checked
                                ? 'bg-[#F75D08]/10 border-[#F75D08] text-[#F75D08]'
                                : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                            }`}
                          >
                            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCreateUserId(u.id)}
                                className="w-3.5 h-3.5 accent-[#F75D08]"
                              />
                              <span>{u.name}</span>
                              {u.pin && (
                                <span className="text-[10px] font-mono opacity-75">
                                  ({u.pin})
                                </span>
                              )}
                            </label>

                            {checked && (
                              <div className="inline-flex flex-wrap items-center gap-2 text-[11px] border-s border-neutral-300 dark:border-neutral-700 ps-2">
                                <label className="inline-flex items-center gap-1 text-neutral-800 dark:text-neutral-200 hover:text-[#F75D08] cursor-pointer">
                                  <FileSpreadsheet className="w-3 h-3 text-[#F75D08]" aria-hidden="true" />
                                  <span>
                                    {globalExcel ? globalExcel.fileName : ow.uploadUserExcelBtn}
                                  </span>
                                  <input
                                    type="file"
                                    accept=".xlsx,.xls,.csv"
                                    className="hidden"
                                    onChange={async (e) => {
                                      const ds = await parseUserExcelFile(e);
                                      if (ds) {
                                        setCreateAssignedUserStocks((prev) => ({
                                          ...prev,
                                          [u.id]: ds,
                                        }));
                                      }
                                    }}
                                  />
                                </label>
                                {globalExcel && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCreateAssignedUserStocks((prev) => {
                                        const next = { ...prev };
                                        delete next[u.id];
                                        return next;
                                      })
                                    }
                                    className="text-rose-600 hover:underline cursor-pointer"
                                  >
                                    ×
                                  </button>
                                )}

                                <span className="text-[10px] font-bold text-neutral-600 dark:text-neutral-300">
                                  {ow.canUploadExcelLabel}:
                                </span>
                                <div className="inline-grid grid-cols-2 gap-0.5 p-0.5 rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCreateAssignedUserUploadExcel((prev) => ({
                                        ...prev,
                                        [u.id]: false,
                                      }))
                                    }
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                                      !globalCanUpload
                                        ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                        : 'text-neutral-500'
                                    }`}
                                  >
                                    {ow.noLabel}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCreateAssignedUserUploadExcel((prev) => ({
                                        ...prev,
                                        [u.id]: true,
                                      }))
                                    }
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                                      globalCanUpload
                                        ? 'bg-emerald-600 text-white'
                                        : 'text-neutral-500'
                                    }`}
                                  >
                                    {ow.yesLabel}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setShowCreateSessionModal(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs sm:text-sm font-bold text-neutral-700 dark:text-neutral-300 cursor-pointer"
                >
                  {ow.cancelAction}
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 inline-flex items-center gap-2 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 hover:bg-[#F75D08] dark:hover:bg-[#F75D08] dark:hover:text-white text-sm font-extrabold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{ow.createSessionBtn}</span>
                </button>
              </div>
            </form>
          </DashboardModal>
          )}

          {/* Active & Archived Sessions */}
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-extrabold">{ow.activeSessionsTitle}</h3>
              {ownerPerms.canManageSessions && (
                <button
                  type="button"
                  onClick={() => setShowCreateSessionModal(true)}
                  className="min-h-[40px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white text-xs sm:text-sm font-extrabold cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{ow.createSessionTitle}</span>
                </button>
              )}
            </div>
            <div className="space-y-2.5">
              {activeSessions.map((sess) => {
                const isCurrent = activeSession?.id === sess.id;
                const isEditing = editingSessionId === sess.id;
                const sessionOwnedUsers = teamAccounts.filter(
                  (acc) => acc.sessionId === sess.id
                );
                const activeSessionOwned = sessionOwnedUsers.filter((acc) => acc.isActive);
                const assignedGlobalChips = (sess.assignedUserIds || [])
                  .map((id) => assignableGlobalUsers.find((u) => u.id === id))
                  .filter((u): u is { id: string; name: string; role: UserRole; pin?: string } => Boolean(u));
                const legacyNamedOnly = (sess.assignedUserNames || []).filter(
                  (name) =>
                    !activeSessionOwned.some(
                      (a) => a.name.trim().toLowerCase() === name.trim().toLowerCase()
                    ) &&
                    !assignedGlobalChips.some(
                      (g) => g.name.trim().toLowerCase() === name.trim().toLowerCase()
                    )
                );

                return (
                  <div
                    key={sess.id}
                    className={`rounded-xl border p-3.5 space-y-3 ${
                      isCurrent
                        ? 'border-[#F75D08] bg-[#F75D08]/5'
                        : 'border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-sm sm:text-base">
                            {sess.clientName}
                          </span>
                          {isCurrent && (
                            <span className="text-xs font-extrabold text-[#F75D08]">
                              · {ow.activeNowBadge}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-neutral-500">
                          {getCategoryLabel(sess.defaultCategory, categories, locale)}
                          {sess.systemFileName ? ` · ${sess.systemFileName}` : ''}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                          <Users className="w-3.5 h-3.5 text-[#F75D08] shrink-0" aria-hidden="true" />
                          {activeSessionOwned.length === 0 &&
                          assignedGlobalChips.length === 0 &&
                          legacyNamedOnly.length === 0 ? (
                            <span className="text-amber-600 dark:text-amber-400">
                              {ow.unassignedBadge}
                            </span>
                          ) : (
                            <>
                              <span className="text-neutral-500">{ow.assignedToPrefix}:</span>
                              {activeSessionOwned.map((u) => {
                                const boundShelves =
                                  u.locationMode === 'restricted'
                                    ? u.assignedShelves || sess.userShelfMap?.[u.id] || []
                                    : [];
                                const userFileLabel =
                                  sess.userFileMap?.[u.id] ||
                                  (sess.id === activeSession?.id
                                    ? userSystemStocks[u.id]?.fileName
                                    : sessionDatasets[sess.id]?.userSystemStocks?.[u.id]?.fileName) ||
                                  '';
                                return (
                                  <span
                                    key={u.id}
                                    className="inline-flex flex-wrap items-center gap-1 px-2 py-0.5 rounded-lg border border-[#F75D08]/35 bg-[#F75D08]/10 text-neutral-900 dark:text-white text-[11px] font-bold"
                                  >
                                    <span>{u.name}</span>
                                    <span className="font-mono text-[#F75D08]">PIN:{u.pin}</span>
                                    {boundShelves.length > 0 && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-700 dark:text-emerald-400">
                                        <MapPin className="w-3 h-3" aria-hidden="true" />
                                        {boundShelves.join('، ')}
                                      </span>
                                    )}
                                    {userFileLabel && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-700 dark:text-emerald-400">
                                        <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
                                        {userFileLabel}
                                      </span>
                                    )}
                                    {(() => {
                                      const sessItemsForUser =
                                        sess.id === activeSession?.id
                                          ? countedItems
                                          : sessionDatasets[sess.id]?.countedItems ?? [];
                                      const sessSysForUser = mergeSessionSystemStocks(
                                        sess.id === activeSession?.id
                                          ? systemStock
                                          : sessionDatasets[sess.id]?.systemStock ?? [],
                                        sess.id === activeSession?.id
                                          ? userSystemStocks
                                          : sessionDatasets[sess.id]?.userSystemStocks
                                      );
                                      if (sessItemsForUser.length === 0) return null;
                                      return (
                                        <button
                                          type="button"
                                          title={ow.exportUserExcelBtn}
                                          aria-label={`${ow.exportUserExcelBtn}: ${u.name}`}
                                          onClick={() =>
                                            exportQuickCountExcel({
                                              storeName: sess.clientName,
                                              items: sessItemsForUser,
                                              systemStock: sessSysForUser,
                                              categories,
                                              locale,
                                              userFilterName: u.name,
                                            })
                                          }
                                          className="ms-1 p-0.5 rounded hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                                        >
                                          <Download className="w-3 h-3" aria-hidden="true" />
                                        </button>
                                      );
                                    })()}
                                  </span>
                                );
                              })}
                              {assignedGlobalChips.map((u) => {
                                const userFileLabel =
                                  sess.userFileMap?.[u.id] ||
                                  (sess.id === activeSession?.id
                                    ? userSystemStocks[u.id]?.fileName
                                    : sessionDatasets[sess.id]?.userSystemStocks?.[u.id]?.fileName) ||
                                  '';
                                return (
                                  <span
                                    key={u.id}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[11px] font-bold"
                                  >
                                    <span>{u.name}</span>
                                    {u.pin && (
                                      <span className="font-mono text-neutral-500">
                                        PIN:{u.pin}
                                      </span>
                                    )}
                                    {userFileLabel && (
                                      <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-700 dark:text-emerald-400">
                                        <FileSpreadsheet className="w-3 h-3" aria-hidden="true" />
                                        {userFileLabel}
                                      </span>
                                    )}
                                    {(() => {
                                      const sessItemsForUser =
                                        sess.id === activeSession?.id
                                          ? countedItems
                                          : sessionDatasets[sess.id]?.countedItems ?? [];
                                      const sessSysForUser = mergeSessionSystemStocks(
                                        sess.id === activeSession?.id
                                          ? systemStock
                                          : sessionDatasets[sess.id]?.systemStock ?? [],
                                        sess.id === activeSession?.id
                                          ? userSystemStocks
                                          : sessionDatasets[sess.id]?.userSystemStocks
                                      );
                                      if (sessItemsForUser.length === 0) return null;
                                      return (
                                        <button
                                          type="button"
                                          title={ow.exportUserExcelBtn}
                                          aria-label={`${ow.exportUserExcelBtn}: ${u.name}`}
                                          onClick={() =>
                                            exportQuickCountExcel({
                                              storeName: sess.clientName,
                                              items: sessItemsForUser,
                                              systemStock: sessSysForUser,
                                              categories,
                                              locale,
                                              userFilterName: u.name,
                                            })
                                          }
                                          className="ms-1 p-0.5 rounded hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                                        >
                                          <Download className="w-3 h-3" aria-hidden="true" />
                                        </button>
                                      );
                                    })()}
                                  </span>
                                );
                              })}
                              {legacyNamedOnly.map((name) => (
                                <span
                                  key={name}
                                  className="inline-flex items-center px-2 py-0.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[11px] font-bold"
                                >
                                  {name}
                                </span>
                              ))}
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!isCurrent && (
                          <button
                            type="button"
                            onClick={() => onSelectSession(sess.id)}
                            className="min-h-[38px] px-3 text-xs font-bold rounded-lg bg-[#F75D08] text-white cursor-pointer"
                          >
                            {ow.selectActiveBtn}
                          </button>
                        )}
                        {ownerPerms.canManageSessions && (
                          <button
                            type="button"
                            onClick={() =>
                              isEditing ? setEditingSessionId(null) : startEditingSession(sess)
                            }
                            className="min-h-[38px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-lg border border-neutral-300 dark:border-neutral-700 hover:border-[#F75D08] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-[#F75D08]" />
                            <span>{isEditing ? ow.cancelAction : ow.editSessionBtn}</span>
                          </button>
                        )}
                        {isCurrent && countedItems.length > 0 && ownerPerms.canExportReports && (
                          <button
                            type="button"
                            onClick={() =>
                              exportQuickCountExcel({
                                storeName: sess.clientName,
                                items: countedItems,
                                systemStock: mergeSessionSystemStocks(systemStock, userSystemStocks),
                                categories,
                                locale,
                              })
                            }
                            className="min-h-[38px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-lg bg-emerald-600 text-white cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{ow.exportSessionExcelBtn}</span>
                          </button>
                        )}
                        {ownerPerms.canManageSessions && (
                          <button
                            type="button"
                            onClick={() => onArchiveSession(sess)}
                            className="min-h-[38px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-lg border border-neutral-300 dark:border-neutral-700 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>{ow.finishArchiveBtn}</span>
                          </button>
                        )}

                        {ownerPerms.canCancelSessions && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelSessionTarget(sess);
                              setCancelPasswordInput('');
                              setCancelPasswordError('');
                              setShowCancelPassword(false);
                            }}
                            className="min-h-[38px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{ow.cancelSessionBtn}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditing && (() => {
                      const editSessSystemItems =
                        sess.id === activeSession?.id
                          ? systemStock
                          : sessionDatasets[sess.id]?.systemStock ?? [];
                      const editSessUserStocks =
                        sess.id === activeSession?.id
                          ? userSystemStocks
                          : sessionDatasets[sess.id]?.userSystemStocks ?? {};
                      const editSessMergedSystemItems = mergeSessionSystemStocks(
                        editSessSystemItems,
                        editSessUserStocks
                      );
                      const editSessShelves = extractUniqueShelves(editSessMergedSystemItems);
                      const editNewUserShelves =
                        editNewUserStock && editNewUserStock.items.length > 0
                          ? extractUniqueShelves(editNewUserStock.items)
                          : editSessShelves;
                      const editNewUserHasSource =
                        (editNewUserStock && editNewUserStock.items.length > 0) ||
                        editSessMergedSystemItems.length > 0;

                      return (
                      <DashboardModal
                        isOpen={isEditing}
                        title={`${ow.editSessionBtn} — ${sess.clientName}`}
                        maxWidthClass="max-w-4xl"
                        onClose={() => setEditingSessionId(null)}
                      >
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-bold mb-1">
                              {ow.clientNameLabel}
                            </label>
                            <input
                              type="text"
                              value={editClientName}
                              onChange={(e) => setEditClientName(e.target.value)}
                              className="w-full min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs sm:text-sm"
                            />
                          </div>
                        </div>

                        {/* Session-owned Users + Location Bindings + Inline Creation inside Edit */}
                        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/50 p-3 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-extrabold flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                              <span>{ow.sessionUsersCreateTitle}</span>
                            </p>
                            <div>
                              <input
                                ref={editPreStockInputRef}
                                type="file"
                                accept=".xlsx,.xls,.csv"
                                onChange={(e) => void handleUploadEditSessionPreStock(sess.id, e)}
                                className="hidden"
                              />
                              <button
                                type="button"
                                onClick={() => editPreStockInputRef.current?.click()}
                                className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] text-[11px] font-bold cursor-pointer"
                              >
                                <Upload className="w-3 h-3 text-[#F75D08]" aria-hidden="true" />
                                <span>{ow.uploadExcelForShelvesBtn}</span>
                              </button>
                            </div>
                          </div>

                          {sessionOwnedUsers.length > 0 && (
                            <div className="space-y-2">
                              {sessionOwnedUsers.map((acc) => {
                                const accMode: UserLocationMode =
                                  acc.locationMode === 'restricted'
                                    ? 'restricted'
                                    : 'unrestricted';
                                const accShelves = acc.assignedShelves || [];
                                const accExcel = editSessUserStocks[acc.id];
                                const accHasExcel = Boolean(accExcel && accExcel.items.length > 0);
                                const accAvailableShelves = accHasExcel
                                  ? extractUniqueShelves(accExcel.items)
                                  : editSessShelves;
                                const accHasSource =
                                  accHasExcel || editSessMergedSystemItems.length > 0;
                                return (
                                  <div
                                    key={acc.id}
                                    className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-2.5 space-y-2"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <span className="font-bold">{acc.name}</span>
                                        <span className="font-mono px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">
                                          PIN: {acc.pin}
                                        </span>
                                        <span className="text-[10px] font-bold text-[#F75D08]">
                                          {ow.sessionScopedUserBadge}
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleToggleExistingUserLocationMode(
                                                sess,
                                                acc,
                                                'unrestricted'
                                              )
                                            }
                                            className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                                              accMode === 'unrestricted'
                                                ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                                : 'text-neutral-500'
                                            }`}
                                          >
                                            {ow.locationUnrestricted}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleToggleExistingUserLocationMode(
                                                sess,
                                                acc,
                                                'restricted'
                                              )
                                            }
                                            className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                                              accMode === 'restricted'
                                                ? 'bg-[#F75D08] text-white'
                                                : 'text-neutral-500'
                                            }`}
                                          >
                                            {ow.locationRestricted}
                                          </button>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onSaveTeamAccount({ ...acc, isActive: !acc.isActive })
                                          }
                                          className={`min-h-[28px] px-2 text-[11px] font-bold rounded-lg border cursor-pointer ${
                                            acc.isActive
                                              ? 'border-emerald-300 text-emerald-700 dark:text-emerald-400'
                                              : 'border-neutral-300 text-neutral-500'
                                          }`}
                                        >
                                          {acc.isActive
                                            ? locale === 'ar'
                                              ? 'نشط'
                                              : 'Active'
                                            : locale === 'ar'
                                              ? 'معطّل'
                                              : 'Disabled'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            onDeleteTeamAccount(acc.id);
                                            setEditAssignedIds((prev) =>
                                              prev.filter((id) => id !== acc.id)
                                            );
                                          }}
                                          aria-label={ow.deleteSessionBtn}
                                          className="w-7 h-7 rounded-lg border border-rose-200 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Per-User Excel File Picker + Permission in Edit Session */}
                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <label className="min-h-[28px] px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] text-[11px] font-bold cursor-pointer">
                                          <FileSpreadsheet
                                            className="w-3 h-3 text-[#F75D08]"
                                            aria-hidden="true"
                                          />
                                          <span>
                                            {accHasExcel
                                              ? ow.replaceUserExcelBtn
                                              : ow.uploadUserExcelBtn}
                                          </span>
                                          <input
                                            type="file"
                                            accept=".xlsx,.xls,.csv"
                                            className="hidden"
                                            onChange={async (e) => {
                                              const ds = await parseUserExcelFile(e);
                                              if (ds) {
                                                onUploadUserSystemStockForSession?.(
                                                  sess.id,
                                                  acc.id,
                                                  ds.items,
                                                  ds.fileName
                                                );
                                              }
                                            }}
                                          />
                                        </label>

                                        {accHasExcel && (
                                          <>
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                                              {ow.userExcelAttachedBadge(
                                                accExcel.items.length,
                                                accExcel.fileName,
                                                extractUniqueShelves(accExcel.items).length
                                              )}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                onUploadUserSystemStockForSession?.(
                                                  sess.id,
                                                  acc.id,
                                                  [],
                                                  ''
                                                )
                                              }
                                              className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                                            >
                                              {ow.removeUserExcelBtn}
                                            </button>
                                          </>
                                        )}
                                      </div>

                                      {(() => {
                                        const accAllowed = Boolean(
                                          sess.userUploadExcelMap?.[acc.id] ?? acc.canUploadExcel
                                        );
                                        return (
                                          <div className="inline-flex items-center gap-1.5">
                                            <span className="text-[10px] font-bold text-neutral-600 dark:text-neutral-300">
                                              {ow.canUploadExcelLabel}:
                                            </span>
                                            <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleToggleSessionUserExcelPermission(
                                                    sess,
                                                    acc.id,
                                                    false,
                                                    acc
                                                  )
                                                }
                                                className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                                                  !accAllowed
                                                    ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                                    : 'text-neutral-500'
                                                }`}
                                              >
                                                {ow.noLabel}
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleToggleSessionUserExcelPermission(
                                                    sess,
                                                    acc.id,
                                                    true,
                                                    acc
                                                  )
                                                }
                                                className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                                                  accAllowed
                                                    ? 'bg-emerald-600 text-white'
                                                    : 'text-neutral-500'
                                                }`}
                                              >
                                                {ow.yesLabel}
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })()}
                                    </div>

                                    {accMode === 'restricted' && (
                                      <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 p-2 space-y-1.5">
                                        {!accHasSource ? (
                                          <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                            {ow.noExcelShelvesNotice}
                                          </p>
                                        ) : accAvailableShelves.length === 0 ? (
                                          <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                            {ow.noShelvesInExcelNotice}
                                          </p>
                                        ) : (
                                          <div className="flex flex-wrap gap-1.5">
                                            {accAvailableShelves.map((shelf) => {
                                              const picked = accShelves.includes(shelf);
                                              return (
                                                <button
                                                  key={shelf}
                                                  type="button"
                                                  onClick={() =>
                                                    handleToggleExistingUserShelf(
                                                      sess,
                                                      acc,
                                                      shelf
                                                    )
                                                  }
                                                  className={`min-h-[28px] px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-bold cursor-pointer ${
                                                    picked
                                                      ? 'bg-[#F75D08] text-white border-[#F75D08]'
                                                      : 'bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700'
                                                  }`}
                                                >
                                                  <MapPin className="w-3 h-3" aria-hidden="true" />
                                                  <span>{shelf}</span>
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          <div className="space-y-2 pt-1">
                            <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr_auto_auto] gap-2 items-center">
                              <input
                                type="text"
                                value={editNewUserName}
                                onChange={(e) => setEditNewUserName(e.target.value)}
                                placeholder={ow.sessionUserNamePlaceholder}
                                className="min-h-[38px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs focus:outline-none focus:border-[#F75D08]"
                              />
                              <input
                                type="text"
                                dir="ltr"
                                value={editNewUserPin}
                                onChange={(e) => setEditNewUserPin(e.target.value)}
                                placeholder={ow.sessionUserPinPlaceholder}
                                className="min-h-[38px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono focus:outline-none focus:border-[#F75D08]"
                              />
                              <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900">
                                <button
                                  type="button"
                                  onClick={() => setEditNewLocationMode('unrestricted')}
                                  className={`min-h-[30px] px-2 rounded-lg text-[10px] font-bold cursor-pointer ${
                                    editNewLocationMode === 'unrestricted'
                                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                      : 'text-neutral-500'
                                  }`}
                                >
                                  {ow.locationUnrestricted}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditNewLocationMode('restricted')}
                                  className={`min-h-[30px] px-2 rounded-lg text-[10px] font-bold cursor-pointer ${
                                    editNewLocationMode === 'restricted'
                                      ? 'bg-[#F75D08] text-white'
                                      : 'text-neutral-500'
                                  }`}
                                >
                                  {ow.locationRestricted}
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleAddInlineUserToSession(sess)}
                                className="min-h-[38px] px-3 inline-flex items-center justify-center gap-1 rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white text-xs font-extrabold cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{ow.addAndLinkUserBtn}</span>
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="min-h-[30px] px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] text-[11px] font-bold cursor-pointer">
                                  <FileSpreadsheet
                                    className="w-3.5 h-3.5 text-[#F75D08]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {editNewUserStock
                                      ? ow.replaceUserExcelBtn
                                      : ow.uploadUserExcelBtn}
                                  </span>
                                  <input
                                    type="file"
                                    accept=".xlsx,.xls,.csv"
                                    className="hidden"
                                    onChange={async (e) => {
                                      const ds = await parseUserExcelFile(e);
                                      if (ds) setEditNewUserStock(ds);
                                    }}
                                  />
                                </label>
                                {editNewUserStock && (
                                  <>
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                                      {ow.userExcelAttachedBadge(
                                        editNewUserStock.items.length,
                                        editNewUserStock.fileName,
                                        extractUniqueShelves(editNewUserStock.items).length
                                      )}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setEditNewUserStock(null)}
                                      className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                                    >
                                      {ow.removeUserExcelBtn}
                                    </button>
                                  </>
                                )}
                              </div>

                              <div className="inline-flex items-center gap-1.5">
                                <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                                  {ow.canUploadExcelLabel}:
                                </span>
                                <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900">
                                  <button
                                    type="button"
                                    onClick={() => setEditNewCanUploadExcel(false)}
                                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                                      !editNewCanUploadExcel
                                        ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                        : 'text-neutral-500'
                                    }`}
                                  >
                                    {ow.noLabel}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditNewCanUploadExcel(true)}
                                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                                      editNewCanUploadExcel
                                        ? 'bg-emerald-600 text-white'
                                        : 'text-neutral-500'
                                    }`}
                                  >
                                    {ow.yesLabel}
                                  </button>
                                </div>
                              </div>
                            </div>

                            {editNewLocationMode === 'restricted' && (
                              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 space-y-1.5">
                                {!editNewUserHasSource ? (
                                  <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                    {ow.noExcelShelvesNotice}
                                  </p>
                                ) : editNewUserShelves.length === 0 ? (
                                  <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                    {ow.noShelvesInExcelNotice}
                                  </p>
                                ) : (
                                  <div className="flex flex-wrap gap-1.5">
                                    {editNewUserShelves.map((shelf) => {
                                      const picked = editNewAssignedShelves.includes(shelf);
                                      return (
                                        <button
                                          key={shelf}
                                          type="button"
                                          onClick={() =>
                                            setEditNewAssignedShelves((prev) =>
                                              prev.includes(shelf)
                                                ? prev.filter((s) => s !== shelf)
                                                : [...prev, shelf]
                                            )
                                          }
                                          className={`min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs font-bold cursor-pointer ${
                                            picked
                                              ? 'bg-[#F75D08] text-white border-[#F75D08]'
                                              : 'bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700'
                                          }`}
                                        >
                                          <MapPin className="w-3 h-3" aria-hidden="true" />
                                          <span>{shelf}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {assignableGlobalUsers.length > 0 && (
                            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-1.5">
                              <p className="text-[11px] font-bold text-neutral-500">
                                {ow.existingGlobalUsersLabel}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {assignableGlobalUsers.map((u) => {
                                  const checked = editAssignedIds.includes(u.id);
                                  const globalExcel = editSessUserStocks[u.id];
                                  const globalAcc = teamAccounts.find((a) => a.id === u.id);
                                  const globalAllowed = Boolean(
                                    sess.userUploadExcelMap?.[u.id] ?? globalAcc?.canUploadExcel
                                  );
                                  return (
                                    <div
                                      key={u.id}
                                      className={`inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold ${
                                        checked
                                          ? 'bg-[#F75D08]/10 border-[#F75D08] text-[#F75D08]'
                                          : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700'
                                      }`}
                                    >
                                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => toggleEditUserId(u.id)}
                                          className="w-3.5 h-3.5 accent-[#F75D08]"
                                        />
                                        <span>{u.name}</span>
                                        {u.pin && (
                                          <span className="text-[10px] font-mono opacity-75">
                                            ({u.pin})
                                          </span>
                                        )}
                                      </label>
                                      {checked && (
                                        <div className="inline-flex flex-wrap items-center gap-2 text-[11px] border-s border-neutral-300 dark:border-neutral-700 ps-2">
                                          <label className="inline-flex items-center gap-1 text-neutral-800 dark:text-neutral-200 hover:text-[#F75D08] cursor-pointer">
                                            <FileSpreadsheet
                                              className="w-3 h-3 text-[#F75D08]"
                                              aria-hidden="true"
                                            />
                                            <span>
                                              {globalExcel && globalExcel.items.length > 0
                                                ? globalExcel.fileName
                                                : ow.uploadUserExcelBtn}
                                            </span>
                                            <input
                                              type="file"
                                              accept=".xlsx,.xls,.csv"
                                              className="hidden"
                                              onChange={async (e) => {
                                                const ds = await parseUserExcelFile(e);
                                                if (ds) {
                                                  onUploadUserSystemStockForSession?.(
                                                    sess.id,
                                                    u.id,
                                                    ds.items,
                                                    ds.fileName
                                                  );
                                                }
                                              }}
                                            />
                                          </label>
                                          {globalExcel && globalExcel.items.length > 0 && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                onUploadUserSystemStockForSession?.(
                                                  sess.id,
                                                  u.id,
                                                  [],
                                                  ''
                                                )
                                              }
                                              className="text-rose-600 hover:underline cursor-pointer"
                                            >
                                              ×
                                            </button>
                                          )}

                                          <span className="text-[10px] font-bold text-neutral-600 dark:text-neutral-300">
                                            {ow.canUploadExcelLabel}:
                                          </span>
                                          <div className="inline-grid grid-cols-2 gap-0.5 p-0.5 rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleToggleSessionUserExcelPermission(
                                                  sess,
                                                  u.id,
                                                  false
                                                )
                                              }
                                              className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                                                !globalAllowed
                                                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                                  : 'text-neutral-500'
                                              }`}
                                            >
                                              {ow.noLabel}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleToggleSessionUserExcelPermission(
                                                  sess,
                                                  u.id,
                                                  true
                                                )
                                              }
                                              className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                                                globalAllowed
                                                  ? 'bg-emerald-600 text-white'
                                                  : 'text-neutral-500'
                                              }`}
                                            >
                                              {ow.yesLabel}
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                          <button
                            type="button"
                            onClick={() => setEditingSessionId(null)}
                            className="min-h-[38px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-semibold cursor-pointer"
                          >
                            {ow.cancelAction}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveSessionEdit(sess)}
                            className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{ow.saveSessionChangesBtn}</span>
                          </button>
                        </div>
                      </div>
                      </DashboardModal>
                      );
                    })()}
                  </div>
                );
              })}
            </div>

            {archivedSessions.length > 0 && (
              <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5">
                <h4 className="text-sm font-extrabold text-neutral-600 dark:text-neutral-400">
                  {ow.archivedSessionsTitle}
                </h4>
                {archivedSessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="font-bold text-sm">{sess.clientName}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectSession(sess.id)}
                        className="min-h-[36px] px-3 text-xs font-bold rounded-lg border cursor-pointer"
                      >
                        {ow.selectActiveBtn}
                      </button>
                      {ownerPerms.canManageSessions && (
                        <button
                          type="button"
                          onClick={() => onReopenSession(sess)}
                          className="min-h-[36px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-lg bg-neutral-900 text-white cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{ow.reopenBtn}</span>
                        </button>
                      )}
                      {ownerPerms.canCancelSessions && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelSessionTarget(sess);
                            setCancelPasswordInput('');
                            setCancelPasswordError('');
                            setShowCancelPassword(false);
                          }}
                          className="min-h-[36px] px-3 inline-flex items-center gap-1 text-xs font-bold rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{ow.cancelSessionBtn}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-tab 2: Team Accounts & Owner Invites (with Granular Checkbox Permissions + Eye Icon + Reset Password) */}
      {effectiveSubTab === 'team' && (
        <div className="space-y-5">
          {/* PIN Team Accounts */}
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold">{ow.teamPinTitle}</h3>
                <p className="text-xs text-neutral-500">{ow.teamPinSubtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddMemberModal(true)}
                className="min-h-[40px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white font-extrabold text-xs sm:text-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{ow.addMemberBtn}</span>
              </button>
            </div>

            <DashboardModal
              isOpen={showAddMemberModal}
              title={ow.addMemberBtn}
              subtitle={ow.teamPinSubtitle}
              maxWidthClass="max-w-4xl"
              onClose={() => setShowAddMemberModal(false)}
            >
              <form onSubmit={handleAddTeamMember} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    placeholder={ow.memberNamePlaceholder}
                    required
                    className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
                  />
                  <input
                    type="text"
                    dir="ltr"
                    value={memberPin}
                    onChange={(e) => setMemberPin(e.target.value)}
                    placeholder={ow.memberPinPlaceholder}
                    required
                    className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm font-mono"
                  />
                  <select
                    value={memberRole}
                    onChange={(e) => handleMemberRoleSelectChange(e.target.value as UserRole)}
                    className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm font-bold"
                  >
                    <option value="counter">{strings.roles.counter}</option>
                    <option value="viewer">{strings.roles.viewer}</option>
                    <option value="supervisor">{strings.roles.supervisor}</option>
                    <option value="owner">{strings.roles.owner}</option>
                  </select>
                </div>

                <HierarchicalLocationSelector
                  items={allHierarchySourceItems}
                  value={memberAssignedScopes}
                  onChange={setMemberAssignedScopes}
                  locale={locale}
                />

                <PermissionsMatrix
                  strings={strings}
                  value={memberPermissions}
                  onChange={setMemberPermissions}
                />

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setShowAddMemberModal(false)}
                    className="min-h-[42px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    {ow.cancelAction}
                  </button>
                  <button
                    type="submit"
                    className="min-h-[42px] px-5 rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white font-extrabold text-sm cursor-pointer"
                  >
                    {ow.addMemberBtn}
                  </button>
                </div>
              </form>
            </DashboardModal>

            <div className="space-y-2.5">
              {teamAccounts.map((acc) => {
                const resolvedAccPerms = resolveUserPermissions(acc);
                const enabledCount = countEnabledPermissions(resolvedAccPerms);
                const isEditingPerms = editingTeamId === acc.id;
                const assignedList =
                  acc.locationMode === 'restricted' && Array.isArray(acc.assignedShelves)
                    ? acc.assignedShelves
                    : [];

                return (
                  <div
                    key={acc.id}
                    className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm">{acc.name}</span>
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">
                          PIN: {acc.pin}
                        </span>
                        <span className="text-xs font-semibold text-[#F75D08]">
                          {strings.roles[acc.role]}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300">
                          {ow.permissionsSummaryBadge(enabledCount, PERMISSION_KEYS.length)}
                        </span>
                        {acc.sessionId ? (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#F75D08]/10 text-[#F75D08]">
                            {ow.sessionScopedUserBadge}: {sessionNameById.get(acc.sessionId) || acc.sessionId}
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-500">
                            {ow.globalUserBadge}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingPerms) {
                              setEditingTeamId(null);
                            } else {
                              setEditingTeamId(acc.id);
                              setEditingTeamRole(acc.role);
                              setEditingTeamAssignedScopes(
                                Array.isArray(acc.assignedShelves) ? [...acc.assignedShelves] : []
                              );
                              setEditingTeamPerms(resolveUserPermissions(acc));
                            }
                          }}
                          className={`min-h-[34px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                            isEditingPerms
                              ? 'border-[#F75D08] bg-[#F75D08]/10 text-[#F75D08]'
                              : 'border-neutral-300 dark:border-neutral-700 hover:border-[#F75D08]'
                          }`}
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                          <span>{isEditingPerms ? ow.cancelAction : ow.editPermissionsBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSaveTeamAccount({ ...acc, isActive: !acc.isActive })}
                          className={`min-h-[34px] px-3 text-xs font-bold rounded-lg border cursor-pointer ${
                            acc.isActive
                              ? 'border-emerald-300 text-emerald-700 dark:text-emerald-400'
                              : 'border-neutral-300 text-neutral-500'
                          }`}
                        >
                          {acc.isActive ? (locale === 'ar' ? 'نشط' : 'Active') : locale === 'ar' ? 'معطّل' : 'Disabled'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTeamAccount(acc.id)}
                          className="w-9 h-9 rounded-lg border border-rose-200 text-rose-600 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {assignedList.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-neutral-100 dark:border-neutral-800/70">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400">
                          <MapPin className="w-3 h-3 text-[#F75D08]" aria-hidden="true" />
                          <span>
                            {locale === 'ar' ? 'المواقع المخصصة:' : 'Assigned scope:'}
                          </span>
                        </span>
                        {assignedList.slice(0, 8).map((tok) => {
                          const fmt = formatHierarchyScopeTag(tok, locale);
                          return (
                            <span
                              key={tok}
                              title={fmt.fullPath}
                              dir="ltr"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] font-bold text-amber-950 dark:text-amber-200"
                            >
                              <span className="text-[9px] uppercase text-[#F75D08] font-extrabold">
                                {fmt.badge}
                              </span>
                              <span>{fmt.label}</span>
                            </span>
                          );
                        })}
                        {assignedList.length > 8 && (
                          <span className="text-[11px] font-bold text-neutral-500">
                            +{assignedList.length - 8}
                          </span>
                        )}
                      </div>
                    )}

                    {isEditingPerms && (
                      <DashboardModal
                        isOpen={isEditingPerms}
                        title={`${ow.editPermissionsBtn} — ${acc.name}`}
                        subtitle={`PIN: ${acc.pin}`}
                        maxWidthClass="max-w-4xl"
                        onClose={() => setEditingTeamId(null)}
                      >
                        <div className="space-y-3.5">
                          <div className="max-w-xs">
                            <label className="block text-xs font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                              {ow.memberRoleLabel}
                            </label>
                            <select
                              value={editingTeamRole}
                              onChange={(e) => {
                                const nextRole = e.target.value as UserRole;
                                setEditingTeamRole(nextRole);
                                setEditingTeamPerms(getDefaultPermissionsForRole(nextRole));
                              }}
                              className="w-full min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs font-bold"
                            >
                              <option value="counter">{strings.roles.counter}</option>
                              <option value="viewer">{strings.roles.viewer}</option>
                              <option value="supervisor">{strings.roles.supervisor}</option>
                              <option value="owner">{strings.roles.owner}</option>
                            </select>
                          </div>

                          <HierarchicalLocationSelector
                            items={allHierarchySourceItems}
                            value={editingTeamAssignedScopes}
                            onChange={setEditingTeamAssignedScopes}
                            locale={locale}
                          />

                          <PermissionsMatrix
                            strings={strings}
                            value={editingTeamPerms}
                            onChange={setEditingTeamPerms}
                            compact
                          />

                          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                            <button
                              type="button"
                              onClick={() => setEditingTeamId(null)}
                              className="min-h-[38px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-semibold cursor-pointer"
                            >
                              {ow.cancelAction}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const cleanedScopes = compactHierarchyScopes(
                                  editingTeamAssignedScopes
                                );
                                onSaveTeamAccount({
                                  ...acc,
                                  role: editingTeamRole,
                                  locationMode:
                                    cleanedScopes.length > 0 ? 'restricted' : 'unrestricted',
                                  assignedShelves: cleanedScopes,
                                  canUploadExcel: Boolean(editingTeamPerms.canUploadExcel),
                                  permissions: { ...editingTeamPerms },
                                });
                                setEditingTeamId(null);
                                onNotify(
                                  locale === 'ar'
                                    ? `تم حفظ صلاحيات ومواقع ${acc.name}`
                                    : `Saved permissions & scope for ${acc.name}`,
                                  'success'
                                );
                              }}
                              className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{ow.savePermissionsBtn}</span>
                            </button>
                          </div>
                        </div>
                      </DashboardModal>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Email Invites + Password Eye Toggle + Reset Password + Granular Permissions */}
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#F75D08]" />
                  <span>{ow.invitesTitle}</span>
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">{ow.invitesSubtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddInviteModal(true)}
                className="min-h-[40px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 hover:bg-[#F75D08] dark:hover:bg-[#F75D08] dark:hover:text-white font-extrabold text-xs sm:text-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{ow.addInviteBtn}</span>
              </button>
            </div>

            <DashboardModal
              isOpen={showAddInviteModal}
              title={ow.addInviteBtn}
              subtitle={ow.invitesSubtitle}
              maxWidthClass="max-w-3xl"
              onClose={() => setShowAddInviteModal(false)}
            >
              <form onSubmit={handleAddInviteSubmit} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">{ow.inviteEmailLabel}</label>
                    <input
                      type="email"
                      dir="ltr"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder={ow.inviteEmailPlaceholder}
                      required
                      className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold mb-1">{ow.inviteNameLabel}</label>
                    <input
                      type="text"
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      placeholder={ow.inviteNamePlaceholder}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold mb-1">{ow.invitePasswordLabel}</label>
                    <div className="relative">
                      <input
                        type={showInvitePassword ? 'text' : 'password'}
                        dir="ltr"
                        minLength={6}
                        value={invitePassword}
                        onChange={(e) => setInvitePassword(e.target.value)}
                        placeholder={ow.invitePasswordPlaceholder}
                        className="w-full min-h-[44px] ps-3 pe-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowInvitePassword((v) => !v)}
                        aria-label={
                          showInvitePassword
                            ? strings.login.hidePasswordAria
                            : strings.login.showPasswordAria
                        }
                        className="absolute inset-y-0 end-1 my-auto w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-neutral-700 cursor-pointer"
                      >
                        {showInvitePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1">{ow.inviteEmailPasswordHint}</p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold mb-1">{ow.memberRoleLabel}</label>
                    <select
                      value={inviteRole}
                      onChange={(e) => handleInviteRoleSelectChange(e.target.value as UserRole)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm font-bold"
                    >
                      <option value="owner">{strings.roles.owner}</option>
                      <option value="supervisor">{strings.roles.supervisor}</option>
                      <option value="viewer">{strings.roles.viewer}</option>
                      <option value="counter">{strings.roles.counter}</option>
                    </select>
                  </div>
                </div>

                <PermissionsMatrix
                  strings={strings}
                  value={invitePermissions}
                  onChange={setInvitePermissions}
                />

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setShowAddInviteModal(false)}
                    className="min-h-[42px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    {ow.cancelAction}
                  </button>
                  <button
                    type="submit"
                    className="min-h-[42px] px-5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 hover:bg-[#F75D08] dark:hover:bg-[#F75D08] dark:hover:text-white font-extrabold text-sm cursor-pointer"
                  >
                    {ow.addInviteBtn}
                  </button>
                </div>
              </form>
            </DashboardModal>

            <div className="space-y-2.5">
              {ownerInvites.map((inv) => {
                const resolvedInvPerms: UserPermissions = {
                  ...getDefaultPermissionsForRole(inv.role),
                  ...(inv.permissions || {}),
                };
                const enabledCount = countEnabledPermissions(resolvedInvPerms);
                const isEditingInv = editingInviteId === inv.inviteId;

                return (
                  <div
                    key={inv.inviteId}
                    className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                          <span>{inv.displayName}</span>
                          <span className="text-xs text-[#F75D08]">
                            ({strings.roles[inv.role]})
                          </span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300">
                            {ow.permissionsSummaryBadge(enabledCount, PERMISSION_KEYS.length)}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-neutral-500 flex items-center gap-1">
                          <Mail className="w-3.5 h-3.5" />
                          {inv.email}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingInv) {
                              setEditingInviteId(null);
                            } else {
                              setEditingInviteId(inv.inviteId);
                              setEditingInviteRole(inv.role);
                              setEditingInvitePerms({
                                ...getDefaultPermissionsForRole(inv.role),
                                ...(inv.permissions || {}),
                              });
                              setEditingInvitePassword('');
                            }
                          }}
                          className={`min-h-[36px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                            isEditingInv
                              ? 'border-[#F75D08] bg-[#F75D08]/10 text-[#F75D08]'
                              : 'border-neutral-300 dark:border-neutral-700 hover:border-[#F75D08]'
                          }`}
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                          <span>{isEditingInv ? ow.cancelAction : ow.editPermissionsBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSendInviteReset(inv.email)}
                          className="min-h-[36px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-lg border border-neutral-300 dark:border-neutral-700 hover:border-[#F75D08] cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-[#F75D08]" />
                          <span>{ow.sendPasswordResetBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteInvite(inv.inviteId)}
                          className="w-9 h-9 rounded-lg border border-rose-200 text-rose-600 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isEditingInv && (
                      <DashboardModal
                        isOpen={isEditingInv}
                        title={`${ow.editPermissionsBtn} — ${inv.displayName}`}
                        subtitle={inv.email}
                        maxWidthClass="max-w-3xl"
                        onClose={() => setEditingInviteId(null)}
                      >
                        <div className="space-y-3.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-bold mb-1">
                                {ow.memberRoleLabel}
                              </label>
                              <select
                                value={editingInviteRole}
                                onChange={(e) => {
                                  const nextRole = e.target.value as UserRole;
                                  setEditingInviteRole(nextRole);
                                  setEditingInvitePerms(getDefaultPermissionsForRole(nextRole));
                                }}
                                className="w-full min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs font-bold"
                              >
                                <option value="owner">{strings.roles.owner}</option>
                                <option value="supervisor">{strings.roles.supervisor}</option>
                                <option value="viewer">{strings.roles.viewer}</option>
                                <option value="counter">{strings.roles.counter}</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-xs font-bold mb-1">
                                {ow.invitePasswordLabel}
                              </label>
                              <input
                                type="password"
                                dir="ltr"
                                value={editingInvitePassword}
                                onChange={(e) => setEditingInvitePassword(e.target.value)}
                                placeholder={ow.invitePasswordPlaceholder}
                                className="w-full min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs focus:outline-none focus:border-[#F75D08]"
                              />
                            </div>
                          </div>

                          <PermissionsMatrix
                            strings={strings}
                            value={editingInvitePerms}
                            onChange={setEditingInvitePerms}
                            compact
                          />

                          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                            <button
                              type="button"
                              onClick={() => setEditingInviteId(null)}
                              className="min-h-[38px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-semibold cursor-pointer"
                            >
                              {ow.cancelAction}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveInvitePermissionsEdit(inv)}
                              className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{ow.savePermissionsBtn}</span>
                            </button>
                          </div>
                        </div>
                      </DashboardModal>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Owner Secret Code (PIN) Security Card */}
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#F75D08]" aria-hidden="true" />
                  <span>
                    {locale === 'ar'
                      ? 'الكود السري للمالك (قفل الكتالوج المعتمد والحذف)'
                      : 'Owner Secret Code (Locked Baseline & Destructive Protection)'}
                  </span>
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {locale === 'ar'
                    ? `يحمي هذا الكود الكتالوج المعتمد ويُطلب قبل مسح أو استبدال ملف الإكسل، حذف الأصناف أو سجلات الجرد، أو إلغاء أي جلسة. الكود الافتراضي حالياً هو (${DEFAULT_OWNER_SECURITY_PIN}) حتى تقوم بتغييره.`
                    : `Protects the approved baseline catalog and is required before clearing/replacing Excel files, deleting catalog/counted rows, or cancelling sessions. Default code is (${DEFAULT_OWNER_SECURITY_PIN}) until changed.`}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border ${
                  securityConfig?.cancelPasswordHash
                    ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                }`}
              >
                {securityConfig?.cancelPasswordHash
                  ? ow.securityPasswordConfiguredBadge
                  : locale === 'ar'
                    ? `الكود الافتراضي (${DEFAULT_OWNER_SECURITY_PIN})`
                    : `Default PIN (${DEFAULT_OWNER_SECURITY_PIN})`}
              </span>
            </div>

            <form
              onSubmit={(e) => void handleSaveSecurityPasswordForm(e)}
              className="flex flex-col sm:flex-row sm:items-end gap-3"
            >
              <div className="flex-1">
                <label className="block text-xs font-bold mb-1">
                  {ow.securityPasswordInputLabel}
                </label>
                <div className="relative">
                  <input
                    type={showSecurityPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={newSecurityPassword}
                    onChange={(e) => setNewSecurityPassword(e.target.value)}
                    placeholder={ow.securityPasswordPlaceholder}
                    className="w-full min-h-[44px] ps-3 pe-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecurityPassword((v) => !v)}
                    aria-label={
                      showSecurityPassword
                        ? strings.login.hidePasswordAria
                        : strings.login.showPasswordAria
                    }
                    className="absolute inset-y-0 end-1 my-auto w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-neutral-700 cursor-pointer"
                  >
                    {showSecurityPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={isSavingSecurityPassword}
                className="min-h-[44px] px-5 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white text-sm font-extrabold disabled:opacity-50 cursor-pointer shrink-0"
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>{ow.securityPasswordSaveBtn}</span>
              </button>
            </form>
          </section>
        </div>
      )}

      {/* Sub-tab 3: Shared Catalog & Bulk Shelves */}
      {effectiveSubTab === 'catalog' && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-extrabold">{ow.catalogTitle}</h3>
                  {effectiveLockedBaseline && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold">
                      <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>
                        {locale === 'ar'
                          ? 'كتالوج معتمد ومقفل بكود المالك 🔒'
                          : 'Approved & Locked Baseline 🔒'}
                      </span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-500">{ow.catalogSubtitle}</p>
                {effectiveLockedBaseline && (
                  <p className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                    {effectiveLockedBaseline.fileName} ·{' '}
                    {effectiveLockedBaseline.itemCount.toLocaleString('en-US')}{' '}
                    {locale === 'ar' ? 'صنف' : 'items'} ·{' '}
                    {new Date(effectiveLockedBaseline.approvedAtMs).toLocaleString(
                      locale === 'ar' ? 'ar-JO' : 'en-US'
                    )}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={catalogUploadRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportCatalog}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (effectiveLockedBaseline || catalogItems.length > 0) {
                      requestOwnerPin({
                        title:
                          locale === 'ar'
                            ? 'تحديث / استبدال الكتالوج المعتمد'
                            : 'Update / Replace Locked Catalog',
                        description:
                          locale === 'ar'
                            ? 'الكتالوج الحالي مقفل بكود المالك. أدخل الكود السري للمالك للموافقة على استيراد ملف Excel جديد.'
                            : 'The current catalog is locked. Enter the Owner secret code to import a new Excel file.',
                        confirmLabel:
                          locale === 'ar' ? 'فتح اختيار ملف الإكسل' : 'Unlock & Choose Excel',
                        danger: false,
                        action: () => {
                          catalogUploadRef.current?.click();
                        },
                      });
                    } else {
                      catalogUploadRef.current?.click();
                    }
                  }}
                  className="min-h-[42px] px-3.5 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl bg-neutral-900 text-white cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>{ow.importCatalogBtn}</span>
                </button>
                <button
                  type="button"
                  disabled={catalogItems.length === 0}
                  onClick={() => exportCatalogExcel(catalogItems, locale)}
                  className="min-h-[42px] px-3.5 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl bg-emerald-600 text-white disabled:opacity-40 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{ow.exportCatalogBtn}</span>
                </button>
                {onClearLocalCatalog && catalogItems.length > 0 && (
                  <button
                    type="button"
                    disabled={isCatalogBusy}
                    onClick={() =>
                      requestOwnerPin({
                        title:
                          locale === 'ar'
                            ? 'مسح الكتالوج المحلي بالكامل'
                            : 'Clear Entire Local Catalog',
                        description:
                          locale === 'ar'
                            ? `سيتم مسح جميع الأصناف (${catalogItems.length.toLocaleString('en-US')}) من الكتالوج المحلي IndexedDB. هذا الإجراء مقفل بكود المالك السري.`
                            : `This will permanently clear all ${catalogItems.length.toLocaleString('en-US')} items from local IndexedDB catalog. Owner secret code required.`,
                        confirmLabel: locale === 'ar' ? 'تأكيد المسح الكامل' : 'Confirm Clear All',
                        danger: true,
                        action: async () => {
                          await onClearLocalCatalog();
                          await refreshLocalCatalog();
                          setSelectedBarcodes([]);
                          onNotify(
                            locale === 'ar'
                              ? 'تم مسح الكتالوج المحلي بنجاح.'
                              : 'Local catalog cleared successfully.',
                            'success'
                          );
                        },
                      })
                    }
                    className="min-h-[42px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 bg-white dark:bg-neutral-900 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{locale === 'ar' ? 'مسح الكتالوج' : 'Clear Catalog'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Add single SKU */}
            <form onSubmit={handleAddSingleSku} className="grid grid-cols-1 sm:grid-cols-7 gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <input
                type="text"
                dir="ltr"
                value={newSkuBarcode}
                onChange={(e) => setNewSkuBarcode(e.target.value)}
                placeholder={strings.comparison.columns.barcode}
                required
                className="min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-mono"
              />
              <input
                type="text"
                value={newSkuNameAr}
                onChange={(e) => setNewSkuNameAr(e.target.value)}
                placeholder={ow.catNameArLabel}
                className="min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs"
              />
              <input
                type="text"
                value={newSkuNameEn}
                onChange={(e) => setNewSkuNameEn(e.target.value)}
                placeholder={ow.catNameEnLabel}
                className="min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs"
              />
              <input
                type="text"
                value={newSkuShelf}
                onChange={(e) => setNewSkuShelf(e.target.value)}
                placeholder={strings.quickCount.shelfLabel}
                className="min-h-[40px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs"
              />
              <select
                value={newSkuCategory}
                onChange={(e) => setNewSkuCategory(e.target.value)}
                className="min-h-[40px] px-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {locale === 'ar' ? cat.nameAr : cat.nameEn}
                  </option>
                ))}
              </select>
              <div className="min-h-[40px] flex items-center gap-1.5">
                {newSkuImageUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewImageUrl(newSkuImageUrl)}
                    className="w-10 h-10 rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0 cursor-pointer"
                  >
                    <img
                      src={newSkuImageUrl}
                      alt={strings.picture.previewTitle}
                      className="w-full h-full object-cover"
                    />
                  </button>
                )}
                <label className="flex-1 min-h-[40px] px-2.5 inline-flex items-center justify-center gap-1 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] text-xs font-bold cursor-pointer truncate">
                  <ImagePlus className="w-3.5 h-3.5 text-[#F75D08] shrink-0" />
                  <span className="truncate">
                    {newSkuImageUrl ? strings.picture.changeBtn : strings.picture.uploadBtn}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handlePickCompressedImage(file, setNewSkuImageUrl);
                    }}
                    className="sr-only"
                  />
                </label>
                {newSkuImageUrl && (
                  <button
                    type="button"
                    onClick={() => setNewSkuImageUrl('')}
                    aria-label={strings.picture.removeBtn}
                    className="w-8 h-8 rounded-lg border border-rose-200 text-rose-600 inline-flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="min-h-[40px] px-3 rounded-xl bg-[#F75D08] text-white text-xs font-bold cursor-pointer"
              >
                {ow.addCatalogItemTitle.split(' ')[0]}
              </button>
            </form>

            {/* Search & Bulk Actions Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder={ow.catalogSearchPlaceholder}
                  className="w-full min-h-[42px] ps-9 pe-3 rounded-xl border border-neutral-200 dark:border-neutral-700 text-sm"
                />
              </div>

              {selectedBarcodes.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#F75D08]">
                    {ow.selectedCount(selectedBarcodes.length)}
                  </span>
                  <input
                    type="text"
                    value={bulkShelf}
                    onChange={(e) => setBulkShelf(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleApplyBulkShelf();
                      }
                    }}
                    placeholder={ow.bulkShelfPlaceholder}
                    className="min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs"
                  />
                  <button
                    type="button"
                    disabled={isCatalogBusy}
                    onClick={() => void handleApplyBulkShelf()}
                    className="min-h-[42px] px-3 rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {ow.applyBulkShelfBtn}
                  </button>

                  {confirmDeleteSelected ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isCatalogBusy}
                        onClick={() =>
                          requestOwnerPin({
                            title:
                              locale === 'ar'
                                ? 'حذف الأصناف المحددة من الكتالوج'
                                : 'Delete Selected Catalog Items',
                            description:
                              locale === 'ar'
                                ? `سيتم حذف ${selectedBarcodes.length.toLocaleString('en-US')} صنف محدد من الكتالوج المحلي. أدخل الكود السري للمالك للتأكيد.`
                                : `This will delete ${selectedBarcodes.length.toLocaleString('en-US')} selected items from the local catalog. Enter the Owner secret code to confirm.`,
                            confirmLabel:
                              locale === 'ar' ? 'تأكيد الحذف' : 'Confirm Delete',
                            danger: true,
                            action: () => handleDeleteSelectedCatalog(),
                          })
                        }
                        className="min-h-[42px] px-3 inline-flex items-center gap-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{ow.confirmDeleteSelectedBtn(selectedBarcodes.length)}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isCatalogBusy}
                        onClick={() => setConfirmDeleteSelected(false)}
                        className="min-h-[42px] px-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        {ow.cancelAction}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isCatalogBusy}
                      onClick={() => setConfirmDeleteSelected(true)}
                      className="min-h-[42px] px-3 inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{ow.deleteSelectedBtn}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Select All Bar above items list */}
            {filteredCatalog.length > 0 && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-neutral-800 dark:text-neutral-200 cursor-pointer select-none">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allVisibleSelected}
                    disabled={isCatalogBusy}
                    onChange={handleToggleSelectAllVisible}
                    className="w-4 h-4 accent-[#F75D08] cursor-pointer"
                  />
                  <span>
                    {ow.selectAllLabel} ({filteredCatalog.length})
                  </span>
                </label>

                {selectedBarcodes.length > 0 && (
                  <button
                    type="button"
                    disabled={isCatalogBusy}
                    onClick={() => setSelectedBarcodes([])}
                    className="text-xs font-semibold text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    {ow.cancelAction}
                  </button>
                )}
              </div>
            )}

            <div className="space-y-2">
              {pagedCatalogItems.map((item) => {
                const checked = selectedSet.has(item.barcode);
                const itemImgUrl = sanitizeItemImageUrl(item.imageUrl);
                return (
                  <div
                    key={item.barcode}
                    className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedBarcodes((prev) =>
                            e.target.checked
                              ? [...prev, item.barcode]
                              : prev.filter((b) => b !== item.barcode)
                          );
                        }}
                        className="w-4 h-4 accent-[#F75D08]"
                      />
                      {itemImgUrl ? (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.preventDefault();
                            ev.stopPropagation();
                            setPreviewImageUrl(itemImgUrl);
                          }}
                          className="w-10 h-10 rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0 cursor-pointer"
                        >
                          <img
                            src={itemImgUrl}
                            alt={item.nameAr || item.nameEn}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ) : (
                        <span className="w-10 h-10 rounded-lg border border-dashed border-neutral-200 dark:border-neutral-700 text-neutral-300 dark:text-neutral-700 inline-flex items-center justify-center shrink-0">
                          <ImagePlus className="w-4 h-4" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold truncate">
                          {locale === 'ar' ? item.nameAr || item.nameEn : item.nameEn || item.nameAr}
                        </p>
                        <p className="text-[11px] font-mono text-neutral-500">
                          {item.barcode} · {getCategoryLabel(item.category, categories, locale)}
                        </p>
                      </div>
                    </label>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] text-xs font-bold cursor-pointer">
                        <ImagePlus className="w-3.5 h-3.5 text-[#F75D08]" />
                        <span>
                          {itemImgUrl ? strings.picture.changeBtn : strings.picture.uploadBtn}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            void handlePickCompressedImage(file, (url) =>
                              void handleUpdateCatalogItemImage(item, url)
                            );
                          }}
                          className="sr-only"
                        />
                      </label>
                      {itemImgUrl && (
                        <button
                          type="button"
                          onClick={() => void handleUpdateCatalogItemImage(item, '')}
                          title={strings.picture.removeBtn}
                          aria-label={strings.picture.removeBtn}
                          className="w-8 h-8 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <MapPin className="w-3.5 h-3.5 text-[#F75D08] ms-1" />
                      <input
                        key={`${item.barcode}::${item.shelf || ''}`}
                        type="text"
                        defaultValue={item.shelf || ''}
                        placeholder={strings.quickCount.shelfLabel}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            e.currentTarget.blur();
                          }
                        }}
                        onBlur={(e) => {
                          if (e.target.value.trim() !== (item.shelf || '').trim()) {
                            void handleSingleShelfSave(item, e.target.value);
                          }
                        }}
                        className="w-28 min-h-[34px] px-2 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-bold"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {totalCatalogPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs font-bold">
                <span className="text-neutral-600 dark:text-neutral-300">
                  {strings.quickCount.paginationPageOf(
                    safeCatalogPage,
                    totalCatalogPages,
                    filteredCatalog.length
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeCatalogPage <= 1}
                    onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                    className="min-h-[34px] px-3 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{strings.quickCount.paginationPrev}</span>
                  </button>
                  <button
                    type="button"
                    disabled={safeCatalogPage >= totalCatalogPages}
                    onClick={() => setCatalogPage((p) => Math.min(totalCatalogPages, p + 1))}
                    className="min-h-[34px] px-3 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                  >
                    <span>{strings.quickCount.paginationNext}</span>
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-tab 4: Categories */}
      {effectiveSubTab === 'categories' && (
        <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4">
          <h3 className="text-base font-extrabold">{ow.categoriesTitle}</h3>
          <form onSubmit={handleAddCategorySubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={catNameAr}
              onChange={(e) => setCatNameAr(e.target.value)}
              placeholder={ow.catNameArLabel}
              required
              className="min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm"
            />
            <input
              type="text"
              value={catNameEn}
              onChange={(e) => setCatNameEn(e.target.value)}
              placeholder={ow.catNameEnLabel}
              required
              className="min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-[#F75D08] text-white font-bold text-sm cursor-pointer"
            >
              {ow.addCategoryBtn}
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex items-center justify-between gap-2"
              >
                <div className="text-sm font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#F75D08]" />
                  <span>
                    {cat.nameAr} / {cat.nameEn}
                  </span>
                </div>
                {!cat.isBuiltin && (
                  <button
                    type="button"
                    onClick={() => onDeleteCategory(cat.id)}
                    className="w-8 h-8 rounded-lg border border-rose-200 text-rose-600 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      {/* Password-Protected Cancel Session Confirmation Modal */}
      {cancelSessionTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-session-modal-title"
          onClick={() => {
            if (!isVerifyingCancel) {
              setCancelSessionTarget(null);
              setCancelPasswordInput('');
              setCancelPasswordError('');
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleConfirmCancelSession(e)}
            className="w-full max-w-md rounded-2xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-neutral-900 p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3
                  id="cancel-session-modal-title"
                  className="text-base font-extrabold text-neutral-900 dark:text-white"
                >
                  {ow.cancelSessionModalTitle}
                </h3>
                <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                  {ow.cancelSessionModalHint(cancelSessionTarget.clientName)}
                </p>
              </div>
            </div>

            {!securityConfig?.cancelPasswordHash && (
              <p className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                {locale === 'ar'
                  ? `الكود الافتراضي للمالك حالياً هو (${DEFAULT_OWNER_SECURITY_PIN}) حتى تقوم بتعيين كود جديد من إعدادات الأمان.`
                  : `Default Owner secret code is (${DEFAULT_OWNER_SECURITY_PIN}) until you set a custom code in Security Settings.`}
              </p>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                {ow.cancelSessionPasswordLabel}
              </label>
              <div className="relative">
                <input
                  type={showCancelPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoFocus
                  value={cancelPasswordInput}
                  onChange={(e) => {
                    setCancelPasswordInput(e.target.value);
                    if (cancelPasswordError) setCancelPasswordError('');
                  }}
                  placeholder={ow.cancelSessionPasswordPlaceholder}
                  className="w-full min-h-[44px] ps-3 pe-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-rose-500"
                />
                <button
                  type="button"
                  onClick={() => setShowCancelPassword((v) => !v)}
                  aria-label={
                    showCancelPassword
                      ? strings.login.hidePasswordAria
                      : strings.login.showPasswordAria
                  }
                  className="absolute inset-y-0 end-1 my-auto w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-neutral-700 cursor-pointer"
                >
                  {showCancelPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {cancelPasswordError && (
                <p className="text-xs font-bold text-rose-600 dark:text-rose-400">
                  {cancelPasswordError}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isVerifyingCancel}
                onClick={() => {
                  setCancelSessionTarget(null);
                  setCancelPasswordInput('');
                  setCancelPasswordError('');
                }}
                className="min-h-[40px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs sm:text-sm font-bold text-neutral-700 dark:text-neutral-300 cursor-pointer"
              >
                {ow.cancelAction}
              </button>
              <button
                type="submit"
                disabled={isVerifyingCancel || !cancelPasswordInput.trim()}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-extrabold disabled:opacity-50 cursor-pointer"
              >
                {ow.cancelSessionConfirmBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {previewImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={strings.picture.previewTitle}
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-lg w-full rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-3 space-y-2.5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-extrabold text-neutral-900 dark:text-white">
                {strings.picture.previewTitle}
              </p>
              <button
                type="button"
                onClick={() => setPreviewImageUrl(null)}
                aria-label={strings.picture.closePreview}
                className="w-8 h-8 rounded-lg border border-neutral-200 dark:border-neutral-700 inline-flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-950 flex items-center justify-center max-h-[70vh]">
              <img
                src={previewImageUrl}
                alt={strings.picture.previewTitle}
                className="max-h-[70vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
      <OwnerPinModal
        isOpen={Boolean(pinGuard)}
        locale={locale}
        title={pinGuard?.title || ''}
        description={pinGuard?.description || ''}
        confirmLabel={pinGuard?.confirmLabel}
        danger={pinGuard?.danger}
        securityConfig={securityConfig}
        onConfirm={async () => {
          if (pinGuard?.action) {
            await pinGuard.action();
          }
        }}
        onClose={() => setPinGuard(null)}
      />
    </div>
  );
}
