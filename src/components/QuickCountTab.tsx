import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  MapPin,
  Minus,
  PackageCheck,
  Plus,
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
  CountedItem,
  Locale,
  ProductCategory,
  StocktakeSession,
  SystemStockItem,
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
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { SessionComparisonDataset } from './ComparisonTab';
import { DuplicateAlertModal } from './DuplicateAlertModal';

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
  onUploadSystemStock: (items: SystemStockItem[], fileName: string) => void;
  onUpsertCountedItem: (item: CountedItem, learnedCatalog?: CatalogItem) => void;
  onDeleteCountedItem: (itemId: string, sessionId?: string) => void;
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
  onUploadSystemStock,
  onUpsertCountedItem,
  onDeleteCountedItem,
  onNotify,
}: QuickCountTabProps) {
  const qc = strings.quickCount;
  const isOwner = currentUser.role === 'owner';
  const isArchived = activeSession?.status === 'archived';

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const preStockUploadRef = useRef<HTMLInputElement | null>(null);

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

  const [duplicateCandidate, setDuplicateCandidate] = useState<{
    existing: CountedItem;
    pendingName: string;
    pendingShelf: string;
    pendingCategory: string;
    pendingExpiry: string;
    pendingBatch: string;
    addQty: number;
    learnedCatalog?: CatalogItem;
  } | null>(null);

  const [recordSessionFilter, setRecordSessionFilter] = useState<string>(
    () => activeSession?.id || 'ALL'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [scopeFilter, setScopeFilter] = useState<
    { type: 'all' } | { type: 'mine' } | { type: 'user'; userName: string }
  >(isOwner ? { type: 'all' } : { type: 'mine' });
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setEntryCategory(activeSession?.defaultCategory || 'other');
    setLookup({ mode: 'idle' });
    setBarcodeInput('');
    if (activeSession?.id) {
      setRecordSessionFilter(activeSession.id);
    }
  }, [activeSession?.id, activeSession?.defaultCategory]);

  // Index pre-stocktake Excel items by barcode (preserving all locations!)
  const preStockMap = useMemo(() => {
    const map = new Map<string, SystemStockItem[]>();
    for (const s of systemStock) {
      const code = s.barcode.trim();
      if (!code) continue;
      const arr = map.get(code);
      if (arr) arr.push(s);
      else map.set(code, [s]);
    }
    return map;
  }, [systemStock]);

  const performLookup = async (rawCode: string, fromCamera = false) => {
    if (!activeSession || isArchived) return;
    const parsed = parseGs1Barcode(rawCode);
    const candidates = expandBarcodeCandidates(parsed.barcode || rawCode);
    const primaryCode = candidates[0] ?? rawCode.trim();
    if (!primaryCode) return;

    // 1. Check uploaded Pre-Stocktake Excel (with Locations & Previous Qty)
    let preMatches: SystemStockItem[] = [];
    for (const candidate of candidates) {
      const hit = preStockMap.get(candidate);
      if (hit && hit.length > 0) {
        preMatches = hit;
        break;
      }
    }

    // 2. Also check IndexedDB Catalog
    const catalogHit = await getCatalogItemByBarcode(primaryCode);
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

    setEntryQty(1);
    setEntryExpiry(parsed.expiryDate || '');
    setEntryCategory(resolvedCategory);

    if (preMatches.length === 1) {
      playScanBeep();
      const hit = preMatches[0];
      const itemName = hit.name || catalogName || '';
      const shelfVal = hit.shelf || catalogHit?.shelf || '';
      setEntryName(itemName);
      setEntryShelf(shelfVal);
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

    if (preMatches.length > 1) {
      playScanBeep();
      setEntryName(preMatches[0].name || catalogName || '');
      setEntryShelf('');
      setLookup({
        mode: 'multi',
        barcode: preMatches[0].barcode,
        matches: preMatches,
        selected: null,
        category: resolvedCategory,
        expiryDate: parsed.expiryDate || '',
        batchNumber: parsed.batchNumber || '',
      });
      if (fromCamera) {
        setLastCameraFeedback(`${preMatches[0].name || preMatches[0].barcode} (${preMatches.length})`);
        setCameraOpen(false);
      }
      return;
    }

    if (catalogHit) {
      playScanBeep();
      const shelfVal = catalogHit.shelf || '';
      setEntryName(catalogName);
      setEntryShelf(shelfVal);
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

    // Name-based search fallback when user types a product name instead of digits
    const trimmedRaw = rawCode.trim();
    if (trimmedRaw.length >= 2 && !/^\d+$/.test(trimmedRaw)) {
      const qLower = trimmedRaw.toLowerCase();
      const sysByName = systemStock.filter((s) =>
        s.name.toLowerCase().includes(qLower)
      );
      if (sysByName.length === 1) {
        const hit = sysByName[0];
        playScanBeep();
        setEntryName(hit.name);
        setEntryShelf(hit.shelf);
        setEntryCategory(hit.category || activeSession.defaultCategory || 'other');
        setLookup({
          mode: 'single',
          barcode: hit.barcode,
          name: hit.name,
          shelf: hit.shelf,
          category: hit.category || activeSession.defaultCategory || 'other',
          systemQty: hit.systemQty,
          fromPreStock: true,
          expiryDate: '',
          batchNumber: '',
        });
        return;
      }
      if (sysByName.length > 1) {
        const firstBarcode = sysByName[0].barcode;
        const sameBarcodeHits = sysByName.filter((s) => s.barcode === firstBarcode);
        if (sameBarcodeHits.length > 1) {
          playScanBeep();
          setEntryName(sameBarcodeHits[0].name);
          setEntryShelf('');
          setLookup({
            mode: 'multi',
            barcode: firstBarcode,
            matches: sameBarcodeHits,
            selected: null,
            category: sameBarcodeHits[0].category || activeSession.defaultCategory || 'other',
            expiryDate: '',
            batchNumber: '',
          });
          return;
        }
      }

      const allCat = await getAllCatalogItems();
      const catHits = searchCatalogInMemory(allCat, trimmedRaw, 1);
      if (catHits.length > 0) {
        const hit = catHits[0];
        const hitName =
          locale === 'ar' ? hit.nameAr || hit.nameEn : hit.nameEn || hit.nameAr;
        playScanBeep();
        setEntryName(hitName);
        setEntryShelf(hit.shelf || '');
        setEntryCategory(hit.category || activeSession.defaultCategory || 'other');
        setLookup({
          mode: 'single',
          barcode: hit.barcode,
          name: hitName,
          shelf: hit.shelf || '',
          category: hit.category || activeSession.defaultCategory || 'other',
          systemQty: null,
          fromPreStock: false,
          expiryDate: '',
          batchNumber: '',
        });
        return;
      }
    }

    // Unknown item
    playDuplicateBeep();
    setEntryName('');
    setEntryShelf('');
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
      if (cameraOpen || duplicateCandidate || !activeSession || isArchived) return;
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
  }, [cameraOpen, duplicateCandidate, activeSession, isArchived]);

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

  const handleBarcodeFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!barcodeInput.trim()) return;
    void performLookup(barcodeInput, false);
  };

  const canSaveActiveLookup =
    lookup.mode === 'single' ||
    (lookup.mode === 'multi' && lookup.selected !== null) ||
    lookup.mode === 'unknown';

  const handleSaveCount = (e: FormEvent) => {
    e.preventDefault();
    if (!activeSession || isArchived || !canSaveActiveLookup) return;

    const barcode =
      lookup.mode === 'multi' && lookup.selected
        ? lookup.selected.barcode
        : lookup.barcode;
    const finalName =
      lookup.mode === 'multi' && lookup.selected
        ? lookup.selected.name || entryName.trim()
        : entryName.trim() || (lookup.mode === 'single' ? lookup.name : '');
    const finalShelf =
      lookup.mode === 'multi' && lookup.selected
        ? lookup.selected.shelf
        : entryShelf.trim();
    const finalExpiry = entryExpiry.trim();
    const finalBatch = lookup.batchNumber || '';
    const qty = Math.max(1, Math.round(Number(entryQty) || 1));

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
      lookup.mode === 'unknown' && finalName
        ? {
            barcode,
            nameAr: finalName,
            nameEn: finalName,
            category: entryCategory || activeSession.defaultCategory || 'other',
            shelf: finalShelf,
            source: 'learned',
            updatedAt: Date.now(),
          }
        : undefined;

    // Check duplicate strictly within the current user's own counted items (so counters never see other users' counts)
    const shelfKey = finalShelf.trim().toLowerCase();
    const existing = countedItems.find(
      (item) =>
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
    setEntryShelf('');
    setEntryExpiry('');
    setEntryQty(1);
    barcodeInputRef.current?.focus();
  };

  const handleConfirmDuplicateAdd = (addQty: number) => {
    if (!duplicateCandidate) return;
    const { existing, pendingName, pendingShelf, learnedCatalog } = duplicateCandidate;
    const nextQty = existing.quantity + addQty;
    const prevUserQty = existing.userBreakdown?.[currentUser.name] || 0;
    const updated: CountedItem = {
      ...existing,
      storeName: activeSession?.clientName || existing.storeName || '',
      name: pendingName || existing.name,
      shelf: pendingShelf || existing.shelf || '',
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
      ([u, q]) => u.trim().toLowerCase() === targetLower && q > 0
    );
  };

  const getUserQtyForItem = (item: CountedItem, targetName: string): number => {
    const targetLower = targetName.trim().toLowerCase();
    const breakdown = item.userBreakdown || {};
    const hit = Object.entries(breakdown).find(
      ([u, q]) => u.trim().toLowerCase() === targetLower && q > 0
    );
    if (hit) return hit[1];
    return item.quantity;
  };

  const handleRowQuantityChange = (
    item: CountedItem,
    nextQty: number,
    filterUser?: string
  ) => {
    const safeQty = Math.max(1, nextQty);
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
        quantity: Math.max(1, nextTotal),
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
        map[s.id] = systemStock;
      } else {
        map[s.id] = sessionDatasets[s.id]?.systemStock ?? [];
      }
    }
    return map;
  }, [filterableSessions, activeSession, systemStock, sessionDatasets]);

  const sessionCountBadges = useMemo(() => {
    const myNameLower = currentUser.name.trim().toLowerCase();
    const counts: Record<string, number> = {};
    let total = 0;
    for (const s of filterableSessions) {
      const raw =
        activeSession && s.id === activeSession.id
          ? countedItems
          : sessionDatasets[s.id]?.countedItems ?? [];
      const countForRole = isOwner
        ? raw.length
        : raw.filter(
            (item) =>
              item.countedById === currentUser.id ||
              item.countedByName.trim().toLowerCase() === myNameLower ||
              Object.entries(item.userBreakdown || {}).some(
                ([u, q]) => u.trim().toLowerCase() === myNameLower && q > 0
              )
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
    isOwner,
    currentUser.id,
    currentUser.name,
  ]);

  const sessionFilteredPool = useMemo(() => {
    if (effectiveRecordSessionFilter === 'ALL') {
      const combined: CountedItem[] = [];
      for (const s of filterableSessions) {
        const list =
          activeSession && s.id === activeSession.id
            ? countedItems
            : sessionDatasets[s.id]?.countedItems ?? [];
        combined.push(...list);
      }
      return combined.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }
    if (activeSession && effectiveRecordSessionFilter === activeSession.id) {
      return countedItems;
    }
    return sessionDatasets[effectiveRecordSessionFilter]?.countedItems ?? [];
  }, [
    effectiveRecordSessionFilter,
    filterableSessions,
    activeSession,
    countedItems,
    sessionDatasets,
  ]);

  const myCountedPool = useMemo(() => {
    const myName = currentUser.name.trim().toLowerCase();
    return sessionFilteredPool.filter(
      (item) =>
        item.countedById === currentUser.id ||
        item.countedByName.trim().toLowerCase() === myName ||
        Object.entries(item.userBreakdown || {}).some(
          ([u, q]) => u.trim().toLowerCase() === myName && q > 0
        )
    );
  }, [sessionFilteredPool, currentUser.id, currentUser.name]);

  // Quick-filter user buttons for Owner: strictly scoped to users assigned to OR active in the selected session(s)
  const userQuickFilters = useMemo(() => {
    if (!isOwner) return [] as Array<{ name: string; count: number }>;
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
    isOwner,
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
    if (!isOwner || scopeFilter.type === 'mine') return currentUser.name;
    if (scopeFilter.type === 'user') return scopeFilter.userName;
    return undefined;
  }, [isOwner, scopeFilter, currentUser.name]);

  const scopedPool = useMemo(() => {
    if (!isOwner || scopeFilter.type === 'mine') return myCountedPool;
    if (scopeFilter.type === 'user') {
      return sessionFilteredPool.filter((item) =>
        itemBelongsToUserName(item, scopeFilter.userName)
      );
    }
    return sessionFilteredPool;
  }, [isOwner, scopeFilter, myCountedPool, sessionFilteredPool]);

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
    if (!isOwner || scopeFilter.type === 'mine') {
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
    isOwner,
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
      {/* Counter Assigned Store Switcher (only shows stores assigned to this counter) */}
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

          {!isArchived && (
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

      {/* Scanner & Barcode Entry Card */}
      {!isArchived && (
        <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => {
                unlockAudio();
                setCameraOpen(true);
              }}
              className="sm:w-auto min-h-[48px] px-5 rounded-xl bg-[#F75D08] hover:bg-[#e15306] text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
            >
              <Camera className="w-5 h-5" aria-hidden="true" />
              <span>{strings.camera.openButton}</span>
            </button>

            <form onSubmit={handleBarcodeFormSubmit} className="flex-1 flex gap-2">
              <div className="relative flex-1">
                <input
                  ref={barcodeInputRef}
                  type="text"
                  dir="ltr"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder={qc.barcodePlaceholder}
                  autoComplete="off"
                  className="w-full min-h-[48px] ps-3.5 pe-9 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 font-mono text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-[#F75D08]"
                />
                {barcodeInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setBarcodeInput('');
                      setLookup({ mode: 'idle' });
                    }}
                    className="absolute inset-y-0 end-1.5 my-auto w-8 h-8 flex items-center justify-center text-neutral-400 hover:text-neutral-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={!barcodeInput.trim()}
                className="min-h-[48px] px-4 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 font-bold text-sm hover:bg-[#F75D08] dark:hover:bg-[#F75D08] dark:hover:text-white disabled:opacity-40 cursor-pointer shrink-0"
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

                    {isOwner && lookup.systemQty !== null && (
                      <div className="rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 px-3 py-1.5 text-end">
                        <span className="block text-[11px] text-neutral-500 dark:text-neutral-400">
                          {qc.systemQtyLabel}
                        </span>
                        <span className="text-base font-extrabold font-mono tabular-nums">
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
                    {isOwner && (
                      <div className="rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 px-3 py-1.5 text-end">
                        <span className="block text-[11px] text-neutral-500 dark:text-neutral-400">
                          {locale === 'ar' ? 'إجمالي كمية النظام' : 'Total System Qty'}
                        </span>
                        <span className="text-base font-extrabold font-mono tabular-nums">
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
                          {isOwner && (
                            <span className="text-xs font-mono font-bold tabular-nums opacity-90">
                              {qc.systemQtyLabel}: {m.systemQty}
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
                      {qc.unknownItemTitle}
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
                      <input
                        type="text"
                        value={entryShelf}
                        onChange={(e) => setEntryShelf(e.target.value)}
                        placeholder={qc.shelfPlaceholder}
                        maxLength={80}
                        className="w-full min-h-[42px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm focus:outline-none focus:border-[#F75D08]"
                      />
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

                  {/* Quantity + Save */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEntryQty((q) => Math.max(1, q - 1))}
                        className="w-12 h-12 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex items-center justify-center hover:border-[#F75D08] cursor-pointer"
                      >
                        <Minus className="w-5 h-5" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={entryQty}
                        onChange={(e) =>
                          setEntryQty(Math.max(1, Number.parseInt(e.target.value, 10) || 1))
                        }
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

      {/* Counted Items List Section (Vertical Stacked 1-Column List) */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-4 shadow-xs">
        {/* Session / Store Filter Bar */}
        {((isOwner && filterableSessions.length > 0) ||
          (!isOwner && filterableSessions.length > 1)) && (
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
            {isOwner && (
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

            {isOwner && (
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
                  })
                }
                className="min-h-[40px] px-3.5 inline-flex items-center gap-1.5 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>{exportButtonLabel}</span>
              </button>
            )}
          </div>
        </div>

        {/* Stacked Vertical List (grid-cols-1) */}
        {visibleItems.length === 0 ? (
          <p className="py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
            {qc.emptyItems}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {visibleItems.map((item) => {
              const itemSession = filterableSessions.find((s) => s.id === item.sessionId);
              const isItemSessionArchived = itemSession
                ? itemSession.status === 'archived'
                : isArchived;
              const isOwn =
                isOwner ||
                item.countedByName === currentUser.name ||
                item.deviceUid === (currentUser.authUid || currentUser.id);
              const canEdit = !isItemSessionArchived && isOwn;
              const activeContributors = Object.entries(item.userBreakdown || {}).filter(
                ([, q]) => q > 0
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

              return (
                <article
                  key={item.id}
                  className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-2 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white">
                          {item.name || qc.unnamedItem}
                        </h3>
                        <p className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400 mt-0.5">
                          {qc.barcodeLabel.split(' ')[0]}: {item.barcode}
                        </p>
                      </div>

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
                      {canEdit ? (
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
                        disabled={!canEdit || displayedQty <= 1}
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
                        min={1}
                        disabled={!canEdit}
                        value={displayedQty}
                        onChange={(e) =>
                          handleRowQuantityChange(
                            item,
                            Number.parseInt(e.target.value, 10) || 1,
                            activeFilterUserName
                          )
                        }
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
        )}
      </section>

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
    </div>
  );
}
