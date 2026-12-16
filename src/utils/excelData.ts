import { BUILTIN_CATEGORIES, getCategoryLabel } from '../data/categories';
import {
  CatalogItem,
  ComparisonRow,
  CountedItem,
  Locale,
  ProductCategory,
  SystemStockItem,
} from '../types/stocktaking';
import {
  downloadExcelWorkbook,
  downloadMultiSheetWorkbook,
  normalizeHeaderCell,
  parseArabicOrEnglishNumber,
  parseSpreadsheetFile,
  sanitizeFileSegment,
  unwrapBarcodeText,
  unwrapCellText,
} from './excelHelper';
import { sanitizeItemImageUrl } from './imageHelper';

const formatPictureForExcelCell = (url?: string): string => {
  const safe = sanitizeItemImageUrl(url);
  return safe && safe.length <= 32000 ? safe : '';
};

export const UNIFIED_EXCEL_HEADERS: Record<Locale, string[]> = {
  ar: [
    'الباركود',
    'اسم الصنف',
    'الموقع / الرف',
    'التصنيف',
    'كمية النظام',
    'الكمية المجردة',
    'الفرق',
    'المستخدم',
    'اسم المحل / العميل',
    'صورة الصنف',
  ],
  en: [
    'Barcode',
    'Item Name',
    'Location / Shelf',
    'Category',
    'System Qty',
    'Counted Qty',
    'Difference',
    'User',
    'Store / Client',
    'Picture',
  ],
};

export const TRAX_EXCEL_HEADERS_FULL = [
  'Actual Category',
  'Actual Location',
  'Trax location',
  'Trax category',
  'bin',
  'batch/ barcod',
  'pn',
  'description',
  'sn',
  'All QTY',
  'Actual Quantity',
  'Variance',
  'Note',
  'Picture',
];

export const TRAX_EXCEL_HEADERS_COUNTER = [
  'Actual Category',
  'Actual Location',
  'Trax location',
  'Trax category',
  'bin',
  'batch/ barcod',
  'pn',
  'description',
  'sn',
  'Actual Quantity',
  'Note',
  'Picture',
];

function normalizeParsedCategory(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  const matched = BUILTIN_CATEGORIES.find(
    (c) =>
      c.id.toLowerCase() === lower ||
      c.nameAr.trim().toLowerCase() === lower ||
      c.nameEn.trim().toLowerCase() === lower
  );
  return matched ? matched.id : clean;
}

function findBestHeaderIndex(
  headers: string[],
  matchers: Array<(h: string) => boolean>
): number {
  for (const matcher of matchers) {
    const idx = headers.findIndex(matcher);
    if (idx !== -1) return idx;
  }
  return -1;
}

export interface ParsedSystemStockRow extends SystemStockItem {
  storeName?: string;
}

export interface ParsedSystemStockResult {
  items: ParsedSystemStockRow[];
  hasStoreColumn: boolean;
  hasTraxHierarchy: boolean;
  detectedQtyHeader: string;
}

export interface TraxCategoryGroup {
  actualCategory: string;
  sessionId: string;
  items: SystemStockItem[];
  locationsCount: number;
  traxLocationsCount: number;
  binsCount: number;
}

const isStoreHeaderCell = (h: string) =>
  /محل|عميل|متجر|فرع|صيدليه|جلسه|store|client|branch|pharmacy|session/.test(h);

const isUserHeaderCell = (h: string) =>
  /مستخدم|جارد|user|counter/.test(h);

const isImageHeaderCell = (h: string) =>
  /صوره|صورة|picture|image|photo|img/.test(h);

const isActualCategoryHeader = (h: string) =>
  /actual\s*categ|actual\s*cat/.test(h);

const isActualLocationHeader = (h: string) =>
  /actual\s*loc/.test(h);

const isTraxLocationHeader = (h: string) =>
  /trax\s*loc/.test(h);

const isTraxCategoryHeader = (h: string) =>
  /trax\s*cat/.test(h);

const isCountedOrDiffHeaderCell = (h: string) =>
  /كميه مجروده|كميه مجرده|مجرود|مجرد|الكميه الفعليه|كميه فعليه|counted|actual\s*qty|actual\s*quantity|actual\s*count|الفرق|فرق|difference|diff|variance/.test(
    h
  ) ||
  (/جرد/.test(h) && !/قبل|نظام|دفتري|سابق|system|book|prev|opening/.test(h)) ||
  (/فعلي/.test(h) && !/رصيد|مخزون|نظام|system/.test(h));

