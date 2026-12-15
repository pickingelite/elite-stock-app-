import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  ImagePlus,
  Lock,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Store,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { getCategoryLabel } from '../data/categories';
import { StocktakingStrings } from '../data/stocktakingStrings';
import {
  ComparisonReview,
  ComparisonRow,
  ComparisonStatus,
  CountedItem,
  Locale,
  ProductCategory,
  StocktakeSession,
  SystemStockItem,
  UserPermissions,
  UserRole,
  UserSystemStockDataset,
} from '../types/stocktaking';
import {
  downloadSampleSystemStockExcel,
  exportComparisonExcel,
  parseSystemStockExcelWithStores,
} from '../utils/excelData';
import { unwrapBarcodeText } from '../utils/excelHelper';
import { sanitizeItemImageUrl } from '../utils/imageHelper';
import { expandBarcodeCandidates } from '../utils/gs1';
import {
  EMPTY_HIERARCHY_FILTER,
  HierarchyFilterState,
  itemMatchesHierarchyFilter,
} from '../utils/hierarchy';
import { getDefaultPermissionsForRole } from '../utils/permissions';
import { SecurityPasswordRecord } from '../utils/securityCrypto';
import { mergeSessionSystemStocks } from '../utils/sessionAccess';
import { HierarchicalFilterBar } from './HierarchicalFilterBar';
import { OwnerSecretCodeModal } from './OwnerSecretCodeModal';

const COMPARISON_PAGE_SIZE = 50;

export interface SessionComparisonDataset {
  countedItems: CountedItem[];
  systemStock: SystemStockItem[];
  systemFileName: string;
  userSystemStocks?: Record<string, UserSystemStockDataset>;
  reviews?: Record<string, ComparisonReview>;
}

