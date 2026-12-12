import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  MapPin,
  RefreshCw,
  Search,
  Store,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { getCategoryLabel } from '../data/categories';
import { StocktakingStrings } from '../data/stocktakingStrings';
import {
  ComparisonRow,
  ComparisonStatus,
  CountedItem,
  Locale,
  ProductCategory,
  StocktakeSession,
  SystemStockItem,
} from '../types/stocktaking';
import {
  downloadSampleSystemStockExcel,
  exportComparisonExcel,
  parseSystemStockExcel,
} from '../utils/excelData';
import { expandBarcodeCandidates } from '../utils/gs1';

export interface SessionComparisonDataset {
  countedItems: CountedItem[];
  systemStock: SystemStockItem[];
  systemFileName: string;
}

interface ComparisonTabProps {
  locale: Locale;
  strings: StocktakingStrings;
  activeSession: StocktakeSession | null;
  allSessions: StocktakeSession[];
  sessionDatasets: Record<string, SessionComparisonDataset>;
  isLoadingAllStores?: boolean;
  onRefreshAllStores?: () => void;
  categories: ProductCategory[];
  countedItems: CountedItem[];
  systemStock: SystemStockItem[];
  systemFileName: string;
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

type FilterStatus = 'all' | 'variances' | 'shortage' | 'surplus' | 'matched' | 'unlisted';

export function computeSessionComparisonRows(
  session: StocktakeSession,
  countedItems: CountedItem[],
  systemStock: SystemStockItem[],
  locale: Locale,
  unnamedLabel: string
): ComparisonRow[] {
  interface Acc {
    key: string;
    barcode: string;
    name: string;
    category: string;
    shelf: string;
    systemQty: number;
    countedQty: number;
    hasSystemEntry: boolean;
    userBreakdown: Record<string, number>;
    updatedAt: number;
  }

  const systemByBarcode = new Map<string, SystemStockItem[]>();
  for (const s of systemStock) {
    const code = s.barcode.trim();
    if (!code) continue;
    const arr = systemByBarcode.get(code);
    if (arr) arr.push(s);
    else systemByBarcode.set(code, [s]);
  }

  const map = new Map<string, Acc>();
  const normShelf = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const makeKey = (b: string, s: string) => `${b.trim()}::${normShelf(s)}`;

  for (const sys of systemStock) {
    const key = makeKey(sys.barcode, sys.shelf);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        barcode: sys.barcode.trim(),
        name: sys.name.trim(),
        category: sys.category || 'other',
        shelf: sys.shelf.trim(),
        systemQty: Number(sys.systemQty) || 0,
        countedQty: 0,
        hasSystemEntry: true,
        userBreakdown: {},
        updatedAt: 0,
      });
    } else {
      existing.systemQty += Number(sys.systemQty) || 0;
      if (!existing.name && sys.name.trim()) existing.name = sys.name.trim();
    }
  }

  // Track which multi-location barcodes have at least one location-specific count
  const multiLocHasShelfCount = new Set<string>();
  for (const item of countedItems) {
    const sNorm = normShelf(item.shelf || '');
    if (!sNorm) continue;
    for (const candidate of expandBarcodeCandidates(item.barcode.trim())) {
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
    const rawCode = item.barcode.trim();
    let resolvedCode = rawCode;
    let resolvedShelf = (item.shelf || '').trim();

    const candidates = expandBarcodeCandidates(rawCode);
    let sysHits: SystemStockItem[] = [];
    for (const candidate of candidates) {
      const hit = systemByBarcode.get(candidate);
      if (hit && hit.length > 0) {
        sysHits = hit;
        resolvedCode = candidate;
        break;
      }
    }

    if (sysHits.length === 1) {
      const onlyHit = sysHits[0];
      const prevMovedShelf = singleSysResolvedShelf.get(resolvedCode);
      if (prevMovedShelf !== undefined) {
        resolvedShelf = prevMovedShelf;
      } else {
        const exactKey = makeKey(resolvedCode, resolvedShelf);
        const sysKey = makeKey(onlyHit.barcode, onlyHit.shelf);

        if (!resolvedShelf) {
          resolvedShelf = onlyHit.shelf.trim();
        } else if (!map.has(exactKey) && map.has(sysKey)) {
          const sysEntry = map.get(sysKey)!;
          if (!onlyHit.shelf.trim()) {
            map.delete(sysKey);
            sysEntry.key = exactKey;
            sysEntry.shelf = resolvedShelf;
            map.set(exactKey, sysEntry);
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
        const shelfNames: string[] = [];
        for (const hit of sysHits) {
          const k = makeKey(hit.barcode, hit.shelf);
          const entry = map.get(k);
          if (entry) {
            totalSys += entry.systemQty;
            if (entry.shelf && !shelfNames.includes(entry.shelf)) {
              shelfNames.push(entry.shelf);
            }
            map.delete(k);
          }
        }
        combinedAcc = {
          key: combinedKey,
          barcode: resolvedCode,
          name: sysHits[0].name.trim() || item.name.trim(),
          category: sysHits[0].category || item.category || 'other',
          shelf: shelfNames.join(locale === 'ar' ? '، ' : ', '),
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

    const key =
      resolvedShelf === '__combined__'
        ? makeKey(resolvedCode, '__combined__')
        : makeKey(resolvedCode, resolvedShelf);
    let acc = map.get(key);
    if (!acc) {
      acc = {
        key,
        barcode: resolvedCode,
        name: item.name.trim() || sysHits[0]?.name?.trim() || '',
        category: item.category || sysHits[0]?.category || 'other',
        shelf: resolvedShelf === '__combined__' ? '' : resolvedShelf,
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
      .filter(([, q]) => q > 0)
      .map(([u, q]) => `${u} (${q})`)
      .join(locale === 'ar' ? '، ' : ', ');

    return {
      key: `${session.id}::${acc.key}`,
      sessionId: session.id,
      storeName: session.clientName,
      barcode: acc.barcode,
      name: acc.name || unnamedLabel,
      category: acc.category || 'other',
      shelf: acc.shelf,
      systemQty: acc.systemQty,
      countedQty: acc.countedQty,
      difference,
      status,
      userBreakdown: acc.userBreakdown,
      usersLabel,
      updatedAt: acc.updatedAt,
    };
  });
}

export function ComparisonTab({
  locale,
  strings,
  activeSession,
  allSessions,
  sessionDatasets,
  isLoadingAllStores = false,
  onRefreshAllStores,
  categories,
  countedItems,
  systemStock,
  systemFileName,
  onUploadSystemStock,
  onClearSystemStock,
  onUploadSystemStockForSession,
  onClearSystemStockForSession,
  onNotify,
}: ComparisonTabProps) {
  const cp = strings.comparison;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sessionScope, setSessionScope] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [shelfFilter, setShelfFilter] = useState<string>('ALL');
  const [userFilter, setUserFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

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
      return { countedItems, systemStock, systemFileName };
    }
    if (sessionDatasets[targetSession.id]) {
      return sessionDatasets[targetSession.id];
    }
    if (activeSession && targetSession.id === activeSession.id) {
      return { countedItems, systemStock, systemFileName };
    }
    return { countedItems: [], systemStock: [], systemFileName: targetSession.systemFileName || '' };
  }, [targetSession, sessionDatasets, activeSession, countedItems, systemStock, systemFileName]);

  const loadedStoresStats = useMemo(() => {
    let withSystem = 0;
    let totalSysRows = 0;
    for (const s of scopedSessions) {
      const ds =
        sessionDatasets[s.id] ??
        (activeSession && s.id === activeSession.id
          ? { countedItems, systemStock, systemFileName }
          : { countedItems: [], systemStock: [], systemFileName: '' });
      if (ds.systemStock.length > 0) {
        withSystem += 1;
        totalSysRows += ds.systemStock.length;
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
    if (!file) return;
    try {
      const items = await parseSystemStockExcel(file);
      if (items.length === 0) {
        onNotify(
          locale === 'ar' ? 'الملف فارغ أو لا يحتوي على باركود.' : 'No valid rows found.',
          'error'
        );
        return;
      }
      if (targetSession && onUploadSystemStockForSession) {
        onUploadSystemStockForSession(targetSession.id, items, file.name);
      } else {
        onUploadSystemStock(items, file.name);
      }
      onNotify(cp.loadedSystemInfo(items.length, file.name), 'success');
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
          ? { countedItems, systemStock, systemFileName }
          : { countedItems: [], systemStock: [], systemFileName: '' });
      const rows = computeSessionComparisonRows(
        sess,
        ds.countedItems,
        ds.systemStock,
        locale,
        strings.quickCount.unnamedItem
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
    for (const r of comparisonRows) {
      if (r.status === 'matched') matched += 1;
      else if (r.status === 'shortage') shortage += 1;
      else if (r.status === 'surplus') surplus += 1;
      else unlisted += 1;
    }
    return { total: comparisonRows.length, matched, shortage, surplus, unlisted };
  }, [comparisonRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return comparisonRows.filter((row) => {
      if (statusFilter === 'variances' && row.status === 'matched') return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'variances' &&
        row.status !== statusFilter
      ) {
        return false;
      }
      if (shelfFilter !== 'ALL' && row.shelf !== shelfFilter) return false;
      if (userFilter !== 'ALL' && !(row.userBreakdown[userFilter] > 0)) return false;
      if (!q) return true;
      return (
        row.barcode.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.shelf.toLowerCase().includes(q) ||
        (row.storeName || '').toLowerCase().includes(q) ||
        row.usersLabel.toLowerCase().includes(q)
      );
    });
  }, [comparisonRows, statusFilter, shelfFilter, userFilter, searchQuery]);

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

  const targetHasSystem = targetDataset.systemStock.length > 0;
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
                  ? cp.loadedSystemInfo(
                      targetDataset.systemStock.length,
                      targetDataset.systemFileName
                    )
                  : cp.noSystemInfo}
              </p>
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
            {targetSession && (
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

            {targetHasSystem && (
              <button
                type="button"
                onClick={handleClearTargetSystemStock}
                className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>{cp.clearSystemBtn}</span>
              </button>
            )}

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
      </section>

      {/* Summary Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-5 gap-3">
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
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 col-span-2 sm:col-span-1">
          <p className="text-xs text-amber-700 dark:text-amber-400">{cp.summary.unlisted}</p>
          <p className="text-xl font-extrabold font-mono tabular-nums text-amber-800 dark:text-amber-300 mt-0.5">
            {stats.unlisted}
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

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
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

        {filteredRows.length === 0 ? (
          <div className="py-10 text-center space-y-1">
            <p className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
              {cp.emptyTitle}
            </p>
            <p className="text-xs text-neutral-500">{cp.emptyBody}</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
            <table className="w-full text-xs sm:text-sm text-start border-collapse">
              <thead className="bg-neutral-50 dark:bg-neutral-950 text-xs font-bold text-neutral-600 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800">
                <tr>
                  <th className="py-3 px-3 text-start whitespace-nowrap">{cp.columns.barcode}</th>
                  <th className="py-3 px-3 text-start">{cp.columns.name}</th>
                  <th className="py-3 px-3 text-start whitespace-nowrap">{cp.columns.shelf}</th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">{cp.columns.systemQty}</th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">{cp.columns.countedQty}</th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">{cp.columns.difference}</th>
                  <th className="py-3 px-3 text-start">{cp.columns.users}</th>
                  <th className="py-3 px-3 text-start whitespace-nowrap">
                    {locale === 'ar' ? 'اسم المحل / العميل' : 'Store / Client'}
                  </th>
                  <th className="py-3 px-3 text-start whitespace-nowrap">{cp.columns.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {filteredRows.map((r) => (
                  <tr key={r.key} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30">
                    <td className="py-3 px-3 font-mono text-xs tabular-nums whitespace-nowrap">
                      {r.barcode}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-bold text-neutral-900 dark:text-white">{r.name}</p>
                      <p className="text-[11px] text-neutral-500">
                        {getCategoryLabel(r.category, categories, locale)}
                      </p>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {r.shelf ? (
                        <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300">
                          <MapPin className="w-3.5 h-3.5 text-[#F75D08]" />
                          {r.shelf}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold tabular-nums">
                      {r.systemQty}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-extrabold tabular-nums">
                      {r.countedQty}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-extrabold tabular-nums">
                      {r.difference > 0 ? `+${r.difference}` : r.difference}
                    </td>
                    <td className="py-3 px-3 text-xs text-neutral-600 dark:text-neutral-300">
                      {r.usersLabel || '—'}
                    </td>
                    <td className="py-3 px-3 text-xs font-bold text-neutral-700 dark:text-neutral-200 whitespace-nowrap">
                      {r.storeName || targetSession?.clientName || '—'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">{renderStatusBadge(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