function detectSystemStockColumns(rawRow: unknown[]) {
  const headers = rawRow.map(normalizeHeaderCell);

  const actualCategoryCol = findBestHeaderIndex(headers, [
    (h) => isActualCategoryHeader(h),
  ]);

  const actualLocationCol = findBestHeaderIndex(headers, [
    (h) => isActualLocationHeader(h),
  ]);

  const traxLocationCol = findBestHeaderIndex(headers, [
    (h) => isTraxLocationHeader(h),
  ]);

  const traxCategoryCol = findBestHeaderIndex(headers, [
    (h) => isTraxCategoryHeader(h),
  ]);

  const barcodeCol = findBestHeaderIndex(headers, [
    (h) =>
      /^(الباركود|باركود|barcode|barcod|batch barcod|batch barcode|batch\/barcod|batch\/barcode|ean|upc|sku)$/.test(
        h
      ),
    (h) => /باركود|الباركود|barcod|barcode|ean|upc|sku/.test(h),
    (h) => /رقم الصنف|كود الصنف|رمز الصنف|item code|product code|كود|رمز|code/.test(h),
  ]);

  const pnCol = findBestHeaderIndex(headers, [
    (h) => /^(pn|p\/n|part number|part no|part num|partnumber)$/.test(h),
    (h) => /part\s*no|part\s*num/.test(h),
  ]);

  const snCol = findBestHeaderIndex(headers, [
    (h) => /^(sn|s\/n|serial|serial number|serial no|serialnumber)$/.test(h),
    (h) => /serial\s*no|serial\s*num/.test(h),
  ]);

  const nameCol = findBestHeaderIndex(headers, [
    (h) =>
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      /^(description|desc|اسم الصنف|اسم المنتج|وصف الصنف|item name|product name)$/.test(h),
    (h) =>
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      /اسم الصنف|اسم المنتج|وصف الصنف|item name|product name|description/.test(h),
    (h) =>
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      /الصنف|المنتج|البيان|الوصف|name|item|product|title/.test(h),
  ]);

  const shelfCol = findBestHeaderIndex(headers, [
    (h) => !isImageHeaderCell(h) && /^(bin|shelf|rack|aisle|الرف|رف)$/.test(h),
    (h) =>
      !isImageHeaderCell(h) &&
      !isActualLocationHeader(h) &&
      !isTraxLocationHeader(h) &&
      /^(الموقع|موقع)$/.test(h),
    (h) =>
      !isImageHeaderCell(h) &&
      !isActualLocationHeader(h) &&
      !isTraxLocationHeader(h) &&
      /الموقع|الرف|موقع|رف|bin|shelf|aisle|rack/.test(h),
    (h) =>
      !isImageHeaderCell(h) &&
      !isActualLocationHeader(h) &&
      !isTraxLocationHeader(h) &&
      /location|loc|warehouse|مكان|ممر|مستودع/.test(h),
  ]);

  const categoryCol = findBestHeaderIndex(headers, [
    (h) => isActualCategoryHeader(h),
    (h) =>
      !isImageHeaderCell(h) &&
      !isTraxCategoryHeader(h) &&
      /التصنيف|تصنيف|فئه|الفئه|قسم|القسم|category|cat|group|dept/.test(h),
    (h) => isTraxCategoryHeader(h),
  ]);

  const storeCol = findBestHeaderIndex(headers, [
    (h) =>
      /^(اسم المحل|اسم العميل|المحل|العميل|الجلسه|الصيدليه|الفرع|store|client|store name|client name|branch|session)$/.test(
        h
      ),
    (h) => isStoreHeaderCell(h),
  ]);

  const noteCol = findBestHeaderIndex(headers, [
    (h) => /^(note|notes|remark|remarks|ملاحظه|ملاحظات)$/.test(h),
    (h) => /note|remark|ملاحظ/.test(h),
  ]);

  const imageCol = findBestHeaderIndex(headers, [
    (h) => /^(صوره الصنف|صورة الصنف|الصوره|صورة|picture|image|photo|img)$/.test(h),
    (h) => isImageHeaderCell(h),
  ]);

  const qtyCol = findBestHeaderIndex(headers, [
    (h) =>
      !isCountedOrDiffHeaderCell(h) &&
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      /^(all qty|all q|all quantity|system qty|system quantity|systemqty|sys qty)$/.test(h),
    (h) =>
      !isCountedOrDiffHeaderCell(h) &&
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      /كميه النظام|كميه نظام|الكميه السابقه|كميه سابقه|رصيد النظام|الرصيد السابق|مخزون النظام|الكميه الدفتريه|كميه دفتريه|رصيد دفتري|قبل الجرد|جرد النظام|system qty|system quantity|systemqty|systemquantity|sys qty|sysqty|all qty|all quantity|prev qty|previous qty|system stock|book qty|opening stock|opening qty|expected qty/.test(
        h
      ),
    (h) =>
      !isCountedOrDiffHeaderCell(h) &&
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      !isActualCategoryHeader(h) &&
      !isActualLocationHeader(h) &&
      /النظام|نظام|السابق|سابقه|دفتري|مخزون|system|previous|prev|book|opening|expected|on hand|onhand/.test(
        h
      ),
    (h) =>
      !isCountedOrDiffHeaderCell(h) &&
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      /^(الكميه|كميه|العدد|عدد|الرصيد|رصيد|المتوفر|متوفر|المتاح|الموجود|qty|quantity|balance|stock|available|avail|count|pcs|units)$/.test(
        h
      ),
    (h) =>
      !isCountedOrDiffHeaderCell(h) &&
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      !isActualCategoryHeader(h) &&
      !isActualLocationHeader(h) &&
      /الكميه|كميه|العدد|عدد|الرصيد|رصيد|متوفر|المتوفر|المتاح|الموجود|qty|quantity|balance|stock|available|avail|count/.test(
        h
      ),
  ]);

  const score =
    (barcodeCol !== -1 ? 3 : 0) +
    (qtyCol !== -1 ? 3 : 0) +
    (nameCol !== -1 ? 2 : 0) +
    (actualCategoryCol !== -1 ? 2 : 0) +
    (actualLocationCol !== -1 ? 2 : 0) +
    (traxLocationCol !== -1 ? 2 : 0) +
    (traxCategoryCol !== -1 ? 1 : 0) +
    (pnCol !== -1 ? 1 : 0) +
    (snCol !== -1 ? 1 : 0) +
    (shelfCol !== -1 ? 1 : 0) +
    (storeCol !== -1 ? 1 : 0) +
    (categoryCol !== -1 ? 1 : 0) +
    (noteCol !== -1 ? 1 : 0) +
    (imageCol !== -1 ? 1 : 0);

  return {
    headers,
    actualCategoryCol,
    actualLocationCol,
    traxLocationCol,
    traxCategoryCol,
    barcodeCol,
    pnCol,
    snCol,
    nameCol,
    shelfCol,
    categoryCol,
    storeCol,
    noteCol,
    imageCol,
    qtyCol,
    score,
  };
}

