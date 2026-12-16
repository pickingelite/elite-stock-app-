import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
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
  TraxHierarchyFilter,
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
import {
  compressImageFileToDataUrl,
  sanitizeItemImageUrl,
} from '../utils/imageHelper';
import { expandBarcodeCandidates } from '../utils/gs1';
import { getDefaultPermissionsForRole } from '../utils/permissions';
import { mergeSessionSystemStocks } from '../utils/sessionAccess';
import {
  EMPTY_TRAX_HIERARCHY_FILTER,
  HierarchicalFilterBar,
  matchesTraxHierarchy,
} from './HierarchicalFilterBar';

const COMPARISON_PAGE_SIZE = 50;

export interface SessionComparisonDataset {
  countedItems: CountedItem[];
  systemStock: SystemStockItem[];
  systemFileName: string;
  userSystemStocks?: Record<string, UserSystemStockDataset>;
  reviews?: Record<string, ComparisonReview>;
}

import { LockedBaselineMetadata, SecurityPasswordRecord } from '../utils/securityCrypto';

interface ComparisonTabProps {
  locale: Locale;
  strings: StocktakingStrings;
  isOwner?: boolean;
  userRole?: UserRole;
  permissions?: UserPermissions;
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
  onUpdateRowImage?: (row: ComparisonRow, imageUrl: string) => void;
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
  securityConfig?: SecurityPasswordRecord | null;
  lockedBaseline?: LockedBaselineMetadata | null;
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
    actualCategory: string;
    actualLocation: string;
    traxLocation: string;
    traxCategory: string;
    pn: string;
    sn: string;
    note: string;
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
  const normVal = (s?: string) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const normShelf = (s: string) => normVal(s);
  const makeKey = (b: string, s: string) => `${unwrapBarcodeText(b)}::${normShelf(s)}`;
  const makeSysKey = (sys: SystemStockItem) => {
    const cleanBarcode = unwrapBarcodeText(sys.barcode);
    const shelfKey = normShelf(sys.shelf || '');
    const locKey = normVal(sys.actualLocation);
    const traxLocKey = normVal(sys.traxLocation);
    const catKey = normVal(sys.actualCategory);
    const snKey = normVal(sys.sn);
    if (locKey || traxLocKey || catKey || snKey) {
      return `${cleanBarcode}::${shelfKey}::${catKey}::${locKey}::${traxLocKey}::${snKey}`;
    }
    return makeKey(cleanBarcode, sys.shelf || '');
  };

  // Map (barcode::shelf) -> first system row key so counted items match cleanly without collapsing distinct Trax rows
  const firstSysKeyByBarcodeShelf = new Map<string, string>();