interface ComparisonTabProps {
  locale: Locale;
  strings: StocktakingStrings;
  isOwner?: boolean;
  userRole?: UserRole;
  permissions?: UserPermissions;
  securityConfig?: SecurityPasswordRecord | null;
  ownerPins?: string[];
  currentUserName?: string;
  activeSession: StocktakeSession | null;
  allSessions: StocktakeSession[];
  sessionDatasets: Record<string, SessionComparisonDataset>;
  isLoadingAllStores?: boolean;
  onRefreshAllStores?: () => void;
  categories: ProductCategory[];
  countedItems: CountedItem[];
  systemStock: SystemStockItem[];
  systemFileName: string;
  sessionReviews?: Record<string, ComparisonReview>;
  onUpsertComparisonReview?: (review: ComparisonReview) => void;
  onInlineEditCountedQty?: (row: ComparisonRow, newQty: number) => Promise<void> | void;
  onDeleteComparisonRow?: (row: ComparisonRow) => Promise<void> | void;
  onDeleteComparisonRowsBatch?: (rows: ComparisonRow[]) => Promise<void> | void;
  onUploadSystemStock: (items: SystemStockItem[], fileName: string) => void;
  onClearSystemStock: () => void;
  onUploadSystemStockForSession?: (
    sessionId: string,
    items: SystemStockItem[],
    fileName: string
  ) => void;
  onClearSystemStockForSession?: (sessionId: string) => void;
  onNotify: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

type FilterStatus =
  | 'all'
  | 'variances'
  | 'shortage'
  | 'surplus'
  | 'matched'
  | 'unlisted'
  | 'reconciledOnly'
  | 'unreconciledOnly';

export function computeSessionComparisonRows(
  session: StocktakeSession,
  countedItems: CountedItem[],
  systemStock: SystemStockItem[],
  locale: Locale,
  unnamedLabel: string,
  reviews: Record<string, ComparisonReview> = {}
): ComparisonRow[] {
  interface Acc {
    key: string;
    barcode: string;
    name: string;
    category: string;
    shelf: string;
    actualCategory?: string;
    actualLocation?: string;
    traxLocation?: string;
    traxCategory?: string;
    bin?: string;
    pn?: string;
    sn?: string;
    excelActualQty?: number;
    excelVariance?: number;
    excelNote?: string;
    imageUrl: string;
    systemQty: number;
    countedQty: number;
    hasSystemEntry: boolean;
    userBreakdown: Record<string, number>;
    updatedAt: number;
  }

  const systemByBarcode = new Map<string, SystemStockItem[]>();
  for (const s of systemStock) {
    const code = unwrapBarcodeText(s.barcode);
    if (!code) continue;
    const arr = systemByBarcode.get(code);
    if (arr) arr.push(s);
    else systemByBarcode.set(code, [s]);
  }

  const map = new Map<string, Acc>();
  const normShelf = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const makeFullKey = (
    b: string,
    sh: string,
    loc = '',
    trax = '',
    pn = '',
    sn = ''
  ) =>
    [
      unwrapBarcodeText(b),
      normShelf(loc),
      normShelf(trax),
      normShelf(sh),
      normShelf(pn),
      normShelf(sn),
    ].join('::');

  const keyForSys = (sys: SystemStockItem) =>
    makeFullKey(
      sys.barcode,
      sys.bin || sys.shelf || '',
      sys.actualLocation || '',
      sys.traxLocation || '',
      sys.pn || '',
      sys.sn || ''
    );

  for (const sys of systemStock) {
    const cleanBarcode = unwrapBarcodeText(sys.barcode);
    if (!cleanBarcode) continue;
    const key = keyForSys(sys);
    const existing = map.get(key);
    const sysImg = sanitizeItemImageUrl(sys.imageUrl);
    if (!existing) {
      map.set(key, {
        key,
        barcode: cleanBarcode,
        name: (sys.description || sys.name || '').trim(),
        category: sys.category || 'other',
        shelf: (sys.bin || sys.shelf || sys.traxLocation || sys.actualLocation || '').trim(),
        ...(sys.actualCategory ? { actualCategory: sys.actualCategory } : {}),
        ...(sys.actualLocation ? { actualLocation: sys.actualLocation } : {}),
        ...(sys.traxLocation ? { traxLocation: sys.traxLocation } : {}),
        ...(sys.traxCategory ? { traxCategory: sys.traxCategory } : {}),
        ...(sys.bin ? { bin: sys.bin } : {}),
        ...(sys.pn ? { pn: sys.pn } : {}),
        ...(sys.sn ? { sn: sys.sn } : {}),
        ...(sys.actualQty !== undefined ? { excelActualQty: sys.actualQty } : {}),
        ...(sys.variance !== undefined ? { excelVariance: sys.variance } : {}),
        ...(sys.note ? { excelNote: sys.note } : {}),
        imageUrl: sysImg,
        systemQty: Number(sys.systemQty) || 0,
        countedQty: 0,
        hasSystemEntry: true,
        userBreakdown: {},
        updatedAt: 0,
      });
    } else {
      existing.systemQty += Number(sys.systemQty) || 0;
      if (!existing.name && sys.name.trim()) existing.name = sys.name.trim();
      if (!existing.imageUrl && sysImg) existing.imageUrl = sysImg;
    }
  }

  // Track which multi-location barcodes have at least one location-specific count
  const multiLocHasShelfCount = new Set<string>();
  for (const item of countedItems) {
    const sNorm = normShelf(item.bin || item.shelf || '');
    if (!sNorm) continue;
    const rawCode = unwrapBarcodeText(item.barcode);
    for (const candidate of expandBarcodeCandidates(rawCode)) {
      const hits = systemByBarcode.get(candidate);
      if (hits && hits.some((h) => normShelf(h.bin || h.shelf) === sNorm)) {
        multiLocHasShelfCount.add(candidate);
        break;
      }
    }
  }

  // Track single-entry system SKUs whose shelf may be adopted from the first counted row
  const singleSysResolvedKey = new Map<string, string>();

  for (const item of countedItems) {
    const rawCode = unwrapBarcodeText(item.barcode);
    let resolvedCode = rawCode;
    let resolvedShelf = (item.bin || item.shelf || '').trim();

    const exactHit = systemByBarcode.get(rawCode);
    let sysHits: SystemStockItem[] = exactHit && exactHit.length > 0 ? exactHit : [];
    if (sysHits.length === 0) {
      const candidates = expandBarcodeCandidates(rawCode);
      for (const candidate of candidates) {
        const hit = systemByBarcode.get(candidate);
        if (hit && hit.length > 0) {
          sysHits = hit;
          resolvedCode = candidate;
          break;
        }
      }
    }

    let resolvedAccKey = '';

    if (sysHits.length === 1) {
      const onlyHit = sysHits[0];
      const prevMovedKey = singleSysResolvedKey.get(resolvedCode);
      if (prevMovedKey !== undefined) {
        if (!(onlyHit.bin || onlyHit.shelf || '').trim() && resolvedShelf) {
          const sysEntry = map.get(prevMovedKey);
          if (sysEntry) {
            const sep = locale === 'ar' ? '، ' : ', ';
            const existingShelves = sysEntry.shelf
              .split(/،|,/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (!existingShelves.some((s) => normShelf(s) === normShelf(resolvedShelf))) {
              sysEntry.shelf = [...existingShelves, resolvedShelf].join(sep);
            }
          }
        }
        resolvedAccKey = prevMovedKey;
      } else {
        const sysKey = keyForSys(onlyHit);
        if (!resolvedShelf) {
          resolvedAccKey = sysKey;
        } else if (map.has(sysKey)) {
          const sysEntry = map.get(sysKey)!;
          if (!(onlyHit.bin || onlyHit.shelf || '').trim()) {
            const nextKey = makeFullKey(
              resolvedCode,
              resolvedShelf,
              onlyHit.actualLocation || item.actualLocation || '',
              onlyHit.traxLocation || item.traxLocation || '',
              onlyHit.pn || item.pn || '',
              onlyHit.sn || item.sn || ''
            );
            map.delete(sysKey);
            sysEntry.key = nextKey;
            sysEntry.shelf = resolvedShelf;
            map.set(nextKey, sysEntry);
            singleSysResolvedKey.set(resolvedCode, nextKey);
            resolvedAccKey = nextKey;
          } else if (normShelf(onlyHit.bin || onlyHit.shelf) === normShelf(resolvedShelf)) {
            resolvedAccKey = sysKey;
            singleSysResolvedKey.set(resolvedCode, sysKey);
          } else {
            resolvedAccKey = makeFullKey(
              resolvedCode,
              resolvedShelf,
              item.actualLocation || '',
              item.traxLocation || '',
              item.pn || '',
              item.sn || ''
            );
          }
        }
      }
    } else if (sysHits.length > 1) {
      if (!resolvedShelf && !multiLocHasShelfCount.has(resolvedCode)) {
        const combinedKey = makeFullKey(resolvedCode, '__combined__');
        let combinedAcc = map.get(combinedKey);
        if (!combinedAcc) {
          let totalSys = 0;
          let combinedImg = '';
          const shelfNames: string[] = [];
          for (const hit of sysHits) {
            const k = keyForSys(hit);
            const entry = map.get(k);
            if (entry) {
              totalSys += entry.systemQty;
              if (!combinedImg && entry.imageUrl) {
                combinedImg = entry.imageUrl;
              }
              if (entry.shelf && !shelfNames.includes(entry.shelf)) {
                shelfNames.push(entry.shelf);
              }
              map.delete(k);
            } else if (!combinedImg && hit.imageUrl) {
              combinedImg = sanitizeItemImageUrl(hit.imageUrl);
            }
          }
          combinedAcc = {
            key: combinedKey,
            barcode: resolvedCode,
            name: sysHits[0].name.trim() || item.name.trim(),
            category: sysHits[0].category || item.category || 'other',
            shelf: shelfNames.join(locale === 'ar' ? '، ' : ', '),
            ...(sysHits[0].actualCategory ? { actualCategory: sysHits[0].actualCategory } : {}),
            ...(sysHits[0].actualLocation ? { actualLocation: sysHits[0].actualLocation } : {}),
            ...(sysHits[0].traxLocation ? { traxLocation: sysHits[0].traxLocation } : {}),
            ...(sysHits[0].traxCategory ? { traxCategory: sysHits[0].traxCategory } : {}),
            ...(sysHits[0].pn ? { pn: sysHits[0].pn } : {}),
            imageUrl: combinedImg || sanitizeItemImageUrl(item.imageUrl),
            systemQty: totalSys,
            countedQty: 0,
            hasSystemEntry: true,
            userBreakdown: {},
            updatedAt: 0,
          };
          map.set(combinedKey, combinedAcc);
        }
        resolvedAccKey = combinedKey;
      } else {
        // Match against the exact hierarchy hit if available
        const exactHierarchyHit = sysHits.find((h) => {
          if (item.actualLocation && normShelf(h.actualLocation || '') !== normShelf(item.actualLocation)) {
            return false;
          }
          if (item.traxLocation && normShelf(h.traxLocation || '') !== normShelf(item.traxLocation)) {
            return false;
          }
          if (resolvedShelf && normShelf(h.bin || h.shelf || '') !== normShelf(resolvedShelf)) {
            return false;
          }
          if (item.pn && h.pn && normShelf(h.pn) !== normShelf(item.pn)) return false;
          if (item.sn && h.sn && normShelf(h.sn) !== normShelf(item.sn)) return false;
          return true;
        });
        const shelfOnlyHit =
          exactHierarchyHit ??
          sysHits.find((h) => normShelf(h.bin || h.shelf || '') === normShelf(resolvedShelf));
        if (shelfOnlyHit) {
          resolvedAccKey = keyForSys(shelfOnlyHit);
        }
      }
    }

    const key =
      resolvedAccKey ||
      makeFullKey(
        resolvedCode,
        resolvedShelf,
        item.actualLocation || '',
        item.traxLocation || '',
        item.pn || '',
        item.sn || ''
      );

    let acc = map.get(key);
    const countedImg = sanitizeItemImageUrl(item.imageUrl);
    if (!acc) {
      const hitImg = sysHits.map((h) => sanitizeItemImageUrl(h.imageUrl)).find(Boolean) || '';
      const refHit = sysHits[0];
      acc = {
        key,
        barcode: resolvedCode,
        name: item.name.trim() || refHit?.name?.trim() || '',
        category: item.category || refHit?.category || 'other',
        shelf: resolvedShelf,
        actualCategory: item.actualCategory || refHit?.actualCategory,
        actualLocation: item.actualLocation || refHit?.actualLocation,
        traxLocation: item.traxLocation || refHit?.traxLocation,
        traxCategory: item.traxCategory || refHit?.traxCategory,
        bin: item.bin || resolvedShelf || refHit?.bin,
        pn: item.pn || refHit?.pn,
        sn: item.sn || refHit?.sn,
        imageUrl: countedImg || hitImg,
        systemQty: 0,
        countedQty: 0,
        hasSystemEntry: false,
        userBreakdown: {},
        updatedAt: item.updatedAt || 0,
      };
      map.set(key, acc);
    } else {
      if (!acc.name && item.name.trim()) acc.name = item.name.trim();
      if (item.category && acc.category === 'other') acc.category = item.category;
      if (!acc.actualCategory && item.actualCategory) acc.actualCategory = item.actualCategory;
      if (!acc.actualLocation && item.actualLocation) acc.actualLocation = item.actualLocation;
      if (!acc.traxLocation && item.traxLocation) acc.traxLocation = item.traxLocation;
      if (!acc.traxCategory && item.traxCategory) acc.traxCategory = item.traxCategory;
      if (!acc.bin && item.bin) acc.bin = item.bin;
      if (!acc.pn && item.pn) acc.pn = item.pn;
      if (!acc.sn && item.sn) acc.sn = item.sn;
      if (countedImg) acc.imageUrl = countedImg;
    }

    acc.countedQty += item.quantity;
    const breakdown = item.userBreakdown || {};
    const keys = Object.keys(breakdown);
    if (keys.length > 0) {
      for (const u of keys) {
        acc.userBreakdown[u] = (acc.userBreakdown[u] || 0) + (breakdown[u] || 0);
      }
    } else if (item.countedByName) {
      acc.userBreakdown[item.countedByName] =
        (acc.userBreakdown[item.countedByName] || 0) + item.quantity;
    }
    if (item.updatedAt > acc.updatedAt) acc.updatedAt = item.updatedAt;
  }

  return Array.from(map.values()).map((acc) => {
    const difference = acc.countedQty - acc.systemQty;
    let status: ComparisonStatus = 'matched';
    if (!acc.hasSystemEntry) {
      status = 'unlisted';
    } else if (difference < 0) {
      status = 'shortage';
    } else if (difference > 0) {
      status = 'surplus';
    }

    const usersLabel = Object.entries(acc.userBreakdown)
      .filter(([, q]) => q > 0 || acc.countedQty === 0)
      .map(([u, q]) => `${u} (${q})`)
      .join(locale === 'ar' ? '، ' : ', ');

    const rev = reviews[acc.key];
    return {
      key: `${session.id}::${acc.key}`,
      rowKey: acc.key,
      sessionId: session.id,
      storeName: session.clientName,
      barcode: acc.barcode,
      name: acc.name || unnamedLabel,
      category: acc.category || 'other',
      shelf: acc.shelf,
      ...(acc.actualCategory ? { actualCategory: acc.actualCategory } : {}),
      ...(acc.actualLocation ? { actualLocation: acc.actualLocation } : {}),
      ...(acc.traxLocation ? { traxLocation: acc.traxLocation } : {}),
      ...(acc.traxCategory ? { traxCategory: acc.traxCategory } : {}),
      ...(acc.bin ? { bin: acc.bin } : {}),
      ...(acc.pn ? { pn: acc.pn } : {}),
      ...(acc.sn ? { sn: acc.sn } : {}),
      ...(acc.excelActualQty !== undefined ? { excelActualQty: acc.excelActualQty } : {}),
      ...(acc.excelVariance !== undefined ? { excelVariance: acc.excelVariance } : {}),
      ...(acc.excelNote ? { excelNote: acc.excelNote } : {}),
      ...(acc.imageUrl ? { imageUrl: acc.imageUrl } : {}),
      systemQty: acc.systemQty,
      countedQty: acc.countedQty,
      difference,
      status,
      userBreakdown: acc.userBreakdown,
      usersLabel,
      matched: Boolean(rev?.matched),
      matchedByName: rev?.matchedByName || '',
      matchedAt: rev?.matchedAt,
      notes: rev?.notes || '',
      updatedAt: acc.updatedAt,
    };
  });
}

export function ComparisonTab({
  locale,
  strings,
  isOwner = false,
  userRole,
  permissions,
  securityConfig,
  ownerPins = [],
  currentUserName = '',
  activeSession,
  allSessions,
  sessionDatasets,
  isLoadingAllStores = false,
  onRefreshAllStores,
  categories,
  countedItems,
  systemStock,
  systemFileName,
  sessionReviews = {},
  onUpsertComparisonReview,
  onInlineEditCountedQty,
  onDeleteComparisonRow,
  onDeleteComparisonRowsBatch,
  onUploadSystemStock,
  onClearSystemStock,
  onUploadSystemStockForSession,
  onClearSystemStockForSession,
  onNotify,
}: ComparisonTabProps) {
  const cp = strings.comparison;
  const effectiveRole: UserRole = userRole ?? (isOwner ? 'owner' : 'counter');
  const perms: UserPermissions = permissions ?? getDefaultPermissionsForRole(effectiveRole);
  const canUploadSystem = perms.canUploadExcel || perms.canManageSessions;
  const canReview = perms.canReviewComparison;
  const canInlineEditQty =
    Boolean(onInlineEditCountedQty) &&
    perms.canEditDeleteCounts &&
    (effectiveRole === 'owner' || effectiveRole === 'supervisor' || perms.canReviewComparison);
  const canDeleteRows = perms.canDeleteComparisonRows;
  const canViewSysQty = perms.viewSystemQty;
  const canExport = perms.canExportReports;
  const isReadOnlyComparison =
    !canReview && !canDeleteRows && !canUploadSystem && !canInlineEditQty;

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sessionScope, setSessionScope] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [hierarchyFilter, setHierarchyFilter] = useState<HierarchyFilterState>(
    EMPTY_HIERARCHY_FILTER
  );
  const [userFilter, setUserFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [notesDraftByKey, setNotesDraftByKey] = useState<Record<string, string>>({});
  const [qtyDraftByKey, setQtyDraftByKey] = useState<Record<string, string>>({});
  const [savingQtyKey, setSavingQtyKey] = useState<string | null>(null);
  const [uploadSummaryBanner, setUploadSummaryBanner] = useState<string | null>(null);
  const [confirmDeleteRowKey, setConfirmDeleteRowKey] = useState<string | null>(null);
  const [confirmClearBatchOpen, setConfirmClearBatchOpen] = useState(false);
  const [isDeletingBatch, setIsDeletingBatch] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [pendingSecretAction, setPendingSecretAction] = useState<
    | {
        type: 'replace-system';
        grouped: Array<{ session: StocktakeSession; items: SystemStockItem[] }>;
        fileName: string;
        summaryMsg: string;
      }
    | { type: 'clear-system' }
    | { type: 'delete-row'; row: ComparisonRow }
    | { type: 'clear-batch'; rows: ComparisonRow[] }
    | { type: 'zero-qty'; row: ComparisonRow; newQty: number }
    | null
  >(null);

  useEffect(() => {
    if (!previewImageUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewImageUrl(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewImageUrl]);

  const scopedSessions = useMemo(() => {
    if (allSessions.length === 0) return activeSession ? [activeSession] : [];
    return allSessions;
  }, [allSessions, activeSession]);

  const effectiveScope = useMemo(() => {
    if (sessionScope === 'ALL') return 'ALL';
    if (scopedSessions.some((s) => s.id === sessionScope)) return sessionScope;
    return 'ALL';
  }, [sessionScope, scopedSessions]);

  const targetSession = useMemo(() => {
    if (effectiveScope !== 'ALL') {
      return scopedSessions.find((s) => s.id === effectiveScope) ?? activeSession;
    }
    return activeSession ?? scopedSessions[0] ?? null;
  }, [effectiveScope, scopedSessions, activeSession]);

  const targetDataset = useMemo<SessionComparisonDataset>(() => {
    if (!targetSession) {
      return { countedItems, systemStock, systemFileName, reviews: sessionReviews };
    }
    if (sessionDatasets[targetSession.id]) {
      return sessionDatasets[targetSession.id];
    }
    if (activeSession && targetSession.id === activeSession.id) {
      return { countedItems, systemStock, systemFileName, reviews: sessionReviews };
    }
    return {
      countedItems: [],
      systemStock: [],
      systemFileName: targetSession.systemFileName || '',
      userSystemStocks: {},
      reviews: {},
    };
  }, [
    targetSession,
    sessionDatasets,
    activeSession,
    countedItems,
    systemStock,
    systemFileName,
    sessionReviews,
  ]);

  const targetMergedSystemStock = useMemo(
    () => mergeSessionSystemStocks(targetDataset.systemStock, targetDataset.userSystemStocks),
    [targetDataset]
  );

  const targetUserFilesCount = useMemo(
    () =>
      Object.values(targetDataset.userSystemStocks || {}).filter(
        (ds) => ds && ds.items.length > 0
      ).length,
    [targetDataset.userSystemStocks]
  );

  const loadedStoresStats = useMemo(() => {
    let withSystem = 0;
    let totalSysRows = 0;
    for (const s of scopedSessions) {
      const ds =
        sessionDatasets[s.id] ??
        (activeSession && s.id === activeSession.id
          ? { countedItems, systemStock, systemFileName }
          : { countedItems: [], systemStock: [], systemFileName: '' });
      const mergedSys = mergeSessionSystemStocks(ds.systemStock, ds.userSystemStocks);
      if (mergedSys.length > 0) {
        withSystem += 1;
        totalSysRows += mergedSys.length;
      }
    }
    return {
      totalStores: scopedSessions.length,
      withSystem,
      totalSysRows,
    };
  }, [scopedSessions, sessionDatasets, activeSession, countedItems, systemStock, systemFileName]);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canUploadSystem) return;
    try {
      const parsed = await parseSystemStockExcelWithStores(file);
      if (parsed.items.length === 0) {
        onNotify(
          locale === 'ar' ? 'الملف فارغ أو لا يحتوي على باركود.' : 'No valid rows found.',
          'error'
        );
        return;
      }

      const normStore = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
      const normKeyPart = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
      const dedupeSystemItems = (rows: SystemStockItem[]): SystemStockItem[] => {
        const deduped = new Map<string, SystemStockItem>();
        for (const row of rows) {
          const code = unwrapBarcodeText(row.barcode);
          if (!code) continue;
          const k = [
            code,
            normKeyPart(row.actualLocation || ''),
            normKeyPart(row.traxLocation || ''),
            normKeyPart(row.bin || row.shelf || ''),
            normKeyPart(row.pn || ''),
            normKeyPart(row.sn || ''),
          ].join('::');
          const prev = deduped.get(k);
          const cleanImg = sanitizeItemImageUrl(row.imageUrl);
          if (!prev) {
            deduped.set(k, {
              ...row,
              barcode: code,
              name: row.name,
              shelf: (row.bin || row.shelf || row.traxLocation || row.actualLocation || '').trim(),
              category: row.category,
              systemQty: Number(row.systemQty) || 0,
              ...(cleanImg ? { imageUrl: cleanImg } : {}),
            });
          } else {
            prev.systemQty += Number(row.systemQty) || 0;
            if (prev.allQty !== undefined) prev.allQty = prev.systemQty;
            if (!prev.name && row.name) prev.name = row.name;
            if (!prev.category && row.category) prev.category = row.category;
            if (!prev.actualCategory && row.actualCategory) prev.actualCategory = row.actualCategory;
            if (!prev.imageUrl && cleanImg) prev.imageUrl = cleanImg;
          }
        }
        return Array.from(deduped.values());
      };

      const sessionByStore = new Map<string, StocktakeSession>();
      for (const s of scopedSessions) {
        const k = normStore(s.clientName);
        if (k && !sessionByStore.has(k)) sessionByStore.set(k, s);
      }

      const groupedBySessionId = new Map<
        string,
        { session: StocktakeSession; rows: SystemStockItem[] }
      >();

      const appendToSession = (sess: StocktakeSession, row: SystemStockItem) => {
        let bucket = groupedBySessionId.get(sess.id);
        if (!bucket) {
          bucket = { session: sess, rows: [] };
          groupedBySessionId.set(sess.id, bucket);
        }
        bucket.rows.push(row);
      };

      const anyRowMatchesAnyStore =
        parsed.hasStoreColumn &&
        parsed.items.some((r) => r.storeName && sessionByStore.has(normStore(r.storeName)));

      if (effectiveScope === 'ALL' && anyRowMatchesAnyStore && onUploadSystemStockForSession) {
        for (const r of parsed.items) {
          const matchedSess = r.storeName ? sessionByStore.get(normStore(r.storeName)) : undefined;
          if (matchedSess) {
            appendToSession(matchedSess, r);
          } else if (targetSession) {
            appendToSession(targetSession, r);
          }
        }
      } else if (targetSession) {
        const targetStoreNorm = normStore(targetSession.clientName);
        const hasTargetStoreMatch =
          parsed.hasStoreColumn &&
          parsed.items.some((r) => r.storeName && normStore(r.storeName) === targetStoreNorm);
        const filtered = hasTargetStoreMatch
          ? parsed.items.filter(
              (r) => !r.storeName || normStore(r.storeName) === targetStoreNorm
            )
          : parsed.items;
        for (const r of filtered) {
          appendToSession(targetSession, r);
        }
      }

      if (groupedBySessionId.size === 0) {
        onNotify(
          locale === 'ar'
            ? 'لم تتطابق صفوف الملف مع الجلسة المحددة.'
            : 'No rows matched the selected session.',
          'error'
        );
        return;
      }

      let totalUploadedRows = 0;
      let totalUpdatedCounted = 0;
      let totalMatchedEqual = 0;
      let totalVariances = 0;
      let replacesExistingStock = false;
      const preparedGroups: Array<{ session: StocktakeSession; items: SystemStockItem[] }> = [];

      for (const { session: sess, rows: rawRows } of groupedBySessionId.values()) {
        const cleanItems = dedupeSystemItems(rawRows);
        if (cleanItems.length === 0) continue;
        totalUploadedRows += cleanItems.length;

        const existingDs =
          sessionDatasets[sess.id] ??
          (activeSession && sess.id === activeSession.id
            ? { countedItems, systemStock, systemFileName, reviews: sessionReviews }
            : { countedItems: [], systemStock: [], systemFileName: '', reviews: {} });

        if (existingDs.systemStock.length > 0) {
          replacesExistingStock = true;
        }

        const nextMerged = mergeSessionSystemStocks(cleanItems, existingDs.userSystemStocks);
        const nextRows = computeSessionComparisonRows(
          sess,
          existingDs.countedItems,
          nextMerged,
          locale,
          strings.quickCount.unnamedItem,
          existingDs.reviews || {}
        );
        for (const r of nextRows) {
          if (r.countedQty > 0 && r.status !== 'unlisted') {
            totalUpdatedCounted += 1;
            if (r.status === 'matched') totalMatchedEqual += 1;
            else totalVariances += 1;
          }
        }

        preparedGroups.push({ session: sess, items: cleanItems });
      }

      const summaryMsg =
        totalUpdatedCounted > 0
          ? cp.uploadSummaryWithCounted({
              fileName: file.name,
              totalRows: totalUploadedRows,
              updatedCounted: totalUpdatedCounted,
              matchedCount: totalMatchedEqual,
              varianceCount: totalVariances,
              storesCount: preparedGroups.length,
            })
          : cp.uploadSummaryNoCounted(
              file.name,
              totalUploadedRows,
              preparedGroups.length
            );

      const commitPreparedGroups = () => {
        for (const { session: sess, items: cleanItems } of preparedGroups) {
          if (onUploadSystemStockForSession) {
            onUploadSystemStockForSession(sess.id, cleanItems, file.name);
          } else {
            onUploadSystemStock(cleanItems, file.name);
          }
        }
        setUploadSummaryBanner(summaryMsg);
        onNotify(summaryMsg, 'success');
      };

      if (replacesExistingStock) {
        setPendingSecretAction({
          type: 'replace-system',
          grouped: preparedGroups,
          fileName: file.name,
          summaryMsg,
        });
      } else {
        commitPreparedGroups();
      }
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر قراءة الملف.' : 'Could not read Excel/CSV file.',
        'error'
      );
    }
  };

  const handleClearTargetSystemStock = () => {
    setPendingSecretAction({ type: 'clear-system' });
  };

  const comparisonRows = useMemo<ComparisonRow[]>(() => {
    const sessionsToCompare =
      effectiveScope === 'ALL'
        ? scopedSessions
        : targetSession
          ? [targetSession]
          : [];

    const allRows: ComparisonRow[] = [];
    for (const sess of sessionsToCompare) {
      const ds =
        sessionDatasets[sess.id] ??
        (activeSession && sess.id === activeSession.id
          ? { countedItems, systemStock, systemFileName, reviews: sessionReviews }
          : { countedItems: [], systemStock: [], systemFileName: '', reviews: {} });
      const mergedSys = mergeSessionSystemStocks(ds.systemStock, ds.userSystemStocks);
      const sessReviews =
        ds.reviews ?? (activeSession && sess.id === activeSession.id ? sessionReviews : {});
      const rows = computeSessionComparisonRows(
        sess,
        ds.countedItems,
        mergedSys,
        locale,
        strings.quickCount.unnamedItem,
        sessReviews
      );
      allRows.push(...rows);
    }
    return allRows;
  }, [
    effectiveScope,
    scopedSessions,
    targetSession,
    sessionDatasets,
    activeSession,
    countedItems,
    systemStock,
    systemFileName,
    sessionReviews,
    locale,
    strings.quickCount.unnamedItem,
  ]);

  const uniqueUsers = useMemo(() => {
    const set = new Set<string>();
    for (const r of comparisonRows) {
      for (const u of Object.keys(r.userBreakdown)) {
        if ((r.userBreakdown[u] || 0) > 0) set.add(u);
      }
    }
    return Array.from(set);
  }, [comparisonRows]);

  const stats = useMemo(() => {
    let matched = 0;
    let shortage = 0;
    let surplus = 0;
    let unlisted = 0;
    let reconciled = 0;
    for (const r of comparisonRows) {
      if (r.status === 'matched') matched += 1;
      else if (r.status === 'shortage') shortage += 1;
      else if (r.status === 'surplus') surplus += 1;
      else unlisted += 1;
      if (r.matched) reconciled += 1;
    }
    return { total: comparisonRows.length, matched, shortage, surplus, unlisted, reconciled };
  }, [comparisonRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return comparisonRows.filter((row) => {
      if (statusFilter === 'variances' && row.status === 'matched') return false;
      if (statusFilter === 'reconciledOnly' && !row.matched) return false;
      if (statusFilter === 'unreconciledOnly' && row.matched) return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'variances' &&
        statusFilter !== 'reconciledOnly' &&
        statusFilter !== 'unreconciledOnly' &&
        row.status !== statusFilter
      ) {
        return false;
      }
      if (!itemMatchesHierarchyFilter(row, hierarchyFilter)) return false;
      if (userFilter !== 'ALL' && !(row.userBreakdown[userFilter] > 0)) return false;
      if (!q) return true;
      return (
        row.barcode.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.shelf.toLowerCase().includes(q) ||
        (row.actualCategory || '').toLowerCase().includes(q) ||
        (row.actualLocation || '').toLowerCase().includes(q) ||
        (row.traxLocation || '').toLowerCase().includes(q) ||
        (row.bin || '').toLowerCase().includes(q) ||
        (row.pn || '').toLowerCase().includes(q) ||
        (row.sn || '').toLowerCase().includes(q) ||
        (row.storeName || '').toLowerCase().includes(q) ||
        row.usersLabel.toLowerCase().includes(q) ||
        (row.notes || '').toLowerCase().includes(q)
      );
    });
  }, [comparisonRows, statusFilter, hierarchyFilter, userFilter, searchQuery]);