export async function parseSystemStockExcelWithStores(
  file: File
): Promise<ParsedSystemStockResult> {
  const rows = await parseSpreadsheetFile(file);
  if (rows.length === 0) {
    return {
      items: [],
      hasStoreColumn: false,
      hasTraxHierarchy: false,
      detectedQtyHeader: '',
    };
  }

  let headerRowIdx = 0;
  let bestCols = detectSystemStockColumns(rows[0]);
  const maxHeaderScan = Math.min(12, rows.length);
  for (let r = 1; r < maxHeaderScan; r += 1) {
    const candidate = detectSystemStockColumns(rows[r]);
    if (candidate.score > bestCols.score) {
      bestCols = candidate;
      headerRowIdx = r;
    }
  }

  const headerRow = rows[headerRowIdx];
  const hasHeader =
    bestCols.barcodeCol !== -1 ||
    bestCols.nameCol !== -1 ||
    bestCols.shelfCol !== -1 ||
    bestCols.qtyCol !== -1;
  const startIdx = hasHeader ? headerRowIdx + 1 : 0;

  let rBarcode = bestCols.barcodeCol;
  let rName = bestCols.nameCol;
  let rShelf = bestCols.shelfCol;
  let rActualCategory = bestCols.actualCategoryCol;
  let rActualLocation = bestCols.actualLocationCol;
  let rTraxLocation = bestCols.traxLocationCol;
  let rTraxCategory = bestCols.traxCategoryCol;
  let rPn = bestCols.pnCol;
  let rSn = bestCols.snCol;
  const rCategory = bestCols.categoryCol;
  const rStore = bestCols.storeCol;
  let rNote = bestCols.noteCol;
  const rImage = bestCols.imageCol;
  let rQty = bestCols.qtyCol;

  // If this is a Trax sheet (columns A..M layout), guarantee exact positional fallback
  // for any column whose header cell may have unusual punctuation or spacing.
  const looksLikeTraxLayout =
    (rActualCategory === 0 || rActualLocation === 1 || rTraxLocation === 2) &&
    headerRow.length >= 10;
  if (looksLikeTraxLayout) {
    if (rActualCategory === -1) rActualCategory = 0;
    if (rActualLocation === -1) rActualLocation = 1;
    if (rTraxLocation === -1) rTraxLocation = 2;
    if (rTraxCategory === -1) rTraxCategory = 3;
    if (rShelf === -1) rShelf = 4;
    if (rBarcode === -1) rBarcode = 5;
    if (rPn === -1) rPn = 6;
    if (rName === -1) rName = 7;
    if (rSn === -1) rSn = 8;
    if (rQty === -1) rQty = 9;
    if (rNote === -1 && headerRow.length >= 13) rNote = 12;
  }

  if (!hasHeader) {
    if (headerRow.length >= 4) {
      rBarcode = 0;
      rName = 1;
      rShelf = 2;
      rQty = 3;
    } else if (headerRow.length === 3) {
      rBarcode = 0;
      rName = 1;
      rShelf = -1;
      rQty = 2;
    } else {
      rBarcode = 0;
      rName = -1;
      rShelf = -1;
      rQty = 1;
    }
  } else {
    if (rBarcode === -1) rBarcode = 0;
    if (rQty === -1) {
      rQty = headerRow.length >= 4 ? 3 : headerRow.length === 3 ? 2 : 1;
    }
  }

  const detectedQtyHeader =
    hasHeader && rQty >= 0 ? unwrapCellText(headerRow[rQty]) : '';

  const hasTraxHierarchy =
    rActualCategory !== -1 ||
    rActualLocation !== -1 ||
    rTraxLocation !== -1 ||
    rTraxCategory !== -1;

  // Keep distinct rows across hierarchy levels (Actual Category / Actual Location / Trax location / bin / barcode / sn).
  const map = new Map<string, ParsedSystemStockRow>();

  for (let i = startIdx; i < rows.length; i += 1) {
    const row = rows[i];
    const barcode = unwrapBarcodeText(row[rBarcode]);
    if (!barcode) continue;

    const parsedQty = rQty >= 0 ? parseArabicOrEnglishNumber(row[rQty]) : NaN;
    const systemQty = Number.isNaN(parsedQty) ? 0 : parsedQty;
    const name = rName >= 0 ? unwrapCellText(row[rName]) : '';
    const shelf = rShelf >= 0 ? unwrapCellText(row[rShelf]).slice(0, 80) : '';
    const actualCategory =
      rActualCategory >= 0 ? unwrapCellText(row[rActualCategory]).slice(0, 100) : '';
    const actualLocation =
      rActualLocation >= 0 ? unwrapCellText(row[rActualLocation]).slice(0, 140) : '';
    const traxLocation =
      rTraxLocation >= 0 ? unwrapCellText(row[rTraxLocation]).slice(0, 100) : '';
    const traxCategory =
      rTraxCategory >= 0 ? unwrapCellText(row[rTraxCategory]).slice(0, 100) : '';
    const pn = rPn >= 0 ? unwrapCellText(row[rPn]).slice(0, 120) : '';
    const sn = rSn >= 0 ? unwrapCellText(row[rSn]).slice(0, 120) : '';
    const note = rNote >= 0 ? unwrapCellText(row[rNote]).slice(0, 500) : '';
    const rawCat =
      actualCategory || (rCategory >= 0 ? unwrapCellText(row[rCategory]).slice(0, 80) : '');
    const category = actualCategory ? actualCategory : normalizeParsedCategory(rawCat);
    const storeName = rStore >= 0 ? unwrapCellText(row[rStore]).slice(0, 140) : '';
    const imageUrl = rImage >= 0 ? sanitizeItemImageUrl(unwrapCellText(row[rImage])) : '';

    const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
    const normalizedStoreKey = norm(storeName);
    const normalizedCatKey = norm(actualCategory);
    const normalizedLocKey = norm(actualLocation);
    const normalizedTraxLocKey = norm(traxLocation);
    const normalizedShelfKey = norm(shelf);
    const normalizedSnKey = norm(sn);
    const key = hasTraxHierarchy
      ? `${normalizedStoreKey}::${normalizedCatKey}::${normalizedLocKey}::${normalizedTraxLocKey}::${normalizedShelfKey}::${barcode.trim()}::${normalizedSnKey}`
      : normalizedSnKey
        ? `${normalizedStoreKey}::${barcode.trim()}::${normalizedShelfKey}::${normalizedSnKey}`
        : `${normalizedStoreKey}::${barcode.trim()}::${normalizedShelfKey}`;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        barcode: barcode.trim(),
        name,
        shelf: shelf.trim(),
        category,
        systemQty,
        ...(actualCategory ? { actualCategory } : {}),
        ...(actualLocation ? { actualLocation } : {}),
        ...(traxLocation ? { traxLocation } : {}),
        ...(traxCategory ? { traxCategory } : {}),
        ...(pn ? { pn } : {}),
        ...(sn ? { sn } : {}),
        ...(note ? { note } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(storeName.trim() ? { storeName: storeName.trim() } : {}),
      });
    } else {
      existing.systemQty += systemQty;
      if (!existing.name && name) existing.name = name;
      if (!existing.category && category) existing.category = category;
      if (!existing.actualCategory && actualCategory) existing.actualCategory = actualCategory;
      if (!existing.actualLocation && actualLocation) existing.actualLocation = actualLocation;
      if (!existing.traxLocation && traxLocation) existing.traxLocation = traxLocation;
      if (!existing.traxCategory && traxCategory) existing.traxCategory = traxCategory;
      if (!existing.pn && pn) existing.pn = pn;
      if (!existing.sn && sn) existing.sn = sn;
      if (!existing.note && note) existing.note = note;
      if (!existing.imageUrl && imageUrl) existing.imageUrl = imageUrl;
    }
  }

  return {
    items: Array.from(map.values()),
    hasStoreColumn: rStore !== -1,
    hasTraxHierarchy,
    detectedQtyHeader,
  };
}

