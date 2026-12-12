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

export const UNIFIED_EXCEL_HEADERS: Record<Locale, string[]> = {
  ar: [
    'الباركود',
    'اسم الصنف',
    'الموقع / الرف',
    'كمية النظام',
    'الكمية المجردة',
    'الفرق',
    'المستخدم',
    'اسم المحل / العميل',
  ],
  en: [
    'Barcode',
    'Item Name',
    'Location / Shelf',
    'System Qty',
    'Counted Qty',
    'Difference',
    'User',
    'Store / Client',
  ],
};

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

export async function parseSystemStockExcel(file: File): Promise<SystemStockItem[]> {
  const rows = await parseSpreadsheetFile(file);
  if (rows.length === 0) return [];

  const firstRow = rows[0];
  const headers = firstRow.map(normalizeHeaderCell);

  const isStoreOrUserHeader = (h: string) =>
    /محل|عميل|متجر|فرع|مستخدم|جارد|store|client|branch|user|counter/.test(h);

  const isCountedOrDiffHeader = (h: string) =>
    /مجرود|مجرد|فعلي|جرد|counted|actual|الفرق|فرق|difference|diff|variance/.test(h);

  const barcodeCol = findBestHeaderIndex(headers, [
    (h) => /^(الباركود|باركود|barcode|ean|upc|sku)$/.test(h),
    (h) => /باركود|الباركود|barcode|ean|upc|sku/.test(h),
    (h) => /كود الصنف|رمز الصنف|item code|product code|كود|رمز|code/.test(h),
  ]);

  const nameCol = findBestHeaderIndex(headers, [
    (h) =>
      !isStoreOrUserHeader(h) &&
      /اسم الصنف|اسم المنتج|وصف الصنف|item name|product name/.test(h),
    (h) =>
      !isStoreOrUserHeader(h) &&
      /الصنف|المنتج|البيان|الوصف|name|item|product|title|description/.test(h),
  ]);

  const shelfCol = findBestHeaderIndex(headers, [
    (h) => /الموقع|الرف|موقع|رف/.test(h),
    (h) => /location|loc|shelf|aisle|rack|bin|warehouse|مكان|ممر|مستودع/.test(h),
  ]);

  const categoryCol = findBestHeaderIndex(headers, [
    (h) => /التصنيف|تصنيف|فئه|الفئه|قسم|القسم|category|cat|group|dept/.test(h),
  ]);

  const qtyCol = findBestHeaderIndex(headers, [
    (h) =>
      !isCountedOrDiffHeader(h) &&
      !isStoreOrUserHeader(h) &&
      /كميه النظام|الكميه السابقه|كميه سابقه|رصيد النظام|الرصيد السابق|مخزون النظام|الكميه الدفتريه|رصيد دفتري|قبل الجرد|system qty|system quantity|prev qty|previous qty|system stock|book qty|opening/.test(
        h
      ),
    (h) =>
      !isCountedOrDiffHeader(h) &&
      !isStoreOrUserHeader(h) &&
      /النظام|نظام|السابق|سابقه|دفتري|مخزون|system|previous|prev|balance|stock|on hand/.test(h),
    (h) =>
      !isCountedOrDiffHeader(h) &&
      !isStoreOrUserHeader(h) &&
      /الكميه|كميه|العدد|عدد|الرصيد|رصيد|متوفر|المتوفر|qty|quantity/.test(h),
  ]);

  const hasHeader =
    barcodeCol !== -1 || nameCol !== -1 || shelfCol !== -1 || qtyCol !== -1;
  const startIdx = hasHeader ? 1 : 0;

  let rBarcode = barcodeCol;
  let rName = nameCol;
  let rShelf = shelfCol;
  const rCategory = categoryCol;
  let rQty = qtyCol;

  if (!hasHeader) {
    if (firstRow.length >= 4) {
      rBarcode = 0;
      rName = 1;
      rShelf = 2;
      rQty = 3;
    } else if (firstRow.length === 3) {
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
      rQty = firstRow.length >= 4 ? 3 : firstRow.length === 3 ? 2 : 1;
    }
  }

  // Keep distinct (barcode + shelf) entries separate so multi-location SKUs remain selectable,
  // and sum quantities whenever the exact same (barcode + shelf) repeats across rows.
  const map = new Map<string, SystemStockItem>();

  for (let i = startIdx; i < rows.length; i += 1) {
    const row = rows[i];
    const barcode = unwrapBarcodeText(row[rBarcode]);
    if (!barcode) continue;

    const parsedQty = rQty >= 0 ? parseArabicOrEnglishNumber(row[rQty]) : NaN;
    const systemQty = Number.isNaN(parsedQty) ? 0 : parsedQty;
    const name = rName >= 0 ? unwrapCellText(row[rName]) : '';
    const shelf = rShelf >= 0 ? unwrapCellText(row[rShelf]).slice(0, 80) : '';
    const category = rCategory >= 0 ? unwrapCellText(row[rCategory]).slice(0, 80) : '';

    const normalizedShelfKey = shelf.trim().replace(/\s+/g, ' ').toLowerCase();
    const key = `${barcode.trim()}::${normalizedShelfKey}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { barcode: barcode.trim(), name, shelf: shelf.trim(), category, systemQty });
    } else {
      existing.systemQty += systemQty;
      if (!existing.name && name) existing.name = name;
      if (!existing.category && category) existing.category = category;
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
          ['5000167079012', 'بنادول أدفانس أزرق 500 ملغ (24 قرص)', 'الرف 1', 12, '', '', '', storeName],
          ['5000167079012', 'بنادول أدفانس أزرق 500 ملغ (24 قرص)', 'مستودع خلفي B1', 24, '', '', '', storeName],
          ['5000167079210', 'بنادول للأطفال شراب 120 مل', 'الرف 3', 8, '', '', '', storeName],
          ['6281001004047', 'حليب أطفال المرحلة 1 (400 جم)', 'رف الألبان', 6, '', '', '', storeName],
          ['25452728', 'منتج مستهلك قياسي (25452728)', 'B-2', 15, '', '', '', storeName],
        ]
      : [
          ['5000167079012', 'Panadol Advance 500mg 24 Tabs', 'Shelf 1', 12, '', '', '', storeName],
          ['5000167079012', 'Panadol Advance 500mg 24 Tabs', 'Backstore B1', 24, '', '', '', storeName],
          ['5000167079210', 'Panadol Children Infant Suspension 120ml', 'Shelf 3', 8, '', '', '', storeName],
          ['6281001004047', 'Infant Formula Stage 1 (400g)', 'Dairy Shelf', 6, '', '', '', storeName],
          ['25452728', 'Standard Retail SKU (25452728)', 'B-2', 15, '', '', '', storeName],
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

  const firstRow = rows[0];
  const headers = firstRow.map(normalizeHeaderCell);

  const isStoreHeader = (h: string) => /محل|عميل|store|client/.test(h);

  const barcodeCol = headers.findIndex((h) =>
    /barcode|sku|code|ean|upc|باركود|الباركود|رمز|كود/.test(h)
  );
  const nameArCol = headers.findIndex(
    (h) =>
      !isStoreHeader(h) &&
      /namear|arabic|عربي|اسم الصنف بالعربي|الاسم بالعربي/.test(h)
  );
  const nameEnCol = headers.findIndex(
    (h) =>
      !isStoreHeader(h) &&
      /nameen|english|انجليزي|إنجليزي|الاسم بالانجليزي/.test(h)
  );
  const genericNameCol = headers.findIndex(
    (h) =>
      !isStoreHeader(h) &&
      /name|item|product|title|اسم الصنف|اسم|الصنف|المنتج/.test(h)
  );
  const categoryCol = headers.findIndex((h) =>
    /category|cat|group|تصنيف|التصنيف|فئه|الفئه/.test(h)
  );
  const shelfCol = headers.findIndex((h) =>
    /location|loc|shelf|aisle|rack|bin|الموقع|موقع|الرف|رف|مكان/.test(h)
  );

  const hasHeader = barcodeCol !== -1 || nameArCol !== -1 || genericNameCol !== -1;
  const startIdx = hasHeader ? 1 : 0;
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

    map.set(barcode, {
      barcode,
      nameAr,
      nameEn,
      category,
      shelf,
      source: 'imported',
      updatedAt: now,
    });
  }

  return Array.from(map.values());
}

export function exportCatalogExcel(items: CatalogItem[], locale: Locale): void {
  const headers =
    locale === 'ar'
      ? ['الباركود', 'الاسم بالعربي', 'الاسم بالإنجليزي', 'الموقع / الرف', 'التصنيف']
      : ['Barcode', 'Arabic Name', 'English Name', 'Location / Shelf', 'Category'];

  const rows: Array<Array<string | number>> = [
    headers,
    ...items.map((item) => [
      unwrapBarcodeText(item.barcode),
      item.nameAr,
      item.nameEn,
      item.shelf || '',
      item.category || 'other',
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
        systemQty,
        exportedQty,
        difference,
        userLabel,
        rowStoreName,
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
  const { storeName, rows, locale, isAllStores = false } = params;
  if (rows.length === 0) return;

  const mainHeaders = UNIFIED_EXCEL_HEADERS[locale];

  const sheetRows: Array<Array<string | number>> = [
    mainHeaders,
    ...rows.map((r) => [
      unwrapBarcodeText(r.barcode),
      r.name,
      r.shelf || '',
      Number(r.systemQty) || 0,
      Number(r.countedQty) || 0,
      Number(r.difference) || 0,
      r.usersLabel || '',
      r.storeName || storeName || '',
    ]),
  ];

  const matched = rows.filter((r) => r.status === 'matched').length;
  const shortage = rows.filter((r) => r.status === 'shortage').length;
  const surplus = rows.filter((r) => r.status === 'surplus').length;
  const unlisted = rows.filter((r) => r.status === 'unlisted').length;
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
