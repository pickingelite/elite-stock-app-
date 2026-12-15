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
  detectedQtyHeader: string;
}

const isStoreHeaderCell = (h: string) =>
  /محل|عميل|متجر|فرع|صيدليه|جلسه|store|client|branch|pharmacy|session/.test(h);

const isUserHeaderCell = (h: string) =>
  /مستخدم|جارد|user|counter/.test(h);

const isImageHeaderCell = (h: string) =>
  /صوره|صورة|picture|image|photo|img/.test(h);

const isCountedOrDiffHeaderCell = (h: string) =>
  /كميه مجروده|كميه مجرده|مجرود|مجرد|الكميه الفعليه|كميه فعليه|counted|actual|الفرق|فرق|difference|diff|variance/.test(
    h
  ) ||
  (/جرد/.test(h) && !/قبل|نظام|دفتري|سابق|system|book|prev|opening/.test(h)) ||
  (/فعلي/.test(h) && !/رصيد|مخزون|نظام|system/.test(h));

function detectSystemStockColumns(rawRow: unknown[]) {
  const headers = rawRow.map(normalizeHeaderCell);

  const barcodeCol = findBestHeaderIndex(headers, [
    (h) => /^(الباركود|باركود|barcode|barcod|batch barcod|batch barcode|ean|upc|sku)$/.test(h),
    (h) => /باركود|الباركود|barcod|barcode|ean|upc|sku/.test(h),
    (h) => /رقم الصنف|كود الصنف|رمز الصنف|item code|product code|كود|رمز|code/.test(h),
  ]);

  const nameCol = findBestHeaderIndex(headers, [
    (h) =>
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      /اسم الصنف|اسم المنتج|وصف الصنف|item name|product name/.test(h),
    (h) =>
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
      /الصنف|المنتج|البيان|الوصف|name|item|product|title|description/.test(h),
  ]);

  const shelfCol = findBestHeaderIndex(headers, [
    (h) => !isImageHeaderCell(h) && /^(bin|shelf|rack|aisle|الرف|رف|الموقع|موقع)$/.test(h),
    (h) => !isImageHeaderCell(h) && /الموقع|الرف|موقع|رف/.test(h),
    (h) =>
      !isImageHeaderCell(h) &&
      /bin|shelf|aisle|rack|location|loc|warehouse|مكان|ممر|مستودع/.test(h),
  ]);

  const categoryCol = findBestHeaderIndex(headers, [
    (h) =>
      !isImageHeaderCell(h) &&
      /التصنيف|تصنيف|فئه|الفئه|قسم|القسم|category|cat|group|dept/.test(h),
  ]);

  const storeCol = findBestHeaderIndex(headers, [
    (h) =>
      /^(اسم المحل|اسم العميل|المحل|العميل|الجلسه|الصيدليه|الفرع|store|client|store name|client name|branch|session)$/.test(
        h
      ),
    (h) => isStoreHeaderCell(h),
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
      /كميه النظام|كميه نظام|الكميه السابقه|كميه سابقه|رصيد النظام|الرصيد السابق|مخزون النظام|الكميه الدفتريه|كميه دفتريه|رصيد دفتري|قبل الجرد|جرد النظام|system qty|system quantity|systemqty|systemquantity|sys qty|sysqty|all qty|all quantity|prev qty|previous qty|system stock|book qty|opening stock|opening qty|expected qty/.test(
        h
      ),
    (h) =>
      !isCountedOrDiffHeaderCell(h) &&
      !isStoreHeaderCell(h) &&
      !isUserHeaderCell(h) &&
      !isImageHeaderCell(h) &&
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
      /الكميه|كميه|العدد|عدد|الرصيد|رصيد|متوفر|المتوفر|المتاح|الموجود|qty|quantity|balance|stock|available|avail|count/.test(
        h
      ),
  ]);

  const score =
    (barcodeCol !== -1 ? 3 : 0) +
    (qtyCol !== -1 ? 3 : 0) +
    (nameCol !== -1 ? 2 : 0) +
    (shelfCol !== -1 ? 1 : 0) +
    (storeCol !== -1 ? 1 : 0) +
    (categoryCol !== -1 ? 1 : 0) +
    (imageCol !== -1 ? 1 : 0);

  return {
    headers,
    barcodeCol,
    nameCol,
    shelfCol,
    categoryCol,
    storeCol,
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
    return { items: [], hasStoreColumn: false, detectedQtyHeader: '' };
  }

  let headerRowIdx = 0;
  let bestCols = detectSystemStockColumns(rows[0]);
  const maxHeaderScan = Math.min(10, rows.length);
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
  const rCategory = bestCols.categoryCol;
  const rStore = bestCols.storeCol;
  const rImage = bestCols.imageCol;
  let rQty = bestCols.qtyCol;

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

  // Keep distinct (store + barcode + shelf) entries separate,
  // and sum quantities whenever the exact same (store + barcode + shelf) repeats across rows.
  const map = new Map<string, ParsedSystemStockRow>();

  for (let i = startIdx; i < rows.length; i += 1) {
    const row = rows[i];
    const barcode = unwrapBarcodeText(row[rBarcode]);
    if (!barcode) continue;

    const parsedQty = rQty >= 0 ? parseArabicOrEnglishNumber(row[rQty]) : NaN;
    const systemQty = Number.isNaN(parsedQty) ? 0 : parsedQty;
    const name = rName >= 0 ? unwrapCellText(row[rName]) : '';
    const shelf = rShelf >= 0 ? unwrapCellText(row[rShelf]).slice(0, 80) : '';
    const category =
      rCategory >= 0 ? normalizeParsedCategory(unwrapCellText(row[rCategory]).slice(0, 80)) : '';
    const storeName = rStore >= 0 ? unwrapCellText(row[rStore]).slice(0, 140) : '';
    const imageUrl = rImage >= 0 ? sanitizeItemImageUrl(unwrapCellText(row[rImage])) : '';

    const normalizedStoreKey = storeName.trim().replace(/\s+/g, ' ').toLowerCase();
    const normalizedShelfKey = shelf.trim().replace(/\s+/g, ' ').toLowerCase();
    const key = `${normalizedStoreKey}::${barcode.trim()}::${normalizedShelfKey}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        barcode: barcode.trim(),
        name,
        shelf: shelf.trim(),
        category,
        systemQty,
        ...(imageUrl ? { imageUrl } : {}),
        ...(storeName.trim() ? { storeName: storeName.trim() } : {}),
      });
    } else {
      existing.systemQty += systemQty;
      if (!existing.name && name) existing.name = name;
      if (!existing.category && category) existing.category = category;
      if (!existing.imageUrl && imageUrl) existing.imageUrl = imageUrl;
    }
  }

  return {
    items: Array.from(map.values()),
    hasStoreColumn: rStore !== -1,
    detectedQtyHeader,
  };
}

export async function parseSystemStockExcel(file: File): Promise<SystemStockItem[]> {
  const parsed = await parseSystemStockExcelWithStores(file);
  const map = new Map<string, SystemStockItem>();
  for (const row of parsed.items) {
    const barcode = row.barcode.trim();
    if (!barcode) continue;
    const normalizedShelfKey = (row.shelf || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const key = `${barcode}::${normalizedShelfKey}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        barcode,
        name: row.name,
        shelf: row.shelf,
        category: row.category,
        systemQty: Number(row.systemQty) || 0,
        ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
      });
    } else {
      existing.systemQty += Number(row.systemQty) || 0;
      if (!existing.name && row.name) existing.name = row.name;
      if (!existing.category && row.category) existing.category = row.category;
      if (!existing.imageUrl && row.imageUrl) existing.imageUrl = row.imageUrl;
    }
  }
  return Array.from(map.values());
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
    const bCol = hList.findIndex((h) =>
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
    const gNameCol = hList.findIndex(
      (h) =>
        !isStoreHeader(h) &&
        !isImageHeaderCell(h) &&
        /name|item|product|title|description|اسم الصنف|اسم|الصنف|المنتج|الوصف/.test(h)
    );
    const catCol = hList.findIndex(
      (h) => !isImageHeaderCell(h) && /category|cat|group|تصنيف|التصنيف|فئه|الفئه/.test(h)
    );
    const shCol = findBestHeaderIndex(hList, [
      (h) => !isImageHeaderCell(h) && /^(bin|shelf|rack|aisle|الرف|رف|الموقع|موقع)$/.test(h),
      (h) =>
        !isImageHeaderCell(h) &&
        /bin|shelf|aisle|rack|location|loc|الموقع|موقع|الرف|رف|مكان/.test(h),
    ]);
    const imgCol = hList.findIndex((h) => isImageHeaderCell(h));
    const score =
      (bCol !== -1 ? 3 : 0) +
      (nArCol !== -1 || nEnCol !== -1 || gNameCol !== -1 ? 2 : 0) +
      (shCol !== -1 ? 1 : 0) +
      (catCol !== -1 ? 1 : 0);
    return { bCol, nArCol, nEnCol, gNameCol, catCol, shCol, imgCol, score };
  };

  let headerIdx = 0;
  let best = detectCatalogHeaderRow(rows[0]);
  const maxScan = Math.min(10, rows.length);
  for (let r = 1; r < maxScan; r += 1) {
    const cand = detectCatalogHeaderRow(rows[r]);
    if (cand.score > best.score) {
      best = cand;
      headerIdx = r;
    }
  }

  const barcodeCol = best.bCol;
  const nameArCol = best.nArCol;
  const nameEnCol = best.nEnCol;
  const genericNameCol = best.gNameCol;
  const categoryCol = best.catCol;
  const shelfCol = best.shCol;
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
    const nameAr = ar || en;
    const nameEn = en || ar;
    if (!nameAr && !nameEn) continue;

    const category = categoryCol >= 0 ? unwrapCellText(row[categoryCol]) || 'other' : 'other';
    const shelf = shelfCol >= 0 ? unwrapCellText(row[shelfCol]).slice(0, 80) : '';
    const imageUrl = imageCol >= 0 ? sanitizeItemImageUrl(unwrapCellText(row[imageCol])) : '';

    map.set(barcode, {
      barcode,
      nameAr,
      nameEn,
      category,
      shelf,
      ...(imageUrl ? { imageUrl } : {}),
      source: 'imported',
      updatedAt: now,
    });
  }

  return Array.from(map.values());
}