export async function parseSystemStockExcel(file: File): Promise<SystemStockItem[]> {
  const parsed = await parseSystemStockExcelWithStores(file);
  const map = new Map<string, SystemStockItem>();
  const norm = (s?: string) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  for (const row of parsed.items) {
    const barcode = row.barcode.trim();
    if (!barcode) continue;
    const normalizedCatKey = norm(row.actualCategory);
    const normalizedLocKey = norm(row.actualLocation);
    const normalizedTraxLocKey = norm(row.traxLocation);
    const normalizedShelfKey = norm(row.shelf);
    const normalizedSnKey = norm(row.sn);
    const key =
      normalizedCatKey || normalizedLocKey || normalizedTraxLocKey || normalizedSnKey
        ? `${normalizedCatKey}::${normalizedLocKey}::${normalizedTraxLocKey}::${normalizedShelfKey}::${barcode}::${normalizedSnKey}`
        : `${barcode}::${normalizedShelfKey}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        barcode,
        name: row.name,
        shelf: row.shelf,
        category: row.category,
        systemQty: Number(row.systemQty) || 0,
        ...(row.actualCategory ? { actualCategory: row.actualCategory } : {}),
        ...(row.actualLocation ? { actualLocation: row.actualLocation } : {}),
        ...(row.traxLocation ? { traxLocation: row.traxLocation } : {}),
        ...(row.traxCategory ? { traxCategory: row.traxCategory } : {}),
        ...(row.pn ? { pn: row.pn } : {}),
        ...(row.sn ? { sn: row.sn } : {}),
        ...(row.note ? { note: row.note } : {}),
        ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
      });
    } else {
      existing.systemQty += Number(row.systemQty) || 0;
      if (!existing.name && row.name) existing.name = row.name;
      if (!existing.category && row.category) existing.category = row.category;
      if (!existing.actualCategory && row.actualCategory)
        existing.actualCategory = row.actualCategory;
      if (!existing.actualLocation && row.actualLocation)
        existing.actualLocation = row.actualLocation;
      if (!existing.traxLocation && row.traxLocation) existing.traxLocation = row.traxLocation;
      if (!existing.traxCategory && row.traxCategory) existing.traxCategory = row.traxCategory;
      if (!existing.pn && row.pn) existing.pn = row.pn;
      if (!existing.sn && row.sn) existing.sn = row.sn;
      if (!existing.note && row.note) existing.note = row.note;
      if (!existing.imageUrl && row.imageUrl) existing.imageUrl = row.imageUrl;
    }
  }
  return Array.from(map.values());
}

/**
 * Deterministic session ID for a Level-1 Actual Category so auto-splitting never duplicates sessions.
 */
export function traxSessionIdForCategory(actualCategory: string): string {
  const clean = actualCategory
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `sess_trax_${clean || 'general'}`;
}

/**
 * Converts existing IndexedDB CatalogItem entries into SystemStockItem rows preserving all Trax fields.
 */
export function catalogItemsToSystemStock(catalogItems: CatalogItem[]): SystemStockItem[] {
  const result: SystemStockItem[] = [];
  for (const item of catalogItems) {
    const barcode = (item.barcode || '').trim();
    if (!barcode) continue;
    const rawActualCat = (item.actualCategory || '').trim();
    const rawCat = (item.category || '').trim();
    const resolvedActualCategory =
      rawActualCat || (rawCat && rawCat.toLowerCase() !== 'other' ? rawCat : 'General');
    result.push({
      barcode,
      name: (item.nameEn || item.nameAr || barcode).trim(),
      shelf: (item.shelf || '').trim(),
      category: resolvedActualCategory,
      actualCategory: resolvedActualCategory,
      ...(item.actualLocation ? { actualLocation: item.actualLocation.trim() } : {}),
      ...(item.traxLocation ? { traxLocation: item.traxLocation.trim() } : {}),
      ...(item.traxCategory ? { traxCategory: item.traxCategory.trim() } : {}),
      ...(item.pn ? { pn: item.pn.trim() } : {}),
      ...(item.sn ? { sn: item.sn.trim() } : {}),
      ...(item.note ? { note: item.note.trim() } : {}),
      systemQty: typeof item.systemQty === 'number' && Number.isFinite(item.systemQty)
        ? item.systemQty
        : 0,
      ...(sanitizeItemImageUrl(item.imageUrl)
        ? { imageUrl: sanitizeItemImageUrl(item.imageUrl) }
        : {}),
    });
  }
  return result;
}

/**
 * Groups items into hierarchical sessions ordered by Level 1 (Actual Category),
 * and computes nested counts for Level 2 (Actual Location), Level 3 (Trax location), Level 4 (bin).
 */
export function groupItemsByTraxHierarchy(items: SystemStockItem[]): TraxCategoryGroup[] {
  const byCategory = new Map<string, SystemStockItem[]>();

  for (const item of items) {
    const rawCat = (item.actualCategory || item.category || '').trim();
    const actualCategory =
      rawCat && rawCat.toLowerCase() !== 'other' ? rawCat : 'General';
    const normalizedItem: SystemStockItem = {
      ...item,
      actualCategory,
      category: actualCategory,
    };
    const bucket = byCategory.get(actualCategory);
    if (bucket) bucket.push(normalizedItem);
    else byCategory.set(actualCategory, [normalizedItem]);
  }

  const groups: TraxCategoryGroup[] = [];
  for (const [actualCategory, groupItems] of byCategory.entries()) {
    // Sort hierarchically: Actual Location -> Trax location -> bin -> batch/ barcod
    groupItems.sort((a, b) => {
      const locCmp = (a.actualLocation || '').localeCompare(b.actualLocation || '');
      if (locCmp !== 0) return locCmp;
      const traxLocCmp = (a.traxLocation || '').localeCompare(b.traxLocation || '');
      if (traxLocCmp !== 0) return traxLocCmp;
      const binCmp = (a.shelf || '').localeCompare(b.shelf || '');
      if (binCmp !== 0) return binCmp;
      return a.barcode.localeCompare(b.barcode);
    });

    const locations = new Set(groupItems.map((i) => (i.actualLocation || '').trim()).filter(Boolean));
    const traxLocations = new Set(
      groupItems.map((i) => (i.traxLocation || '').trim()).filter(Boolean)
    );
    const bins = new Set(groupItems.map((i) => (i.shelf || '').trim()).filter(Boolean));

    groups.push({
      actualCategory,
      sessionId: traxSessionIdForCategory(actualCategory),
      items: groupItems,
      locationsCount: locations.size,
      traxLocationsCount: traxLocations.size,
      binsCount: bins.size,
    });
  }

  groups.sort((a, b) => b.items.length - a.items.length || a.actualCategory.localeCompare(b.actualCategory));
  return groups;
}

export function downloadSampleSystemStockExcel(
  locale: Locale,
  storeName = ''
): void {
  const headers = UNIFIED_EXCEL_HEADERS[locale];

  const sampleRows: Array<Array<string | number>> =
    locale === 'ar'
      ? [
          ['5000167079012', 'بنادول أدفانس أزرق 500 ملغ (24 قرص)', 'الرف 1', 'أدوية', 12, '', '', '', storeName, ''],
          ['5000167079012', 'بنادول أدفانس أزرق 500 ملغ (24 قرص)', 'مستودع خلفي B1', 'أدوية', 24, '', '', '', storeName, ''],
          ['5000167079210', 'بنادول للأطفال شراب 120 مل', 'الرف 3', 'أدوية', 8, '', '', '', storeName, ''],
          ['6281001004047', 'حليب أطفال المرحلة 1 (400 جم)', 'رف الألبان', 'ألبان ومبردات', 6, '', '', '', storeName, ''],
          ['25452728', 'منتج مستهلك قياسي (25452728)', 'B-2', 'أخرى', 15, '', '', '', storeName, ''],
        ]
      : [
          ['5000167079012', 'Panadol Advance 500mg 24 Tabs', 'Shelf 1', 'Pharmacy', 12, '', '', '', storeName, ''],
          ['5000167079012', 'Panadol Advance 500mg 24 Tabs', 'Backstore B1', 'Pharmacy', 24, '', '', '', storeName, ''],
          ['5000167079210', 'Panadol Children Infant Suspension 120ml', 'Shelf 3', 'Pharmacy', 8, '', '', '', storeName, ''],
          ['6281001004047', 'Infant Formula Stage 1 (400g)', 'Dairy Shelf', 'Dairy & Chilled', 6, '', '', '', storeName, ''],
          ['25452728', 'Standard Retail SKU (25452728)', 'B-2', 'Other', 15, '', '', '', storeName, ''],
        ];

  downloadExcelWorkbook({
    filename: 'elite-pre-stocktake-sample.xlsx',
    sheetName: locale === 'ar' ? 'نموذج الجرد الموحد' : 'Unified Stock Template',
    rows: [headers, ...sampleRows],
    textColumnIndices: [0],
    rtl: locale === 'ar',
  });
}

export async function parseCatalogExcel(file: File): Promise<CatalogItem[]> {
  const rows = await parseSpreadsheetFile(file);
  if (rows.length === 0) return [];

  const isStoreHeader = (h: string) => /محل|عميل|store|client/.test(h);

  const detectCatalogHeaderRow = (rawRow: unknown[]) => {
    const hList = rawRow.map(normalizeHeaderCell);
    const sysCols = detectSystemStockColumns(rawRow);
    const bCol =
      sysCols.barcodeCol !== -1
        ? sysCols.barcodeCol
        : hList.findIndex((h) =>
            /barcod|barcode|sku|code|ean|upc|باركود|الباركود|رمز|كود/.test(h)
          );
    const nArCol = hList.findIndex(
      (h) =>
        !isStoreHeader(h) &&
        /namear|arabic|عربي|اسم الصنف بالعربي|الاسم بالعربي/.test(h)
    );
    const nEnCol = hList.findIndex(
      (h) =>
        !isStoreHeader(h) &&
        /nameen|english|انجليزي|إنجليزي|الاسم بالانجليزي/.test(h)
    );
    const gNameCol =
      sysCols.nameCol !== -1
        ? sysCols.nameCol
        : hList.findIndex(
            (h) =>
              !isStoreHeader(h) &&
              !isImageHeaderCell(h) &&
              /name|item|product|title|description|اسم الصنف|اسم|الصنف|المنتج|الوصف/.test(h)
          );
    const score =
      sysCols.score + (nArCol !== -1 ? 2 : 0) + (nEnCol !== -1 ? 2 : 0);
    return {
      bCol,
      nArCol,
      nEnCol,
      gNameCol,
      catCol: sysCols.categoryCol,
      actualCatCol: sysCols.actualCategoryCol,
      actualLocCol: sysCols.actualLocationCol,
      traxLocCol: sysCols.traxLocationCol,
      traxCatCol: sysCols.traxCategoryCol,
      pnCol: sysCols.pnCol,
      snCol: sysCols.snCol,
      qtyCol: sysCols.qtyCol,
      noteCol: sysCols.noteCol,
      shCol: sysCols.shelfCol,
      imgCol: sysCols.imageCol,
      score,
    };
  };

  let headerIdx = 0;
  let best = detectCatalogHeaderRow(rows[0]);
  const maxScan = Math.min(12, rows.length);
  for (let r = 1; r < maxScan; r += 1) {
    const cand = detectCatalogHeaderRow(rows[r]);
    if (cand.score > best.score) {
      best = cand;
      headerIdx = r;
    }
  }

  const headerRow = rows[headerIdx] || [];
  const looksLikeTraxCatalog =
    (best.actualCatCol === 0 || best.actualLocCol === 1 || best.traxLocCol === 2) &&
    headerRow.length >= 10;

  const actualCatCol =
    best.actualCatCol !== -1 ? best.actualCatCol : looksLikeTraxCatalog ? 0 : -1;
  const actualLocCol =
    best.actualLocCol !== -1 ? best.actualLocCol : looksLikeTraxCatalog ? 1 : -1;
  const traxLocCol =
    best.traxLocCol !== -1 ? best.traxLocCol : looksLikeTraxCatalog ? 2 : -1;
  const traxCatCol =
    best.traxCatCol !== -1 ? best.traxCatCol : looksLikeTraxCatalog ? 3 : -1;
  const shelfCol =
    best.shCol !== -1 ? best.shCol : looksLikeTraxCatalog ? 4 : -1;
  const barcodeCol =
    best.bCol !== -1 ? best.bCol : looksLikeTraxCatalog ? 5 : -1;
  const pnCol =
    best.pnCol !== -1 ? best.pnCol : looksLikeTraxCatalog ? 6 : -1;
  const genericNameCol =
    best.gNameCol !== -1 ? best.gNameCol : looksLikeTraxCatalog ? 7 : -1;
  const snCol =
    best.snCol !== -1 ? best.snCol : looksLikeTraxCatalog ? 8 : -1;
  const qtyCol =
    best.qtyCol !== -1 ? best.qtyCol : looksLikeTraxCatalog ? 9 : -1;
  const noteCol =
    best.noteCol !== -1 ? best.noteCol : looksLikeTraxCatalog && headerRow.length >= 13 ? 12 : -1;

  const nameArCol = best.nArCol;
  const nameEnCol = best.nEnCol;
  const categoryCol = best.catCol;
  const imageCol = best.imgCol;

  const hasHeader = barcodeCol !== -1 || nameArCol !== -1 || genericNameCol !== -1;
  const startIdx = hasHeader ? headerIdx + 1 : 0;
  const rBarcode = barcodeCol !== -1 ? barcodeCol : 0;
  const rNameAr = nameArCol !== -1 ? nameArCol : genericNameCol !== -1 ? genericNameCol : 1;
  const rNameEn = nameEnCol !== -1 ? nameEnCol : genericNameCol !== -1 ? genericNameCol : 1;

  const map = new Map<string, CatalogItem>();
  const now = Date.now();

  for (let i = startIdx; i < rows.length; i += 1) {
    const row = rows[i];
    const barcode = unwrapBarcodeText(row[rBarcode]);
    if (!barcode) continue;
    const ar = rNameAr >= 0 ? unwrapCellText(row[rNameAr]) : '';
    const en = rNameEn >= 0 ? unwrapCellText(row[rNameEn]) : '';
    const nameAr = ar || en || barcode;
    const nameEn = en || ar || barcode;

    const actualCategory =
      actualCatCol >= 0 ? unwrapCellText(row[actualCatCol]).slice(0, 100) : '';
    const actualLocation =
      actualLocCol >= 0 ? unwrapCellText(row[actualLocCol]).slice(0, 140) : '';
    const traxLocation =
      traxLocCol >= 0 ? unwrapCellText(row[traxLocCol]).slice(0, 100) : '';
    const traxCategory =
      traxCatCol >= 0 ? unwrapCellText(row[traxCatCol]).slice(0, 100) : '';
    const pn = pnCol >= 0 ? unwrapCellText(row[pnCol]).slice(0, 120) : '';
    const sn = snCol >= 0 ? unwrapCellText(row[snCol]).slice(0, 120) : '';
    const note = noteCol >= 0 ? unwrapCellText(row[noteCol]).slice(0, 500) : '';
    const parsedQty =
      qtyCol >= 0 ? parseArabicOrEnglishNumber(row[qtyCol]) : NaN;
    const systemQty = Number.isNaN(parsedQty) ? undefined : parsedQty;

    const category =
      actualCategory || (categoryCol >= 0 ? unwrapCellText(row[categoryCol]) || 'other' : 'other');
    const shelf = shelfCol >= 0 ? unwrapCellText(row[shelfCol]).slice(0, 80) : '';
    const imageUrl = imageCol >= 0 ? sanitizeItemImageUrl(unwrapCellText(row[imageCol])) : '';

    map.set(barcode, {
      barcode,
      nameAr,
      nameEn,
      category,
      shelf,
      ...(actualCategory ? { actualCategory } : {}),
      ...(actualLocation ? { actualLocation } : {}),
      ...(traxLocation ? { traxLocation } : {}),
      ...(traxCategory ? { traxCategory } : {}),
      ...(pn ? { pn } : {}),
      ...(sn ? { sn } : {}),
      ...(systemQty !== undefined ? { systemQty } : {}),
      ...(note ? { note } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      source: 'imported',
      updatedAt: now,
    });
  }

  return Array.from(map.values());
}

/**
 * Converts parsed SystemStockItem rows into CatalogItem records for local IndexedDB lookup.
 */
export function systemStockToCatalogItems(items: SystemStockItem[]): CatalogItem[] {
  const map = new Map<string, CatalogItem>();
  const now = Date.now();
  for (const item of items) {
    const barcode = (item.barcode || '').trim();
    if (!barcode) continue;
    const label = (item.name || barcode).trim();
    const existing = map.get(barcode);
    if (!existing) {
      map.set(barcode, {
        barcode,
        nameAr: label,
        nameEn: label,
        category: item.actualCategory || item.category || 'other',
        shelf: (item.shelf || '').trim(),
        ...(item.actualCategory ? { actualCategory: item.actualCategory } : {}),
        ...(item.actualLocation ? { actualLocation: item.actualLocation } : {}),
        ...(item.traxLocation ? { traxLocation: item.traxLocation } : {}),
        ...(item.traxCategory ? { traxCategory: item.traxCategory } : {}),
        ...(item.pn ? { pn: item.pn } : {}),
        ...(item.sn ? { sn: item.sn } : {}),
        systemQty: Number(item.systemQty) || 0,
        ...(item.note ? { note: item.note } : {}),
        ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
        source: 'imported',
        updatedAt: now,
      });
    } else {
      if (!existing.actualCategory && item.actualCategory) existing.actualCategory = item.actualCategory;
      if (!existing.actualLocation && item.actualLocation) existing.actualLocation = item.actualLocation;
      if (!existing.traxLocation && item.traxLocation) existing.traxLocation = item.traxLocation;
      if (!existing.traxCategory && item.traxCategory) existing.traxCategory = item.traxCategory;
      if (!existing.shelf && item.shelf) existing.shelf = item.shelf.trim();
      if (!existing.pn && item.pn) existing.pn = item.pn;
      if (!existing.sn && item.sn) existing.sn = item.sn;
      if (!existing.note && item.note) existing.note = item.note;
      if (!existing.imageUrl && item.imageUrl) existing.imageUrl = item.imageUrl;
      existing.systemQty = (existing.systemQty || 0) + (Number(item.systemQty) || 0);
    }
  }
  return Array.from(map.values());
}

export function exportCatalogExcel(items: CatalogItem[], locale: Locale): void {
  const hasTrax = items.some(
    (i) => i.actualCategory || i.actualLocation || i.traxLocation || i.pn || i.sn
  );
  const headers = hasTrax
    ? [
        'Actual Category',
        'Actual Location',
        'Trax location',
        'Trax category',
        'bin',
        'batch/ barcod',
        'pn',
        'description',
        'sn',
        'All QTY',
        'Note',
        'Picture',
      ]
    : locale === 'ar'
      ? ['الباركود', 'الاسم بالعربي', 'الاسم بالإنجليزي', 'الموقع / الرف', 'التصنيف', 'صورة الصنف']
      : ['Barcode', 'Arabic Name', 'English Name', 'Location / Shelf', 'Category', 'Picture'];

  const rows: Array<Array<string | number>> = [
    headers,
    ...items.map((item) =>
      hasTrax
        ? [
            item.actualCategory || item.category || '',
            item.actualLocation || '',
            item.traxLocation || '',
            item.traxCategory || '',
            item.shelf || '',
            unwrapBarcodeText(item.barcode),
            item.pn || '',
            item.nameEn || item.nameAr || '',
            item.sn || '',
            item.systemQty ?? '',
            item.note || '',
            formatPictureForExcelCell(item.imageUrl),
          ]
        : [
            unwrapBarcodeText(item.barcode),
            item.nameAr,
            item.nameEn,
            item.shelf || '',
            item.category || 'other',
            formatPictureForExcelCell(item.imageUrl),
          ]
    ),
  ];

  downloadExcelWorkbook({
    filename: `Elite_Catalog_${new Date().toISOString().slice(0, 10)}.xlsx`,
    sheetName: locale === 'ar' ? 'الكتالوج' : 'Catalog',
    rows,
    textColumnIndices: hasTrax ? [5, 6, 8] : [0],
    rtl: !hasTrax && locale === 'ar',
  });
}

function lookupSystemEntryForCountedItem(
  item: CountedItem,
  systemStock: SystemStockItem[]
): { systemQty: number; meta?: SystemStockItem } {
  if (!systemStock || systemStock.length === 0) return { systemQty: 0 };
  const code = item.barcode.trim();
  const shelfNorm = (item.shelf || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const byCode = systemStock.filter((s) => s.barcode.trim() === code);
  if (byCode.length === 0) return { systemQty: 0 };

  if (shelfNorm) {
    const exactShelf = byCode.filter(
      (s) => s.shelf.trim().replace(/\s+/g, ' ').toLowerCase() === shelfNorm
    );
    if (exactShelf.length > 0) {
      return {
        systemQty: exactShelf.reduce((sum, s) => sum + (Number(s.systemQty) || 0), 0),
        meta: exactShelf[0],
      };
    }
    if (byCode.length === 1 && !byCode[0].shelf.trim()) {
      return { systemQty: Number(byCode[0].systemQty) || 0, meta: byCode[0] };
    }
    return { systemQty: 0, meta: byCode[0] };
  }

  return {
    systemQty: byCode.reduce((sum, s) => sum + (Number(s.systemQty) || 0), 0),
    meta: byCode[0],
  };
}

export function exportQuickCountExcel(params: {
  storeName: string;
  items: CountedItem[];
  systemStock?: SystemStockItem[];
  systemStockBySession?: Record<string, SystemStockItem[]>;
  storeNameBySession?: Record<string, string>;
  categories?: ProductCategory[];
  locale: Locale;
  userFilterName?: string;
  hideSystemQty?: boolean;
}): void {
  const {
    storeName,
    items,
    systemStock = [],
    systemStockBySession,
    storeNameBySession,
    categories = BUILTIN_CATEGORIES,
    locale,
    userFilterName,
    hideSystemQty = false,
  } = params;
  if (items.length === 0) return;

  const targetUserLower = userFilterName?.trim().toLowerCase();

  // Check whether any linked system stock contains Trax hierarchy columns
  const allSysPool: SystemStockItem[] = [
    ...systemStock,
    ...Object.values(systemStockBySession || {}).flat(),
  ];
  const hasTrax = allSysPool.some(
    (s) => s.actualCategory || s.actualLocation || s.traxLocation || s.pn || s.sn
  );

  if (hasTrax) {
    const headers = hideSystemQty ? TRAX_EXCEL_HEADERS_COUNTER : TRAX_EXCEL_HEADERS_FULL;
    const rows: Array<Array<string | number>> = [
      headers,
      ...items.map((item) => {
        let exportedQty = Number(item.quantity) || 0;
        if (targetUserLower && item.userBreakdown) {
          const matchedKey = Object.keys(item.userBreakdown).find(
            (k) => k.trim().toLowerCase() === targetUserLower
          );
          if (matchedKey && item.userBreakdown[matchedKey] > 0) {
            exportedQty = Number(item.userBreakdown[matchedKey]) || 0;
          }
        }
        const itemSystemStock =
          (systemStockBySession && systemStockBySession[item.sessionId]) || systemStock;
        const { systemQty, meta } = lookupSystemEntryForCountedItem(item, itemSystemStock);
        const variance = exportedQty - systemQty;

        if (hideSystemQty) {
          return [
            meta?.actualCategory || item.category || '',
            meta?.actualLocation || '',
            meta?.traxLocation || '',
            meta?.traxCategory || '',
            item.shelf || meta?.shelf || '',
            unwrapBarcodeText(item.barcode),
            meta?.pn || '',
            item.name || meta?.name || '',
            meta?.sn || '',
            exportedQty,
            meta?.note || '',
            formatPictureForExcelCell(item.imageUrl || meta?.imageUrl),
          ];
        }
        return [
          meta?.actualCategory || item.category || '',
          meta?.actualLocation || '',
          meta?.traxLocation || '',
          meta?.traxCategory || '',
          item.shelf || meta?.shelf || '',
          unwrapBarcodeText(item.barcode),
          meta?.pn || '',
          item.name || meta?.name || '',
          meta?.sn || '',
          systemQty,
          exportedQty,
          variance,
          meta?.note || '',
          formatPictureForExcelCell(item.imageUrl || meta?.imageUrl),
        ];
      }),
    ];

    const safeClient = sanitizeFileSegment(storeName || 'Session') || 'Session';
    const safeUser = userFilterName ? `_${sanitizeFileSegment(userFilterName)}` : '';
    downloadExcelWorkbook({
      filename: `Elite_Stock_${safeClient}${safeUser}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'Stocktake',
      rows,
      textColumnIndices: [5, 6, 8],
      rtl: false,
    });
    return;
  }

  const headers = hideSystemQty
    ? locale === 'ar'
      ? ['الباركود', 'اسم الصنف', 'الموقع / الرف', 'التصنيف', 'الكمية المجردة', 'المستخدم', 'اسم المحل / العميل', 'صورة الصنف']
      : ['Barcode', 'Item Name', 'Location / Shelf', 'Category', 'Counted Qty', 'User', 'Store / Client', 'Picture']
    : UNIFIED_EXCEL_HEADERS[locale];

  const rows: Array<Array<string | number>> = [
    headers,
    ...items.map((item) => {
      let exportedQty = Number(item.quantity) || 0;
      if (targetUserLower && item.userBreakdown) {
        const matchedKey = Object.keys(item.userBreakdown).find(
          (k) => k.trim().toLowerCase() === targetUserLower
        );
        if (matchedKey && item.userBreakdown[matchedKey] > 0) {
          exportedQty = Number(item.userBreakdown[matchedKey]) || 0;
        }
      }

      const itemSystemStock =
        (systemStockBySession && systemStockBySession[item.sessionId]) || systemStock;
      const { systemQty } = lookupSystemEntryForCountedItem(item, itemSystemStock);
      const difference = exportedQty - systemQty;

      const userLabel =
        userFilterName ||
        (Object.keys(item.userBreakdown || {}).length > 1
          ? Object.entries(item.userBreakdown)
              .filter(([, q]) => q > 0)
              .map(([u, q]) => `${u} (${q})`)
              .join(locale === 'ar' ? '، ' : ', ')
          : item.countedByName || '');

      const rowStoreName =
        item.storeName ||
        (storeNameBySession && storeNameBySession[item.sessionId]) ||
        (storeName === 'ALL' ? '' : storeName) ||
        '';

      if (hideSystemQty) {
        return [
          unwrapBarcodeText(item.barcode),
          item.name || (locale === 'ar' ? 'صنف غير مسمى' : 'Unnamed Item'),
          item.shelf || '',
          getCategoryLabel(item.category || 'other', categories, locale),
          exportedQty,
          userLabel,
          rowStoreName,
          formatPictureForExcelCell(item.imageUrl),
        ];
      }

      return [
        unwrapBarcodeText(item.barcode),
        item.name || (locale === 'ar' ? 'صنف غير مسمى' : 'Unnamed Item'),
        item.shelf || '',
        getCategoryLabel(item.category || 'other', categories, locale),
        systemQty,
        exportedQty,
        difference,
        userLabel,
        rowStoreName,
        formatPictureForExcelCell(item.imageUrl),
      ];
    }),
  ];

  const safeClient = sanitizeFileSegment(storeName || 'Session') || 'Session';
  const safeUser = userFilterName ? `_${sanitizeFileSegment(userFilterName)}` : '';
  downloadExcelWorkbook({
    filename: `Elite_Stock_${safeClient}${safeUser}_${new Date().toISOString().slice(0, 10)}.xlsx`,
    sheetName: locale === 'ar' ? 'الجرد السريع' : 'Quick Count',
    rows,
    textColumnIndices: [0],
    rtl: locale === 'ar',
  });
}

