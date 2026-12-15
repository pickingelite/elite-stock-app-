import {
  BUILTIN_CATEGORIES,
  getCategoryLabel,
  normalizeAviationCategoryId,
  normalizeAviationCategoryLabel,
} from '../data/categories';
import {
  CatalogItem,
  ComparisonRow,
  CountedItem,
  Locale,
  ProductCategory,
  SystemStockItem,
} from '../types/stocktaking';
import { computeCatalogItemId } from './catalogDb';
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
  return normalizeAviationCategoryId(clean);
}

function normHierarchyKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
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
  /كميه مجروده|كميه مجرده|مجرود|مجرد|الكميه الفعليه|كميه فعليه|counted|actual quantity|actual qty|الفرق|فرق|difference|diff|variance/.test(
    h
  ) ||
  (/جرد/.test(h) && !/قبل|نظام|دفتري|سابق|system|book|prev|opening/.test(h)) ||
  (/فعلي/.test(h) && !/رصيد|مخزون|نظام|system|تصنيف|فئه|موقع/.test(h));

function detectSystemStockColumns(rawRow: unknown[]) {
  const headers = rawRow.map(normalizeHeaderCell);

  const actualCategoryCol = findBestHeaderIndex(headers, [
    (h) => /^(actual category|actual cat|التصنيف الفعلي)$/.test(h),
    (h) => !isImageHeaderCell(h) && /actual\s*cat/.test(h),
  ]);

  const actualLocationCol = findBestHeaderIndex(headers, [
    (h) => /^(actual location|actual loc|الموقع الفعلي)$/.test(h),
    (h) => !isImageHeaderCell(h) && /actual\s*loc/.test(h),
  ]);

  const traxLocationCol = findBestHeaderIndex(headers, [
    (h) => /^(trax location|trax loc|موقع تراكس)$/.test(h),
    (h) => !isImageHeaderCell(h) && /trax\s*loc/.test(h),
  ]);

  const traxCategoryCol = findBestHeaderIndex(headers, [
    (h) => /^(trax category|trax cat|تصنيف تراكس)$/.test(h),
    (h) => !isImageHeaderCell(h) && /trax\s*cat/.test(h),
  ]);

  const binCol = findBestHeaderIndex(headers, [
    (h) => !isImageHeaderCell(h) && /^(bin|shelf|rack|aisle|الرف|رف)$/.test(h),
    (h) => !isImageHeaderCell(h) && /\bbin\b/.test(h),
  ]);

  const pnCol = findBestHeaderIndex(headers, [
    (h) => /^(pn|p n|part number|part no|partnum|رقم القطعه|رقم الجزء)$/.test(h),
    (h) => /\bpn\b|part\s*(no|num|number)/.test(h),
  ]);

  const snCol = findBestHeaderIndex(headers, [
    (h) => /^(sn|s n|serial number|serial no|serial|الرقم التسلسلي)$/.test(h),
    (h) => /\bsn\b|serial\s*(no|num|number)?/.test(h),
  ]);

  const actualQtyCol = findBestHeaderIndex(headers, [
    (h) => /^(actual quantity|actual qty|الكميه الفعليه|كميه فعليه)$/.test(h),
    (h) => /actual\s*(qty|quantity)/.test(h),
  ]);

  const varianceCol = findBestHeaderIndex(headers, [
    (h) => /^(variance|difference|diff|الفرق|فرق)$/.test(h),
    (h) => /variance/.test(h),
  ]);

  const noteCol = findBestHeaderIndex(headers, [
    (h) => /^(note|notes|remarks|comment|comments|ملاحظه|ملاحظات)$/.test(h),
    (h) => /\bnotes?\b|remarks/.test(h),
  ]);

  const barcodeCol = findBestHeaderIndex(headers, [
    (h) =>
      /^(الباركود|باركود|barcode|barcod|batch barcod|batch barcode|batch\/barcod|batch\/barcode|ean|upc|sku)$/.test(
        h
      ),
    (h) => /باركود|الباركود|barcod|barcode|ean|upc|sku/.test(h),
    (h) => /رقم الصنف|كود الصنف|رمز الصنف|item code|product code|كود|رمز|code/.test(h),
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
      !isStoreHeaderCell(h) &&
      /bin|shelf|aisle|rack|location|loc|warehouse|مكان|ممر|مستودع/.test(h),
  ]);

  const categoryCol = findBestHeaderIndex(headers, [
    (h) =>
      !isImageHeaderCell(h) &&
      /^(actual category|التصنيف|تصنيف|فئه|الفئه|قسم|القسم|category|cat)$/.test(h),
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
      /^(all qty|all quantity|system qty|system quantity|كميه النظام)$/.test(h),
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

  const aviationHits =
    (actualCategoryCol !== -1 ? 2 : 0) +
    (actualLocationCol !== -1 ? 2 : 0) +
    (traxLocationCol !== -1 ? 2 : 0) +
    (traxCategoryCol !== -1 ? 1 : 0) +
    (binCol !== -1 ? 2 : 0) +
    (pnCol !== -1 ? 1 : 0) +
    (snCol !== -1 ? 1 : 0);

  const score =
    aviationHits +
    (barcodeCol !== -1 ? 3 : 0) +
    (qtyCol !== -1 ? 3 : 0) +
    (nameCol !== -1 ? 2 : 0) +
    (shelfCol !== -1 ? 1 : 0) +
    (storeCol !== -1 ? 1 : 0) +
    (categoryCol !== -1 ? 1 : 0) +
    (imageCol !== -1 ? 1 : 0);

  return {
    headers,
    actualCategoryCol,
    actualLocationCol,
    traxLocationCol,
    traxCategoryCol,
    binCol,
    pnCol,
    snCol,
    actualQtyCol,
    varianceCol,
    noteCol,
    barcodeCol,
    nameCol,
    shelfCol,
    categoryCol,
    storeCol,
    imageCol,
    qtyCol,
    aviationHits,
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
    // Prefer row index 2 (Row 3) when aviation headers exist or score ties
    if (
      candidate.score > bestCols.score ||
      (r === 2 && candidate.score >= bestCols.score && candidate.score >= 3)
    ) {
      bestCols = candidate;
      headerRowIdx = r;
    }
  }

  const headerRow = rows[headerRowIdx];
  const isAviationSheet =
    bestCols.aviationHits >= 2 ||
    bestCols.actualCategoryCol !== -1 ||
    bestCols.traxLocationCol !== -1;

  const hasHeader =
    bestCols.barcodeCol !== -1 ||
    bestCols.nameCol !== -1 ||
    bestCols.shelfCol !== -1 ||
    bestCols.qtyCol !== -1 ||
    bestCols.actualCategoryCol !== -1;
  const startIdx = hasHeader ? headerRowIdx + 1 : 0;

  let rActualCategory = bestCols.actualCategoryCol;
  let rActualLocation = bestCols.actualLocationCol;
  let rTraxLocation = bestCols.traxLocationCol;
  let rTraxCategory = bestCols.traxCategoryCol;
  let rBin = bestCols.binCol;
  let rPn = bestCols.pnCol;
  let rSn = bestCols.snCol;
  let rActualQty = bestCols.actualQtyCol;
  let rVariance = bestCols.varianceCol;
  let rNote = bestCols.noteCol;

  let rBarcode = bestCols.barcodeCol;
  let rName = bestCols.nameCol;
  let rShelf = bestCols.shelfCol;
  let rCategory = bestCols.categoryCol;
  const rStore = bestCols.storeCol;
  const rImage = bestCols.imageCol;
  let rQty = bestCols.qtyCol;

  // Apply aviation positional layout fallback (Col A..M) when an aviation Row-3 header is detected
  if (isAviationSheet && headerRow.length >= 8) {
    if (rActualCategory === -1) rActualCategory = 0;
    if (rActualLocation === -1) rActualLocation = 1;
    if (rTraxLocation === -1) rTraxLocation = 2;
    if (rTraxCategory === -1) rTraxCategory = 3;
    if (rBin === -1) rBin = 4;
    if (rBarcode === -1) rBarcode = 5;
    if (rPn === -1) rPn = 6;
    if (rName === -1) rName = 7;
    if (rSn === -1 && headerRow.length >= 9) rSn = 8;
    if (rQty === -1 && headerRow.length >= 10) rQty = 9;
    if (rActualQty === -1 && headerRow.length >= 11) rActualQty = 10;
    if (rVariance === -1 && headerRow.length >= 12) rVariance = 11;
    if (rNote === -1 && headerRow.length >= 13) rNote = 12;
    if (rCategory === -1) rCategory = rActualCategory;
    if (rShelf === -1) rShelf = rBin;
  } else if (!hasHeader) {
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

  const map = new Map<string, ParsedSystemStockRow>();

  for (let i = startIdx; i < rows.length; i += 1) {
    const row = rows[i];
    const pn = rPn >= 0 ? unwrapCellText(row[rPn]).slice(0, 80) : '';
    const sn = rSn >= 0 ? unwrapCellText(row[rSn]).slice(0, 80) : '';
    const rawBatchBarcode = rBarcode >= 0 ? unwrapBarcodeText(row[rBarcode]) : '';
    const barcode = (rawBatchBarcode || unwrapBarcodeText(pn) || unwrapBarcodeText(sn)).trim();
    if (!barcode) continue;

    const actualCategoryRaw =
      rActualCategory >= 0 ? unwrapCellText(row[rActualCategory]).slice(0, 80) : '';
    const actualLocation =
      rActualLocation >= 0 ? unwrapCellText(row[rActualLocation]).slice(0, 100) : '';
    const traxLocation =
      rTraxLocation >= 0 ? unwrapCellText(row[rTraxLocation]).slice(0, 100) : '';
    const traxCategory =
      rTraxCategory >= 0 ? unwrapCellText(row[rTraxCategory]).slice(0, 80) : '';
    const bin = rBin >= 0 ? unwrapCellText(row[rBin]).slice(0, 80) : '';
    const description = rName >= 0 ? unwrapCellText(row[rName]) : '';

    const parsedQty = rQty >= 0 ? parseArabicOrEnglishNumber(row[rQty]) : NaN;
    const systemQty = Number.isNaN(parsedQty) ? 0 : parsedQty;

    const parsedActualQty =
      rActualQty >= 0 ? parseArabicOrEnglishNumber(row[rActualQty]) : NaN;
    const actualQty = Number.isNaN(parsedActualQty) ? undefined : parsedActualQty;

    const parsedVariance =
      rVariance >= 0 ? parseArabicOrEnglishNumber(row[rVariance]) : NaN;
    const variance = Number.isNaN(parsedVariance) ? undefined : parsedVariance;

    const note = rNote >= 0 ? unwrapCellText(row[rNote]).slice(0, 200) : '';

    const rawShelf = rShelf >= 0 ? unwrapCellText(row[rShelf]).slice(0, 80) : '';
    const shelf = (bin || rawShelf || traxLocation || actualLocation).trim();

    const actualCategory = normalizeAviationCategoryLabel(
      actualCategoryRaw || (rCategory >= 0 ? unwrapCellText(row[rCategory]).slice(0, 80) : '')
    );
    const category = normalizeParsedCategory(
      actualCategory || (rCategory >= 0 ? unwrapCellText(row[rCategory]).slice(0, 80) : '') || traxCategory
    );

    const name = description || pn || sn || barcode;
    const storeName = rStore >= 0 ? unwrapCellText(row[rStore]).slice(0, 140) : '';
    const imageUrl = rImage >= 0 ? sanitizeItemImageUrl(unwrapCellText(row[rImage])) : '';

    const key = [
      normHierarchyKey(storeName),
      barcode,
      normHierarchyKey(actualLocation),
      normHierarchyKey(traxLocation),
      normHierarchyKey(shelf),
      normHierarchyKey(pn),
      normHierarchyKey(sn),
    ].join('::');

    const extraColumns: Record<string, string | number> = {};
    for (let c = 0; c < headerRow.length; c += 1) {
      const hKey = normalizeHeaderCell(headerRow[c]) || `Col_${c + 1}`;
      const cellVal = unwrapCellText(row[c]);
      if (hKey && cellVal !== '') {
        extraColumns[hKey] = cellVal;
      }
    }

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        barcode,
        name,
        shelf,
        category,
        ...(actualCategory ? { actualCategory } : {}),
        ...(actualLocation ? { actualLocation } : {}),
        ...(traxLocation ? { traxLocation } : {}),
        ...(traxCategory ? { traxCategory } : {}),
        ...(bin ? { bin } : {}),
        ...(rawBatchBarcode ? { batchBarcode: rawBatchBarcode } : {}),
        ...(pn ? { pn } : {}),
        ...(description ? { description } : {}),
        ...(sn ? { sn } : {}),
        allQty: systemQty,
        ...(actualQty !== undefined ? { actualQty } : {}),
        ...(variance !== undefined ? { variance } : {}),
        ...(note ? { note } : {}),
        systemQty,
        ...(imageUrl ? { imageUrl } : {}),
        ...(storeName.trim() ? { storeName: storeName.trim() } : {}),
        ...(Object.keys(extraColumns).length > 0 ? { extraColumns } : {}),
      });
    } else {
      existing.systemQty += systemQty;
      existing.allQty = existing.systemQty;
      if (!existing.name && name) existing.name = name;
      if (!existing.category && category) existing.category = category;
      if (!existing.actualCategory && actualCategory) existing.actualCategory = actualCategory;
      if (!existing.note && note) existing.note = note;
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
    const key = [
      barcode,
      normHierarchyKey(row.actualLocation || ''),
      normHierarchyKey(row.traxLocation || ''),
      normHierarchyKey(row.shelf || ''),
      normHierarchyKey(row.pn || ''),
      normHierarchyKey(row.sn || ''),
    ].join('::');

    const existing = map.get(key);
    if (!existing) {
      const copy: SystemStockItem = { ...row };
      delete (copy as ParsedSystemStockRow).storeName;
      map.set(key, {
        ...copy,
        barcode,
        systemQty: Number(row.systemQty) || 0,
      });
    } else {
      existing.systemQty += Number(row.systemQty) || 0;
      existing.allQty = existing.systemQty;
      if (!existing.name && row.name) existing.name = row.name;
      if (!existing.category && row.category) existing.category = row.category;
      if (!existing.actualCategory && row.actualCategory) {
        existing.actualCategory = row.actualCategory;
      }
      if (!existing.imageUrl && row.imageUrl) existing.imageUrl = row.imageUrl;
    }
  }
  return Array.from(map.values());
}

export function convertSystemStockToCatalogItems(items: SystemStockItem[]): CatalogItem[] {
  const out: CatalogItem[] = [];
  const seenIds = new Map<string, number>();
  const now = Date.now();
  for (const row of items) {
    const barcode = row.barcode.trim();
    if (!barcode) continue;
    const labelName = (row.description || row.name || row.pn || barcode).trim();
    const rawCat = row.actualCategory || row.category || '';
    const actualCategory = normalizeAviationCategoryLabel(rawCat);
    const category = normalizeAviationCategoryId(actualCategory || row.category || 'other');
    const shelf = (row.bin || row.shelf || row.traxLocation || row.actualLocation || '').trim();

    const baseItem: CatalogItem = {
      barcode,
      nameAr: labelName,
      nameEn: labelName,
      category,
      shelf,
      ...(actualCategory ? { actualCategory } : {}),
      ...(row.actualLocation ? { actualLocation: row.actualLocation } : {}),
      ...(row.traxLocation ? { traxLocation: row.traxLocation } : {}),
      ...(row.traxCategory ? { traxCategory: row.traxCategory } : {}),
      ...(row.bin ? { bin: row.bin } : {}),
      ...(row.batchBarcode ? { batchBarcode: row.batchBarcode } : {}),
      ...(row.pn ? { pn: row.pn } : {}),
      ...(row.description ? { description: row.description } : {}),
      ...(row.sn ? { sn: row.sn } : {}),
      ...(row.allQty !== undefined ? { allQty: row.allQty } : {}),
      ...(row.actualQty !== undefined ? { actualQty: row.actualQty } : {}),
      ...(row.variance !== undefined ? { variance: row.variance } : {}),
      ...(row.note ? { note: row.note } : {}),
      ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
      ...(row.extraColumns ? { extraColumns: row.extraColumns } : {}),
      source: 'imported',
      updatedAt: now,
    };
    const baseId = computeCatalogItemId(baseItem);
    const occ = (seenIds.get(baseId) || 0) + 1;
    seenIds.set(baseId, occ);
    baseItem.id = occ === 1 ? baseId : `${baseId}::#${occ}`;
    out.push(baseItem);
  }
  return out;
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
    const score =
      sysCols.score +
      (nArCol !== -1 || nEnCol !== -1 ? 2 : 0);
    return { ...sysCols, nArCol, nEnCol, score };
  };

  let headerIdx = 0;
  let best = detectCatalogHeaderRow(rows[0]);
  const maxScan = Math.min(10, rows.length);
  for (let r = 1; r < maxScan; r += 1) {
    const cand = detectCatalogHeaderRow(rows[r]);
    if (
      cand.score > best.score ||
      (r === 2 && cand.score >= best.score && cand.score >= 3)
    ) {
      best = cand;
      headerIdx = r;
    }
  }

  const isAviationSheet =
    best.aviationHits >= 2 ||
    best.actualCategoryCol !== -1 ||
    best.traxLocationCol !== -1;

  const hasHeader =
    best.barcodeCol !== -1 ||
    best.nArCol !== -1 ||
    best.nEnCol !== -1 ||
    best.nameCol !== -1 ||
    best.actualCategoryCol !== -1;
  const startIdx = hasHeader ? headerIdx + 1 : 0;

  let rActualCategory = best.actualCategoryCol;
  let rActualLocation = best.actualLocationCol;
  let rTraxLocation = best.traxLocationCol;
  let rTraxCategory = best.traxCategoryCol;
  let rBin = best.binCol;
  let rBarcode = best.barcodeCol;
  let rPn = best.pnCol;
  let rName = best.nameCol;
  let rSn = best.snCol;
  let rQty = best.qtyCol;
  let rActualQty = best.actualQtyCol;
  let rVariance = best.varianceCol;
  let rNote = best.noteCol;
  let rCategory = best.categoryCol;
  let rShelf = best.shelfCol;

  const headerRow = rows[headerIdx];
  if (isAviationSheet && headerRow.length >= 8) {
    if (rActualCategory === -1) rActualCategory = 0;
    if (rActualLocation === -1) rActualLocation = 1;
    if (rTraxLocation === -1) rTraxLocation = 2;
    if (rTraxCategory === -1) rTraxCategory = 3;
    if (rBin === -1) rBin = 4;
    if (rBarcode === -1) rBarcode = 5;
    if (rPn === -1) rPn = 6;
    if (rName === -1) rName = 7;
    if (rSn === -1 && headerRow.length >= 9) rSn = 8;
    if (rQty === -1 && headerRow.length >= 10) rQty = 9;
    if (rActualQty === -1 && headerRow.length >= 11) rActualQty = 10;
    if (rVariance === -1 && headerRow.length >= 12) rVariance = 11;
    if (rNote === -1 && headerRow.length >= 13) rNote = 12;
    if (rCategory === -1) rCategory = rActualCategory;
    if (rShelf === -1) rShelf = rBin;
  } else {
    if (rBarcode === -1) rBarcode = 0;
  }

  const rNameAr = best.nArCol !== -1 ? best.nArCol : rName !== -1 ? rName : 1;
  const rNameEn = best.nEnCol !== -1 ? best.nEnCol : rName !== -1 ? rName : 1;

  const out: CatalogItem[] = [];
  const seenIds = new Map<string, number>();
  const now = Date.now();

  for (let i = startIdx; i < rows.length; i += 1) {
    const row = rows[i];
    const pn = rPn >= 0 ? unwrapCellText(row[rPn]).slice(0, 80) : '';
    const sn = rSn >= 0 ? unwrapCellText(row[rSn]).slice(0, 80) : '';
    const rawBatchBarcode = rBarcode >= 0 ? unwrapBarcodeText(row[rBarcode]) : '';
    const ar = rNameAr >= 0 ? unwrapCellText(row[rNameAr]) : '';
    const en = rNameEn >= 0 ? unwrapCellText(row[rNameEn]) : '';
    const description = rName >= 0 ? unwrapCellText(row[rName]) : '';
    const actualCategoryRaw =
      rActualCategory >= 0 ? unwrapCellText(row[rActualCategory]).slice(0, 80) : '';
    const bin = rBin >= 0 ? unwrapCellText(row[rBin]).slice(0, 80) : '';

    const rawCode = (rawBatchBarcode || unwrapBarcodeText(pn) || unwrapBarcodeText(sn)).trim();
    const hasContentWithoutCode = Boolean(ar || en || description || actualCategoryRaw || bin);
    if (!rawCode && !hasContentWithoutCode) continue;

    const barcode = rawCode || `ROW-${i + 1}`;
    const nameAr = ar || en || description || pn || sn || barcode;
    const nameEn = en || ar || description || pn || sn || barcode;

    const actualLocation =
      rActualLocation >= 0 ? unwrapCellText(row[rActualLocation]).slice(0, 100) : '';
    const traxLocation =
      rTraxLocation >= 0 ? unwrapCellText(row[rTraxLocation]).slice(0, 100) : '';
    const traxCategory =
      rTraxCategory >= 0 ? unwrapCellText(row[rTraxCategory]).slice(0, 80) : '';
    const rawShelf = rShelf >= 0 ? unwrapCellText(row[rShelf]).slice(0, 80) : '';
    const shelf = (bin || rawShelf || traxLocation || actualLocation).trim();

    const rawCat =
      actualCategoryRaw ||
      (rCategory >= 0 ? unwrapCellText(row[rCategory]).slice(0, 80) : '') ||
      traxCategory;
    const actualCategory = normalizeAviationCategoryLabel(rawCat);
    const category = normalizeAviationCategoryId(actualCategory || rawCat || 'other');

    const parsedAllQty = rQty >= 0 ? parseArabicOrEnglishNumber(row[rQty]) : NaN;
    const allQty = Number.isNaN(parsedAllQty) ? undefined : parsedAllQty;
    const parsedActualQty =
      rActualQty >= 0 ? parseArabicOrEnglishNumber(row[rActualQty]) : NaN;
    const actualQty = Number.isNaN(parsedActualQty) ? undefined : parsedActualQty;
    const parsedVariance =
      rVariance >= 0 ? parseArabicOrEnglishNumber(row[rVariance]) : NaN;
    const variance = Number.isNaN(parsedVariance) ? undefined : parsedVariance;
    const note = rNote >= 0 ? unwrapCellText(row[rNote]).slice(0, 200) : '';
    const imageUrl =
      best.imageCol >= 0 ? sanitizeItemImageUrl(unwrapCellText(row[best.imageCol])) : '';

    const extraColumns: Record<string, string | number> = {};
    for (let c = 0; c < headerRow.length; c += 1) {
      const hKey = normalizeHeaderCell(headerRow[c]) || `Col_${c + 1}`;
      const cellVal = unwrapCellText(row[c]);
      if (hKey && cellVal !== '') {
        extraColumns[hKey] = cellVal;
      }
    }

    const baseItem: CatalogItem = {
      barcode,
      nameAr,
      nameEn,
      category,
      shelf,
      ...(actualCategory ? { actualCategory } : {}),
      ...(actualLocation ? { actualLocation } : {}),
      ...(traxLocation ? { traxLocation } : {}),
      ...(traxCategory ? { traxCategory } : {}),
      ...(bin ? { bin } : {}),
      ...(rawBatchBarcode ? { batchBarcode: rawBatchBarcode } : {}),
      ...(pn ? { pn } : {}),
      ...(description ? { description } : {}),
      ...(sn ? { sn } : {}),
      ...(allQty !== undefined ? { allQty } : {}),
      ...(actualQty !== undefined ? { actualQty } : {}),
      ...(variance !== undefined ? { variance } : {}),
      ...(note ? { note } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      ...(Object.keys(extraColumns).length > 0 ? { extraColumns } : {}),
      source: 'imported',
      updatedAt: now,
    };

    const baseId = computeCatalogItemId(baseItem);
    const occ = (seenIds.get(baseId) || 0) + 1;
    seenIds.set(baseId, occ);
    baseItem.id = occ === 1 ? baseId : `${baseId}::#${occ}`;
    out.push(baseItem);
  }

  return out;
}

export function exportCatalogExcel(items: CatalogItem[], locale: Locale): void {
  const headers =
    locale === 'ar'
      ? [
          'الباركود',
          'الاسم بالعربي',
          'الاسم بالإنجليزي',
          'الموقع / الرف',
          'التصنيف',
          'Actual Category',
          'Actual Location',
          'Trax location',
          'Trax category',
          'bin',
          'pn',
          'sn',
          'All QTY',
          'Note',
          'صورة الصنف',
        ]
      : [
          'Barcode',
          'Arabic Name',
          'English Name',
          'Location / Shelf',
          'Category',
          'Actual Category',
          'Actual Location',
          'Trax location',
          'Trax category',
          'bin',
          'pn',
          'sn',
          'All QTY',
          'Note',
          'Picture',
        ];

  const rows: Array<Array<string | number>> = [
    headers,
    ...items.map((item) => [
      unwrapBarcodeText(item.barcode),
      item.nameAr,
      item.nameEn,
      item.shelf || '',
      item.category || 'other',
      item.actualCategory || '',
      item.actualLocation || '',
      item.traxLocation || '',
      item.traxCategory || '',
      item.bin || '',
      item.pn || '',
      item.sn || '',
      item.allQty ?? '',
      item.note || '',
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

  const extraKeysSet = new Set<string>();
  for (const item of items) {
    if (item.extraColumns) {
      for (const k of Object.keys(item.extraColumns)) {
        extraKeysSet.add(k);
      }
    }
  }
  const extraKeys = Array.from(extraKeysSet);

  const headers = [
    ...UNIFIED_EXCEL_HEADERS[locale],
    ...extraKeys,
    'Actual Category',
    'Actual Location',
    'Trax location',
    'Trax category',
    'bin',
    'pn',
    'sn',
    locale === 'ar' ? 'وقت الجرد' : 'Count Timestamp',
  ];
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

      const extraValues = extraKeys.map((k) => item.extraColumns?.[k] ?? '');
      const timestampStr = new Date(item.updatedAt || Date.now()).toLocaleString();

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
        ...extraValues,
        item.actualCategory || '',
        item.actualLocation || '',
        item.traxLocation || '',
        item.traxCategory || '',
        item.bin || '',
        item.pn || '',
        item.sn || '',
        timestampStr,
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
    'Actual Category',
    'Actual Location',
    'Trax location',
    'Trax category',
    'bin',
    'pn',
    'sn',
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
      r.notes || r.excelNote || '',
      r.actualCategory || '',
      r.actualLocation || '',
      r.traxLocation || '',
      r.traxCategory || '',
      r.bin || '',
      r.pn || '',
      r.sn || '',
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
