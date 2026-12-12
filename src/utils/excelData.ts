import {
  CatalogItem,
  ComparisonRow,
  CountedItem,
  Locale,
  ProductCategory,
  SystemStockItem,
} from '../types/stocktaking';
import { getCategoryLabel } from '../data/categories';
import {
  downloadExcelWorkbook,
  downloadMultiSheetWorkbook,
  formatExportTimestamp,
  normalizeHeaderCell,
  parseArabicOrEnglishNumber,
  parseSpreadsheetFile,
  sanitizeFileSegment,
  unwrapCellText,
} from './excelHelper';

export async function parseSystemStockExcel(file: File): Promise<SystemStockItem[]> {
  const rows = await parseSpreadsheetFile(file);
  if (rows.length === 0) return [];

  const firstRow = rows[0];
  const headers = firstRow.map(normalizeHeaderCell);

  const barcodeCol = headers.findIndex((h) =>
    /barcode|sku|code|ean|upc|باركود|الباركود|رمز|كود/.test(h)
  );
  const nameCol = headers.findIndex((h) =>
    /name|item|product|title|description|اسم|الصنف|المنتج/.test(h)
  );
  const shelfCol = headers.findIndex((h) =>
    /location|loc|shelf|aisle|rack|bin|warehouse|الموقع|موقع|الرف|رف|ممر|مكان|مستودع/.test(h)
  );
  const categoryCol = headers.findIndex((h) =>
    /category|cat|group|dept|تصنيف|التصنيف|فئة|قسم/.test(h)
  );
  const qtyCol = headers.findIndex((h) =>
    /qty|quantity|system|stock|balance|previous|prev|كمية|الكمية|الرصيد|النظام|السابقة/.test(h)
  );

  const hasHeader =
    barcodeCol !== -1 || nameCol !== -1 || shelfCol !== -1 || qtyCol !== -1;
  const startIdx = hasHeader ? 1 : 0;

  let rBarcode = barcodeCol;
  let rName = nameCol;
  let rShelf = shelfCol;
  let rCategory = categoryCol;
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

  // Keep distinct (barcode + shelf) entries separate so multi-location SKUs remain selectable!
  const map = new Map<string, SystemStockItem>();

  for (let i = startIdx; i < rows.length; i += 1) {
    const row = rows[i];
    const barcode = unwrapCellText(row[rBarcode]);
    if (!barcode) continue;

    const parsedQty = parseArabicOrEnglishNumber(row[rQty]);
    const systemQty = Number.isNaN(parsedQty) ? 0 : parsedQty;
    const name = rName >= 0 ? unwrapCellText(row[rName]) : '';
    const shelf = rShelf >= 0 ? unwrapCellText(row[rShelf]).slice(0, 80) : '';
    const category = rCategory >= 0 ? unwrapCellText(row[rCategory]).slice(0, 80) : '';

    const key = `${barcode.trim()}::${shelf.trim().toLowerCase()}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { barcode: barcode.trim(), name, shelf, category, systemQty });
    } else {
      existing.systemQty += systemQty;
      if (!existing.name && name) existing.name = name;
      if (!existing.category && category) existing.category = category;
    }
  }

  return Array.from(map.values());
}

export function downloadSampleSystemStockExcel(locale: Locale): void {
  const headers =
    locale === 'ar'
      ? ['الباركود', 'اسم الصنف', 'الموقع / الرف', 'كمية النظام']
      : ['Barcode', 'Item Name', 'Location / Shelf', 'System Qty'];

  const sampleRows: Array<Array<string | number>> =
    locale === 'ar'
      ? [
          ['5000167079012', 'بنادول أدفانس أزرق 500 ملغ (24 قرص)', 'الرف 1', 12],
          ['5000167079012', 'بنادول أدفانس أزرق 500 ملغ (24 قرص)', 'مستودع خلفي B1', 24],
          ['5000167079210', 'بنادول للأطفال شراب 120 مل', 'الرف 3', 8],
          ['6281001001015', 'بنادول إكسترا 24 قرص', 'A-1', 15],
          ['6281001004047', 'حليب أطفال المرحلة 1 (400 جم)', 'رف الألبان', 6],
        ]
      : [
          ['5000167079012', 'Panadol Advance 500mg 24 Tabs', 'Shelf 1', 12],
          ['5000167079012', 'Panadol Advance 500mg 24 Tabs', 'Backstore B1', 24],
          ['5000167079210', 'Panadol Children Suspension 120ml', 'Shelf 3', 8],
          ['6281001001015', 'Panadol Extra 24 Tablets', 'A-1', 15],
          ['6281001004047', 'Infant Formula Stage 1 (400g)', 'Dairy Shelf', 6],
        ];

  downloadExcelWorkbook({
    filename: 'elite-pre-stocktake-sample.xlsx',
    sheetName: locale === 'ar' ? 'الأصناف السابقة والمواقع' : 'Pre-Stocktake Sample',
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

  const barcodeCol = headers.findIndex((h) =>
    /barcode|sku|code|ean|upc|باركود|الباركود|رمز|كود/.test(h)
  );
  const nameArCol = headers.findIndex((h) =>
    /namear|arabic|عربي|اسم الصنف بالعربي|الاسم/.test(h)
  );
  const nameEnCol = headers.findIndex((h) =>
    /nameen|english|انجليزي|إنجليزي/.test(h)
  );
  const genericNameCol = headers.findIndex((h) =>
    /name|item|product|title|اسم|الصنف|المنتج/.test(h)
  );
  const categoryCol = headers.findIndex((h) =>
    /category|cat|group|تصنيف|التصنيف|فئة/.test(h)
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
    const barcode = unwrapCellText(row[rBarcode]);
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
      ? ['الباركود', 'الاسم بالعربي', 'الاسم بالإنجليزي', 'الرف / الموقع', 'التصنيف']
      : ['Barcode', 'Arabic Name', 'English Name', 'Location / Shelf', 'Category'];

  const rows: Array<Array<string | number>> = [
    headers,
    ...items.map((item) => [
      item.barcode,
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

export function exportQuickCountExcel(params: {
  storeName: string;
  items: CountedItem[];
  categories: ProductCategory[];
  locale: Locale;
  userFilterName?: string;
}): void {
  const { storeName, items, categories, locale, userFilterName } = params;
  if (items.length === 0) return;

  const headers = [
    'اسم المحل / العميل',
    'المستخدم',
    'الباركود',
    'اسم الصنف',
    'الرف',
    'التصنيف',
    'الكمية المجرودة',
    'آخر تحديث',
  ];

  const targetUserLower = userFilterName?.trim().toLowerCase();

  const rows: Array<Array<string | number>> = [
    headers,
    ...items.map((item) => {
      let exportedQty = item.quantity;
      if (targetUserLower && item.userBreakdown) {
        const matchedKey = Object.keys(item.userBreakdown).find(
          (k) => k.trim().toLowerCase() === targetUserLower
        );
        if (matchedKey && item.userBreakdown[matchedKey] > 0) {
          exportedQty = item.userBreakdown[matchedKey];
        }
      }
      const userLabel =
        userFilterName ||
        (Object.keys(item.userBreakdown || {}).length > 1
          ? Object.entries(item.userBreakdown)
              .filter(([, q]) => q > 0)
              .map(([u, q]) => `${u} (${q})`)
              .join(locale === 'ar' ? '، ' : ', ')
          : item.countedByName || '');

      return [
        storeName || '',
        userLabel,
        item.barcode,
        item.name || (locale === 'ar' ? 'صنف غير مسمى' : 'Unnamed Item'),
        item.shelf || '',
        getCategoryLabel(item.category, categories, locale),
        exportedQty,
        formatExportTimestamp(item.updatedAt, locale),
      ];
    }),
  ];

  const safeClient = sanitizeFileSegment(storeName || 'Session') || 'Session';
  const safeUser = userFilterName ? `_${sanitizeFileSegment(userFilterName)}` : '';
  downloadExcelWorkbook({
    filename: `Elite_Stock_${safeClient}${safeUser}_${new Date().toISOString().slice(0, 10)}.xlsx`,
    sheetName: locale === 'ar' ? 'الجرد السريع' : 'Quick Count',
    rows,
    textColumnIndices: [2],
    rtl: locale === 'ar',
  });
}

export function exportComparisonExcel(params: {
  storeName: string;
  rows: ComparisonRow[];
  categories: ProductCategory[];
  locale: Locale;
}): void {
  const { storeName, rows, categories, locale } = params;
  if (rows.length === 0) return;

  const statusLabel = (s: ComparisonRow['status']) => {
    if (locale === 'ar') {
      if (s === 'matched') return 'مطابق';
      if (s === 'shortage') return 'نقص';
      if (s === 'surplus') return 'زيادة';
      return 'غير مسجل في النظام';
    }
    if (s === 'matched') return 'Matched';
    if (s === 'shortage') return 'Shortage';
    if (s === 'surplus') return 'Surplus';
    return 'Unlisted';
  };

  const mainHeaders =
    locale === 'ar'
      ? [
          'اسم المحل / العميل',
          'المستخدم',
          'الباركود',
          'اسم الصنف',
          'الرف / الموقع',
          'التصنيف',
          'الكمية السابقة (النظام)',
          'الكمية المجرودة',
          'الفرق',
          'الحالة',
          'آخر تحديث',
        ]
      : [
          'Store / Client',
          'Counters',
          'Barcode',
          'Item Name',
          'Location / Shelf',
          'Category',
          'System Qty',
          'Counted Qty',
          'Difference',
          'Status',
          'Last Updated',
        ];

  const sheetRows: Array<Array<string | number>> = [
    mainHeaders,
    ...rows.map((r) => [
      storeName || '',
      r.usersLabel || '—',
      r.barcode,
      r.name,
      r.shelf || '',
      getCategoryLabel(r.category, categories, locale),
      r.systemQty,
      r.countedQty,
      r.difference > 0 ? `+${r.difference}` : r.difference,
      statusLabel(r.status),
      r.updatedAt ? formatExportTimestamp(r.updatedAt, locale) : '',
    ]),
  ];

  const matched = rows.filter((r) => r.status === 'matched').length;
  const shortage = rows.filter((r) => r.status === 'shortage').length;
  const surplus = rows.filter((r) => r.status === 'surplus').length;
  const unlisted = rows.filter((r) => r.status === 'unlisted').length;

  const summaryRows: Array<Array<string | number>> =
    locale === 'ar'
      ? [
          ['ملخص مقارنة الجرد', 'العدد'],
          ['اسم المحل / العميل', storeName || '—'],
          ['إجمالي السجلات', rows.length],
          ['مطابق', matched],
          ['نقص', shortage],
          ['زيادة', surplus],
          ['غير مسجل في النظام', unlisted],
        ]
      : [
          ['Comparison Summary', 'Value'],
          ['Store / Client', storeName || '—'],
          ['Total Entries', rows.length],
          ['Matched', matched],
          ['Shortage', shortage],
          ['Surplus', surplus],
          ['Unlisted', unlisted],
        ];

  const safeClient = sanitizeFileSegment(storeName || 'Comparison') || 'Comparison';
  downloadMultiSheetWorkbook({
    filename: `Elite_Comparison_${safeClient}_${new Date().toISOString().slice(0, 10)}.xlsx`,
    sheets: [
      {
        sheetName: locale === 'ar' ? 'مقارنة الجرد' : 'Comparison',
        rows: sheetRows,
        textColumnIndices: [2],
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