export function exportComparisonExcel(params: {
  storeName: string;
  rows: ComparisonRow[];
  categories?: ProductCategory[];
  locale: Locale;
  isAllStores?: boolean;
}): void {
  const {
    storeName,
    rows,
    categories = BUILTIN_CATEGORIES,
    locale,
    isAllStores = false,
  } = params;
  if (rows.length === 0) return;

  const hasTrax = rows.some(
    (r) => r.actualCategory || r.actualLocation || r.traxLocation || r.pn || r.sn
  );

  const mainHeaders = hasTrax
    ? [...TRAX_EXCEL_HEADERS_FULL, 'Matched']
    : [
        ...UNIFIED_EXCEL_HEADERS[locale],
        locale === 'ar' ? 'تم المطابقة' : 'Reconciled',
        locale === 'ar' ? 'ملاحظات' : 'Notes',
      ];

  const sheetRows: Array<Array<string | number>> = [
    mainHeaders,
    ...rows.map((r) =>
      hasTrax
        ? [
            r.actualCategory || r.category || '',
            r.actualLocation || '',
            r.traxLocation || '',
            r.traxCategory || '',
            r.shelf || '',
            unwrapBarcodeText(r.barcode),
            r.pn || '',
            r.name,
            r.sn || '',
            Number(r.systemQty) || 0,
            Number(r.countedQty) || 0,
            Number(r.difference) || 0,
            r.notes || '',
            formatPictureForExcelCell(r.imageUrl),
            r.matched ? 'Yes' : 'No',
          ]
        : [
            unwrapBarcodeText(r.barcode),
            r.name,
            r.shelf || '',
            getCategoryLabel(r.category || 'other', categories, locale),
            Number(r.systemQty) || 0,
            Number(r.countedQty) || 0,
            Number(r.difference) || 0,
            r.usersLabel || '',
            r.storeName || storeName || '',
            formatPictureForExcelCell(r.imageUrl),
            r.matched ? (locale === 'ar' ? 'نعم' : 'Yes') : locale === 'ar' ? 'لا' : 'No',
            r.notes || '',
          ]
    ),
  ];

  const matched = rows.filter((r) => r.status === 'matched').length;
  const shortage = rows.filter((r) => r.status === 'shortage').length;
  const surplus = rows.filter((r) => r.status === 'surplus').length;
  const unlisted = rows.filter((r) => r.status === 'unlisted').length;
  const reconciledCount = rows.filter((r) => Boolean(r.matched)).length;
  const totalSystemQty = rows.reduce((sum, r) => sum + (Number(r.systemQty) || 0), 0);
  const totalCountedQty = rows.reduce((sum, r) => sum + (Number(r.countedQty) || 0), 0);

  const uniqueStores = Array.from(
    new Set(rows.map((r) => (r.storeName || storeName || '').trim()).filter(Boolean))
  );

  const summaryRows: Array<Array<string | number>> =
    locale === 'ar'
      ? [
          ['ملخص مقارنة الجرد', 'القيمة'],
          [
            'نطاق التقرير',
            isAllStores || uniqueStores.length > 1
              ? `جميع الجلسات (${uniqueStores.length})`
              : uniqueStores[0] || storeName || '—',
          ],
          ['إجمالي السجلات', rows.length],
          ['إجمالي كمية النظام', totalSystemQty],
          ['إجمالي الكمية المجردة', totalCountedQty],
          ['صافي الفرق', totalCountedQty - totalSystemQty],
          ['مطابق', matched],
          ['نقص', shortage],
          ['زيادة', surplus],
          ['غير مسجل في النظام', unlisted],
          ['تمت المطابقة', reconciledCount],
        ]
      : [
          ['Comparison Summary', 'Value'],
          [
            'Report Scope',
            isAllStores || uniqueStores.length > 1
              ? `All Sessions (${uniqueStores.length})`
              : uniqueStores[0] || storeName || '—',
          ],
          ['Total Entries', rows.length],
          ['Total System Qty', totalSystemQty],
          ['Total Counted Qty', totalCountedQty],
          ['Net Difference', totalCountedQty - totalSystemQty],
          ['Matched', matched],
          ['Shortage', shortage],
          ['Surplus', surplus],
          ['Unlisted', unlisted],
          ['Reconciled', reconciledCount],
        ];

  if (uniqueStores.length > 1 || isAllStores) {
    summaryRows.push([]);
    summaryRows.push(
      locale === 'ar'
        ? [
            'الجلسة / التصنيف',
            'السجلات',
            'كمية النظام',
            'الكمية المجردة',
            'الفرق',
            'مطابق',
            'نقص',
            'زيادة',
            'غير مسجل',
          ]
        : [
            'Session / Category',
            'Rows',
            'System Qty',
            'Counted Qty',
            'Difference',
            'Matched',
            'Shortage',
            'Surplus',
            'Unlisted',
          ]
    );
    for (const sName of uniqueStores) {
      const sRows = rows.filter(
        (r) => (r.storeName || storeName || '').trim() === sName
      );
      const sSys = sRows.reduce((sum, r) => sum + (Number(r.systemQty) || 0), 0);
      const sCnt = sRows.reduce((sum, r) => sum + (Number(r.countedQty) || 0), 0);
      summaryRows.push([
        sName,
        sRows.length,
        sSys,
        sCnt,
        sCnt - sSys,
        sRows.filter((r) => r.status === 'matched').length,
        sRows.filter((r) => r.status === 'shortage').length,
        sRows.filter((r) => r.status === 'surplus').length,
        sRows.filter((r) => r.status === 'unlisted').length,
      ]);
    }
  }

  const safeClient =
    isAllStores || uniqueStores.length > 1
      ? 'All_Sessions'
      : sanitizeFileSegment(storeName || 'Comparison') || 'Comparison';
  downloadMultiSheetWorkbook({
    filename: `Elite_Comparison_${safeClient}_${new Date().toISOString().slice(0, 10)}.xlsx`,
    sheets: [
      {
        sheetName: hasTrax ? 'Inventory Comparison' : locale === 'ar' ? 'مقارنة الجرد' : 'Comparison',
        rows: sheetRows,
        textColumnIndices: hasTrax ? [5, 6, 8] : [0],
      },
      {
        sheetName: locale === 'ar' ? 'ملخص الفروقات' : 'Summary',
        rows: summaryRows,
        textColumnIndices: [0],
      },
    ],
    rtl: !hasTrax && locale === 'ar',
  });
}
