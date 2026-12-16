import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  ImagePlus,
  Lock,
  MapPin,
  Minus,
  PackageCheck,
  Plus,
  RotateCcw,
  ScanBarcode,
  Search,
  Store,
  Tag,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { getCategoryLabel } from '../data/categories';
import { StocktakingStrings } from '../data/stocktakingStrings';
import {
  AppUser,
  CatalogItem,
  ComparisonReview,
  CountedItem,
  Locale,
  ProductCategory,
  StocktakeSession,
  SystemStockItem,
  TraxHierarchyFilter,
  UserSystemStockDataset,
} from '../types/stocktaking';
import { playDuplicateBeep, playScanBeep, unlockAudio } from '../utils/audio';
import { getAllCatalogItems, getCatalogItemByBarcode } from '../utils/catalogDb';
import { searchCatalogInMemory } from '../utils/catalogSearch';
import {
  downloadSampleSystemStockExcel,
  exportQuickCountExcel,
  parseSystemStockExcel,
} from '../utils/excelData';
import { expandBarcodeCandidates, parseGs1Barcode } from '../utils/gs1';
import {
  extractConcreteBinsForScope,
  formatHierarchyScopeTag,
  matchesAssignedHierarchyScope,
} from '../utils/hierarchyScope';
import { compressImageFileToDataUrl, sanitizeItemImageUrl } from '../utils/imageHelper';
import { resolveUserPermissions } from '../utils/permissions';
import {
  extractUniqueShelves,
  mergeSessionSystemStocks,
  resolveUserAssignedShelves,
  resolveUserDedicatedStock,
} from '../utils/sessionAccess';
import {
  loadBatchCompletedAt,
  loadSessionItems,
  loadSessionItemsOfflineAsync,
  loadSessionSystemStock,
  loadSessionSystemStockOfflineAsync,
  saveBatchCompletedAt,
} from '../utils/storage';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { SessionComparisonDataset } from './ComparisonTab';
import { DuplicateAlertModal } from './DuplicateAlertModal';
import {
  EMPTY_TRAX_HIERARCHY_FILTER,
  HierarchicalFilterBar,
  matchesTraxHierarchy,
} from './HierarchicalFilterBar';

import { LockedBaselineMetadata, SecurityPasswordRecord } from '../utils/securityCrypto';

interface QuickCountTabProps {
  locale: Locale;
  strings: StocktakingStrings;
  currentUser: AppUser;
  teamAccounts: AppUser[];
  activeSession: StocktakeSession | null;
  allSessions?: StocktakeSession[];
  sessionDatasets?: Record<string, SessionComparisonDataset>;
  assignedSessions?: StocktakeSession[];
  onSelectAssignedSession?: (sessionId: string) => void;
  categories: ProductCategory[];
  countedItems: CountedItem[];
  systemStock: SystemStockItem[];
  systemFileName: string;
  systemUploadedAtMs?: number;
  userSystemStocks?: Record<string, UserSystemStockDataset>;
  sessionReviews?: Record<string, ComparisonReview>;
  onUpsertComparisonReview?: (review: ComparisonReview) => void;
  onUploadSystemStock: (items: SystemStockItem[], fileName: string) => void;
  onUploadMySystemStock?: (items: SystemStockItem[], fileName: string) => void;
  onUpdateSystemItemImage?: (barcode: string, shelf: string, imageUrl: string) => void;
  onUpsertCountedItem: (item: CountedItem, learnedCatalog?: CatalogItem) => void;
  onDeleteCountedItem: (itemId: string, sessionId?: string) => void;
  onDeleteCountedItemsBatch?: (
    targets: Array<{ id: string; sessionId: string }>
  ) => Promise<void> | void;
  onCompleteStocktake?: (summary: {
    sessionId: string;
    storeName: string;
    countedRowsCount: number;
    totalUnits: number;
    fileName: string;
  }) => Promise<void> | void;
  securityConfig?: SecurityPasswordRecord | null;
  lockedBaseline?: LockedBaselineMetadata | null;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

type LookupState =
  | { mode: 'idle' }
  | {
      mode: 'single';
      barcode: string;
      name: string;
      shelf: string;
      category: string;
      systemQty: number | null;
      fromPreStock: boolean;
      expiryDate: string;
      batchNumber: string;
    }
  | {
      mode: 'multi';
      barcode: string;
      matches: SystemStockItem[];
      selected: SystemStockItem | null;
      category: string;
      expiryDate: string;
      batchNumber: string;
    }
  | {
      mode: 'unknown';
      barcode: string;
      expiryDate: string;
      batchNumber: string;
    };

export function QuickCountTab({
  locale,
  strings,
  currentUser,
  teamAccounts,
  activeSession,
  allSessions = [],
  sessionDatasets = {},
  assignedSessions = [],
  onSelectAssignedSession,
  categories,
  countedItems,
  systemStock,
  systemFileName,
  systemUploadedAtMs,
  userSystemStocks = {},
  sessionReviews = {},
  onUpsertComparisonReview,
  onUploadSystemStock,
  onUploadMySystemStock,
  onUpdateSystemItemImage,
  onUpsertCountedItem,
  onDeleteCountedItem,
  onDeleteCountedItemsBatch,
  onCompleteStocktake,
  onNotify,
}: QuickCountTabProps) {
  const qc = strings.quickCount;
  const perms = useMemo(() => resolveUserPermissions(currentUser), [currentUser]);
  const isOwner = currentUser.role === 'owner';
  const isSupervisor = currentUser.role === 'supervisor';
  const isViewer = currentUser.role === 'viewer';
  const isCounter = currentUser.role === 'counter';
  const canCount = perms.canCountItems;
  const canEditCounts = perms.canEditDeleteCounts;
  const canViewSystemQty = perms.viewSystemQty;
  const canExportExcel = perms.canExportReports;
  const canViewAllUsers =
    isOwner || isSupervisor || isViewer || perms.viewComparison || perms.viewOwnerDashboard;
  const canEditAllUsers =
    (isOwner || isSupervisor || perms.viewOwnerDashboard) && canEditCounts;
  const isArchived = activeSession?.status === 'archived';
  const ITEMS_PER_PAGE = 50;

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const preStockUploadRef = useRef<HTMLInputElement | null>(null);
  const myExcelUploadRef = useRef<HTMLInputElement | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [lastCameraFeedback, setLastCameraFeedback] = useState<string | null>(null);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [lookup, setLookup] = useState<LookupState>({ mode: 'idle' });
  const [entryName, setEntryName] = useState('');
  const [entryShelf, setEntryShelf] = useState('');
  const [entryCategory, setEntryCategory] = useState(
    activeSession?.defaultCategory || 'other'
  );
  const [entryExpiry, setEntryExpiry] = useState('');
  const [entryQty, setEntryQty] = useState<number>(1);
  const [entryImageUrl, setEntryImageUrl] = useState('');

  const [dedicatedSearch, setDedicatedSearch] = useState('');
  const [dedicatedShelfFilter, setDedicatedShelfFilter] = useState('ALL');
  const [dedicatedStatusFilter, setDedicatedStatusFilter] = useState<
    'all' | 'pending' | 'counted'
  >('all');
  const [hierarchyFilter, setHierarchyFilter] = useState<TraxHierarchyFilter>(
    EMPTY_TRAX_HIERARCHY_FILTER
  );
  const [dedicatedDraftQty, setDedicatedDraftQty] = useState<Record<string, string>>({});
  const [noteDraftByKey, setNoteDraftByKey] = useState<Record<string, string>>({});
  const [showAddChecklistForm, setShowAddChecklistForm] = useState(false);
  const [newChecklistBarcode, setNewChecklistBarcode] = useState('');
  const [newChecklistName, setNewChecklistName] = useState('');
  const [newChecklistShelf, setNewChecklistShelf] = useState('');
  const [newChecklistQty, setNewChecklistQty] = useState<number>(1);
  const [newChecklistImageUrl, setNewChecklistImageUrl] = useState('');
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [isSubmittingStocktake, setIsSubmittingStocktake] = useState(false);
  const [showCompleteConfirmModal, setShowCompleteConfirmModal] = useState(false);
  const [checklistPage, setChecklistPage] = useState(1);
  const [recordsPage, setRecordsPage] = useState(1);
  const [lastCompletedAt, setLastCompletedAt] = useState<number | null>(() =>
    isCounter && activeSession?.id
      ? loadBatchCompletedAt(activeSession.id, currentUser.id)
      : null
  );
  const [lastCompletedBackup, setLastCompletedBackup] = useState<{
    sessionId: string;
    storeName: string;
    items: CountedItem[];
    systemStock: SystemStockItem[];
    completedAt: number;
  } | null>(null);
  const [confirmClearRecords, setConfirmClearRecords] = useState(false);

  const [duplicateCandidate, setDuplicateCandidate] = useState<{
    existing: CountedItem;
    pendingName: string;
    pendingShelf: string;
    pendingCategory: string;
    pendingExpiry: string;
    pendingBatch: string;
    pendingImageUrl?: string;
    addQty: number;
    learnedCatalog?: CatalogItem;
  } | null>(null);

  const [recordSessionFilter, setRecordSessionFilter] = useState<string>(
    () => activeSession?.id || 'ALL'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [scopeFilter, setScopeFilter] = useState<
    { type: 'all' } | { type: 'mine' } | { type: 'user'; userName: string }
  >(canViewAllUsers ? { type: 'all' } : { type: 'mine' });
  const [searchQuery, setSearchQuery] = useState('');

  const liveAccount = useMemo(
    () => teamAccounts.find((a) => a.id === currentUser.id),
    [teamAccounts, currentUser.id]
  );

  const canCounterUploadExcel = isOwner
    ? perms.canUploadExcel
    : isCounter
      ? Boolean(
          activeSession?.userUploadExcelMap?.[currentUser.id] ??
            liveAccount?.permissions?.canUploadExcel ??
            currentUser.permissions?.canUploadExcel ??
            liveAccount?.canUploadExcel ??
            currentUser.canUploadExcel ??
            false
        )
      : perms.canUploadExcel;

  const { locationMode: userLocationMode, shelves: userAssignedShelves } = useMemo(
    () => resolveUserAssignedShelves(currentUser, activeSession, teamAccounts),
    [currentUser, activeSession, teamAccounts]
  );

  const hasRestrictedShelves =
    isCounter && userLocationMode === 'restricted' && userAssignedShelves.length > 0;

  const dedicatedDataset = useMemo(
    () => (isCounter ? resolveUserDedicatedStock(currentUser, userSystemStocks) : null),
    [isCounter, currentUser, userSystemStocks]
  );
  const hasDedicatedExcel = Boolean(dedicatedDataset && dedicatedDataset.items.length > 0);

  const latestExcelUploadedAt = Math.max(
    dedicatedDataset?.uploadedAtMs || 0,
    systemUploadedAtMs || 0
  );
  const batchCutoffMs = isCounter ? lastCompletedAt : null;
  const isAwaitingNewExcel =
    isCounter &&
    lastCompletedAt !== null &&
    latestExcelUploadedAt <= lastCompletedAt;

  // Auto-focus barcode input for rapid external scanner / one-handed mobile entry
  useEffect(() => {
    if (
      !activeSession ||
      isArchived ||
      isAwaitingNewExcel ||
      !canCount ||
      lookup.mode !== 'idle' ||
      cameraOpen ||
      showCompleteConfirmModal ||
      Boolean(duplicateCandidate) ||
      Boolean(previewImageUrl)
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      barcodeInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [
    activeSession,
    isArchived,
    isAwaitingNewExcel,
    canCount,
    lookup.mode,
    cameraOpen,
    showCompleteConfirmModal,
    duplicateCandidate,
    previewImageUrl,
  ]);

  useEffect(() => {
    if (!showCompleteConfirmModal && !previewImageUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewImageUrl) setPreviewImageUrl(null);
        else if (showCompleteConfirmModal && !isSubmittingStocktake) {
          setShowCompleteConfirmModal(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCompleteConfirmModal, isSubmittingStocktake, previewImageUrl]);

  const resolvedConcreteBins = useMemo(() => {
    if (!hasRestrictedShelves) return [] as string[];
    const baseItems =
      hasDedicatedExcel && dedicatedDataset ? dedicatedDataset.items : systemStock;
    return extractConcreteBinsForScope(userAssignedShelves, baseItems);
  }, [
    hasRestrictedShelves,
    hasDedicatedExcel,
    dedicatedDataset,
    systemStock,
    userAssignedShelves,
  ]);

  const [selectedAssignedShelf, setSelectedAssignedShelf] = useState<string>('');

  useEffect(() => {
    if (!hasRestrictedShelves || resolvedConcreteBins.length === 0) {
      setSelectedAssignedShelf('');
      return;
    }
    setSelectedAssignedShelf((prev) =>
      prev && resolvedConcreteBins.includes(prev) ? prev : resolvedConcreteBins[0]
    );
  }, [hasRestrictedShelves, resolvedConcreteBins, activeSession?.id]);

  const activeAssignedShelf = hasRestrictedShelves
    ? selectedAssignedShelf || resolvedConcreteBins[0] || ''
    : '';

  useEffect(() => {
    setEntryCategory(activeSession?.defaultCategory || 'other');
    setLookup({ mode: 'idle' });
    setBarcodeInput('');
    setDedicatedSearch('');
    setDedicatedShelfFilter('ALL');
    setDedicatedStatusFilter('all');
    setHierarchyFilter(EMPTY_TRAX_HIERARCHY_FILTER);
    setDedicatedDraftQty({});
    setNoteDraftByKey({});
    setShowAddChecklistForm(false);
    setNewChecklistBarcode('');
    setNewChecklistName('');
    setNewChecklistQty(1);
    setNewChecklistImageUrl('');
    setEntryImageUrl('');
    setPreviewImageUrl(null);
    setConfirmClearRecords(false);
    setShowCompleteConfirmModal(false);
    setChecklistPage(1);
    setRecordsPage(1);
    setLastCompletedAt(
      isCounter && activeSession?.id
        ? loadBatchCompletedAt(activeSession.id, currentUser.id)
        : null
    );
    if (activeSession?.id) {
      setRecordSessionFilter(activeSession.id);
    }
  }, [activeSession?.id, activeSession?.defaultCategory, isCounter, currentUser.id]);

  useEffect(() => {
    if (lookup.mode === 'idle') {
      setEntryShelf(activeAssignedShelf);
    }
  }, [activeAssignedShelf, lookup.mode]);

  const mergedOwnerSystemStock = useMemo(
    () =>
      canViewAllUsers ? mergeSessionSystemStocks(systemStock, userSystemStocks) : [],
    [canViewAllUsers, systemStock, userSystemStocks]
  );

  const effectiveSystemStockSource = useMemo(() => {
    if (canViewAllUsers) return mergedOwnerSystemStock;
    if (hasDedicatedExcel && dedicatedDataset) return dedicatedDataset.items;
    if (isCounter && hasRestrictedShelves && userAssignedShelves.length > 0) {
      return systemStock.filter((it) =>
        matchesAssignedHierarchyScope(it, userAssignedShelves)
      );
    }
    return systemStock;
  }, [
    canViewAllUsers,
    mergedOwnerSystemStock,
    hasDedicatedExcel,
    dedicatedDataset,
    isCounter,
    hasRestrictedShelves,
    userAssignedShelves,
    systemStock,
  ]);

  useEffect(() => {
    setDedicatedShelfFilter('ALL');
  }, [
    isOwner,
    hasDedicatedExcel,
    dedicatedDataset?.fileName,
    activeSession?.id,
  ]);

  // Index pre-stocktake Excel items (or user's dedicated Excel items) by barcode
  const preStockMap = useMemo(() => {
    const map = new Map<string, SystemStockItem[]>();
    for (const s of effectiveSystemStockSource) {
      const code = s.barcode.trim();
      if (!code) continue;
      const arr = map.get(code);
      if (arr) arr.push(s);
      else map.set(code, [s]);
    }
    return map;
  }, [effectiveSystemStockSource]);

  const performLookup = async (rawCode: string, fromCamera = false) => {
    if (!activeSession || isArchived || isAwaitingNewExcel || !canCount) return;
    const parsed = parseGs1Barcode(rawCode);
    const candidates = expandBarcodeCandidates(parsed.barcode || rawCode);
    const primaryCode = candidates[0] ?? rawCode.trim();
    if (!primaryCode) return;

    // 1. Check uploaded Pre-Stocktake Excel (or user's dedicated Excel) by batch/barcode, pn, or sn
    let preMatches: SystemStockItem[] = [];
    for (const candidate of candidates) {
      const hit = preStockMap.get(candidate);
      if (hit && hit.length > 0) {
        preMatches = hit;
        break;
      }
    }
    if (preMatches.length === 0) {
      const codeLower = primaryCode.toLowerCase();
      const pnOrSnHits = effectiveSystemStockSource.filter(
        (s) =>
          (s.pn && s.pn.trim().toLowerCase() === codeLower) ||
          (s.sn && s.sn.trim().toLowerCase() === codeLower)
      );
      if (pnOrSnHits.length > 0) {
        preMatches = pnOrSnHits;
      }
    }

    // 2. Also check IndexedDB Catalog (skipped if counter has a dedicated user Excel file)
    const catalogHit = hasDedicatedExcel ? null : await getCatalogItemByBarcode(primaryCode);
    const catalogName = catalogHit
      ? locale === 'ar'
        ? catalogHit.nameAr || catalogHit.nameEn
        : catalogHit.nameEn || catalogHit.nameAr
      : '';
    const resolvedCategory =
      preMatches[0]?.category ||
      catalogHit?.category ||
      activeSession.defaultCategory ||
      'other';

    const assignedShelfSet = new Set(
      userAssignedShelves.map((s) => s.trim().toLowerCase()).filter(Boolean)
    );
    const scopedPreMatches =
      hasRestrictedShelves && preMatches.length > 0
        ? preMatches.filter((m) =>
            assignedShelfSet.has((m.shelf || '').trim().toLowerCase())
          )
        : preMatches;

    setEntryQty(1);
    setEntryExpiry(parsed.expiryDate || '');
    setEntryCategory(resolvedCategory);

    if (preMatches.length > 0 && hasRestrictedShelves && scopedPreMatches.length === 0) {
      playScanBeep();
      const itemName = preMatches[0].name || catalogName || '';
      setEntryName(itemName);
      setEntryShelf(activeAssignedShelf);
      setEntryImageUrl(sanitizeItemImageUrl(preMatches[0].imageUrl || catalogHit?.imageUrl));
      setLookup({
        mode: 'single',
        barcode: preMatches[0].barcode,
        name: itemName,
        shelf: activeAssignedShelf,
        category: resolvedCategory,
        systemQty: null,
        fromPreStock: false,
        expiryDate: parsed.expiryDate || '',
        batchNumber: parsed.batchNumber || '',
      });
      if (fromCamera) {
        setLastCameraFeedback(
          `${itemName || preMatches[0].barcode}${
            activeAssignedShelf ? ` · ${activeAssignedShelf}` : ''
          }`
        );
        setCameraOpen(false);
      }
      return;
    }

    if (scopedPreMatches.length === 1) {
      playScanBeep();
      const hit = scopedPreMatches[0];
      const itemName = hit.name || catalogName || '';
      const shelfVal = hasRestrictedShelves
        ? hit.shelf || activeAssignedShelf
        : hit.shelf || catalogHit?.shelf || '';
      setEntryName(itemName);
      setEntryShelf(shelfVal);
      setEntryImageUrl(sanitizeItemImageUrl(hit.imageUrl || catalogHit?.imageUrl));
      setLookup({
        mode: 'single',
        barcode: hit.barcode,
        name: itemName,
        shelf: shelfVal,
        category: resolvedCategory,
        systemQty: hit.systemQty,
        fromPreStock: true,
        expiryDate: parsed.expiryDate || '',
        batchNumber: parsed.batchNumber || '',
      });
      if (fromCamera) {
        setLastCameraFeedback(`${itemName || hit.barcode}${shelfVal ? ` · ${shelfVal}` : ''}`);
        setCameraOpen(false);
      }
      return;
    }

    if (scopedPreMatches.length > 1) {
      playScanBeep();
      setEntryName(scopedPreMatches[0].name || catalogName || '');
      setEntryShelf(hasRestrictedShelves ? activeAssignedShelf : '');
      setEntryImageUrl(
        sanitizeItemImageUrl(
          scopedPreMatches.find((m) => m.imageUrl)?.imageUrl || catalogHit?.imageUrl
        )
      );
      setLookup({
        mode: 'multi',
        barcode: scopedPreMatches[0].barcode,
        matches: scopedPreMatches,
        selected: null,
        category: resolvedCategory,
        expiryDate: parsed.expiryDate || '',
        batchNumber: parsed.batchNumber || '',
      });
      if (fromCamera) {
        setLastCameraFeedback(
          `${scopedPreMatches[0].name || scopedPreMatches[0].barcode} (${scopedPreMatches.length})`
        );
        setCameraOpen(false);
      }
      return;
    }

    if (catalogHit) {
      playScanBeep();
      const shelfVal = hasRestrictedShelves ? activeAssignedShelf : catalogHit.shelf || '';
      setEntryName(catalogName);
      setEntryShelf(shelfVal);
      setEntryImageUrl(sanitizeItemImageUrl(catalogHit.imageUrl));
      setLookup({
        mode: 'single',
        barcode: catalogHit.barcode,
        name: catalogName,
        shelf: shelfVal,
        category: resolvedCategory,
        systemQty: null,
        fromPreStock: false,
        expiryDate: parsed.expiryDate || '',
        batchNumber: parsed.batchNumber || '',
      });
      if (fromCamera) {
        setLastCameraFeedback(`${catalogName}${shelfVal ? ` · ${shelfVal}` : ''}`);
        setCameraOpen(false);
      }
      return;
    }

    // Name / PN / SN / Location search fallback when user types text instead of exact barcode
    const trimmedRaw = rawCode.trim();
    if (trimmedRaw.length >= 2 && !/^\d+$/.test(trimmedRaw)) {
      const qLower = trimmedRaw.toLowerCase();
      const sysByName = effectiveSystemStockSource.filter(
        (s) =>
          s.name.toLowerCase().includes(qLower) ||
          (s.pn || '').toLowerCase().includes(qLower) ||
          (s.sn || '').toLowerCase().includes(qLower) ||
          (s.shelf || '').toLowerCase().includes(qLower) ||
          (s.traxLocation || '').toLowerCase().includes(qLower) ||
          (s.actualLocation || '').toLowerCase().includes(qLower)
      );
      const scopedSysByName =
        hasRestrictedShelves && sysByName.length > 0
          ? sysByName.filter((s) =>
              assignedShelfSet.has((s.shelf || '').trim().toLowerCase())
            )
          : sysByName;

      if (sysByName.length > 0 && hasRestrictedShelves && scopedSysByName.length === 0) {
        const hit = sysByName[0];
        playScanBeep();
        setEntryName(hit.name);
        setEntryShelf(activeAssignedShelf);
        setEntryCategory(hit.category || activeSession.defaultCategory || 'other');
        setEntryImageUrl(sanitizeItemImageUrl(hit.imageUrl));
        setLookup({
          mode: 'single',
          barcode: hit.barcode,
          name: hit.name,
          shelf: activeAssignedShelf,
          category: hit.category || activeSession.defaultCategory || 'other',
          systemQty: null,
          fromPreStock: false,
          expiryDate: '',
          batchNumber: '',
        });
        return;
      }

      if (scopedSysByName.length === 1) {
        const hit = scopedSysByName[0];
        const shelfVal = hasRestrictedShelves
          ? hit.shelf || activeAssignedShelf
          : hit.shelf;
        playScanBeep();
        setEntryName(hit.name);
        setEntryShelf(shelfVal);
        setEntryCategory(hit.category || activeSession.defaultCategory || 'other');
        setEntryImageUrl(sanitizeItemImageUrl(hit.imageUrl));
        setLookup({
          mode: 'single',
          barcode: hit.barcode,
          name: hit.name,
          shelf: shelfVal,
          category: hit.category || activeSession.defaultCategory || 'other',
          systemQty: hit.systemQty,
          fromPreStock: true,
          expiryDate: '',
          batchNumber: '',
        });
        return;
      }
      if (scopedSysByName.length > 1) {
        const firstBarcode = scopedSysByName[0].barcode;
        const sameBarcodeHits = scopedSysByName.filter((s) => s.barcode === firstBarcode);
        if (sameBarcodeHits.length > 1) {
          playScanBeep();
          setEntryName(sameBarcodeHits[0].name);
          setEntryShelf(hasRestrictedShelves ? activeAssignedShelf : '');
          setEntryImageUrl(
            sanitizeItemImageUrl(sameBarcodeHits.find((m) => m.imageUrl)?.imageUrl)
          );
          setLookup({
            mode: 'multi',
            barcode: firstBarcode,
            matches: sameBarcodeHits,
            selected: null,
            category:
              sameBarcodeHits[0].category || activeSession.defaultCategory || 'other',
            expiryDate: '',
            batchNumber: '',
          });
          return;
        }
      }

      if (!hasDedicatedExcel) {
        const allCat = await getAllCatalogItems();
        const catHits = searchCatalogInMemory(allCat, trimmedRaw, 1);
        if (catHits.length > 0) {
          const hit = catHits[0];
          const hitName =
            locale === 'ar' ? hit.nameAr || hit.nameEn : hit.nameEn || hit.nameAr;
          const shelfVal = hasRestrictedShelves ? activeAssignedShelf : hit.shelf || '';
          playScanBeep();
          setEntryName(hitName);
          setEntryShelf(shelfVal);
          setEntryCategory(hit.category || activeSession.defaultCategory || 'other');
          setEntryImageUrl(sanitizeItemImageUrl(hit.imageUrl));
          setLookup({
            mode: 'single',
            barcode: hit.barcode,
            name: hitName,
            shelf: shelfVal,
            category: hit.category || activeSession.defaultCategory || 'other',
            systemQty: null,
            fromPreStock: false,
            expiryDate: '',
            batchNumber: '',
          });
          return;
        }
      }
    }

    // Unknown item
    playDuplicateBeep();
    setEntryName('');
    setEntryShelf(hasRestrictedShelves ? activeAssignedShelf : '');
    const countedImgMatch = countedItems.find(
      (c) => c.barcode.trim() === primaryCode.trim() && sanitizeItemImageUrl(c.imageUrl)
    );
    setEntryImageUrl(sanitizeItemImageUrl(countedImgMatch?.imageUrl));
    setLookup({
      mode: 'unknown',
      barcode: primaryCode,
      expiryDate: parsed.expiryDate || '',
      batchNumber: parsed.batchNumber || '',
    });
    if (fromCamera) {
      setLastCameraFeedback(`${primaryCode} — ${qc.unknownItemTitle}`);
      setCameraOpen(false);
    }
  };

  // Global keyboard-wedge PDA laser scanner support
  const lookupRef = useRef(performLookup);
  lookupRef.current = performLookup;

  useEffect(() => {
    let buffer = '';
    let lastTime = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        cameraOpen ||
        duplicateCandidate ||
        !activeSession ||
        isArchived ||
        isAwaitingNewExcel ||
        !canCount ||
        showCompleteConfirmModal
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const now = Date.now();
      if (now - lastTime > 120) buffer = '';
      lastTime = now;

      if (e.key === 'Enter') {
        if (buffer.trim().length >= 4) {
          e.preventDefault();
          const code = buffer.trim();
          buffer = '';
          setBarcodeInput(code);
          void lookupRef.current(code, false);
        } else {
          buffer = '';
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cameraOpen,
    duplicateCandidate,
    activeSession,
    isArchived,
    isAwaitingNewExcel,
    canCount,
    showCompleteConfirmModal,
  ]);

  const handleUploadPreStock = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const items = await parseSystemStockExcel(file);
      if (items.length === 0) {
        onNotify(
          locale === 'ar' ? 'الملف فارغ أو لا يحتوي على باركود.' : 'File has no valid rows.',
          'error'
        );
        return;
      }
      onUploadSystemStock(items, file.name);
      onNotify(qc.preStockBannerTitle(items.length, file.name), 'success');
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر قراءة ملف Excel.' : 'Failed to read Excel file.',
        'error'
      );
    }
  };

  const handleUploadMyExcel = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadMySystemStock) return;
    try {
      const items = await parseSystemStockExcel(file);
      if (items.length === 0) {
        onNotify(
          locale === 'ar' ? 'الملف فارغ أو لا يحتوي على باركود.' : 'File has no valid rows.',
          'error'
        );
        return;
      }
      onUploadMySystemStock(items, file.name);
      setDedicatedSearch('');
      setDedicatedShelfFilter('ALL');
      setDedicatedStatusFilter('all');
      setDedicatedDraftQty({});
      onNotify(qc.myExcelLoadedTitle(items.length, file.name), 'success');
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر قراءة ملف Excel.' : 'Failed to read Excel file.',
        'error'
      );
    }
  };

  const handleBarcodeFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!barcodeInput.trim()) return;
    void performLookup(barcodeInput, false);
  };