  const hasActiveFilter =
    effectiveScope !== 'ALL' ||
    statusFilter !== 'all' ||
    hierarchyFilter.actualCategory !== 'ALL' ||
    hierarchyFilter.actualLocation !== 'ALL' ||
    hierarchyFilter.traxLocation !== 'ALL' ||
    hierarchyFilter.bin !== 'ALL' ||
    userFilter !== 'ALL' ||
    searchQuery.trim() !== '';

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / COMPARISON_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * COMPARISON_PAGE_SIZE;
    return filteredRows.slice(start, start + COMPARISON_PAGE_SIZE);
  }, [filteredRows, safePage]);

  useEffect(() => {
    setCurrentPage(1);
    setConfirmClearBatchOpen(false);
    setConfirmDeleteRowKey(null);
  }, [effectiveScope, statusFilter, hierarchyFilter, userFilter, searchQuery]);

  const handleResetFilters = () => {
    setSessionScope('ALL');
    setStatusFilter('all');
    setHierarchyFilter(EMPTY_HIERARCHY_FILTER);
    setUserFilter('ALL');
    setSearchQuery('');
    setCurrentPage(1);
    setConfirmClearBatchOpen(false);
  };

  const handleConfirmSingleDelete = (row: ComparisonRow) => {
    if (!canDeleteRows || !onDeleteComparisonRow) return;
    setConfirmDeleteRowKey(null);
    setPendingSecretAction({ type: 'delete-row', row });
  };

  const handleConfirmClearBatch = () => {
    if (!canDeleteRows || !onDeleteComparisonRowsBatch || filteredRows.length === 0) return;
    setConfirmClearBatchOpen(false);
    setPendingSecretAction({ type: 'clear-batch', rows: [...filteredRows] });
  };

  const handleToggleMatched = (r: ComparisonRow) => {
    if (!canReview || !onUpsertComparisonReview || !r.sessionId) return;
    const rowKey = r.rowKey || r.key.slice(r.sessionId.length + 2);
    const nextMatched = !r.matched;
    const draftNotes = Object.prototype.hasOwnProperty.call(notesDraftByKey, r.key)
      ? notesDraftByKey[r.key]
      : r.notes || '';
    onUpsertComparisonReview({
      rowKey,
      sessionId: r.sessionId,
      matched: nextMatched,
      matchedByName: nextMatched ? currentUserName : '',
      matchedAt: nextMatched ? Date.now() : undefined,
      notes: draftNotes.trim(),
      updatedAt: Date.now(),
    });
  };

  const commitNotes = (r: ComparisonRow) => {
    if (!canReview || !onUpsertComparisonReview || !r.sessionId) return;
    if (!Object.prototype.hasOwnProperty.call(notesDraftByKey, r.key)) return;
    const nextNotes = (notesDraftByKey[r.key] ?? '').trim();
    const existingNotes = (r.notes ?? '').trim();
    setNotesDraftByKey((prev) => {
      const copy = { ...prev };
      delete copy[r.key];
      return copy;
    });
    if (nextNotes === existingNotes) return;
    const rowKey = r.rowKey || r.key.slice(r.sessionId.length + 2);
    onUpsertComparisonReview({
      rowKey,
      sessionId: r.sessionId,
      matched: Boolean(r.matched),
      matchedByName: r.matchedByName || '',
      matchedAt: r.matchedAt,
      notes: nextNotes,
      updatedAt: Date.now(),
    });
  };

  const commitCountedQty = async (r: ComparisonRow) => {
    if (!canInlineEditQty || !onInlineEditCountedQty) return;
    if (!Object.prototype.hasOwnProperty.call(qtyDraftByKey, r.key)) return;
    const raw = (qtyDraftByKey[r.key] ?? '').trim();
    setQtyDraftByKey((prev) => {
      const copy = { ...prev };
      delete copy[r.key];
      return copy;
    });
    if (!raw) return;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed < 0 || parsed === r.countedQty) return;
    if (parsed === 0) {
      setPendingSecretAction({ type: 'zero-qty', row: r, newQty: 0 });
      return;
    }
    setSavingQtyKey(r.key);
    try {
      await onInlineEditCountedQty(r, parsed);
      onNotify(
        locale === 'ar'
          ? `تم تحديث الكمية المجرودة للصنف (${r.name || r.barcode}) إلى ${parsed}`
          : `Updated counted quantity for (${r.name || r.barcode}) to ${parsed}`,
        'success'
      );
    } finally {
      setSavingQtyKey((cur) => (cur === r.key ? null : cur));
    }
  };

  const renderStatusBadge = (row: ComparisonRow) => {
    if (row.status === 'matched') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{cp.statusLabels.matched}</span>
        </span>
      );
    }
    if (row.status === 'shortage') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-extrabold text-rose-700 dark:text-rose-400">
          <TrendingDown className="w-4 h-4 shrink-0" />
          <span>{cp.statusLabels.shortage}</span>
        </span>
      );
    }
    if (row.status === 'surplus') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-extrabold text-blue-700 dark:text-blue-400">
          <TrendingUp className="w-4 h-4 shrink-0" />
          <span>{cp.statusLabels.surplus}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-extrabold text-amber-700 dark:text-amber-400">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>{cp.statusLabels.unlisted}</span>
      </span>
    );
  };

  const targetHasSystem = targetMergedSystemStock.length > 0;
  const targetHasBaseline = targetDataset.systemStock.length > 0;
  const isAllStoresScope = effectiveScope === 'ALL' && scopedSessions.length > 1;

  return (
    <div className="space-y-5">
      {/* Header & Store Scope & Excel Import/Export Actions */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-extrabold text-neutral-900 dark:text-white">
              {cp.title}
            </h2>
            <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
              {cp.subtitle}
            </p>
            {effectiveScope === 'ALL' && scopedSessions.length > 1 ? (
              <p
                className={`text-xs font-bold pt-1 ${
                  loadedStoresStats.withSystem > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {locale === 'ar'
                  ? `الوضع الموحد: ${loadedStoresStats.withSystem} من ${loadedStoresStats.totalStores} محلات لديها ملف نظام (${loadedStoresStats.totalSysRows.toLocaleString('en-US')} صف)`
                  : `Consolidated mode: ${loadedStoresStats.withSystem}/${loadedStoresStats.totalStores} stores have a system file (${loadedStoresStats.totalSysRows.toLocaleString('en-US')} rows)`}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <p
                  className={`text-xs font-bold ${
                    targetHasSystem
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  {targetHasSystem
                    ? targetUserFilesCount > 0 && !targetHasBaseline
                      ? locale === 'ar'
                        ? `تم دمج ${targetMergedSystemStock.length.toLocaleString('en-US')} سجل من ملفات ${targetUserFilesCount} مستخدم`
                        : `Merged ${targetMergedSystemStock.length.toLocaleString('en-US')} rows from ${targetUserFilesCount} user Excel file(s)`
                      : `${cp.loadedSystemInfo(
                          targetMergedSystemStock.length,
                          targetDataset.systemFileName
                        )}${
                          targetUserFilesCount > 0
                            ? locale === 'ar'
                              ? ` + (${targetUserFilesCount} ملفات مستخدمين)`
                              : ` + (${targetUserFilesCount} user files)`
                            : ''
                        }`
                    : cp.noSystemInfo}
                </p>
                {targetHasSystem && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                    {strings.owner.lockedCatalogBadge}
                  </span>
                )}
              </div>
            )}
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {cp.reUploadHint}
            </p>
            {uploadSummaryBanner && (
              <div
                role="status"
                className="mt-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 flex items-start justify-between gap-2 text-xs font-bold text-emerald-900 dark:text-emerald-200"
              >
                <span className="flex items-start gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{uploadSummaryBanner}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setUploadSummaryBanner(null)}
                  className="text-emerald-700 dark:text-emerald-300 hover:opacity-75 cursor-pointer shrink-0"
                  aria-label="Close"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileUpload}
              className="hidden"
            />
            {canUploadSystem && targetSession && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] px-4 inline-flex items-center gap-2 text-xs sm:text-sm font-bold rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 hover:bg-[#F75D08] dark:hover:bg-[#F75D08] dark:hover:text-white cursor-pointer"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>
                  {targetHasSystem ? cp.replaceSystemBtn : cp.uploadSystemBtn}
                  {scopedSessions.length > 1 && targetSession
                    ? ` (${targetSession.clientName})`
                    : ''}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                downloadSampleSystemStockExcel(locale, targetSession?.clientName || '')
              }
              className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold rounded-xl border border-neutral-300 dark:border-neutral-700 hover:border-[#F75D08] cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#F75D08]" aria-hidden="true" />
              <span>{cp.downloadSampleBtn}</span>
            </button>

            {canUploadSystem && targetHasBaseline && (
              <button
                type="button"
                onClick={handleClearTargetSystemStock}
                className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>{cp.clearSystemBtn}</span>
              </button>
            )}

            {canExport && (
              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={() =>
                  exportComparisonExcel({
                    storeName: isAllStoresScope ? '' : targetSession?.clientName || '',
                    rows: filteredRows,
                    categories,
                    locale,
                    isAllStores: isAllStoresScope,
                  })
                }
                className="min-h-[44px] px-4 inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>
                  {isAllStoresScope ? cp.exportAllComparisonBtn : cp.exportComparisonBtn}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Store Scope Selector Row */}
        {scopedSessions.length > 0 && (
          <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center gap-2.5">
            <label
              htmlFor="comparison-store-scope"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-neutral-700 dark:text-neutral-300"
            >
              <Store className="w-4 h-4 text-[#F75D08]" aria-hidden="true" />
              <span>{cp.storeScopeLabel}:</span>
            </label>
            <select
              id="comparison-store-scope"
              value={effectiveScope}
              onChange={(e) => {
                setSessionScope(e.target.value);
                setHierarchyFilter(EMPTY_HIERARCHY_FILTER);
                setUserFilter('ALL');
              }}
              className="min-h-[40px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs sm:text-sm font-bold focus:outline-none focus:border-[#F75D08]"
            >
              <option value="ALL">
                {cp.allStoresOption} ({scopedSessions.length})
              </option>
              {scopedSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.clientName}
                  {s.status === 'archived'
                    ? locale === 'ar'
                      ? ' (مؤرشفة)'
                      : ' (Archived)'
                    : ''}
                </option>
              ))}
            </select>

            {onRefreshAllStores && (
              <button
                type="button"
                onClick={onRefreshAllStores}
                disabled={isLoadingAllStores}
                className="min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#F75D08] ${
                    isLoadingAllStores ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>{cp.refreshAllStoresBtn}</span>
              </button>
            )}
          </div>
        )}

        {isReadOnlyComparison && (
          <div className="pt-2 text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{cp.readOnlyViewerHint}</span>
          </div>
        )}
      </section>

      {/* Summary Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5">
          <p className="text-xs text-neutral-500">{cp.summary.total}</p>
          <p className="text-xl font-extrabold font-mono tabular-nums mt-0.5">{stats.total}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5">
          <p className="text-xs text-emerald-700 dark:text-emerald-400">{cp.summary.matched}</p>
          <p className="text-xl font-extrabold font-mono tabular-nums text-emerald-800 dark:text-emerald-300 mt-0.5">
            {stats.matched}
          </p>
        </div>
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20 p-3.5">
          <p className="text-xs text-rose-700 dark:text-rose-400">{cp.summary.shortage}</p>
          <p className="text-xl font-extrabold font-mono tabular-nums text-rose-800 dark:text-rose-300 mt-0.5">
            {stats.shortage}
          </p>
        </div>
        <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-3.5">
          <p className="text-xs text-blue-700 dark:text-blue-400">{cp.summary.surplus}</p>
          <p className="text-xl font-extrabold font-mono tabular-nums text-blue-800 dark:text-blue-300 mt-0.5">
            {stats.surplus}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3.5">
          <p className="text-xs text-amber-700 dark:text-amber-400">{cp.summary.unlisted}</p>
          <p className="text-xl font-extrabold font-mono tabular-nums text-amber-800 dark:text-amber-300 mt-0.5">
            {stats.unlisted}
          </p>
        </div>
        <div className="rounded-2xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/50 dark:bg-teal-950/20 p-3.5">
          <p className="text-xs text-teal-700 dark:text-teal-400 flex items-center gap-1">
            <CheckSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{cp.summary.reconciled}</span>
          </p>
          <p className="text-xl font-extrabold font-mono tabular-nums text-teal-800 dark:text-teal-300 mt-0.5">
            {stats.reconciled}
          </p>
        </div>
      </section>

      {/* Filters & Comparison Table */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: cp.filters.all },
              { id: 'variances', label: cp.filters.variances },
              { id: 'shortage', label: cp.filters.shortage },
              { id: 'surplus', label: cp.filters.surplus },
              { id: 'matched', label: cp.filters.matched },
              { id: 'unlisted', label: cp.filters.unlisted },
              { id: 'reconciledOnly', label: cp.filters.reconciledOnly },
              { id: 'unreconciledOnly', label: cp.filters.unreconciledOnly },
            ] as Array<{ id: FilterStatus; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`min-h-[38px] px-3 text-xs font-bold rounded-xl border cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-[#F75D08] text-white border-[#F75D08]'
                  : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-700'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <HierarchicalFilterBar
          locale={locale}
          strings={strings}
          items={comparisonRows}
          value={hierarchyFilter}
          onChange={setHierarchyFilter}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
            <div className="relative">
              <Search
                className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={cp.searchPlaceholder}
                className="w-full min-h-[42px] ps-9 pe-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs sm:text-sm focus:outline-none focus:border-[#F75D08]"
              />
            </div>

            <select
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="min-h-[42px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs sm:text-sm font-semibold"
            >
              <option value="ALL">{cp.userFilterAll}</option>
              {uniqueUsers.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="min-h-[42px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                <span>{cp.resetFiltersBtn}</span>
              </button>
            )}

            {canDeleteRows && onDeleteComparisonRowsBatch && filteredRows.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearBatchOpen((prev) => !prev)}
                className="min-h-[42px] px-3.5 inline-flex items-center gap-1.5 text-xs font-extrabold rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {cp.clearFilteredBtn} ({filteredRows.length.toLocaleString('en-US')})
                </span>
              </button>
            )}
          </div>
        </div>

        {confirmClearBatchOpen && canDeleteRows && filteredRows.length > 0 && (
          <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs sm:text-sm font-bold text-rose-800 dark:text-rose-200">
              {cp.clearFilteredConfirm(filteredRows.length, hasActiveFilter)}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isDeletingBatch}
                onClick={handleConfirmClearBatch}
                className="min-h-[36px] px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
              >
                {cp.confirmDeleteRowBtn}
              </button>
              <button
                type="button"
                disabled={isDeletingBatch}
                onClick={() => setConfirmClearBatchOpen(false)}
                className="min-h-[36px] px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold cursor-pointer"
              >
                {strings.owner.cancelAction}
              </button>
            </div>
          </div>
        )}

        {filteredRows.length === 0 ? (
          <div className="py-10 text-center space-y-1">
            <p className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
              {cp.emptyTitle}
            </p>
            <p className="text-xs text-neutral-500">{cp.emptyBody}</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
              <table className="w-full text-xs sm:text-sm text-start border-collapse">
                <thead className="bg-neutral-50 dark:bg-neutral-950 text-xs font-bold text-neutral-600 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800">
                  <tr>
                    <th className="py-3 px-3 text-start whitespace-nowrap">{cp.columns.barcode}</th>
                    <th className="py-3 px-3 text-start">{cp.columns.name}</th>
                    <th className="py-3 px-3 text-start whitespace-nowrap">{cp.columns.shelf}</th>
                    {canViewSysQty && (
                      <th className="py-3 px-3 text-center whitespace-nowrap">{cp.columns.systemQty}</th>
                    )}
                    <th className="py-3 px-3 text-center whitespace-nowrap">{cp.columns.countedQty}</th>
                    {canViewSysQty && (
                      <th className="py-3 px-3 text-center whitespace-nowrap">{cp.columns.difference}</th>
                    )}
                    <th className="py-3 px-3 text-start">{cp.columns.users}</th>
                    <th className="py-3 px-3 text-start whitespace-nowrap">
                      {locale === 'ar' ? 'اسم المحل / العميل' : 'Store / Client'}
                    </th>
                    <th className="py-3 px-3 text-start whitespace-nowrap">{cp.columns.status}</th>
                    <th className="py-3 px-3 text-center whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="w-3 h-3 text-[#F75D08]" aria-hidden="true" />
                        <span>{cp.columns.reconciled}</span>
                      </span>
                    </th>
                    <th className="py-3 px-3 text-start whitespace-nowrap min-w-[180px]">
                      {cp.columns.notes}
                    </th>
                    {canDeleteRows && onDeleteComparisonRow && (
                      <th className="py-3 px-3 text-center whitespace-nowrap">
                        {locale === 'ar' ? 'حذف' : 'Delete'}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {paginatedRows.map((r) => {
                    const draftNote = Object.prototype.hasOwnProperty.call(notesDraftByKey, r.key)
                      ? notesDraftByKey[r.key]
                      : r.notes || '';
                    const isConfirmingRow = confirmDeleteRowKey === r.key;
                    return (
                      <tr
                        key={r.key}
                        className={`hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 ${
                          r.matched ? 'bg-emerald-50/30 dark:bg-emerald-950/10' : ''
                        }`}
                      >
                        <td className="py-3 px-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          {r.barcode}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            {sanitizeItemImageUrl(r.imageUrl) ? (
                              <button
                                type="button"
                                onClick={() => setPreviewImageUrl(sanitizeItemImageUrl(r.imageUrl))}
                                title={strings.picture.previewTitle}
                                className="w-10 h-10 rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700 bg-white shrink-0 cursor-pointer hover:ring-2 hover:ring-[#F75D08]"
                              >
                                <img
                                  src={sanitizeItemImageUrl(r.imageUrl)}
                                  alt={r.name}
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ) : (
                              <span
                                title={strings.picture.noPicture}
                                className="w-10 h-10 rounded-lg border border-dashed border-neutral-200 dark:border-neutral-700 text-neutral-300 dark:text-neutral-700 inline-flex items-center justify-center shrink-0"
                              >
                                <ImagePlus className="w-4 h-4" aria-hidden="true" />
                              </span>
                            )}
                            <div className="min-w-0 space-y-0.5">
                              <p className="font-bold text-neutral-900 dark:text-white">{r.name}</p>
                              <p className="text-[11px] text-neutral-500">
                                {r.actualCategory || getCategoryLabel(r.category, categories, locale)}
                                {r.pn ? ` • PN: ${r.pn}` : ''}
                                {r.sn ? ` • SN: ${r.sn}` : ''}
                              </p>
                              {(r.actualLocation || r.traxLocation) && (
                                <p className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                                  {[r.actualLocation, r.traxLocation].filter(Boolean).join(' ➔ ')}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {r.bin || r.shelf ? (
                            <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300">
                              <MapPin className="w-3.5 h-3.5 text-[#F75D08]" />
                              {r.bin || r.shelf}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        {canViewSysQty && (
                          <td className="py-3 px-3 text-center font-mono font-bold tabular-nums">
                            {r.systemQty}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-center font-mono font-extrabold tabular-nums">
                          {canInlineEditQty ? (
                            <input
                              type="number"
                              min={0}
                              step={1}
                              dir="ltr"
                              disabled={savingQtyKey === r.key}
                              aria-label={cp.columns.countedQty}
                              value={
                                Object.prototype.hasOwnProperty.call(qtyDraftByKey, r.key)
                                  ? qtyDraftByKey[r.key]
                                  : String(r.countedQty)
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                setQtyDraftByKey((prev) => ({ ...prev, [r.key]: val }));
                              }}
                              onBlur={() => void commitCountedQty(r)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.currentTarget.blur();
                                } else if (e.key === 'Escape') {
                                  setQtyDraftByKey((prev) => {
                                    const copy = { ...prev };
                                    delete copy[r.key];
                                    return copy;
                                  });
                                  e.currentTarget.blur();
                                }
                              }}
                              className="w-20 min-h-[34px] px-2 text-center font-mono text-xs sm:text-sm font-extrabold tabular-nums rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 focus:outline-none focus:border-[#F75D08] focus:bg-white dark:focus:bg-neutral-900 disabled:opacity-50"
                            />
                          ) : (
                            r.countedQty
                          )}
                        </td>
                        {canViewSysQty && (
                          <td className="py-3 px-3 text-center font-mono font-extrabold tabular-nums">
                            {r.difference > 0 ? `+${r.difference}` : r.difference}
                          </td>
                        )}
                        <td className="py-3 px-3 text-xs text-neutral-600 dark:text-neutral-300">
                          {r.usersLabel || '—'}
                        </td>
                        <td className="py-3 px-3 text-xs font-bold text-neutral-700 dark:text-neutral-200 whitespace-nowrap">
                          {r.storeName || targetSession?.clientName || '—'}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">{renderStatusBadge(r)}</td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            disabled={!canReview || !onUpsertComparisonReview}
                            onClick={() => handleToggleMatched(r)}
                            title={cp.ownerOnlyMatchHint}
                            aria-pressed={Boolean(r.matched)}
                            className={`min-h-[34px] px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-extrabold transition ${
                              r.matched
                                ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                                : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700 hover:border-emerald-500'
                            } disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer`}
                          >
                            {r.matched ? (
                              <CheckSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <Square className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>{r.matched ? cp.reconciledYes : cp.reconciledNo}</span>
                          </button>
                        </td>
                        <td className="py-2.5 px-3 min-w-[180px]">
                          <input
                            type="text"
                            maxLength={500}
                            disabled={!canReview || !onUpsertComparisonReview}
                            value={draftNote}
                            onChange={(e) => {
                              const val = e.target.value;
                              setNotesDraftByKey((prev) => ({ ...prev, [r.key]: val }));
                            }}
                            onBlur={() => commitNotes(r)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              } else if (e.key === 'Escape') {
                                setNotesDraftByKey((prev) => {
                                  const copy = { ...prev };
                                  delete copy[r.key];
                                  return copy;
                                });
                                e.currentTarget.blur();
                              }
                            }}
                            placeholder={cp.notesPlaceholder}
                            aria-label={cp.columns.notes}
                            className="w-full min-h-[34px] px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs focus:outline-none focus:border-[#F75D08] disabled:opacity-60"
                          />
                        </td>
                        {canDeleteRows && onDeleteComparisonRow && (
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            {isConfirmingRow ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleConfirmSingleDelete(r)}
                                  className="min-h-[30px] px-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold cursor-pointer"
                                >
                                  {cp.confirmDeleteRowBtn}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteRowKey(null)}
                                  aria-label={strings.owner.cancelAction}
                                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-500 hover:text-neutral-800 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRowKey(r.key)}
                                aria-label={cp.deleteRowAria}
                                title={cp.deleteRowAria}
                                className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredRows.length > COMPARISON_PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <p className="text-xs font-bold text-neutral-600 dark:text-neutral-400">
                  {strings.quickCount.paginationPageOf(safePage, totalPages, filteredRows.length)}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage(1)}
                    aria-label="First page"
                    className="min-h-[36px] px-2.5 inline-flex items-center rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    «
                  </button>
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="min-h-[36px] px-3 inline-flex items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />
                    <span>{strings.quickCount.paginationPrev}</span>
                  </button>
                  <label className="inline-flex items-center gap-1 text-[11px] font-mono text-neutral-600 dark:text-neutral-300">
                    <input
                      type="number"
                      min={1}
                      max={totalPages}
                      value={safePage}
                      onChange={(e) => {
                        const val = Number.parseInt(e.target.value, 10);
                        if (!Number.isNaN(val)) {
                          setCurrentPage(Math.max(1, Math.min(totalPages, val)));
                        }
                      }}
                      className="w-16 min-h-[36px] px-2 text-center rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-bold"
                    />
                    <span>/ {totalPages.toLocaleString('en-US')}</span>
                  </label>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="min-h-[36px] px-3 inline-flex items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    <span>{strings.quickCount.paginationNext}</span>
                    <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage(totalPages)}
                    aria-label="Last page"
                    className="min-h-[36px] px-2.5 inline-flex items-center rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    »
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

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

      <OwnerSecretCodeModal
        isOpen={pendingSecretAction !== null}
        strings={strings}
        securityConfig={securityConfig}
        ownerPins={ownerPins}
        actionDescription={
          pendingSecretAction?.type === 'replace-system'
            ? strings.owner.secretCodeActionReplaceExcel
            : pendingSecretAction?.type === 'clear-system'
              ? strings.owner.secretCodeActionClearCatalog
              : strings.owner.secretCodeActionZeroOrDelete
        }
        onClose={() => setPendingSecretAction(null)}
        onVerified={async () => {
          const action = pendingSecretAction;
          if (!action) return;
          if (action.type === 'replace-system') {
            for (const { session: sess, items: cleanItems } of action.grouped) {
              if (onUploadSystemStockForSession) {
                onUploadSystemStockForSession(sess.id, cleanItems, action.fileName);
              } else {
                onUploadSystemStock(cleanItems, action.fileName);
              }
            }
            setUploadSummaryBanner(action.summaryMsg);
            onNotify(action.summaryMsg, 'success');
          } else if (action.type === 'clear-system') {
            if (targetSession && onClearSystemStockForSession) {
              onClearSystemStockForSession(targetSession.id);
            } else {
              onClearSystemStock();
            }
          } else if (action.type === 'delete-row') {
            if (onDeleteComparisonRow) {
              await onDeleteComparisonRow(action.row);
              onNotify(cp.deletedRowToast(action.row.name || action.row.barcode), 'info');
            }
          } else if (action.type === 'clear-batch') {
            if (onDeleteComparisonRowsBatch && action.rows.length > 0) {
              setIsDeletingBatch(true);
              try {
                await onDeleteComparisonRowsBatch(action.rows);
                onNotify(cp.clearedBatchToast(action.rows.length), 'info');
              } finally {
                setIsDeletingBatch(false);
              }
            }
          } else if (action.type === 'zero-qty' && onInlineEditCountedQty) {
            setSavingQtyKey(action.row.key);
            try {
              await onInlineEditCountedQty(action.row, action.newQty);
              onNotify(
                locale === 'ar'
                  ? `تم تحديث الكمية المجرودة للصنف (${action.row.name || action.row.barcode}) إلى ${action.newQty}`
                  : `Updated counted quantity for (${action.row.name || action.row.barcode}) to ${action.newQty}`,
                'success'
              );
            } finally {
              setSavingQtyKey((cur) => (cur === action.row.key ? null : cur));
            }
          }
        }}
      />
    </div>
  );
}
