import * as XLSX from 'xlsx';
import { Locale } from '../types/stocktaking';

export function sanitizeFileSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_');
}

export function unwrapCellText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    return Number.isInteger(raw) ? raw.toFixed(0) : String(raw);
  }
  const trimmed = String(raw).trim();
  const formulaMatch = /^="?(.*?)"?$/.exec(trimmed);
  return formulaMatch ? formulaMatch[1].trim() : trimmed;
}

export function parseArabicOrEnglishNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const str = unwrapCellText(raw);
  if (!str) return NaN;
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const normalized = str
    .replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)))
    .replace(/,/g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function normalizeHeaderCell(cell: unknown): string {
  return unwrapCellText(cell).toLowerCase().replace(/[\s_-]+/g, ' ');
}

function decodeTextWithArabicFallback(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1256').decode(bytes);
  }
}

export async function parseSpreadsheetFile(file: File): Promise<unknown[][]> {
  const buffer = await file.arrayBuffer();
  const isCsvLike = /\.(csv|tsv|txt)$/i.test(file.name);

  let rows: unknown[][] = [];
  if (isCsvLike) {
    const rawText = decodeTextWithArabicFallback(buffer);
    const text = rawText
      .replace(/^\uFEFF/, '')
      .replace(/^sep=[^\r\n]*(?:\r?\n|$)/i, '');
    const workbook = XLSX.read(text, { type: 'string', raw: true });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    if (firstSheet) {
      rows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: '',
        raw: true,
      });
    }
  } else {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    if (firstSheet) {
      rows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        defval: '',
        raw: true,
      });
    }
  }

  return rows.filter(
    (r) => Array.isArray(r) && r.some((cell) => unwrapCellText(cell) !== '')
  );
}

export interface SheetDefinition {
  sheetName: string;
  rows: Array<Array<string | number>>;
  textColumnIndices?: number[];
}

function buildWorksheetFromDefinition({
  rows,
  textColumnIndices = [],
  rtl = true,
}: {
  rows: Array<Array<string | number>>;
  textColumnIndices?: number[];
  rtl?: boolean;
}): XLSX.WorkSheet {
  const textColSet = new Set(textColumnIndices);

  const normalizedRows = rows.map((row, rowIdx) =>
    row.map((cell, colIdx) => {
      if (rowIdx > 0 && textColSet.has(colIdx)) {
        return cell === null || cell === undefined ? '' : String(cell);
      }
      return cell ?? '';
    })
  );

  const worksheet = XLSX.utils.aoa_to_sheet(normalizedRows);

  // Force text cell type ('s') and '@' number format on barcode columns
  for (let rowIdx = 1; rowIdx < normalizedRows.length; rowIdx += 1) {
    for (const colIdx of textColSet) {
      const addr = XLSX.utils.encode_cell({ r: rowIdx, c: colIdx });
      const existing = worksheet[addr];
      const textVal = String(normalizedRows[rowIdx][colIdx] ?? '');
      if (existing) {
        existing.t = 's';
        existing.v = textVal;
        existing.z = '@';
        delete existing.w;
      } else {
        worksheet[addr] = { t: 's', v: textVal, z: '@' };
      }
    }
  }

  const colCount = normalizedRows.reduce((max, r) => Math.max(max, r.length), 0);
  const colWidths: XLSX.ColInfo[] = [];
  for (let c = 0; c < colCount; c += 1) {
    let maxLen = 10;
    for (let r = 0; r < normalizedRows.length; r += 1) {
      const val = String(normalizedRows[r][c] ?? '');
      const hasArabic = /[\u0600-\u06FF]/.test(val);
      const effectiveLen = hasArabic ? Math.ceil(val.length * 1.2) : val.length;
      if (effectiveLen > maxLen) {
        maxLen = effectiveLen;
      }
    }
    const minTextWidth = textColSet.has(c) ? 18 : 12;
    colWidths.push({ wch: Math.min(52, Math.max(minTextWidth, maxLen + 4)) });
  }
  worksheet['!cols'] = colWidths;

  if (rtl) {
    worksheet['!views'] = [{ rightToLeft: true }];
  }

  return worksheet;
}

export interface DownloadWorkbookOptions {
  filename: string;
  sheetName: string;
  rows: Array<Array<string | number>>;
  textColumnIndices?: number[];
  rtl?: boolean;
}

export function downloadExcelWorkbook({
  filename,
  sheetName,
  rows,
  textColumnIndices = [],
  rtl = true,
}: DownloadWorkbookOptions): void {
  downloadMultiSheetWorkbook({
    filename,
    sheets: [{ sheetName, rows, textColumnIndices }],
    rtl,
  });
}

export function downloadMultiSheetWorkbook({
  filename,
  sheets,
  rtl = true,
}: {
  filename: string;
  sheets: SheetDefinition[];
  rtl?: boolean;
}): void {
  const workbook = XLSX.utils.book_new();
  if (rtl) {
    workbook.Workbook = { Views: [{ RTL: true }] };
  }

  sheets.forEach((sheetDef, idx) => {
    const ws = buildWorksheetFromDefinition({
      rows: sheetDef.rows,
      textColumnIndices: sheetDef.textColumnIndices,
      rtl,
    });
    const safeName =
      sheetDef.sheetName.replace(/[\\/?*[\]:]+/g, ' ').trim().slice(0, 31) ||
      `Sheet${idx + 1}`;
    XLSX.utils.book_append_sheet(workbook, ws, safeName);
  });

  const arrayBuffer = XLSX.write(workbook, {
    bookType: 'xlsx',
    type: 'array',
    compression: true,
  });
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatExportTimestamp(timestampMs: number, locale: Locale): string {
  return new Date(timestampMs).toLocaleString(locale === 'ar' ? 'ar-JO' : 'en-US');
}