  const handlePickCompressedImage = async (
    file: File | undefined,
    onSuccess: (dataUrl: string) => void
  ) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      onSuccess(dataUrl);
    } catch {
      onNotify(strings.picture.compressError, 'error');
    }
  };

  const canSaveActiveLookup =
    lookup.mode === 'single' ||
    (lookup.mode === 'multi' && lookup.selected !== null) ||
    lookup.mode === 'unknown';

  const handleSaveCount = (e: FormEvent) => {
    e.preventDefault();
    if (!activeSession || isArchived || !canCount || !canSaveActiveLookup) return;

    const barcode =
      lookup.mode === 'multi' && lookup.selected
        ? lookup.selected.barcode
        : lookup.barcode;
    const finalName =
      lookup.mode === 'multi' && lookup.selected
        ? lookup.selected.name || entryName.trim()
        : entryName.trim() || (lookup.mode === 'single' ? lookup.name : '');
    const rawShelf =
      lookup.mode === 'multi' && lookup.selected
        ? lookup.selected.shelf
        : entryShelf.trim();
    const finalShelf = hasRestrictedShelves ? rawShelf || activeAssignedShelf : rawShelf;
    const finalExpiry = entryExpiry.trim();
    const finalBatch = lookup.batchNumber || '';
    const finalImageUrl = sanitizeItemImageUrl(entryImageUrl);
    const qty = Math.max(0, Math.round(Number(entryQty) || 0));

    if (activeSession.requireExpiryDate && !finalExpiry) {
      onNotify(
        locale === 'ar' ? 'يرجى إدخال تاريخ الانتهاء.' : 'Expiry date is required.',
        'error'
      );
      return;
    }

    if (
      lookup.mode === 'unknown' &&
      activeSession.unknownItemMode === 'prompt-name' &&
      !finalName
    ) {
      onNotify(
        locale === 'ar' ? 'يرجى إدخال اسم الصنف.' : 'Please enter item name.',
        'error'
      );
      return;
    }

    const learnedCatalog: CatalogItem | undefined =
      lookup.mode === 'unknown' && finalName && !hasDedicatedExcel
        ? {
            barcode,
            nameAr: finalName,
            nameEn: finalName,
            category: entryCategory || activeSession.defaultCategory || 'other',
            shelf: finalShelf,
            ...(finalImageUrl ? { imageUrl: finalImageUrl } : {}),
            source: 'learned',
            updatedAt: Date.now(),
          }
        : undefined;

    if (
      finalImageUrl &&
      onUpdateSystemItemImage &&
      ((lookup.mode === 'single' && lookup.fromPreStock) || lookup.mode === 'multi')
    ) {
      onUpdateSystemItemImage(barcode, finalShelf, finalImageUrl);
    }

    // Check duplicate strictly within the current user's active round counted items
    const shelfKey = finalShelf.trim().toLowerCase();
    const existing = countedItems.find(
      (item) =>
        (!batchCutoffMs || item.updatedAt > batchCutoffMs) &&
        (item.countedById === currentUser.id ||
          item.countedByName.trim().toLowerCase() ===
            currentUser.name.trim().toLowerCase()) &&
        item.barcode.trim() === barcode.trim() &&
        (item.shelf || '').trim().toLowerCase() === shelfKey &&
        (item.expiryDate || '') === finalExpiry
    );

    if (existing) {
      playDuplicateBeep();
      setDuplicateCandidate({
        existing,
        pendingName: finalName || existing.name,
        pendingShelf: finalShelf || existing.shelf || '',
        pendingCategory: entryCategory || existing.category,
        pendingExpiry: finalExpiry,
        pendingBatch: finalBatch,
        pendingImageUrl: finalImageUrl,
        addQty: qty,
        learnedCatalog,
      });
      return;
    }

    const savedItem: CountedItem = {
      id: `item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      sessionId: activeSession.id,
      storeName: activeSession.clientName,
      barcode,
      name: finalName,
      category: entryCategory || activeSession.defaultCategory || 'other',
      shelf: finalShelf,
      expiryDate: finalExpiry,
      batchNumber: finalBatch,
      quantity: qty,
      countedById: currentUser.id,
      countedByName: currentUser.name,
      deviceUid: currentUser.authUid || currentUser.id,
      userBreakdown: { [currentUser.name]: qty },
      imageUrl: finalImageUrl,
      updatedAt: Date.now(),
    };

    onUpsertCountedItem(savedItem, learnedCatalog);
    onNotify(qc.savedToast(finalName || barcode, qty), 'success');
    resetAfterSave();
  };

  const resetAfterSave = () => {
    setLookup({ mode: 'idle' });
    setBarcodeInput('');
    setEntryName('');
    setEntryShelf(activeAssignedShelf || '');
    setEntryExpiry('');
    setEntryQty(1);
    setEntryImageUrl('');
    barcodeInputRef.current?.focus();
  };

  const handleConfirmDuplicateAdd = (addQty: number) => {
    if (!duplicateCandidate) return;
    const { existing, pendingName, pendingShelf, pendingImageUrl, learnedCatalog } =
      duplicateCandidate;
    const nextQty = existing.quantity + addQty;
    const prevUserQty = existing.userBreakdown?.[currentUser.name] || 0;
    const updated: CountedItem = {
      ...existing,
      storeName: activeSession?.clientName || existing.storeName || '',
      name: pendingName || existing.name,
      shelf: pendingShelf || existing.shelf || '',
      imageUrl: sanitizeItemImageUrl(pendingImageUrl || existing.imageUrl),
      quantity: nextQty,
      countedById: currentUser.id,
      countedByName: currentUser.name,
      userBreakdown: {
        ...(existing.userBreakdown || {}),
        [currentUser.name]: prevUserQty + addQty,
      },
      updatedAt: Date.now(),
    };

    onUpsertCountedItem(updated, learnedCatalog);
    onNotify(qc.savedToast(updated.name || updated.barcode, nextQty), 'success');
    setDuplicateCandidate(null);
    resetAfterSave();
  };

  const itemBelongsToUserName = (item: CountedItem, targetName: string): boolean => {
    const targetLower = targetName.trim().toLowerCase();
    if (!targetLower) return false;
    if (item.countedByName.trim().toLowerCase() === targetLower) return true;
    const breakdown = item.userBreakdown || {};
    return Object.entries(breakdown).some(
      ([u, q]) => u.trim().toLowerCase() === targetLower && (q > 0 || item.quantity === 0)
    );
  };

  const getUserQtyForItem = (item: CountedItem, targetName: string): number => {
    const targetLower = targetName.trim().toLowerCase();
    const breakdown = item.userBreakdown || {};
    const hit = Object.entries(breakdown).find(
      ([u, q]) =>
        u.trim().toLowerCase() === targetLower && (q > 0 || item.quantity === 0)
    );
    if (hit) return hit[1];
    return item.quantity;
  };

  const handleRowQuantityChange = (
    item: CountedItem,
    nextQty: number,
    filterUser?: string
  ) => {
    if (!canEditCounts) return;
    const safeQty = Math.max(0, Math.round(Number(nextQty) || 0));
    const currentBreakdown = { ...(item.userBreakdown || {}) };
    const entries = Object.entries(currentBreakdown).filter(([, q]) => q > 0);

    if (filterUser) {
      const targetLower = filterUser.trim().toLowerCase();
      const existingKey =
        Object.keys(currentBreakdown).find(
          (k) => k.trim().toLowerCase() === targetLower
        ) || filterUser;
      currentBreakdown[existingKey] = safeQty;
      const nextTotal =
        entries.length <= 1
          ? safeQty
          : Object.values(currentBreakdown).reduce(
              (sum, q) => sum + (q > 0 ? q : 0),
              0
            );
      onUpsertCountedItem({
        ...item,
        quantity: Math.max(0, nextTotal),
        userBreakdown: currentBreakdown,
        updatedAt: Date.now(),
      });
      return;
    }

    if (entries.length <= 1) {
      const onlyKey = entries[0]?.[0] || item.countedByName;
      onUpsertCountedItem({
        ...item,
        quantity: safeQty,
        userBreakdown: { [onlyKey]: safeQty },
        updatedAt: Date.now(),
      });
      return;
    }

    onUpsertCountedItem({
      ...item,
      quantity: safeQty,
      updatedAt: Date.now(),
    });
  };

  const handleSaveDedicatedRow = (
    sysRow: SystemStockItem,
    qty: number,
    existingItem: CountedItem | undefined
  ) => {
    if (!activeSession || isArchived || !canCount) return;
    if (existingItem && !canEditCounts) return;
    const safeQty = Math.max(0, Math.round(Number(qty) || 0));
    const effectiveShelf =
      (sysRow.shelf || '').trim() || (hasRestrictedShelves ? activeAssignedShelf : '');
    const rowKey = `${sysRow.barcode.trim()}::${effectiveShelf.replace(/\s+/g, ' ').toLowerCase()}`;

    if (existingItem) {
      const nextBreakdown = {
        ...(existingItem.userBreakdown || {}),
        [currentUser.name]: safeQty,
      };
      onUpsertCountedItem({
        ...existingItem,
        storeName: activeSession.clientName,
        name: sysRow.name || existingItem.name,
        shelf: effectiveShelf || existingItem.shelf || '',
        imageUrl: sanitizeItemImageUrl(existingItem.imageUrl || sysRow.imageUrl),
        quantity: safeQty,
        countedById: currentUser.id,
        countedByName: currentUser.name,
        userBreakdown: nextBreakdown,
        updatedAt: Date.now(),
      });
    } else {
      const created: CountedItem = {
        id: `item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        sessionId: activeSession.id,
        storeName: activeSession.clientName,
        barcode: sysRow.barcode.trim(),
        name: sysRow.name || '',
        category: sysRow.category || activeSession.defaultCategory || 'other',
        shelf: effectiveShelf,
        expiryDate: '',
        batchNumber: '',
        quantity: safeQty,
        countedById: currentUser.id,
        countedByName: currentUser.name,
        deviceUid: currentUser.authUid || currentUser.id,
        userBreakdown: { [currentUser.name]: safeQty },
        imageUrl: sanitizeItemImageUrl(sysRow.imageUrl),
        updatedAt: Date.now(),
      };
      onUpsertCountedItem(created);
    }
    setDedicatedDraftQty((prev) => ({ ...prev, [rowKey]: String(safeQty) }));
    onNotify(qc.savedToast(sysRow.name || sysRow.barcode, safeQty), 'success');
  };

  const handleChecklistRowImage = (
    row: {
      item: SystemStockItem;
      effectiveShelf: string;
      matchedItem?: CountedItem;
      isExtraAdded: boolean;
    },
    imageUrl: string
  ) => {
    if (!activeSession || isArchived || !canCount) return;
    const clean = sanitizeItemImageUrl(imageUrl);
    if (row.matchedItem) {
      if (!canEditCounts) return;
      onUpsertCountedItem({
        ...row.matchedItem,
        imageUrl: clean,
        updatedAt: Date.now(),
      });
    }
    if (!row.isExtraAdded) {
      onUpdateSystemItemImage?.(row.item.barcode, row.effectiveShelf, clean);
    }
    onNotify(strings.picture.updatedToast, 'success');
  };

  const commitChecklistRowNote = (rowKey: string, existingNote: string) => {
    if (!activeSession || isArchived || !onUpsertComparisonReview) return;
    if (!Object.prototype.hasOwnProperty.call(noteDraftByKey, rowKey)) return;
    const nextNotes = (noteDraftByKey[rowKey] ?? '').trim();
    setNoteDraftByKey((prev) => {
      const copy = { ...prev };
      delete copy[rowKey];
      return copy;
    });
    if (nextNotes === existingNote.trim()) return;
    const existingRev = sessionReviews[rowKey];
    onUpsertComparisonReview({
      rowKey,
      sessionId: activeSession.id,
      matched: Boolean(existingRev?.matched),
      matchedByName: existingRev?.matchedByName || '',
      matchedAt: existingRev?.matchedAt,
      notes: nextNotes,
      updatedAt: Date.now(),
    });
  };

  const sessionExcelChecklist = useMemo(() => {
    const rawItems: SystemStockItem[] =
      isAwaitingNewExcel || (!canCount && !isOwner && !isSupervisor)
        ? []
        : isOwner
          ? mergedOwnerSystemStock
          : isSupervisor
            ? mergedOwnerSystemStock
            : hasDedicatedExcel && dedicatedDataset
              ? dedicatedDataset.items
              : systemStock;

    const normShelf = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
    const myNameLower = currentUser.name.trim().toLowerCase();

    // Strictly enforce hierarchical scope restriction (Actual Category -> Actual Location -> Trax location -> bin)
    let sourceItems = rawItems;
    if (isCounter && !hasDedicatedExcel && hasRestrictedShelves && userAssignedShelves.length > 0) {
      sourceItems = rawItems.filter((it) =>
        matchesAssignedHierarchyScope(it, userAssignedShelves)
      );
    }

    const myMatchedByKey = new Map<string, CountedItem>();
    const myCountedList: CountedItem[] = [];
    const teamTotalByKey = new Map<string, number>();

    for (const c of countedItems) {
      if (batchCutoffMs && c.updatedAt <= batchCutoffMs) continue;
      const k = `${c.barcode.trim()}::${normShelf(c.shelf || '')}`;
      if (canViewAllUsers) {
        teamTotalByKey.set(k, (teamTotalByKey.get(k) || 0) + (Number(c.quantity) || 0));
      }
      const isMine =
        c.countedById === currentUser.id ||
        c.countedByName.trim().toLowerCase() === myNameLower ||
        Object.entries(c.userBreakdown || {}).some(
          ([u, q]) => u.trim().toLowerCase() === myNameLower && (q > 0 || c.quantity === 0)
        );
      if (!isMine) continue;
      myCountedList.push(c);
      if (!myMatchedByKey.has(k)) {
        myMatchedByKey.set(k, c);
      }
    }

    const matchedItemIds = new Set<string>();
    const allMapped = sourceItems.map((it) => {
      const effectiveShelf =
        (it.shelf || '').trim() || (hasRestrictedShelves ? activeAssignedShelf : '');
      const key = `${it.barcode.trim()}::${normShelf(effectiveShelf)}`;
      const fallbackKey = `${it.barcode.trim()}::${normShelf(it.shelf || '')}`;
      const matchedItem = myMatchedByKey.get(key) || myMatchedByKey.get(fallbackKey);
      if (matchedItem) matchedItemIds.add(matchedItem.id);
      const savedQty = matchedItem ? getUserQtyForItem(matchedItem, currentUser.name) : null;
      const teamTotalQty = canViewAllUsers
        ? (teamTotalByKey.get(key) ?? teamTotalByKey.get(fallbackKey) ?? 0)
        : 0;
      return {
        key,
        item: it,
        effectiveShelf,
        matchedItem,
        savedQty,
        teamTotalQty,
        isExtraAdded: false,
      };
    });

    // Include counter-added or manually scanned items not present in the uploaded Excel list
    if (isCounter && !isAwaitingNewExcel) {
      for (const c of myCountedList) {
        if (matchedItemIds.has(c.id)) continue;
        const effectiveShelf = (c.shelf || '').trim();
        const extraKey = `extra_${c.id}`;
        const savedQty = getUserQtyForItem(c, currentUser.name);
        allMapped.unshift({
          key: extraKey,
          item: {
            barcode: c.barcode,
            name: c.name || qc.unnamedItem,
            shelf: effectiveShelf,
            category: c.category || 'other',
            systemQty: 0,
            ...(c.imageUrl ? { imageUrl: c.imageUrl } : {}),
          },
          effectiveShelf,
          matchedItem: c,
          savedQty,
          teamTotalQty: 0,
          isExtraAdded: true,
        });
      }
    }

    if (allMapped.length === 0) {
      return {
        mode: 'none' as 'none' | 'dedicated' | 'session' | 'owner',
        fileName: '',
        totalCount: 0,
        countedCount: 0,
        shelves: [] as string[],
        allRows: [] as Array<{
          key: string;
          item: SystemStockItem;
          effectiveShelf: string;
          matchedItem?: CountedItem;
          savedQty: number | null;
          teamTotalQty: number;
          isExtraAdded: boolean;
        }>,
        rows: [] as Array<{
          key: string;
          item: SystemStockItem;
          effectiveShelf: string;
          matchedItem?: CountedItem;
          savedQty: number | null;
          teamTotalQty: number;
          isExtraAdded: boolean;
        }>,
      };
    }

    const shelves = extractUniqueShelves(allMapped.map((r) => ({ ...r.item, shelf: r.effectiveShelf })));
    const countedCount = allMapped.filter((r) => r.matchedItem !== undefined).length;
    const qLower = dedicatedSearch.trim().toLowerCase();

    const filteredRows = allMapped.filter((r) => {
      if (!matchesTraxHierarchy({ ...r.item, shelf: r.effectiveShelf }, hierarchyFilter)) {
        return false;
      }
      if (
        dedicatedShelfFilter !== 'ALL' &&
        normShelf(r.effectiveShelf || '') !== normShelf(dedicatedShelfFilter)
      ) {
        return false;
      }
      if (dedicatedStatusFilter === 'pending' && r.matchedItem !== undefined) return false;
      if (dedicatedStatusFilter === 'counted' && r.matchedItem === undefined) return false;
      if (!qLower) return true;
      const revNote = sessionReviews[r.key]?.notes || r.item.note || '';
      return (
        r.item.barcode.toLowerCase().includes(qLower) ||
        r.item.name.toLowerCase().includes(qLower) ||
        (r.item.pn || '').toLowerCase().includes(qLower) ||
        (r.item.sn || '').toLowerCase().includes(qLower) ||
        (r.effectiveShelf || '').toLowerCase().includes(qLower) ||
        (r.item.traxLocation || '').toLowerCase().includes(qLower) ||
        (r.item.actualLocation || '').toLowerCase().includes(qLower) ||
        (r.item.actualCategory || '').toLowerCase().includes(qLower) ||
        (r.item.traxCategory || '').toLowerCase().includes(qLower) ||
        revNote.toLowerCase().includes(qLower)
      );
    });

    const userFilesLabel = Object.values(userSystemStocks)
      .map((ds) => ds.fileName)
      .filter(Boolean)
      .join('، ');
    const resolvedFileName = isOwner
      ? systemFileName || userFilesLabel
      : hasDedicatedExcel && dedicatedDataset
        ? dedicatedDataset.fileName
        : systemFileName;

    return {
      mode: canViewAllUsers
        ? ('owner' as const)
        : hasDedicatedExcel
          ? ('dedicated' as const)
          : ('session' as const),
      fileName: resolvedFileName,
      totalCount: allMapped.length,
      countedCount,
      shelves,
      allRows: allMapped,
      rows: filteredRows,
    };
  }, [
    isAwaitingNewExcel,
    canCount,
    isOwner,
    isSupervisor,
    isCounter,
    canViewAllUsers,
    mergedOwnerSystemStock,
    hasDedicatedExcel,
    dedicatedDataset,
    systemStock,
    systemFileName,
    userSystemStocks,
    currentUser.id,
    currentUser.name,
    userAssignedShelves,
    hasRestrictedShelves,
    activeAssignedShelf,
    countedItems,
    batchCutoffMs,
    dedicatedSearch,
    dedicatedShelfFilter,
    dedicatedStatusFilter,
    hierarchyFilter,
    sessionReviews,
    qc.unnamedItem,
  ]);

  const totalChecklistPages = Math.max(
    1,
    Math.ceil(sessionExcelChecklist.rows.length / ITEMS_PER_PAGE)
  );
  const safeChecklistPage = Math.min(checklistPage, totalChecklistPages);
  const pagedChecklistRows = useMemo(() => {
    const start = (safeChecklistPage - 1) * ITEMS_PER_PAGE;
    return sessionExcelChecklist.rows.slice(start, start + ITEMS_PER_PAGE);
  }, [sessionExcelChecklist.rows, safeChecklistPage, ITEMS_PER_PAGE]);

  useEffect(() => {
    setChecklistPage(1);
  }, [dedicatedSearch, dedicatedShelfFilter, dedicatedStatusFilter, hierarchyFilter, activeSession?.id]);

  const handleAddChecklistItem = (e: FormEvent) => {
    e.preventDefault();
    if (!activeSession || isArchived || !canCount) return;
    const cleanName = newChecklistName.trim();
    const rawBarcode = newChecklistBarcode.trim();
    if (!rawBarcode && !cleanName) {
      onNotify(
        locale === 'ar' ? 'أدخل الباركود أو اسم الصنف.' : 'Enter barcode or item name.',
        'error'
      );
      return;
    }
    const finalBarcode =
      rawBarcode || `MANUAL-${Date.now().toString(36).toUpperCase()}`;
    const rawShelf = newChecklistShelf.trim();
    const finalShelf = hasRestrictedShelves
      ? rawShelf || activeAssignedShelf
      : rawShelf;
    const safeQty = Math.max(0, Math.round(Number(newChecklistQty) || 0));

    const myNameLower = currentUser.name.trim().toLowerCase();
    const existing = countedItems.find(
      (it) =>
        (!batchCutoffMs || it.updatedAt > batchCutoffMs) &&
        (it.countedById === currentUser.id ||
          it.countedByName.trim().toLowerCase() === myNameLower) &&
        it.barcode.trim() === finalBarcode &&
        (it.shelf || '').trim().toLowerCase() === finalShelf.toLowerCase()
    );

    const finalImageUrl = sanitizeItemImageUrl(newChecklistImageUrl);

    if (existing) {
      const updated: CountedItem = {
        ...existing,
        storeName: activeSession.clientName,
        name: cleanName || existing.name,
        shelf: finalShelf || existing.shelf || '',
        imageUrl: finalImageUrl || sanitizeItemImageUrl(existing.imageUrl),
        quantity: safeQty,
        countedById: currentUser.id,
        countedByName: currentUser.name,
        userBreakdown: {
          ...(existing.userBreakdown || {}),
          [currentUser.name]: safeQty,
        },
        updatedAt: Date.now(),
      };
      onUpsertCountedItem(updated);
    } else {
      const created: CountedItem = {
        id: `item_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        sessionId: activeSession.id,
        storeName: activeSession.clientName,
        barcode: finalBarcode,
        name: cleanName || finalBarcode,
        category: activeSession.defaultCategory || 'other',
        shelf: finalShelf,
        expiryDate: '',
        batchNumber: '',
        quantity: safeQty,
        countedById: currentUser.id,
        countedByName: currentUser.name,
        deviceUid: currentUser.authUid || currentUser.id,
        userBreakdown: { [currentUser.name]: safeQty },
        imageUrl: finalImageUrl,
        updatedAt: Date.now(),
      };
      onUpsertCountedItem(created);
    }

    onNotify(qc.savedToast(cleanName || finalBarcode, safeQty), 'success');
    setNewChecklistBarcode('');
    setNewChecklistName('');
    setNewChecklistShelf(activeAssignedShelf || '');
    setNewChecklistQty(1);
    setNewChecklistImageUrl('');
    setShowAddChecklistForm(false);
  };

  const handleDeleteChecklistRow = (row: {
    key: string;
    item: SystemStockItem;
    effectiveShelf: string;
    matchedItem?: CountedItem;
    isExtraAdded: boolean;
  }) => {
    if (!activeSession || isArchived || isOwner || !canEditCounts) return;
    if (row.matchedItem) {
      onDeleteCountedItem(row.matchedItem.id, activeSession.id);
    }

    setDedicatedDraftQty((prev) => {
      if (!(row.key in prev)) return prev;
      const next = { ...prev };
      delete next[row.key];
      return next;
    });

    if (!row.isExtraAdded && onUploadMySystemStock) {
      const normShelf = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
      const targetCode = row.item.barcode.trim();
      const targetShelfNorm = normShelf(row.item.shelf || '');

      const baseSource =
        hasDedicatedExcel && dedicatedDataset
          ? dedicatedDataset.items
          : systemStock;
      const baseFileName =
        hasDedicatedExcel && dedicatedDataset
          ? dedicatedDataset.fileName
          : systemFileName || activeSession.clientName;

      let removed = false;
      const remaining = baseSource.filter((it) => {
        if (
          !removed &&
          it.barcode.trim() === targetCode &&
          normShelf(it.shelf || '') === targetShelfNorm
        ) {
          removed = true;
          return false;
        }
        return true;
      });
      onUploadMySystemStock(remaining, remaining.length > 0 ? baseFileName : '');
    }

    onNotify(
      locale === 'ar'
        ? `تم حذف الصنف "${row.item.name || row.item.barcode}" من قائمتك.`
        : `Removed "${row.item.name || row.item.barcode}" from your list.`,
      'info'
    );
  };

  const handleClickCompleteStocktake = async () => {
    if (!activeSession || isArchived || !isCounter || !canCount || isSubmittingStocktake) return;
    setIsSubmittingStocktake(true);
    try {
      // Flush any typed but unsaved checklist quantities first
      let rowsCount = 0;
      let totalUnits = 0;
      const flushedIds = new Set<string>();
      const backupItems: CountedItem[] = [];
      const nowTs = Date.now();

      for (const r of sessionExcelChecklist.allRows) {
        const rawDraft = dedicatedDraftQty[r.key];
        const hasDraft = rawDraft !== undefined && rawDraft.trim() !== '';
        if (hasDraft) {
          const parsedQty = Math.max(0, Number.parseInt(rawDraft, 10) || 0);
          if (r.savedQty === null || parsedQty !== r.savedQty) {
            handleSaveDedicatedRow(r.item, parsedQty, r.matchedItem);
          }
          rowsCount += 1;
          totalUnits += parsedQty;
          if (r.matchedItem) {
            flushedIds.add(r.matchedItem.id);
            backupItems.push({
              ...r.matchedItem,
              storeName: activeSession.clientName,
              name: r.item.name || r.matchedItem.name,
              shelf: r.effectiveShelf || r.matchedItem.shelf || '',
              quantity: parsedQty,
              userBreakdown: {
                ...(r.matchedItem.userBreakdown || {}),
                [currentUser.name]: parsedQty,
              },
              updatedAt: nowTs,
            });
          } else {
            backupItems.push({
              id: `backup_${r.key}`,
              sessionId: activeSession.id,
              storeName: activeSession.clientName,
              barcode: r.item.barcode.trim(),
              name: r.item.name || '',
              category: r.item.category || activeSession.defaultCategory || 'other',
              shelf: r.effectiveShelf,
              expiryDate: '',
              batchNumber: '',
              quantity: parsedQty,
              countedById: currentUser.id,
              countedByName: currentUser.name,
              deviceUid: currentUser.authUid || currentUser.id,
              userBreakdown: { [currentUser.name]: parsedQty },
              imageUrl: sanitizeItemImageUrl(r.item.imageUrl),
              updatedAt: nowTs,
            });
          }
        } else if (r.matchedItem) {
          const q = r.savedQty ?? getUserQtyForItem(r.matchedItem, currentUser.name);
          rowsCount += 1;
          totalUnits += q;
          flushedIds.add(r.matchedItem.id);
          backupItems.push(r.matchedItem);
        }
      }

      const myNameLower = currentUser.name.trim().toLowerCase();
      for (const c of countedItems) {
        if (batchCutoffMs && c.updatedAt <= batchCutoffMs) continue;
        if (flushedIds.has(c.id)) continue;
        const isMine =
          c.countedById === currentUser.id ||
          c.countedByName.trim().toLowerCase() === myNameLower ||
          Object.entries(c.userBreakdown || {}).some(
            ([u, q]) => u.trim().toLowerCase() === myNameLower && (q > 0 || c.quantity === 0)
          );
        if (isMine) {
          rowsCount += 1;
          totalUnits += getUserQtyForItem(c, currentUser.name);
          backupItems.push(c);
        }
      }

      const completedAt = Date.now();
      setLastCompletedBackup({
        sessionId: activeSession.id,
        storeName: activeSession.clientName,
        items: backupItems,
        systemStock: effectiveSystemStockSource,
        completedAt,
      });

      if (onCompleteStocktake) {
        await onCompleteStocktake({
          sessionId: activeSession.id,
          storeName: activeSession.clientName,
          countedRowsCount: rowsCount,
          totalUnits,
          fileName: sessionExcelChecklist.fileName || '',
        });
      }
      saveBatchCompletedAt(activeSession.id, currentUser.id, completedAt);
      setLastCompletedAt(completedAt);
      setDedicatedDraftQty({});
      setDedicatedSearch('');
      setDedicatedShelfFilter('ALL');
      setDedicatedStatusFilter('all');
      setShowAddChecklistForm(false);
      setShowCompleteConfirmModal(false);
      setLookup({ mode: 'idle' });
      setBarcodeInput('');
    } finally {
      setIsSubmittingStocktake(false);
    }
  };

  const handleDownloadCompletedBackup = async () => {
    const myNameLower = currentUser.name.trim().toLowerCase();
    const belongsToMe = (c: CountedItem) =>
      c.countedById === currentUser.id ||
      c.countedByName.trim().toLowerCase() === myNameLower ||
      Object.entries(c.userBreakdown || {}).some(
        ([u, q]) => u.trim().toLowerCase() === myNameLower && (q > 0 || c.quantity === 0)
      );

    if (lastCompletedBackup && lastCompletedBackup.items.length > 0) {
      exportQuickCountExcel({
        storeName: `${lastCompletedBackup.storeName}_${currentUser.name}_backup`,
        items: lastCompletedBackup.items,
        systemStock: lastCompletedBackup.systemStock,
        categories,
        locale,
        userFilterName: currentUser.name,
        hideSystemQty: !canViewSystemQty,
      });
      onNotify(
        locale === 'ar'
          ? 'تم تنزيل نسخة احتياطية للجرد (Excel) على جهازك بنجاح.'
          : 'Stocktake backup (Excel) downloaded to your device.',
        'success'
      );
      return;
    }

    // Fallback after reload: pull the counter's most recently completed session(s) from state / IndexedDB
    const completedSessions = allSessions
      .filter(
        (s) =>
          (s.completedByUserMap && Number(s.completedByUserMap[currentUser.id] || 0) > 0) ||
          Boolean(loadBatchCompletedAt(s.id, currentUser.id))
      )
      .sort((a, b) => {
        const aTs = Number(a.completedByUserMap?.[currentUser.id] || loadBatchCompletedAt(a.id, currentUser.id) || 0);
        const bTs = Number(b.completedByUserMap?.[currentUser.id] || loadBatchCompletedAt(b.id, currentUser.id) || 0);
        return bTs - aTs;
      });

    const targetSessions =
      completedSessions.length > 0
        ? completedSessions
        : activeSession
          ? [activeSession]
          : [];

    const gatheredItems: CountedItem[] = [];
    const sysBySession: Record<string, SystemStockItem[]> = {};
    const nameBySession: Record<string, string> = {};

    for (const sess of targetSessions) {
      nameBySession[sess.id] = sess.clientName;
      let rawItems =
        activeSession && sess.id === activeSession.id
          ? countedItems
          : sessionDatasets[sess.id]?.countedItems ?? loadSessionItems(sess.id);
      if (rawItems.length === 0) {
        rawItems = await loadSessionItemsOfflineAsync(sess.id);
      }
      for (const item of rawItems) {
        if (belongsToMe(item)) {
          gatheredItems.push(item);
        }
      }

      let sessSys =
        activeSession && sess.id === activeSession.id
          ? effectiveSystemStockSource
          : sessionDatasets[sess.id]?.systemStock ?? loadSessionSystemStock(sess.id).items;
      if (sessSys.length === 0) {
        const offlineSys = await loadSessionSystemStockOfflineAsync(sess.id);
        sessSys = offlineSys.items;
      }
      sysBySession[sess.id] = sessSys;
    }

    if (gatheredItems.length === 0) {
      onNotify(
        locale === 'ar'
          ? 'لا توجد أصناف مجرودة متاحة للتنزيل حالياً.'
          : 'No counted items found to export right now.',
        'info'
      );
      return;
    }

    const labelStore =
      targetSessions.length === 1
        ? `${targetSessions[0].clientName}_${currentUser.name}_backup`
        : `${currentUser.name}_stocktake_backup`;

    exportQuickCountExcel({
      storeName: labelStore,
      items: gatheredItems,
      systemStockBySession: sysBySession,
      storeNameBySession: nameBySession,
      categories,
      locale,
      userFilterName: currentUser.name,
      hideSystemQty: !canViewSystemQty,
    });
    onNotify(
      locale === 'ar'
        ? 'تم تنزيل نسخة احتياطية للجرد (Excel) على جهازك بنجاح.'
        : 'Stocktake backup (Excel) downloaded to your device.',
      'success'
    );
  };

  const filterableSessions = useMemo(() => {
    if (isOwner) {
      if (allSessions.length > 0) return allSessions;
      return activeSession ? [activeSession] : [];
    }
    if (assignedSessions.length > 0) return assignedSessions;
    return activeSession ? [activeSession] : [];
  }, [isOwner, allSessions, assignedSessions, activeSession]);

  const effectiveRecordSessionFilter = useMemo(() => {
    if (recordSessionFilter === 'ALL') return 'ALL';
    if (filterableSessions.some((s) => s.id === recordSessionFilter)) {
      return recordSessionFilter;
    }
    return activeSession?.id || 'ALL';
  }, [recordSessionFilter, filterableSessions, activeSession?.id]);

  const storeNameBySession = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of filterableSessions) {
      map[s.id] = s.clientName;
    }
    return map;
  }, [filterableSessions]);

  const systemStockBySession = useMemo(() => {
    const map: Record<string, SystemStockItem[]> = {};
    for (const s of filterableSessions) {
      if (activeSession && s.id === activeSession.id) {
        map[s.id] = mergeSessionSystemStocks(systemStock, userSystemStocks);
      } else {
        const ds = sessionDatasets[s.id];
        map[s.id] = mergeSessionSystemStocks(ds?.systemStock ?? [], ds?.userSystemStocks);
      }
    }
    return map;
  }, [filterableSessions, activeSession, systemStock, userSystemStocks, sessionDatasets]);

  const sessionCountBadges = useMemo(() => {
    const myNameLower = currentUser.name.trim().toLowerCase();
    const counts: Record<string, number> = {};
    let total = 0;
    for (const s of filterableSessions) {
      const raw =
        activeSession && s.id === activeSession.id
          ? countedItems
          : sessionDatasets[s.id]?.countedItems ?? [];
      const sessCutoff = isCounter ? loadBatchCompletedAt(s.id, currentUser.id) : null;
      const countForRole = canViewAllUsers
        ? raw.length
        : raw.filter(
            (item) =>
              (!sessCutoff || item.updatedAt > sessCutoff) &&
              (item.countedById === currentUser.id ||
                item.countedByName.trim().toLowerCase() === myNameLower ||
                Object.entries(item.userBreakdown || {}).some(
                  ([u, q]) =>
                    u.trim().toLowerCase() === myNameLower &&
                    (q > 0 || item.quantity === 0)
                ))
          ).length;
      counts[s.id] = countForRole;
      total += countForRole;
    }
    return { bySession: counts, total };
  }, [
    filterableSessions,
    activeSession,
    countedItems,
    sessionDatasets,
    canViewAllUsers,
    isCounter,
    currentUser.id,
    currentUser.name,
    lastCompletedAt,
  ]);

  const sessionFilteredPool = useMemo(() => {
    const filterByCounterRound = (list: CountedItem[], sId: string): CountedItem[] => {
      if (canViewAllUsers) return list;
      const cutoff =
        activeSession && sId === activeSession.id
          ? batchCutoffMs
          : loadBatchCompletedAt(sId, currentUser.id);
      return cutoff ? list.filter((it) => it.updatedAt > cutoff) : list;
    };

    if (effectiveRecordSessionFilter === 'ALL') {
      const combined: CountedItem[] = [];
      for (const s of filterableSessions) {
        const raw =
          activeSession && s.id === activeSession.id
            ? countedItems
            : sessionDatasets[s.id]?.countedItems ?? [];
        combined.push(...filterByCounterRound(raw, s.id));
      }
      return combined.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }
    if (activeSession && effectiveRecordSessionFilter === activeSession.id) {
      return filterByCounterRound(countedItems, activeSession.id);
    }
    return filterByCounterRound(
      sessionDatasets[effectiveRecordSessionFilter]?.countedItems ?? [],
      effectiveRecordSessionFilter
    );
  }, [
    effectiveRecordSessionFilter,
    filterableSessions,
    activeSession,
    countedItems,
    sessionDatasets,
    canViewAllUsers,
    batchCutoffMs,
    currentUser.id,
  ]);

  const myCountedPool = useMemo(() => {
    const myName = currentUser.name.trim().toLowerCase();
    return sessionFilteredPool.filter(
      (item) =>
        item.countedById === currentUser.id ||
        item.countedByName.trim().toLowerCase() === myName ||
        Object.entries(item.userBreakdown || {}).some(
          ([u, q]) =>
            u.trim().toLowerCase() === myName && (q > 0 || item.quantity === 0)
        )
    );
  }, [sessionFilteredPool, currentUser.id, currentUser.name]);

  // Quick-filter user buttons for Owner / Supervisor / Viewer
  const userQuickFilters = useMemo(() => {
    if (!canViewAllUsers) return [] as Array<{ name: string; count: number }>;
    const myLower = currentUser.name.trim().toLowerCase();
    const namesMap = new Map<string, string>();
    const accountNameById = new Map<string, string>();
    for (const acc of teamAccounts) {
      if (acc.name.trim()) accountNameById.set(acc.id, acc.name.trim());
    }

    const targetSessions =
      effectiveRecordSessionFilter === 'ALL'
        ? filterableSessions
        : filterableSessions.filter((s) => s.id === effectiveRecordSessionFilter);

    for (const sess of targetSessions) {
      for (const rawName of sess.assignedUserNames || []) {
        const clean = rawName.trim();
        const lower = clean.toLowerCase();
        if (clean && lower !== myLower && !namesMap.has(lower)) {
          namesMap.set(lower, clean);
        }
      }
      for (const uid of sess.assignedUserIds || []) {
        const clean = accountNameById.get(uid) || '';
        const lower = clean.toLowerCase();
        if (clean && lower !== myLower && !namesMap.has(lower)) {
          namesMap.set(lower, clean);
        }
      }
    }

    for (const item of sessionFilteredPool) {
      const primary = item.countedByName.trim();
      if (primary && primary.toLowerCase() !== myLower && !namesMap.has(primary.toLowerCase())) {
        namesMap.set(primary.toLowerCase(), primary);
      }
      for (const [u, q] of Object.entries(item.userBreakdown || {})) {
        const clean = u.trim();
        const lower = clean.toLowerCase();
        if (clean && q > 0 && lower !== myLower && !namesMap.has(lower)) {
          namesMap.set(lower, clean);
        }
      }
    }

    return Array.from(namesMap.values()).map((name) => ({
      name,
      count: sessionFilteredPool.filter((item) => itemBelongsToUserName(item, name)).length,
    }));
  }, [
    canViewAllUsers,
    teamAccounts,
    filterableSessions,
    effectiveRecordSessionFilter,
    sessionFilteredPool,
    currentUser.name,
  ]);

  useEffect(() => {
    if (
      scopeFilter.type === 'user' &&
      !userQuickFilters.some(
        (u) => u.name.toLowerCase() === scopeFilter.userName.toLowerCase()
      )
    ) {
      setScopeFilter({ type: 'all' });
    }
  }, [scopeFilter, userQuickFilters]);

  const activeFilterUserName = useMemo(() => {
    if (!canViewAllUsers || scopeFilter.type === 'mine') return currentUser.name;
    if (scopeFilter.type === 'user') return scopeFilter.userName;
    return undefined;
  }, [canViewAllUsers, scopeFilter, currentUser.name]);

  const scopedPool = useMemo(() => {
    if (!canViewAllUsers || scopeFilter.type === 'mine') return myCountedPool;
    if (scopeFilter.type === 'user') {
      return sessionFilteredPool.filter((item) =>
        itemBelongsToUserName(item, scopeFilter.userName)
      );
    }
    return sessionFilteredPool;
  }, [canViewAllUsers, scopeFilter, myCountedPool, sessionFilteredPool]);

  const usedCategoryIds = useMemo(() => {
    const set = new Set<string>();
    for (const item of scopedPool) {
      if (item.category) set.add(item.category);
    }
    return Array.from(set);
  }, [scopedPool]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedPool.filter((item) => {
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (!q) return true;
      const storeLabel = (
        item.storeName ||
        storeNameBySession[item.sessionId] ||
        ''
      ).toLowerCase();
      return (
        item.barcode.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        (item.shelf || '').toLowerCase().includes(q) ||
        item.countedByName.toLowerCase().includes(q) ||
        storeLabel.includes(q)
      );
    });
  }, [scopedPool, categoryFilter, searchQuery, storeNameBySession]);

  const totalRecordsPages = Math.max(1, Math.ceil(visibleItems.length / ITEMS_PER_PAGE));
  const safeRecordsPage = Math.min(recordsPage, totalRecordsPages);
  const pagedVisibleItems = useMemo(() => {
    const start = (safeRecordsPage - 1) * ITEMS_PER_PAGE;
    return visibleItems.slice(start, start + ITEMS_PER_PAGE);
  }, [visibleItems, safeRecordsPage, ITEMS_PER_PAGE]);

  useEffect(() => {
    setRecordsPage(1);
  }, [searchQuery, categoryFilter, scopeFilter, effectiveRecordSessionFilter]);

  const defaultScopeType = canViewAllUsers ? 'all' : 'mine';
  const hasActiveRecordFilters =
    searchQuery.trim().length > 0 ||
    categoryFilter !== 'ALL' ||
    scopeFilter.type !== defaultScopeType ||
    (Boolean(activeSession?.id) && effectiveRecordSessionFilter !== activeSession?.id);

  const clearableVisibleItems = useMemo(
    () =>
      !canEditCounts
        ? []
        : visibleItems.filter((item) => {
            const itemSession = filterableSessions.find((s) => s.id === item.sessionId);
            const isItemSessionArchived = itemSession
              ? itemSession.status === 'archived'
              : isArchived;
            if (isItemSessionArchived) return false;
            return (
              canEditAllUsers ||
              item.countedById === currentUser.id ||
              item.countedByName === currentUser.name ||
              item.deviceUid === (currentUser.authUid || currentUser.id)
            );
          }),
    [
      canEditCounts,
      visibleItems,
      filterableSessions,
      isArchived,
      canEditAllUsers,
      currentUser.id,
      currentUser.name,
      currentUser.authUid,
    ]
  );

  useEffect(() => {
    setConfirmClearRecords(false);
  }, [
    searchQuery,
    categoryFilter,
    scopeFilter.type,
    effectiveRecordSessionFilter,
    clearableVisibleItems.length,
  ]);

  const handleResetRecordFilters = () => {
    setSearchQuery('');
    setCategoryFilter('ALL');
    setScopeFilter(canViewAllUsers ? { type: 'all' } : { type: 'mine' });
    setRecordSessionFilter(activeSession?.id || 'ALL');
    setConfirmClearRecords(false);
  };

  const handleConfirmClearRecords = async () => {
    if (clearableVisibleItems.length === 0) return;
    const targets = clearableVisibleItems.map((it) => ({
      id: it.id,
      sessionId: it.sessionId,
    }));
    if (onDeleteCountedItemsBatch) {
      await onDeleteCountedItemsBatch(targets);
    } else {
      for (const t of targets) {
        onDeleteCountedItem(t.id, t.sessionId);
      }
    }
    setConfirmClearRecords(false);
    onNotify(qc.clearedRecordsToast(targets.length), 'success');
  };

  const selectedFilterSession = useMemo(
    () =>
      effectiveRecordSessionFilter === 'ALL'
        ? null
        : filterableSessions.find((s) => s.id === effectiveRecordSessionFilter) ?? null,
    [effectiveRecordSessionFilter, filterableSessions]
  );

  const exportButtonLabel = useMemo(() => {
    const catSuffix =
      categoryFilter !== 'ALL'
        ? ` — ${getCategoryLabel(categoryFilter, categories, locale)}`
        : '';
    const storeSuffix =
      effectiveRecordSessionFilter === 'ALL'
        ? ` (${qc.allSessionsFilter})`
        : selectedFilterSession &&
            (!activeSession || selectedFilterSession.id !== activeSession.id)
          ? ` (${selectedFilterSession.clientName})`
          : '';
    if (!canViewAllUsers || scopeFilter.type === 'mine') {
      return locale === 'ar'
        ? `تصدير جرد ${currentUser.name}${storeSuffix}${catSuffix} (Excel)`
        : `Export ${currentUser.name}${storeSuffix}${catSuffix} (Excel)`;
    }
    if (scopeFilter.type === 'user') {
      return locale === 'ar'
        ? `تصدير جرد ${scopeFilter.userName}${storeSuffix}${catSuffix} (Excel)`
        : `Export ${scopeFilter.userName}${storeSuffix}${catSuffix} (Excel)`;
    }
    return locale === 'ar'
      ? `تصدير جميع المستخدمين${storeSuffix}${catSuffix} (Excel)`
      : `Export All Users${storeSuffix}${catSuffix} (Excel)`;
  }, [
    canViewAllUsers,
    scopeFilter,
    currentUser.name,
    categoryFilter,
    categories,
    locale,
    effectiveRecordSessionFilter,
    selectedFilterSession,
    activeSession,
    qc.allSessionsFilter,
  ]);

  if (!activeSession) {
    const hasCompletedAssigned =
      isCounter &&
      allSessions.some(
        (s) =>
          s.completedByUserMap &&
          Number(s.completedByUserMap[currentUser.id] || 0) > 0
      );
    if (hasCompletedAssigned) {
      return (
        <div className="rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white inline-flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-extrabold text-emerald-950 dark:text-emerald-100">
            {qc.awaitingNewExcelTitle}
          </h2>
          <p className="text-sm text-emerald-900/80 dark:text-emerald-200/80 max-w-md mx-auto">
            {qc.awaitingNewExcelBody}
          </p>
          <div className="pt-1 flex justify-center">
            <button
              type="button"
              onClick={() => void handleDownloadCompletedBackup()}
              className="min-h-[36px] px-3.5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400 dark:border-emerald-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] hover:text-[#F75D08] text-emerald-900 dark:text-emerald-200 text-xs font-extrabold shadow-2xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
              <span>
                {locale === 'ar'
                  ? 'تنزيل نسخة احتياطية للجرد (Excel)'
                  : 'Download Stocktake Backup (Excel)'}
              </span>
            </button>
          </div>
        </div>
      );
    }
    if (isCounter && currentUser.sessionId) {
      return (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-8 text-center space-y-3">
          <div className="w-8 h-8 rounded-full border-2 border-[#F75D08] border-t-transparent animate-spin mx-auto" />
          <p className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
            {locale === 'ar' ? 'جاري جلب جلستك المخصصة من السحابة...' : 'Fetching your assigned session from cloud...'}
          </p>
        </div>
      );
    }
    return (
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-8 text-center space-y-2">
        <h2 className="text-lg font-extrabold text-neutral-900 dark:text-white">
          {isOwner ? qc.noSessionTitle : qc.noAssignedSessionTitle}
        </h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
          {isOwner ? qc.noSessionBody : qc.noAssignedSessionBody}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact Post-Completion Backup Strip when Counter switches to next remaining session */}
      {isCounter && !isAwaitingNewExcel && lastCompletedBackup && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/85 dark:bg-emerald-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-950 dark:text-emerald-100">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>
              {qc.completeStocktakeDoneMsg(currentUser.name, lastCompletedBackup.storeName)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleDownloadCompletedBackup()}
              className="min-h-[32px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-emerald-400 dark:border-emerald-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] hover:text-[#F75D08] text-emerald-900 dark:text-emerald-200 text-[11px] font-extrabold transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
              <span>
                {locale === 'ar'
                  ? 'تنزيل نسخة احتياطية للجرد (Excel)'
                  : 'Download Stocktake Backup (Excel)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setLastCompletedBackup(null)}
              aria-label="Dismiss"
              className="p-1 rounded-md text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Assigned Store Switcher for Non-Owner Roles */}
      {!isOwner && assignedSessions.length > 1 && onSelectAssignedSession && (
        <section className="rounded-2xl border border-[#F75D08]/40 bg-amber-50/40 dark:bg-amber-950/20 px-4 py-3 space-y-2">
          <p className="text-xs font-extrabold text-neutral-800 dark:text-neutral-200">
            {qc.switchStoreLabel} ({assignedSessions.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {assignedSessions.map((sess) => {
              const selected = sess.id === activeSession.id;
              return (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => onSelectAssignedSession(sess.id)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-extrabold border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#F75D08] text-white border-[#F75D08] shadow-xs'
                      : 'bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-[#F75D08]'
                  }`}
                >
                  {sess.clientName}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Archived Banner */}
      {isArchived && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200">
          {qc.archivedBanner}
        </div>
      )}

      {/* Role Mode Banners for Read-Only / Supervisor */}
      {!canCount && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-3 flex items-center gap-2 text-xs sm:text-sm font-bold text-blue-900 dark:text-blue-200">
          <Eye className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span>{qc.viewerReadOnlyHint}</span>
        </div>
      )}
      {isSupervisor && canCount && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200">
          {qc.supervisorEditHint}
        </div>
      )}

      {/* Pre-Assigned Location Banner for Restricted Counter */}
      {hasRestrictedShelves && (
        <section className="rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-amber-950 dark:text-amber-100">
              <MapPin className="w-4 h-4 text-[#F75D08] shrink-0" aria-hidden="true" />
              <span>{qc.assignedShelvesBanner}:</span>
            </div>
            <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              {qc.assignedShelfActiveHint}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {userAssignedShelves.map((token) => {
              const fmt = formatHierarchyScopeTag(token, locale);
              return (
                <span
                  key={token}
                  title={fmt.fullPath}
                  dir="ltr"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-extrabold border bg-white dark:bg-neutral-900 text-amber-950 dark:text-amber-100 border-amber-300 dark:border-amber-800"
                >
                  <span className="px-1.5 py-0.5 rounded bg-[#F75D08]/15 text-[#F75D08] text-[10px] font-extrabold uppercase">
                    {fmt.badge}
                  </span>
                  <span>{fmt.label}</span>
                </span>
              );
            })}
          </div>
          {resolvedConcreteBins.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-amber-200/70 dark:border-amber-800/50">
              <span className="text-[11px] font-bold text-amber-900 dark:text-amber-300">
                {locale === 'ar' ? 'الرف النشط للمسح:' : 'Active scan bin:'}
              </span>
              {resolvedConcreteBins.slice(0, 16).map((bin) => {
                const active = activeAssignedShelf === bin;
                return (
                  <button
                    key={bin}
                    type="button"
                    dir="ltr"
                    onClick={() => {
                      setSelectedAssignedShelf(bin);
                      if (lookup.mode !== 'multi') {
                        setEntryShelf(bin);
                      }
                    }}
                    className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-extrabold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#F75D08] text-white border-[#F75D08]'
                        : 'bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 border-amber-300 dark:border-amber-800 hover:border-[#F75D08]'
                    }`}
                  >
                    {bin}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Pre-Stocktake File Status & Quick Upload for Owner Only */}
      {isOwner && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm">
            <FileSpreadsheet
              className={`w-4 h-4 shrink-0 ${
                systemStock.length > 0 ? 'text-emerald-600' : 'text-neutral-400'
              }`}
              aria-hidden="true"
            />
            <span
              className={
                systemStock.length > 0
                  ? 'font-bold text-emerald-700 dark:text-emerald-400'
                  : 'text-neutral-600 dark:text-neutral-400'
              }
            >
              {systemStock.length > 0
                ? qc.preStockBannerTitle(systemStock.length, systemFileName)
                : qc.preStockBannerEmpty}
            </span>
          </div>

          {!isArchived && perms.canUploadExcel && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={preStockUploadRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleUploadPreStock}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => preStockUploadRef.current?.click()}
                className="min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 hover:border-[#F75D08] transition-colors cursor-pointer shrink-0"
              >
                <Upload className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                <span>{qc.uploadPreStockBtn}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadSampleSystemStockExcel(locale, activeSession.clientName)
                }
                className="min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] transition-colors cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                <span>{strings.comparison.downloadSampleBtn}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Personal Excel Upload & Status for Counter Users (Strictly Gated by canCounterUploadExcel) */}
      {isCounter && onUploadMySystemStock && (canCounterUploadExcel || (!isAwaitingNewExcel && !hasDedicatedExcel && systemStock.length === 0)) && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
            <FileSpreadsheet
              className={`w-4 h-4 shrink-0 ${
                !isAwaitingNewExcel && hasDedicatedExcel ? 'text-emerald-600' : 'text-[#F75D08]'
              }`}
              aria-hidden="true"
            />
            <span
              className={
                !isAwaitingNewExcel && hasDedicatedExcel
                  ? 'font-bold text-emerald-700 dark:text-emerald-400 break-words'
                  : 'font-semibold text-neutral-700 dark:text-neutral-300 break-words'
              }
            >
              {!canCounterUploadExcel
                ? qc.excelPermissionDisabledHint
                : !isAwaitingNewExcel && hasDedicatedExcel && dedicatedDataset
                  ? qc.myExcelLoadedTitle(
                      dedicatedDataset.items.length,
                      dedicatedDataset.fileName
                    )
                  : qc.myExcelEmptyTitle}
            </span>
          </div>

          {!isArchived && canCounterUploadExcel && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={myExcelUploadRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleUploadMyExcel}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => myExcelUploadRef.current?.click()}
                className="min-h-[38px] px-3.5 inline-flex items-center justify-center gap-1.5 text-xs font-extrabold rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white transition-colors cursor-pointer shrink-0"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {!isAwaitingNewExcel && hasDedicatedExcel
                    ? qc.replaceMyExcelBtn
                    : qc.uploadMyExcelBtn}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadSampleSystemStockExcel(locale, activeSession.clientName)
                }
                className="min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] transition-colors cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                <span>{strings.comparison.downloadSampleBtn}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Awaiting New Excel Banner after Counter clicked «تم الجرد» */}
      {isCounter && isAwaitingNewExcel && (
        <section className="rounded-2xl border-2 border-emerald-400 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/35 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base sm:text-lg font-extrabold text-emerald-950 dark:text-emerald-100">
                {qc.awaitingNewExcelTitle}
              </h3>
              <p className="text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                {qc.awaitingNewExcelBody}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleDownloadCompletedBackup()}
            className="min-h-[36px] px-3.5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400 dark:border-emerald-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] hover:text-[#F75D08] text-emerald-900 dark:text-emerald-200 text-xs font-extrabold shadow-2xs transition-colors cursor-pointer shrink-0 self-start sm:self-center"
          >
            <Download className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
            <span>
              {locale === 'ar'
                ? 'تنزيل نسخة احتياطية للجرد (Excel)'
                : 'Download Stocktake Backup (Excel)'}
            </span>
          </button>
        </section>
      )}

      {/* Scanner & Enlarged Barcode Entry Card */}
      {!isArchived && !isAwaitingNewExcel && canCount && (
        <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => {
                unlockAudio();
                setCameraOpen(true);
              }}
              className="sm:w-auto min-h-[64px] px-5 rounded-2xl bg-[#F75D08] hover:bg-[#e15306] text-white font-extrabold text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 shadow-xs"
            >
              <Camera className="w-6 h-6" aria-hidden="true" />
              <span>{strings.camera.openButton}</span>
            </button>

            <form onSubmit={handleBarcodeFormSubmit} className="flex-1 flex gap-2.5">
              <div className="relative flex-1">
                <ScanBarcode
                  className="w-7 h-7 text-[#F75D08] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={barcodeInputRef}
                  type="text"
                  dir="ltr"
                  autoFocus
                  inputMode="text"
                  enterKeyHint="search"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder={qc.barcodePlaceholder}
                  autoComplete="off"
                  className="w-full min-h-[64px] ps-13 pe-11 rounded-2xl border-2 border-[#F75D08]/50 dark:border-[#F75D08]/60 bg-neutral-50 dark:bg-neutral-950 font-mono text-lg sm:text-xl font-extrabold text-neutral-900 dark:text-white focus:outline-none focus:border-[#F75D08] focus:ring-2 focus:ring-[#F75D08]/20 shadow-xs"
                />
                {barcodeInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setBarcodeInput('');
                      setLookup({ mode: 'idle' });
                      barcodeInputRef.current?.focus();
                    }}
                    className="absolute inset-y-0 end-2 my-auto w-10 h-10 flex items-center justify-center text-neutral-400 hover:text-neutral-700 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={!barcodeInput.trim()}
                className="min-h-[64px] px-6 rounded-2xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 font-extrabold text-sm sm:text-base hover:bg-[#F75D08] dark:hover:bg-[#F75D08] dark:hover:text-white disabled:opacity-40 cursor-pointer shrink-0"
              >
                {qc.lookupBtn}
              </button>
            </form>
          </div>

          {/* Smart Lookup & Count Form */}
          {lookup.mode !== 'idle' && (
            <form
              onSubmit={handleSaveCount}
              className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950/70 p-4 space-y-4"
            >
              {/* Single match */}
              {lookup.mode === 'single' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {lookup.fromPreStock ? qc.preStockMatchBadge : qc.itemFoundBadge}
                      </span>
                      <h3 className="text-base sm:text-lg font-extrabold text-neutral-900 dark:text-white mt-0.5">
                        {lookup.name || qc.unnamedItem}
                      </h3>
                      <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                        {lookup.barcode}
                      </p>
                    </div>

                    {canViewSystemQty && lookup.systemQty !== null && (
                      <div className="rounded-xl bg-white dark:bg-neutral-900 border border-[#F75D08]/40 px-3.5 py-2 text-end">
                        <span className="block text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                          {isOwner ? qc.systemQtyLabel : qc.autoSystemQtyOnScan}
                        </span>
                        <span className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-[#F75D08]">
                          {lookup.systemQty}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Prominent Location / Shelf Display */}
                  {lookup.shelf ? (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70 px-3.5 py-2.5 flex items-center gap-2 text-amber-950 dark:text-amber-200">
                      <MapPin className="w-5 h-5 text-[#F75D08] shrink-0" aria-hidden="true" />
                      <span className="text-sm sm:text-base font-extrabold">
                        📍 {qc.shelfBadgePrefix}: {lookup.shelf}
                      </span>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Multi-Location Match */}
              {lookup.mode === 'multi' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-[#F75D08]">
                        {qc.multiLocationTitle(lookup.matches.length)}
                      </span>
                      <h3 className="text-base sm:text-lg font-extrabold text-neutral-900 dark:text-white mt-0.5">
                        {lookup.matches[0]?.name || qc.unnamedItem}
                      </h3>
                      <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                        {lookup.barcode}
                      </p>
                    </div>
                    {canViewSystemQty && (
                      <div className="rounded-xl bg-white dark:bg-neutral-900 border border-[#F75D08]/40 px-3.5 py-2 text-end">
                        <span className="block text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                          {locale === 'ar' ? 'إجمالي كمية النظام' : 'Total System Qty'}
                        </span>
                        <span className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-[#F75D08]">
                          {lookup.matches.reduce(
                            (sum, m) => sum + (Number(m.systemQty) || 0),
                            0
                          )}
                        </span>
                      </div>
                    )}
                  </div>

                  <p className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    {qc.multiLocationPrompt}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {lookup.matches.map((m, idx) => {
                      const picked =
                        lookup.selected?.shelf === m.shelf &&
                        lookup.selected?.systemQty === m.systemQty;
                      return (
                        <button
                          key={`${m.barcode}_${m.shelf}_${idx}`}
                          type="button"
                          onClick={() => {
                            setEntryName(m.name || entryName);
                            setEntryShelf(m.shelf);
                            if (m.imageUrl) {
                              setEntryImageUrl(sanitizeItemImageUrl(m.imageUrl));
                            }
                            setLookup((prev) =>
                              prev.mode === 'multi' ? { ...prev, selected: m } : prev
                            );
                          }}
                          className={`min-h-[48px] p-3 rounded-xl border text-start flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            picked
                              ? 'bg-[#F75D08] text-white border-[#F75D08]'
                              : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 hover:border-[#F75D08]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 font-extrabold text-sm">
                            <MapPin
                              className={`w-4 h-4 shrink-0 ${
                                picked ? 'text-white' : 'text-[#F75D08]'
                              }`}
                            />
                            <span>{m.shelf || qc.noShelf}</span>
                          </span>
                          {canViewSystemQty && (
                            <span className="text-xs font-mono font-bold tabular-nums opacity-95">
                              {isOwner ? qc.systemQtyLabel : qc.autoSystemQtyOnScan}: {m.systemQty}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Unknown Item */}
              {lookup.mode === 'unknown' && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-3 flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-extrabold text-amber-950 dark:text-amber-200">
                      {hasDedicatedExcel
                        ? qc.dedicatedNotInFileWarning
                        : qc.unknownItemTitle}
                    </p>
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                      {qc.unknownItemHint} ({lookup.barcode})
                    </p>
                  </div>
                </div>
              )}

              {/* Editable Details & Quantity Entry */}
              {canSaveActiveLookup && (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {(lookup.mode === 'unknown' || !entryName) && (
                      <div>
                        <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                          {qc.itemNameLabel}
                        </label>
                        <input
                          type="text"
                          value={entryName}
                          onChange={(e) => setEntryName(e.target.value)}
                          placeholder={qc.itemNamePlaceholder}
                          required={
                            lookup.mode === 'unknown' &&
                            activeSession.unknownItemMode === 'prompt-name'
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm focus:outline-none focus:border-[#F75D08]"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        {qc.shelfLabel}
                      </label>
                      {hasRestrictedShelves && resolvedConcreteBins.length === 1 ? (
                        <div className="w-full min-h-[42px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100 text-sm font-extrabold flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="w-4 h-4 text-[#F75D08]" aria-hidden="true" />
                            <span>{activeAssignedShelf}</span>
                          </span>
                          <Lock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                        </div>
                      ) : hasRestrictedShelves && resolvedConcreteBins.length > 1 ? (
                        <select
                          value={
                            resolvedConcreteBins.includes(entryShelf)
                              ? entryShelf
                              : activeAssignedShelf
                          }
                          onChange={(e) => {
                            setSelectedAssignedShelf(e.target.value);
                            setEntryShelf(e.target.value);
                          }}
                          className="w-full min-h-[42px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-neutral-900 text-sm font-bold focus:outline-none focus:border-[#F75D08]"
                        >
                          {resolvedConcreteBins.map((shelf) => (
                            <option key={shelf} value={shelf}>
                              {shelf}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={entryShelf}
                          onChange={(e) => setEntryShelf(e.target.value)}
                          placeholder={qc.shelfPlaceholder}
                          maxLength={80}
                          className="w-full min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm focus:outline-none focus:border-[#F75D08]"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        {qc.categoryLabel}
                      </label>
                      <select
                        value={entryCategory}
                        onChange={(e) => setEntryCategory(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm focus:outline-none focus:border-[#F75D08]"
                      >
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {locale === 'ar' ? cat.nameAr : cat.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>

                    {(activeSession.requireExpiryDate || entryExpiry) && (
                      <div>
                        <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                          {qc.expiryLabel}{' '}
                          {activeSession.requireExpiryDate && (
                            <span className="text-rose-500">*</span>
                          )}
                        </label>
                        <input
                          type="date"
                          dir="ltr"
                          value={entryExpiry}
                          onChange={(e) => setEntryExpiry(e.target.value)}
                          required={activeSession.requireExpiryDate}
                          className="w-full min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm focus:outline-none focus:border-[#F75D08]"
                        />
                      </div>
                    )}
                  </div>

                  {/* Upload Picture Box */}
                  <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {entryImageUrl ? (
                        <button
                          type="button"
                          onClick={() => setPreviewImageUrl(entryImageUrl)}
                          className="w-14 h-14 rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0 cursor-pointer hover:opacity-90"
                          title={strings.picture.previewTitle}
                        >
                          <img
                            src={entryImageUrl}
                            alt={entryName || lookup.barcode}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 flex items-center justify-center text-neutral-400 shrink-0">
                          <ImagePlus className="w-5 h-5" aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-neutral-800 dark:text-neutral-200">
                          {strings.picture.label}
                        </p>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {entryImageUrl ? strings.picture.previewTitle : strings.picture.noPicture}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] text-xs font-extrabold transition-colors cursor-pointer">
                        <Camera className="w-4 h-4 text-[#F75D08]" aria-hidden="true" />
                        <span>{locale === 'ar' ? 'تصوير' : 'Camera'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            void handlePickCompressedImage(f, (url) => setEntryImageUrl(url));
                          }}
                          className="hidden"
                        />
                      </label>
                      <label className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-xl border border-[#F75D08]/60 bg-amber-50/60 dark:bg-amber-950/30 text-[#F75D08] hover:bg-[#F75D08] hover:text-white text-xs font-extrabold transition-colors cursor-pointer">
                        <ImagePlus className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {entryImageUrl ? strings.picture.changeBtn : strings.picture.uploadBtn}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            void handlePickCompressedImage(f, (url) => setEntryImageUrl(url));
                          }}
                          className="hidden"
                        />
                      </label>
                      {entryImageUrl && (
                        <button
                          type="button"
                          onClick={() => setEntryImageUrl('')}
                          className="min-h-[38px] px-2.5 inline-flex items-center gap-1 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{strings.picture.removeBtn}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Quantity + Save */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEntryQty((q) => Math.max(0, q - 1))}
                        className="w-12 h-12 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex items-center justify-center hover:border-[#F75D08] cursor-pointer"
                      >
                        <Minus className="w-5 h-5" />
                      </button>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={entryQty}
                        onChange={(e) => {
                          const parsedVal = Number.parseInt(e.target.value, 10);
                          setEntryQty(
                            Number.isNaN(parsedVal) ? 0 : Math.max(0, parsedVal)
                          );
                        }}
                        autoFocus
                        className="flex-1 sm:w-28 h-12 text-center font-mono text-xl font-extrabold tabular-nums rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 focus:outline-none focus:border-[#F75D08]"
                      />
                      <button
                        type="button"
                        onClick={() => setEntryQty((q) => q + 1)}
                        className="w-12 h-12 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex items-center justify-center hover:border-[#F75D08] cursor-pointer"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2 flex-1">
                      <button
                        type="submit"
                        className="flex-1 min-h-[48px] px-5 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm cursor-pointer"
                      >
                        <PackageCheck className="w-5 h-5" aria-hidden="true" />
                        <span>{qc.saveBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={resetAfterSave}
                        className="min-h-[48px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs sm:text-sm font-semibold cursor-pointer"
                      >
                        {qc.cancelBtn}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </form>
          )}
        </section>
      )}

      {/* Uploaded Excel Items & Locations List */}
      {!isAwaitingNewExcel &&
        (canCount || isOwner || isSupervisor) &&
        (sessionExcelChecklist.totalCount > 0 || (isCounter && canCount && !isArchived)) && (
        <section className="rounded-2xl border border-[#F75D08]/50 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4 shadow-xs overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-[#F75D08] shrink-0" aria-hidden="true" />
                <span className="break-words">
                  {sessionExcelChecklist.mode === 'dedicated'
                    ? qc.dedicatedListTitle
                    : qc.sessionExcelListTitle}
                </span>
              </h3>
              <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-0.5 break-words">
                {sessionExcelChecklist.totalCount === 0
                  ? canCounterUploadExcel
                    ? qc.myExcelEmptyTitle
                    : qc.excelPermissionDisabledHint
                  : sessionExcelChecklist.mode === 'dedicated'
                    ? qc.dedicatedListSubtitle(
                        sessionExcelChecklist.totalCount,
                        sessionExcelChecklist.fileName
                      )
                    : qc.sessionExcelListSubtitle(
                        sessionExcelChecklist.totalCount,
                        sessionExcelChecklist.fileName,
                        !isOwner && hasRestrictedShelves
                          ? userAssignedShelves
                              .map((s) => formatHierarchyScopeTag(s, locale).label)
                              .join('، ')
                          : undefined
                      )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
              {!isOwner && canCount && !isArchived && (
                <button
                  type="button"
                  onClick={() => {
                    setNewChecklistShelf(activeAssignedShelf || '');
                    setShowAddChecklistForm((v) => !v);
                  }}
                  className="min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 hover:bg-[#F75D08] dark:hover:bg-[#F75D08] dark:hover:text-white text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{qc.addChecklistItemBtn}</span>
                </button>
              )}
              {sessionExcelChecklist.totalCount > 0 && (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                  <span>
                    {sessionExcelChecklist.countedCount} / {sessionExcelChecklist.totalCount}
                  </span>
                  <span>{qc.dedicatedCountedBadge}</span>
                </div>
              )}
            </div>
          </div>

          {/* Counter Inline Add New Item Form */}
          {!isOwner && canCount && !isArchived && showAddChecklistForm && (
            <form
              onSubmit={handleAddChecklistItem}
              className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-neutral-900 dark:text-white">
                  {qc.addChecklistItemTitle}
                </p>
                <button
                  type="button"
                  onClick={() => setShowAddChecklistForm(false)}
                  aria-label={qc.cancelBtn}
                  className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    {qc.barcodeLabel.split(' ')[0]}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={newChecklistBarcode}
                    onChange={(e) => setNewChecklistBarcode(e.target.value)}
                    placeholder="5000167079012"
                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-mono text-xs focus:outline-none focus:border-[#F75D08]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    {qc.itemNameLabel}
                  </label>
                  <input
                    type="text"
                    value={newChecklistName}
                    onChange={(e) => setNewChecklistName(e.target.value)}
                    placeholder={qc.itemNamePlaceholder}
                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs focus:outline-none focus:border-[#F75D08]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    {qc.shelfLabel}
                  </label>
                  {hasRestrictedShelves && resolvedConcreteBins.length === 1 ? (
                    <div className="w-full min-h-[38px] px-2.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-xs font-extrabold flex items-center">
                      {activeAssignedShelf}
                    </div>
                  ) : hasRestrictedShelves && resolvedConcreteBins.length > 1 ? (
                    <select
                      value={
                        resolvedConcreteBins.includes(newChecklistShelf)
                          ? newChecklistShelf
                          : activeAssignedShelf
                      }
                      onChange={(e) => setNewChecklistShelf(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-neutral-900 text-xs font-bold focus:outline-none focus:border-[#F75D08]"
                    >
                      {resolvedConcreteBins.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={newChecklistShelf}
                      onChange={(e) => setNewChecklistShelf(e.target.value)}
                      placeholder={qc.shelfPlaceholder}
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs focus:outline-none focus:border-[#F75D08]"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-neutral-600 dark:text-neutral-300 mb-1">
                    {qc.qtyLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={newChecklistQty}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setNewChecklistQty(Number.isNaN(val) ? 0 : Math.max(0, val));
                    }}
                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-mono text-xs font-extrabold text-center focus:outline-none focus:border-[#F75D08]"
                  />
                </div>
              </div>
              <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  {newChecklistImageUrl ? (
                    <button
                      type="button"
                      onClick={() => setPreviewImageUrl(newChecklistImageUrl)}
                      className="w-11 h-11 rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0 cursor-pointer"
                    >
                      <img
                        src={newChecklistImageUrl}
                        alt={newChecklistName || qc.itemNameLabel}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-400 shrink-0">
                      <ImagePlus className="w-4 h-4" aria-hidden="true" />
                    </div>
                  )}
                  <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    {strings.picture.label}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-[34px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] text-xs font-extrabold cursor-pointer transition-colors">
                    <Camera className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                    <span>{locale === 'ar' ? 'تصوير' : 'Camera'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        void handlePickCompressedImage(f, (url) =>
                          setNewChecklistImageUrl(url)
                        );
                      }}
                      className="hidden"
                    />
                  </label>
                  <label className="min-h-[34px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-[#F75D08]/60 text-[#F75D08] hover:bg-[#F75D08] hover:text-white text-xs font-extrabold cursor-pointer transition-colors">
                    <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {newChecklistImageUrl
                        ? strings.picture.changeBtn
                        : strings.picture.uploadBtn}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        void handlePickCompressedImage(f, (url) =>
                          setNewChecklistImageUrl(url)
                        );
                      }}
                      className="hidden"
                    />
                  </label>
                  {newChecklistImageUrl && (
                    <button
                      type="button"
                      onClick={() => setNewChecklistImageUrl('')}
                      className="min-h-[34px] px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 text-xs font-bold cursor-pointer"
                    >
                      {strings.picture.removeBtn}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                >
                  <PackageCheck className="w-4 h-4" aria-hidden="true" />
                  <span>{qc.addChecklistSaveBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddChecklistForm(false)}
                  className="min-h-[38px] px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold cursor-pointer"
                >
                  {qc.cancelBtn}
                </button>
              </div>
            </form>
          )}

          {sessionExcelChecklist.totalCount > 0 && (
            <>
              <HierarchicalFilterBar
                items={sessionExcelChecklist.allRows.map((r) => ({
                  ...r.item,
                  shelf: r.effectiveShelf,
                }))}
                value={hierarchyFilter}
                onChange={setHierarchyFilter}
                locale={locale}
              />

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search
                    className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={dedicatedSearch}
                    onChange={(e) => setDedicatedSearch(e.target.value)}
                    placeholder={
                      locale === 'ar'
                        ? 'بحث شامل: batch/barcod، pn، description، sn، bin، Trax location...'
                        : 'Global search: batch/barcode, pn, description, sn, bin, Trax location...'
                    }
                    className="w-full min-h-[40px] ps-9 pe-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs sm:text-sm focus:outline-none focus:border-[#F75D08]"
                  />
                </div>

                {sessionExcelChecklist.shelves.length > 0 && (
                  <select
                    value={dedicatedShelfFilter}
                    onChange={(e) => setDedicatedShelfFilter(e.target.value)}
                    className="min-h-[40px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs font-bold focus:outline-none focus:border-[#F75D08] max-w-full"
                  >
                    <option value="ALL">{qc.dedicatedFilterAllShelves}</option>
                    {sessionExcelChecklist.shelves.map((shelf) => (
                      <option key={shelf} value={shelf}>
                        {shelf}
                      </option>
                    ))}
                  </select>
                )}

                <div className="inline-flex flex-wrap rounded-xl border border-neutral-200 dark:border-neutral-700 p-0.5 bg-neutral-50 dark:bg-neutral-950 max-w-full">
                  {(
                    [
                      { id: 'all', label: qc.dedicatedFilterAllStatus },
                      { id: 'pending', label: qc.dedicatedFilterPending },
                      { id: 'counted', label: qc.dedicatedFilterCounted },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDedicatedStatusFilter(tab.id)}
                      className={`min-h-[34px] px-2.5 sm:px-3 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                        dedicatedStatusFilter === tab.id
                          ? 'bg-[#F75D08] text-white'
                          : 'text-neutral-600 dark:text-neutral-300'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {sessionExcelChecklist.rows.length === 0 ? (
                <p className="py-6 text-center text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
                  {qc.sessionExcelEmptyFiltered}
                </p>
              ) : (
                <>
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
                          {canViewSystemQty && (
                            <th className="py-2.5 px-2.5 text-center whitespace-nowrap">All QTY</th>
                          )}
                          <th className="py-2.5 px-2.5 text-center whitespace-nowrap">
                            Actual Quantity
                          </th>
                          {canViewSystemQty && (
                            <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Variance</th>
                          )}
                          <th className="py-2.5 px-2.5 min-w-[150px]">Note</th>
                          <th className="py-2.5 px-2.5 whitespace-nowrap">
                            Picture {locale === 'ar' ? '(رفع / تصوير صورة)' : '(Upload / Camera)'}
                          </th>
                          {!isOwner && canEditCounts && (
                            <th className="py-2.5 px-2.5 text-center whitespace-nowrap">
                              {locale === 'ar' ? 'حذف' : 'Del'}
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {pagedChecklistRows.map((row) => {
                          const {
                            key,
                            item,
                            effectiveShelf,
                            matchedItem,
                            savedQty,
                            teamTotalQty,
                            isExtraAdded,
                          } = row;
                          const isCounted = matchedItem !== undefined;
                          const rawDraft =
                            dedicatedDraftQty[key] !== undefined
                              ? dedicatedDraftQty[key]
                              : savedQty !== null
                                ? String(savedQty)
                                : '';
                          const numericDraft =
                            rawDraft.trim() === ''
                              ? savedQty ?? 0
                              : Math.max(0, Number.parseInt(rawDraft, 10) || 0);
                          const dirty =
                            rawDraft.trim() !== '' &&
                            (savedQty === null || numericDraft !== savedQty);
                          const rowImage = sanitizeItemImageUrl(
                            matchedItem?.imageUrl || item.imageUrl
                          );
                          const existingNote = sessionReviews[key]?.notes ?? item.note ?? '';
                          const draftNote = Object.prototype.hasOwnProperty.call(
                            noteDraftByKey,
                            key
                          )
                            ? noteDraftByKey[key]
                            : existingNote;
                          const effectiveCountedForVariance = canViewAllUsers
                            ? teamTotalQty
                            : savedQty ?? 0;
                          const varianceVal =
                            effectiveCountedForVariance - (Number(item.systemQty) || 0);
                          const rowEditable =
                            !isArchived && canCount && (!isCounted || canEditCounts);

                          return (
                            <tr
                              key={key}
                              className={
                                isCounted
                                  ? 'bg-emerald-50/35 dark:bg-emerald-950/15 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/25'
                                  : 'hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30'
                              }
                            >
                              <td className="py-2 px-2.5 whitespace-nowrap font-semibold text-neutral-800 dark:text-neutral-200">
                                {item.actualCategory || activeSession?.clientName || '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                                {item.actualLocation || '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                                {item.traxLocation || '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                                {item.traxCategory || '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap">
                                {effectiveShelf ? (
                                  <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300">
                                    <MapPin
                                      className="w-3 h-3 text-[#F75D08]"
                                      aria-hidden="true"
                                    />
                                    <span>{effectiveShelf}</span>
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
                                {item.barcode}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap font-mono text-neutral-700 dark:text-neutral-300">
                                {item.pn || '—'}
                              </td>
                              <td className="py-2 px-2.5">
                                <div className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                        isCounted
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                                      }`}
                                    >
                                      {isCounted
                                        ? qc.dedicatedCountedBadge
                                        : qc.dedicatedPendingBadge}
                                    </span>
                                    {isExtraAdded && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                                        {qc.addedItemBadge}
                                      </span>
                                    )}
                                  </div>
                                  <p className="font-bold text-neutral-900 dark:text-white">
                                    {item.name || qc.unnamedItem}
                                  </p>
                                  {canViewAllUsers && teamTotalQty > 0 && (
                                    <p className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                      {qc.ownerTeamCountedBadge}: {teamTotalQty}
                                    </p>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap font-mono text-neutral-700 dark:text-neutral-300">
                                {item.sn || '—'}
                              </td>

                              {canViewSystemQty && (
                                <td className="py-2 px-2.5 text-center font-mono font-bold tabular-nums">
                                  {isExtraAdded ? 0 : item.systemQty}
                                </td>
                              )}

                              <td className="py-2 px-2.5 whitespace-nowrap">
                                {rowEditable ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={numericDraft <= 0}
                                      onClick={() => {
                                        const next = Math.max(0, numericDraft - 1);
                                        handleSaveDedicatedRow(item, next, matchedItem);
                                      }}
                                      aria-label="Decrease"
                                      className="w-7 h-8 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <input
                                      type="number"
                                      min={0}
                                      step={1}
                                      value={rawDraft}
                                      placeholder="0"
                                      aria-label="Actual Quantity"
                                      onChange={(e) =>
                                        setDedicatedDraftQty((prev) => ({
                                          ...prev,
                                          [key]: e.target.value,
                                        }))
                                      }
                                      onBlur={() => {
                                        if (dirty) {
                                          handleSaveDedicatedRow(item, numericDraft, matchedItem);
                                        }
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleSaveDedicatedRow(
                                            item,
                                            rawDraft.trim() === '' ? savedQty ?? 0 : numericDraft,
                                            matchedItem
                                          );
                                        }
                                      }}
                                      className="w-16 h-8 text-center font-mono text-xs font-extrabold tabular-nums rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 focus:outline-none focus:border-[#F75D08]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const base =
                                          rawDraft.trim() === '' ? savedQty ?? 0 : numericDraft;
                                        handleSaveDedicatedRow(item, base + 1, matchedItem);
                                      }}
                                      aria-label="Increase"
                                      className="w-7 h-8 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex items-center justify-center cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSaveDedicatedRow(
                                          item,
                                          rawDraft.trim() === '' ? savedQty ?? 0 : numericDraft,
                                          matchedItem
                                        )
                                      }
                                      className={`min-h-[32px] px-2 rounded-lg text-[11px] font-extrabold text-white cursor-pointer ${
                                        dirty || !isCounted
                                          ? 'bg-emerald-600 hover:bg-emerald-700'
                                          : 'bg-neutral-800 hover:bg-neutral-900'
                                      }`}
                                    >
                                      {qc.dedicatedSaveQtyBtn}
                                    </button>
                                    {(!isCounted || savedQty !== 0) && (
                                      <button
                                        type="button"
                                        onClick={() => handleSaveDedicatedRow(item, 0, matchedItem)}
                                        title={qc.dedicatedZeroStockBtn}
                                        className="min-h-[32px] px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:border-[#F75D08] cursor-pointer"
                                      >
                                        0
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <span className="block text-center font-mono font-extrabold tabular-nums">
                                    {savedQty ?? 0}
                                  </span>
                                )}
                              </td>

                              {canViewSystemQty && (
                                <td
                                  className={`py-2 px-2.5 text-center font-mono font-extrabold tabular-nums ${
                                    varianceVal < 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : varianceVal > 0
                                        ? 'text-blue-600 dark:text-blue-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {varianceVal > 0 ? `+${varianceVal}` : varianceVal}
                                </td>
                              )}

                              <td className="py-2 px-2.5 min-w-[150px]">
                                <input
                                  type="text"
                                  maxLength={500}
                                  disabled={isArchived || !onUpsertComparisonReview}
                                  value={draftNote}
                                  onChange={(e) =>
                                    setNoteDraftByKey((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => commitChecklistRowNote(key, existingNote)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') e.currentTarget.blur();
                                  }}
                                  placeholder="Note..."
                                  aria-label="Note"
                                  className="w-full min-h-[32px] px-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs focus:outline-none focus:border-[#F75D08] disabled:opacity-50"
                                />
                              </td>

                              <td className="py-2 px-2.5 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  {rowImage ? (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewImageUrl(rowImage)}
                                      className="w-9 h-9 rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700 block shrink-0 cursor-pointer hover:ring-2 hover:ring-[#F75D08]"
                                      title={strings.picture.previewTitle}
                                    >
                                      <img
                                        src={rowImage}
                                        alt={item.name || item.barcode}
                                        className="w-full h-full object-cover"
                                      />
                                    </button>
                                  ) : (
                                    <span className="w-9 h-9 rounded-lg border border-dashed border-neutral-300 dark:border-neutral-700 text-neutral-400 inline-flex items-center justify-center shrink-0">
                                      <ImagePlus className="w-4 h-4" aria-hidden="true" />
                                    </span>
                                  )}

                                  {rowEditable && (
                                    <>
                                      <label
                                        title={locale === 'ar' ? 'تصوير بالكاميرا' : 'Take Photo'}
                                        className="min-h-[30px] px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] inline-flex items-center justify-center cursor-pointer"
                                      >
                                        <Camera
                                          className="w-3.5 h-3.5 text-[#F75D08]"
                                          aria-hidden="true"
                                        />
                                        <input
                                          type="file"
                                          accept="image/*"
                                          capture="environment"
                                          onChange={(e) => {
                                            const f = e.target.files?.[0];
                                            e.target.value = '';
                                            void handlePickCompressedImage(f, (url) =>
                                              handleChecklistRowImage(row, url)
                                            );
                                          }}
                                          className="hidden"
                                        />
                                      </label>
                                      <label
                                        title={
                                          rowImage
                                            ? strings.picture.changeBtn
                                            : strings.picture.uploadBtn
                                        }
                                        className="min-h-[30px] px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] text-[11px] font-bold text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <ImagePlus
                                          className="w-3.5 h-3.5 text-[#F75D08]"
                                          aria-hidden="true"
                                        />
                                        <span>
                                          {rowImage ? strings.picture.changeBtn : 'Upload'}
                                        </span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          onChange={(e) => {
                                            const f = e.target.files?.[0];
                                            e.target.value = '';
                                            void handlePickCompressedImage(f, (url) =>
                                              handleChecklistRowImage(row, url)
                                            );
                                          }}
                                          className="hidden"
                                        />
                                      </label>
                                      {rowImage && (
                                        <button
                                          type="button"
                                          onClick={() => handleChecklistRowImage(row, '')}
                                          title={strings.picture.removeBtn}
                                          aria-label={strings.picture.removeBtn}
                                          className="w-7 h-7 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                        >
                                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </td>

                              {!isOwner && canEditCounts && (
                                <td className="py-2 px-2.5 text-center whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteChecklistRow(row)}
                                    aria-label={qc.deleteChecklistAria}
                                    title={qc.deleteChecklistAria}
                                    className="w-8 h-8 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center justify-center cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {totalChecklistPages > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs font-bold">
                      <span className="text-neutral-600 dark:text-neutral-300">
                        {qc.paginationPageOf(
                          safeChecklistPage,
                          totalChecklistPages,
                          sessionExcelChecklist.rows.length
                        )}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safeChecklistPage <= 1}
                          onClick={() => setChecklistPage((p) => Math.max(1, p - 1))}
                          className="min-h-[34px] px-3 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{qc.paginationPrev}</span>
                        </button>
                        <button
                          type="button"
                          disabled={safeChecklistPage >= totalChecklistPages}
                          onClick={() =>
                            setChecklistPage((p) => Math.min(totalChecklistPages, p + 1))
                          }
                          className="min-h-[34px] px-3 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                        >
                          <span>{qc.paginationNext}</span>
                          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* Bottom «تم الجرد» Completion Bar for Counters (opens Confirmation Modal) */}
          {isCounter && canCount && !isArchived && (
            <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                  {qc.completeStocktakeHint}
                </p>
                {lastCompletedAt && (
                  <p className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      {qc.completeStocktakeDoneMsg(currentUser.name, activeSession.clientName)}
                    </span>
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={isSubmittingStocktake}
                onClick={() => setShowCompleteConfirmModal(true)}
                className="min-h-[46px] px-6 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-sm disabled:opacity-50 cursor-pointer shrink-0"
              >
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                <span>
                  {isSubmittingStocktake ? qc.completingStocktakeBtn : qc.completeStocktakeBtn}
                </span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Counted Items List Section (Vertical Stacked 1-Column List) */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4 shadow-xs">
        {/* Session / Store Filter Bar */}
        {((canViewAllUsers && filterableSessions.length > 0) ||
          (!canViewAllUsers && filterableSessions.length > 1)) && (
          <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-neutral-100 dark:border-neutral-800">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-neutral-600 dark:text-neutral-300 me-1">
              <Store className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
              <span>{qc.sessionFilterLabel}:</span>
            </span>

            <button
              type="button"
              onClick={() => {
                setRecordSessionFilter('ALL');
                setCategoryFilter('ALL');
              }}
              className={`min-h-[36px] px-3 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
                effectiveRecordSessionFilter === 'ALL'
                  ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                  : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:border-[#F75D08]'
              }`}
            >
              {qc.allSessionsFilter} ({sessionCountBadges.total})
            </button>

            {filterableSessions.map((sess) => {
              const selected = effectiveRecordSessionFilter === sess.id;
              return (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => {
                    setRecordSessionFilter(sess.id);
                    setCategoryFilter('ALL');
                  }}
                  className={`min-h-[36px] px-3 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#F75D08] text-white border-[#F75D08]'
                      : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:border-[#F75D08]'
                  }`}
                >
                  {sess.clientName} ({sessionCountBadges.bySession[sess.id] ?? 0})
                </button>
              );
            })}
          </div>
        )}

        {/* Category Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`min-h-[38px] px-3.5 text-xs font-bold rounded-full border whitespace-nowrap transition-colors cursor-pointer ${
              categoryFilter === 'ALL'
                ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800'
            }`}
          >
            {qc.allCategories} ({scopedPool.length})
          </button>

          {usedCategoryIds.map((catId) => (
            <button
              key={catId}
              type="button"
              onClick={() => setCategoryFilter(catId)}
              className={`min-h-[38px] px-3.5 text-xs font-bold rounded-full border whitespace-nowrap transition-colors cursor-pointer ${
                categoryFilter === catId
                  ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                  : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800'
              }`}
            >
              {getCategoryLabel(catId, categories, locale)}
            </button>
          ))}
        </div>

        {/* Search, Scope & Excel Export */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={qc.searchPlaceholder}
              className="w-full min-h-[42px] ps-9 pe-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-sm focus:outline-none focus:border-[#F75D08]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canViewAllUsers && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setScopeFilter({ type: 'all' });
                    setCategoryFilter('ALL');
                  }}
                  className={`min-h-[40px] px-3 text-xs font-bold rounded-xl border cursor-pointer ${
                    scopeFilter.type === 'all'
                      ? 'bg-[#F75D08] text-white border-[#F75D08]'
                      : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-700'
                  }`}
                >
                  {qc.allItems} ({sessionFilteredPool.length})
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setScopeFilter({ type: 'mine' });
                    setCategoryFilter('ALL');
                  }}
                  className={`min-h-[40px] px-3 text-xs font-bold rounded-xl border cursor-pointer ${
                    scopeFilter.type === 'mine'
                      ? 'bg-[#F75D08] text-white border-[#F75D08]'
                      : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-700'
                  }`}
                >
                  {qc.myItemsOnly} ({myCountedPool.length})
                </button>

                {userQuickFilters.map((u) => {
                  const isActiveUserBtn =
                    scopeFilter.type === 'user' &&
                    scopeFilter.userName.toLowerCase() === u.name.toLowerCase();
                  return (
                    <button
                      key={u.name}
                      type="button"
                      onClick={() => {
                        setScopeFilter({ type: 'user', userName: u.name });
                        setCategoryFilter('ALL');
                      }}
                      className={`min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border cursor-pointer transition-colors ${
                        isActiveUserBtn
                          ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                          : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-[#F75D08]'
                      }`}
                    >
                      <User className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                      <span>
                        {u.name} ({u.count})
                      </span>
                    </button>
                  );
                })}
              </>
            )}

            {canExportExcel && (
              <button
                type="button"
                disabled={visibleItems.length === 0}
                onClick={() =>
                  exportQuickCountExcel({
                    storeName:
                      effectiveRecordSessionFilter === 'ALL'
                        ? 'All_Sessions'
                        : selectedFilterSession?.clientName || activeSession.clientName,
                    items: visibleItems,
                    systemStock,
                    systemStockBySession,
                    storeNameBySession,
                    categories,
                    locale,
                    userFilterName: activeFilterUserName,
                    hideSystemQty: !canViewSystemQty,
                  })
                }
                className="min-h-[40px] px-3.5 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>{exportButtonLabel}</span>
              </button>
            )}

            {hasActiveRecordFilters && (
              <button
                type="button"
                onClick={handleResetRecordFilters}
                className="min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-200 hover:border-[#F75D08] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                <span>{qc.resetFiltersBtn}</span>
              </button>
            )}

            {clearableVisibleItems.length > 0 &&
              (confirmClearRecords ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleConfirmClearRecords()}
                    className="min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-extrabold rounded-xl bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {qc.clearRecordsConfirm(
                        clearableVisibleItems.length,
                        hasActiveRecordFilters
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearRecords(false)}
                    className="min-h-[40px] px-2.5 text-xs font-semibold rounded-xl border border-neutral-300 dark:border-neutral-700 cursor-pointer"
                  >
                    {qc.cancelBtn}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearRecords(true)}
                  className="min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {hasActiveRecordFilters ? qc.clearFilteredBtn : qc.clearAllBtn} (
                    {clearableVisibleItems.length})
                  </span>
                </button>
              ))}
          </div>
        </div>

        {/* Stacked Vertical List (grid-cols-1) */}
        {visibleItems.length === 0 ? (
          <p className="py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
            {qc.emptyItems}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3">
              {pagedVisibleItems.map((item) => {
                const itemSession = filterableSessions.find((s) => s.id === item.sessionId);
                const isItemSessionArchived = itemSession
                  ? itemSession.status === 'archived'
                  : isArchived;
                const isOwn =
                  canEditAllUsers ||
                  item.countedById === currentUser.id ||
                  item.countedByName === currentUser.name ||
                  item.deviceUid === (currentUser.authUid || currentUser.id);
                const canEdit = canEditCounts && !isItemSessionArchived && isOwn;
              const activeContributors = Object.entries(item.userBreakdown || {}).filter(
                ([, q]) => q > 0 || item.quantity === 0
              );
              const userDisplayLabel = activeFilterUserName
                ? activeFilterUserName
                : activeContributors.length > 1
                  ? activeContributors
                      .map(([u, q]) => `${u} (${q})`)
                      .join(locale === 'ar' ? '، ' : ', ')
                  : activeContributors[0]?.[0] || item.countedByName;
              const displayedQty = activeFilterUserName
                ? getUserQtyForItem(item, activeFilterUserName)
                : item.quantity;
              const itemStoreLabel =
                item.storeName || storeNameBySession[item.sessionId] || activeSession.clientName;

              const itemImage = sanitizeItemImageUrl(item.imageUrl);

              return (
                <article
                  key={item.id}
                  className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-2 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3 min-w-0">
                        {itemImage && (
                          <div className="relative shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewImageUrl(itemImage)}
                              className="w-12 h-12 rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-700 block cursor-pointer hover:opacity-90"
                              title={strings.picture.previewTitle}
                            >
                              <img
                                src={itemImage}
                                alt={item.name || item.barcode}
                                className="w-full h-full object-cover"
                              />
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  onUpsertCountedItem({
                                    ...item,
                                    imageUrl: '',
                                    updatedAt: Date.now(),
                                  });
                                  onNotify(strings.picture.updatedToast, 'info');
                                }}
                                aria-label={strings.picture.removeBtn}
                                title={strings.picture.removeBtn}
                                className="absolute -top-1.5 -end-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-xs cursor-pointer"
                              >
                                <X className="w-3 h-3" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white">
                            {item.name || qc.unnamedItem}
                          </h3>
                          <p className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400 mt-0.5">
                            {qc.barcodeLabel.split(' ')[0]}: {item.barcode}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {canEdit && (
                          <label
                            title={itemImage ? strings.picture.changeBtn : strings.picture.uploadBtn}
                            className="min-h-[36px] px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 hover:border-[#F75D08] text-xs font-bold text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ImagePlus className="w-4 h-4 text-[#F75D08]" aria-hidden="true" />
                            <span className="hidden sm:inline">
                              {itemImage ? strings.picture.changeBtn : strings.picture.uploadBtn}
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                void handlePickCompressedImage(f, (url) => {
                                  onUpsertCountedItem({
                                    ...item,
                                    imageUrl: url,
                                    updatedAt: Date.now(),
                                  });
                                  onNotify(strings.picture.updatedToast, 'success');
                                });
                              }}
                              className="hidden"
                            />
                          </label>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onDeleteCountedItem(item.id, item.sessionId)}
                            aria-label={qc.deleteAria}
                            className="w-9 h-9 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {(effectiveRecordSessionFilter === 'ALL' ||
                        filterableSessions.length > 1) && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 font-bold text-neutral-800 dark:text-neutral-200">
                          <Store className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                          <span>
                            {qc.storeBadgePrefix}: {itemStoreLabel}
                          </span>
                        </span>
                      )}

                      {/* Category Badge or Dropdown */}
                      {canEdit ? (
                        <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900">
                          <Tag className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                          <select
                            value={item.category}
                            onChange={(e) =>
                              onUpsertCountedItem({
                                ...item,
                                category: e.target.value,
                                updatedAt: Date.now(),
                              })
                            }
                            className="bg-transparent text-xs font-semibold focus:outline-none cursor-pointer"
                          >
                            {categories.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {locale === 'ar' ? cat.nameAr : cat.nameEn}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 font-semibold">
                          <Tag className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                          {getCategoryLabel(item.category, categories, locale)}
                        </span>
                      )}

                      {/* Shelf / Location Badge or Inline Input */}
                      {canEdit && (!hasRestrictedShelves || resolvedConcreteBins.length > 1) ? (
                        hasRestrictedShelves && resolvedConcreteBins.length > 0 ? (
                          <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 font-bold">
                            <MapPin className="w-3.5 h-3.5 text-[#F75D08] shrink-0" aria-hidden="true" />
                            <span>{qc.shelfLabel}:</span>
                            <select
                              value={item.shelf || activeAssignedShelf}
                              onChange={(e) =>
                                onUpsertCountedItem({
                                  ...item,
                                  shelf: e.target.value,
                                  updatedAt: Date.now(),
                                })
                              }
                              className="bg-transparent font-bold focus:outline-none cursor-pointer"
                            >
                              {resolvedConcreteBins.map((shelf) => (
                                <option key={shelf} value={shelf}>
                                  {shelf}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 font-bold">
                            <MapPin className="w-3.5 h-3.5 text-[#F75D08] shrink-0" aria-hidden="true" />
                            <span>{qc.shelfLabel}:</span>
                            <input
                              type="text"
                              value={item.shelf || ''}
                              placeholder={qc.noShelf}
                              onChange={(e) =>
                                onUpsertCountedItem({
                                  ...item,
                                  shelf: e.target.value.slice(0, 80),
                                  updatedAt: Date.now(),
                                })
                              }
                              className="w-20 bg-transparent font-bold focus:outline-none"
                            />
                          </label>
                        )
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 font-bold">
                          <MapPin className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                          {qc.shelfLabel}: {item.shelf || qc.noShelf}
                        </span>
                      )}

                      {item.expiryDate && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-800 font-mono text-[11px]">
                          <Calendar className="w-3.5 h-3.5 text-neutral-500" />
                          {item.expiryDate}
                        </span>
                      )}

                      <span className="inline-flex items-center gap-1 text-[#F75D08] font-bold">
                        <User className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {locale === 'ar' ? 'المستخدم' : 'User'}: {userDisplayLabel}
                        </span>
                      </span>

                      {!canEdit && !isItemSessionArchived && (
                        <span className="inline-flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{qc.readOnlyOtherUser}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Quantity Controls */}
                  <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-neutral-200 dark:border-neutral-800 shrink-0">
                    <span className="text-xs font-bold text-neutral-500 sm:hidden">
                      {qc.qtyLabel}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!canEdit || displayedQty <= 0}
                        onClick={() =>
                          handleRowQuantityChange(
                            item,
                            displayedQty - 1,
                            activeFilterUserName
                          )
                        }
                        className="w-10 h-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>

                      <input
                        type="number"
                        min={0}
                        disabled={!canEdit}
                        value={displayedQty}
                        onChange={(e) => {
                          const parsedVal = Number.parseInt(e.target.value, 10);
                          handleRowQuantityChange(
                            item,
                            Number.isNaN(parsedVal) ? 0 : Math.max(0, parsedVal),
                            activeFilterUserName
                          );
                        }}
                        className="w-16 h-10 text-center font-mono text-base font-extrabold tabular-nums rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-70 focus:outline-none focus:border-[#F75D08]"
                      />

                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() =>
                          handleRowQuantityChange(
                            item,
                            displayedQty + 1,
                            activeFilterUserName
                          )
                        }
                        className="w-10 h-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
            </div>

            {totalRecordsPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs font-bold">
                <span className="text-neutral-600 dark:text-neutral-300">
                  {qc.paginationPageOf(safeRecordsPage, totalRecordsPages, visibleItems.length)}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeRecordsPage <= 1}
                    onClick={() => setRecordsPage((p) => Math.max(1, p - 1))}
                    className="min-h-[34px] px-3 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{qc.paginationPrev}</span>
                  </button>
                  <button
                    type="button"
                    disabled={safeRecordsPage >= totalRecordsPages}
                    onClick={() => setRecordsPage((p) => Math.min(totalRecordsPages, p + 1))}
                    className="min-h-[34px] px-3 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40 cursor-pointer"
                  >
                    <span>{qc.paginationNext}</span>
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Complete Stocktake Confirmation Modal */}
      {showCompleteConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="complete-stocktake-confirm-title"
          onClick={() => {
            if (!isSubmittingStocktake) setShowCompleteConfirmModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3
                  id="complete-stocktake-confirm-title"
                  className="text-base font-extrabold text-neutral-900 dark:text-white"
                >
                  {qc.completeConfirmTitle}
                </h3>
                <p className="text-xs sm:text-sm font-semibold text-neutral-600 dark:text-neutral-300">
                  {qc.completeConfirmMessage}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSubmittingStocktake}
                onClick={() => setShowCompleteConfirmModal(false)}
                className="min-h-[40px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs sm:text-sm font-bold text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 cursor-pointer"
              >
                {qc.cancelBtn}
              </button>
              <button
                type="button"
                disabled={isSubmittingStocktake}
                onClick={() => void handleClickCompleteStocktake()}
                className="min-h-[40px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingStocktake ? qc.completingStocktakeBtn : qc.completeConfirmYes}
              </button>
            </div>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        isOpen={cameraOpen}
        strings={strings.camera}
        lastScannedFeedback={lastCameraFeedback}
        onScan={(code) => {
          setBarcodeInput(code);
          void performLookup(code, true);
        }}
        onClose={() => setCameraOpen(false)}
      />

      <DuplicateAlertModal
        existingItem={duplicateCandidate?.existing || null}
        strings={strings.duplicateModal}
        initialAddQty={duplicateCandidate?.addQty || 1}
        onConfirmAdd={handleConfirmDuplicateAdd}
        onCancel={() => setDuplicateCandidate(null)}
      />

      {/* Item Picture Lightbox Preview Modal */}
      {previewImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">
                {strings.picture.previewTitle}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewImageUrl(null)}
                aria-label={strings.picture.closePreview}
                className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-950 flex items-center justify-center max-h-[65vh]">
              <img
                src={previewImageUrl}
                alt={strings.picture.previewTitle}
                className="max-w-full max-h-[60vh] object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