  for (const sys of systemStock) {
    const cleanBarcode = unwrapBarcodeText(sys.barcode);
    if (!cleanBarcode) continue;
    const key = makeSysKey(sys);
    const simpleKey = makeKey(cleanBarcode, sys.shelf || '');
    if (!firstSysKeyByBarcodeShelf.has(simpleKey)) {
      firstSysKeyByBarcodeShelf.set(simpleKey, key);
    }
    const existing = map.get(key);
    const sysImg = sanitizeItemImageUrl(sys.imageUrl);
    if (!existing) {
      map.set(key, {
        key,
        barcode: cleanBarcode,
        name: sys.name.trim(),
        category: sys.category || 'other',
        shelf: sys.shelf.trim(),
        actualCategory: (sys.actualCategory || '').trim(),
        actualLocation: (sys.actualLocation || '').trim(),
        traxLocation: (sys.traxLocation || '').trim(),
        traxCategory: (sys.traxCategory || '').trim(),
        pn: (sys.pn || '').trim(),
        sn: (sys.sn || '').trim(),
        note: (sys.note || '').trim(),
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
      if (!existing.actualCategory && sys.actualCategory) existing.actualCategory = sys.actualCategory.trim();
      if (!existing.actualLocation && sys.actualLocation) existing.actualLocation = sys.actualLocation.trim();
      if (!existing.traxLocation && sys.traxLocation) existing.traxLocation = sys.traxLocation.trim();
      if (!existing.traxCategory && sys.traxCategory) existing.traxCategory = sys.traxCategory.trim();
      if (!existing.pn && sys.pn) existing.pn = sys.pn.trim();
      if (!existing.sn && sys.sn) existing.sn = sys.sn.trim();
      if (!existing.note && sys.note) existing.note = sys.note.trim();
    }
  }

  // Track which multi-location barcodes have at least one location-specific count
  const multiLocHasShelfCount = new Set<string>();
  for (const item of countedItems) {
    const sNorm = normShelf(item.shelf || '');
    if (!sNorm) continue;
    const rawCode = unwrapBarcodeText(item.barcode);
    for (const candidate of expandBarcodeCandidates(rawCode)) {
      const hits = systemByBarcode.get(candidate);
      if (hits && hits.some((h) => normShelf(h.shelf) === sNorm)) {
        multiLocHasShelfCount.add(candidate);
        break;
      }
    }
  }

  // Track single-entry system SKUs whose shelf may be adopted from the first counted row
  const singleSysResolvedShelf = new Map<string, string>();

  for (const item of countedItems) {
    const rawCode = unwrapBarcodeText(item.barcode);
    let resolvedCode = rawCode;
    let resolvedShelf = (item.shelf || '').trim();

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

    if (sysHits.length === 1) {
      const onlyHit = sysHits[0];
      const prevMovedShelf = singleSysResolvedShelf.get(resolvedCode);
      if (prevMovedShelf !== undefined) {
        if (!onlyHit.shelf.trim() && resolvedShelf) {
          const movedSimple = makeKey(resolvedCode, prevMovedShelf);
          const movedKey = firstSysKeyByBarcodeShelf.get(movedSimple) || movedSimple;
          const sysEntry = map.get(movedKey);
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
        resolvedShelf = prevMovedShelf;
      } else {
        const exactSimple = makeKey(resolvedCode, resolvedShelf);
        const exactKey = firstSysKeyByBarcodeShelf.get(exactSimple) || exactSimple;
        const sysKey = makeSysKey(onlyHit);

        if (!resolvedShelf) {
          resolvedShelf = onlyHit.shelf.trim();
        } else if (!map.has(exactKey) && map.has(sysKey)) {
          const sysEntry = map.get(sysKey)!;
          if (!onlyHit.shelf.trim()) {
            map.delete(sysKey);
            sysEntry.key = exactSimple;
            sysEntry.shelf = resolvedShelf;
            map.set(exactSimple, sysEntry);
            firstSysKeyByBarcodeShelf.set(exactSimple, exactSimple);
            singleSysResolvedShelf.set(resolvedCode, resolvedShelf);
          } else {
            resolvedShelf = onlyHit.shelf.trim();
            singleSysResolvedShelf.set(resolvedCode, resolvedShelf);
          }
        }
      }
    } else if (
      sysHits.length > 1 &&
      !resolvedShelf &&
      !multiLocHasShelfCount.has(resolvedCode)
    ) {
      const combinedKey = makeKey(resolvedCode, '__combined__');
      let combinedAcc = map.get(combinedKey);
      if (!combinedAcc) {
        let totalSys = 0;
        let combinedImg = '';
        const shelfNames: string[] = [];
        for (const hit of sysHits) {
          const k = makeSysKey(hit);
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
          actualCategory: (sysHits[0].actualCategory || '').trim(),
          actualLocation: (sysHits[0].actualLocation || '').trim(),
          traxLocation: (sysHits[0].traxLocation || '').trim(),
          traxCategory: (sysHits[0].traxCategory || '').trim(),
          pn: (sysHits[0].pn || '').trim(),
          sn: (sysHits[0].sn || '').trim(),
          note: (sysHits[0].note || '').trim(),
          imageUrl: combinedImg || sanitizeItemImageUrl(item.imageUrl),
          systemQty: totalSys,
          countedQty: 0,
          hasSystemEntry: true,
          userBreakdown: {},
          updatedAt: 0,
        };
        map.set(combinedKey, combinedAcc);
      }
      resolvedShelf = '__combined__';
    }

    const simpleLookupKey =
      resolvedShelf === '__combined__'
        ? makeKey(resolvedCode, '__combined__')
        : makeKey(resolvedCode, resolvedShelf);
    const key =
      resolvedShelf === '__combined__'
        ? simpleLookupKey
        : firstSysKeyByBarcodeShelf.get(simpleLookupKey) || simpleLookupKey;
    let acc = map.get(key);
    const countedImg = sanitizeItemImageUrl(item.imageUrl);
    if (!acc) {
      const hitImg = sysHits.map((h) => sanitizeItemImageUrl(h.imageUrl)).find(Boolean) || '';
      acc = {
        key,
        barcode: resolvedCode,
        name: item.name.trim() || sysHits[0]?.name?.trim() || '',
        category: item.category || sysHits[0]?.category || 'other',
        shelf: resolvedShelf === '__combined__' ? '' : resolvedShelf,
        actualCategory: (sysHits[0]?.actualCategory || '').trim(),
        actualLocation: (sysHits[0]?.actualLocation || '').trim(),
        traxLocation: (sysHits[0]?.traxLocation || '').trim(),
        traxCategory: (sysHits[0]?.traxCategory || '').trim(),
        pn: (sysHits[0]?.pn || '').trim(),
        sn: (sysHits[0]?.sn || '').trim(),
        note: (sysHits[0]?.note || '').trim(),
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
      ...(acc.pn ? { pn: acc.pn } : {}),
      ...(acc.sn ? { sn: acc.sn } : {}),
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
      notes: rev?.notes ?? acc.note ?? '',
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
  onUpdateRowImage,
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
  const [shelfFilter, setShelfFilter] = useState<string>('ALL');
  const [userFilter, setUserFilter] = useState<string>('ALL');
  const [hierarchyFilter, setHierarchyFilter] = useState<TraxHierarchyFilter>(
    EMPTY_TRAX_HIERARCHY_FILTER
  );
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
      const dedupeSystemItems = (rows: SystemStockItem[]): SystemStockItem[] => {
        const deduped = new Map<string, SystemStockItem>();
        for (const row of rows) {
          const code = unwrapBarcodeText(row.barcode);
          if (!code) continue;
          const shelfNorm = (row.shelf || '').trim().replace(/\s+/g, ' ').toLowerCase();
          const k = `${code}::${shelfNorm}`;
          const prev = deduped.get(k);
          const cleanImg = sanitizeItemImageUrl(row.imageUrl);
          if (!prev) {
            deduped.set(k, {
              barcode: code,
              name: row.name,
              shelf: row.shelf.trim(),
              category: row.category,
              systemQty: Number(row.systemQty) || 0,
              ...(row.actualCategory ? { actualCategory: row.actualCategory } : {}),
              ...(row.actualLocation ? { actualLocation: row.actualLocation } : {}),
              ...(row.traxLocation ? { traxLocation: row.traxLocation } : {}),
              ...(row.traxCategory ? { traxCategory: row.traxCategory } : {}),
              ...(row.pn ? { pn: row.pn } : {}),
              ...(row.sn ? { sn: row.sn } : {}),
              ...(row.note ? { note: row.note } : {}),
              ...(cleanImg ? { imageUrl: cleanImg } : {}),
            });
          } else {
            prev.systemQty += Number(row.systemQty) || 0;
            if (!prev.name && row.name) prev.name = row.name;
            if (!prev.category && row.category) prev.category = row.category;
            if (!prev.actualCategory && row.actualCategory) prev.actualCategory = row.actualCategory;
            if (!prev.actualLocation && row.actualLocation) prev.actualLocation = row.actualLocation;
            if (!prev.traxLocation && row.traxLocation) prev.traxLocation = row.traxLocation;
            if (!prev.traxCategory && row.traxCategory) prev.traxCategory = row.traxCategory;
            if (!prev.pn && row.pn) prev.pn = row.pn;
            if (!prev.sn && row.sn) prev.sn = row.sn;
            if (!prev.note && row.note) prev.note = row.note;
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

      for (const { session: sess, rows: rawRows } of groupedBySessionId.values()) {
        const cleanItems = dedupeSystemItems(rawRows);
        if (cleanItems.length === 0) continue;
        totalUploadedRows += cleanItems.length;

        const existingDs =
          sessionDatasets[sess.id] ??
          (activeSession && sess.id === activeSession.id
            ? { countedItems, systemStock, systemFileName, reviews: sessionReviews }
            : { countedItems: [], systemStock: [], systemFileName: '', reviews: {} });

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

        if (onUploadSystemStockForSession) {
          onUploadSystemStockForSession(sess.id, cleanItems, file.name);
        } else {
          onUploadSystemStock(cleanItems, file.name);
        }
      }

      const summaryMsg =
        totalUpdatedCounted > 0
          ? cp.uploadSummaryWithCounted({
              fileName: file.name,
              totalRows: totalUploadedRows,
              updatedCounted: totalUpdatedCounted,
              matchedCount: totalMatchedEqual,
              varianceCount: totalVariances,
              storesCount: groupedBySessionId.size,
            })
          : cp.uploadSummaryNoCounted(
              file.name,
              totalUploadedRows,
              groupedBySessionId.size
            );

      setUploadSummaryBanner(summaryMsg);
      onNotify(summaryMsg, 'success');
    } catch {
      onNotify(
        locale === 'ar' ? 'تعذر قراءة الملف.' : 'Could not read Excel/CSV file.',
        'error'
      );
    }
  };

  const handleClearTargetSystemStock = () => {
    if (targetSession && onClearSystemStockForSession) {
      onClearSystemStockForSession(targetSession.id);
    } else {
      onClearSystemStock();
    }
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

  const uniqueShelves = useMemo(() => {
    const set = new Set<string>();
    for (const r of comparisonRows) {
      if (r.shelf) set.add(r.shelf);
    }
    return Array.from(set).sort();
  }, [comparisonRows]);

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
      if (!matchesTraxHierarchy(row, hierarchyFilter)) return false;
      if (shelfFilter !== 'ALL' && row.shelf !== shelfFilter) return false;
      if (userFilter !== 'ALL' && !(row.userBreakdown[userFilter] > 0)) return false;
      if (!q) return true;
      return (
        row.barcode.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.shelf.toLowerCase().includes(q) ||
        (row.pn || '').toLowerCase().includes(q) ||
        (row.sn || '').toLowerCase().includes(q) ||
        (row.actualCategory || '').toLowerCase().includes(q) ||
        (row.actualLocation || '').toLowerCase().includes(q) ||
        (row.traxLocation || '').toLowerCase().includes(q) ||
        (row.traxCategory || '').toLowerCase().includes(q) ||
        (row.storeName || '').toLowerCase().includes(q) ||
        row.usersLabel.toLowerCase().includes(q) ||
        (row.notes || '').toLowerCase().includes(q)
      );
    });
  }, [comparisonRows, statusFilter, hierarchyFilter, shelfFilter, userFilter, searchQuery]);

  const hasActiveFilter =
    effectiveScope !== 'ALL' ||
    statusFilter !== 'all' ||
    shelfFilter !== 'ALL' ||
    userFilter !== 'ALL' ||
    Boolean(
      hierarchyFilter.actualLocation ||
        hierarchyFilter.traxLocation ||
        hierarchyFilter.bin
    ) ||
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
  }, [effectiveScope, statusFilter, hierarchyFilter, shelfFilter, userFilter, searchQuery]);

  const handleResetFilters = () => {
    setSessionScope('ALL');
    setStatusFilter('all');
    setHierarchyFilter(EMPTY_TRAX_HIERARCHY_FILTER);
    setShelfFilter('ALL');
    setUserFilter('ALL');
    setSearchQuery('');
    setCurrentPage(1);
    setConfirmClearBatchOpen(false);
  };

  const handlePickRowImage = async (row: ComparisonRow, file: File | undefined) => {
    if (!file || !onUpdateRowImage) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      onUpdateRowImage(row, dataUrl);
      onNotify(strings.picture.updatedToast, 'success');
    } catch {
      onNotify(strings.picture.compressError, 'error');
    }
  };

  const handleConfirmSingleDelete = async (row: ComparisonRow) => {
    if (!canDeleteRows || !onDeleteComparisonRow) return;
    setConfirmDeleteRowKey(null);
    await onDeleteComparisonRow(row);
    onNotify(cp.deletedRowToast(row.name || row.barcode), 'info');
  };

  const handleConfirmClearBatch = async () => {
    if (!canDeleteRows || !onDeleteComparisonRowsBatch || filteredRows.length === 0) return;
    setIsDeletingBatch(true);
    const countToDelete = filteredRows.length;
    try {
      await onDeleteComparisonRowsBatch(filteredRows);
      setConfirmClearBatchOpen(false);
      onNotify(cp.clearedBatchToast(countToDelete), 'info');
    } finally {
      setIsDeletingBatch(false);
    }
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
              <p
                className={`text-xs font-bold pt-1 ${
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
                setHierarchyFilter(EMPTY_TRAX_HIERARCHY_FILTER);
                setShelfFilter('ALL');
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
          items={comparisonRows}
          value={hierarchyFilter}
          onChange={setHierarchyFilter}
          locale={locale}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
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
              value={shelfFilter}
              onChange={(e) => setShelfFilter(e.target.value)}
              className="min-h-[42px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs sm:text-sm font-semibold"
            >
              <option value="ALL">{cp.shelfFilterAll}</option>
              {uniqueShelves.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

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
              <table dir="ltr" className="w-full text-xs text-left border-collapse">
                <thead className="bg-neutral-50 dark:bg-neutral-950 text-[11px] font-extrabold text-neutral-600 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800">
                  <tr>
                    <th className="py-3 px-2.5 whitespace-nowrap">Actual Category</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">Actual Location</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">Trax location</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">Trax category</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">bin</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">batch/ barcod</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">pn</th>
                    <th className="py-3 px-2.5 min-w-[200px]">description</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">sn</th>
                    {canViewSysQty && (
                      <th className="py-3 px-2.5 text-center whitespace-nowrap">All QTY</th>
                    )}
                    <th className="py-3 px-2.5 text-center whitespace-nowrap">Actual Quantity</th>
                    {canViewSysQty && (
                      <th className="py-3 px-2.5 text-center whitespace-nowrap">Variance</th>
                    )}
                    <th className="py-3 px-2.5 min-w-[160px]">Note</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">
                      Picture {locale === 'ar' ? '(رفع / تصوير)' : '(Upload / Camera)'}
                    </th>
                    <th className="py-3 px-2.5 whitespace-nowrap">{cp.columns.status}</th>
                    <th className="py-3 px-2.5 text-center whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="w-3 h-3 text-[#F75D08]" aria-hidden="true" />
                        <span>{cp.columns.reconciled}</span>
                      </span>
                    </th>
                    {canDeleteRows && onDeleteComparisonRow && (
                      <th className="py-3 px-2.5 text-center whitespace-nowrap">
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
                    const imgUrl = sanitizeItemImageUrl(r.imageUrl);
                    return (
                      <tr
                        key={r.key}
                        className={`hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 ${
                          r.matched ? 'bg-emerald-50/30 dark:bg-emerald-950/10' : ''
                        }`}
                      >
                        <td className="py-2.5 px-2.5 whitespace-nowrap font-semibold text-neutral-800 dark:text-neutral-200">
                          {r.actualCategory ||
                            r.storeName ||
                            getCategoryLabel(r.category, categories, locale)}
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                          {r.actualLocation || '—'}
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                          {r.traxLocation || '—'}
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                          {r.traxCategory || '—'}
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          {r.shelf ? (
                            <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300">
                              <MapPin className="w-3.5 h-3.5 text-[#F75D08]" />
                              {r.shelf}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 font-mono text-xs font-bold tabular-nums whitespace-nowrap text-neutral-900 dark:text-white">
                          {r.barcode}
                        </td>
                        <td className="py-2.5 px-2.5 font-mono text-xs whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                          {r.pn || '—'}
                        </td>
                        <td className="py-2.5 px-2.5">
                          <div className="min-w-0">
                            <p className="font-bold text-neutral-900 dark:text-white">{r.name}</p>
                            {r.usersLabel && (
                              <p className="text-[11px] text-neutral-500">{r.usersLabel}</p>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 font-mono text-xs whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                          {r.sn || '—'}
                        </td>
                        {canViewSysQty && (
                          <td className="py-2.5 px-2.5 text-center font-mono font-bold tabular-nums">
                            {r.systemQty}
                          </td>
                        )}
                        <td className="py-2.5 px-2.5 text-center font-mono font-extrabold tabular-nums">
                          {canInlineEditQty ? (
                            <input
                              type="number"
                              min={0}
                              step={1}
                              dir="ltr"
                              disabled={savingQtyKey === r.key}
                              aria-label="Actual Quantity"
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
                          <td className="py-2.5 px-2.5 text-center font-mono font-extrabold tabular-nums">
                            {r.difference > 0 ? `+${r.difference}` : r.difference}
                          </td>
                        )}
                        <td className="py-2.5 px-2.5 min-w-[160px]">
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
                            aria-label="Note"
                            className="w-full min-h-[34px] px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-xs focus:outline-none focus:border-[#F75D08] disabled:opacity-60"
                          />
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {imgUrl ? (
                              <button
                                type="button"
                                onClick={() => setPreviewImageUrl(imgUrl)}
                                title={strings.picture.previewTitle}
                                className="w-9 h-9 rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700 bg-white shrink-0 cursor-pointer hover:ring-2 hover:ring-[#F75D08]"
                              >
                                <img
                                  src={imgUrl}
                                  alt={r.name}
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ) : (
                              <span
                                title={strings.picture.noPicture}
                                className="w-9 h-9 rounded-lg border border-dashed border-neutral-200 dark:border-neutral-700 text-neutral-300 dark:text-neutral-700 inline-flex items-center justify-center shrink-0"
                              >
                                <ImagePlus className="w-4 h-4" aria-hidden="true" />
                              </span>
                            )}
                            {onUpdateRowImage && !isReadOnlyComparison && (
                              <>
                                <label
                                  title={locale === 'ar' ? 'تصوير بالكاميرا' : 'Take Photo'}
                                  className="min-h-[30px] px-2 inline-flex items-center justify-center rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:border-[#F75D08] cursor-pointer"
                                >
                                  <Camera className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
                                  <input
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    onChange={(e) => {
                                      const file = e.target.files?.[0];
                                      e.target.value = '';
                                      void handlePickRowImage(r, file);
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
                                      void handlePickRowImage(r, file);
                                    }}
                                    className="sr-only"
                                  />
                                </label>
                                {imgUrl && (
                                  <button
                                    type="button"
                                    onClick={() => onUpdateRowImage(r, '')}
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
                        <td className="py-2.5 px-2.5 whitespace-nowrap">{renderStatusBadge(r)}</td>
                        <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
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
                        {canDeleteRows && onDeleteComparisonRow && (
                          <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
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
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="min-h-[36px] px-3 inline-flex items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />
                    <span>{strings.quickCount.paginationPrev}</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="min-h-[36px] px-3 inline-flex items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    <span>{strings.quickCount.paginationNext}</span>
                    <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />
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
    </div>
  );
}