export function exportCatalogExcel(items: CatalogItem[], locale: Locale): void {
  const headers =
    locale === 'ar'
      ? ['الباركود', 'الاسم بالعربي', 'الاسم بالإنجليزي', 'الموقع / الرف', 'التصنيف', 'صورة الصنف']
      : ['Barcode', 'Arabic Name', 'English Name', 'Location / Shelf', 'Category', 'Picture'];

  const rows: Array<Array<string | number>> = [
    headers,
    ...items.map((item) => [
      unwrapBarcodeText(item.barcode),
      item.nameAr,
      item.nameEn,
      item.shelf || '',
      item.category || 'other',
      formatPictureForExcelCell(item.imageUrl),
    ]),
  ];

  downloadExcelWorkbook({
    filename: `Elite_Catalog_${new Date().toISOString().slice(0, 10)}.xlsx`,
    sheetName: locale === 'ar' ? 'الكتالوج' : 'Catalog',
    rows,
    textColumnIndices: [0],
    rtl: locale === 'ar',
  });
}

function lookupSystemQtyForCountedItem(
  item: CountedItem,
  systemStock: SystemStockItem[]
): number {
  if (!systemStock || systemStock.length === 0) return 0;
  const code = item.barcode.trim();
  const shelfNorm = (item.shelf || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const byCode = systemStock.filter((s) => s.barcode.trim() === code);
  if (byCode.length === 0) return 0;

  if (shelfNorm) {
    const exactShelf = byCode.filter(
      (s) => s.shelf.trim().replace(/\s+/g, ' ').toLowerCase() === shelfNorm
    );
    if (exactShelf.length > 0) {
      return exactShelf.reduce((sum, s) => sum + (Number(s.systemQty) || 0), 0);
    }
    if (byCode.length === 1 && !byCode[0].shelf.trim()) {
      return Number(byCode[0].systemQty) || 0;
    }
    return 0;
  }

  return byCode.reduce((sum, s) => sum + (Number(s.systemQty) || 0), 0);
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
  } = params;
  if (items.length === 0) return;

  const headers = UNIFIED_EXCEL_HEADERS[locale];
  const targetUserLower = userFilterName?.trim().toLowerCase();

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
      const systemQty = lookupSystemQtyForCountedItem(item, itemSystemStock);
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

  const mainHeaders = [
    ...UNIFIED_EXCEL_HEADERS[locale],
    locale === 'ar' ? 'تم المطابقة' : 'Reconciled',
    locale === 'ar' ? 'ملاحظات' : 'Notes',
  ];

  const sheetRows: Array<Array<string | number>> = [
    mainHeaders,
    ...rows.map((r) => [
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
    ]),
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
              ? `جميع المحلات (${uniqueStores.length})`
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
          ['تمت المطابقة (بواسطة المالك)', reconciledCount],
        ]
      : [
          ['Comparison Summary', 'Value'],
          [
            'Report Scope',
            isAllStores || uniqueStores.length > 1
              ? `All Stores (${uniqueStores.length})`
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
          ['Reconciled (Owner)', reconciledCount],
        ];

  if (uniqueStores.length > 1 || isAllStores) {
    summaryRows.push([]);
    summaryRows.push(
      locale === 'ar'
        ? [
            'اسم المحل / العميل',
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
            'Store / Client',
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
      ? 'All_Stores'
      : sanitizeFileSegment(storeName || 'Comparison') || 'Comparison';
  downloadMultiSheetWorkbook({
    filename: `Elite_Comparison_${safeClient}_${new Date().toISOString().slice(0, 10)}.xlsx`,
    sheets: [
      {
        sheetName: locale === 'ar' ? 'مقارنة الجرد' : 'Comparison',
        rows: sheetRows,
        textColumnIndices: [0],
      },
      {
        sheetName: locale === 'ar' ? 'ملخص الفروقات' : 'Summary',
        rows: summaryRows,
        textColumnIndices: [0],
      },
    ],
    rtl: locale === 'ar',
  });
}
