import * as XLSX from 'xlsx';
import { Locale } from '../types/stocktaking';

export function sanitizeFileSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_');
}

/**
 * Expands positive scientific notation (e.g. "5.000167079012E+12" or "1.23e+21")
 * into a full plain digit string without "E+".
 */
export function expandScientificNotation(raw: string): string {
  const match = /^([+-]?)(\d+)(?:[.,](\d+))?[eE]\+(\d+)$/.exec(raw.trim());
  if (!match) return raw;

  const sign = match[1] === '-' ? '-' : '';
  const intPart = match[2];
  const fracPart = match[3] || '';
  const exponent = Number.parseInt(match[4], 10);
  if (!Number.isFinite(exponent) || exponent < 0 || exponent > 60) {
    return raw;
  }

  const combined = intPart + fracPart;
  const decimalPos = intPart.length + exponent;
  if (decimalPos >= combined.length) {
    return sign + combined + '0'.repeat(decimalPos - combined.length);
  }
  return sign + combined.slice(0, decimalPos) + '.' + combined.slice(decimalPos);
}

export function unwrapCellText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    if (Math.abs(raw) < 1e21 && Number.isInteger(raw)) {
      return raw.toFixed(0);
    }
    return expandScientificNotation(String(raw));
  }
  const trimmed = String(raw)
    .replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '')
    .trim();
  const formulaMatch = /^="?(.*?)"?$/.exec(trimmed);
  return (formulaMatch ? formulaMatch[1] : trimmed).trim();
}

/**
 * Always preserves barcodes as full non-scientific Text.
 * Handles JS numbers, Excel ="..." formulas, leading zeros, and E+ strings.
 */
export function unwrapBarcodeText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    if (Math.abs(raw) < 1e21 && Number.isInteger(raw)) {
      return raw.toFixed(0);
    }
    return expandScientificNotation(String(raw));
  }
  const text = unwrapCellText(raw);
  if (!text) return '';
  if (/^\d+(?:[.,]\d+)?[eE]\+\d+$/.test(text)) {
    return expandScientificNotation(text).replace(/\.\d+$/, '');
  }
  return text;
}

export function parseArabicOrEnglishNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const str = unwrapCellText(raw);
  if (!str) return NaN;

  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  const normalized = str
    .replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(persianDigits.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/[,،٬\s\u00a0]/g, '');

  if (!normalized) return NaN;
  const direct = Number(normalized);
  if (Number.isFinite(direct)) return direct;

  const numToken = /^-?\d+(?:\.\d+)?/.exec(normalized);
  if (numToken) {
    const parsed = Number(numToken[0]);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return NaN;
}

export function normalizeHeaderCell(cell: unknown): string {
  return unwrapCellText(cell)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[()[\]{}<>\/|\\_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

function extractSheetRowsPreservingText(sheet: XLSX.WorkSheet): unknown[][] {
  const ref = sheet['!ref'];
  if (!ref) {
    return XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: true,
    });
  }

  const range = XLSX.utils.decode_range(ref);
  const rows: unknown[][] = [];

  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const row: unknown[] = [];
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      if (!cell) {
        row.push('');
        continue;
      }

      if (cell.t === 's') {
        row.push(cell.v !== undefined ? String(cell.v) : cell.w || '');
      } else if (cell.t === 'n' && typeof cell.v === 'number') {
        const fmt = typeof cell.z === 'string' ? cell.z.trim() : '';
        if (fmt && /^0+$/.test(fmt) && Number.isInteger(cell.v) && cell.v >= 0) {
          row.push(cell.v.toFixed(0).padStart(fmt.length, '0'));
        } else if (
          typeof cell.w === 'string' &&
          /^0\d+$/.test(cell.w.trim()) &&
          !/[eE]/.test(cell.w)
        ) {
          row.push(cell.w.trim());
        } else {
          row.push(cell.v);
        }
      } else {
        row.push(cell.v !== undefined ? cell.v : cell.w || '');
      }
    }
    rows.push(row);
  }

  return rows;
}

function scoreWorksheetCandidate(sheetName: string, sheet: XLSX.WorkSheet): number {
  const ref = sheet['!ref'];
  if (!ref) return 0;
  const range = XLSX.utils.decode_range(ref);
  const rowCount = Math.max(0, range.e.r - range.s.r + 1);
  const colCount = Math.max(0, range.e.c - range.s.c + 1);
  if (rowCount === 0 || colCount === 0) return 0;

  // Inspect the first 12 rows for known inventory / Trax header tokens
  let headerBonus = 0;
  const maxScanR = Math.min(range.e.r, range.s.r + 11);
  const maxScanC = Math.min(range.e.c, range.s.c + 24);
  for (let r = range.s.r; r <= maxScanR; r += 1) {
    let rowHits = 0;
    for (let c = range.s.c; c <= maxScanC; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      if (!cell) continue;
      const h = normalizeHeaderCell(cell.v !== undefined ? cell.v : cell.w || '');
      if (!h) continue;
      if (/actual\s*categ/.test(h)) rowHits += 4;
      else if (/actual\s*loc/.test(h)) rowHits += 4;
      else if (/trax\s*loc/.test(h)) rowHits += 4;
      else if (/trax\s*cat/.test(h)) rowHits += 3;
      else if (/batch\s*barcod|barcod|barcode|باركود/.test(h)) rowHits += 3;
      else if (/^(bin|pn|sn|description|all qty)$/.test(h)) rowHits += 2;
    }
    if (rowHits > headerBonus) headerBonus = rowHits;
  }

  const sheet1TieBreaker = sheetName.trim().toLowerCase() === 'sheet1' ? 50 : 0;
  return headerBonus * 100000 + rowCount * 10 + colCount + sheet1TieBreaker;
}

function selectBestInventorySheet(workbook: XLSX.WorkBook): XLSX.WorkSheet | null {
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) return null;
  if (workbook.SheetNames.length === 1) {
    return workbook.Sheets[workbook.SheetNames[0]] || null;
  }

  let bestName = workbook.SheetNames[0];
  let bestScore = -1;
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const score = scoreWorksheetCandidate(name, sheet);
    if (score > bestScore) {
      bestScore = score;
      bestName = name;
    }
  }
  return workbook.Sheets[bestName] || null;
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
    const bestSheet = selectBestInventorySheet(workbook);
    if (bestSheet) {
      rows = extractSheetRowsPreservingText(bestSheet);
    }
  } else {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const bestSheet = selectBestInventorySheet(workbook);
    if (bestSheet) {
      rows = extractSheetRowsPreservingText(bestSheet);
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
        return cell === null || cell === undefined ? '' : unwrapBarcodeText(cell);
      }
      return cell ?? '';
    })
  );

  const worksheet = XLSX.utils.aoa_to_sheet(normalizedRows);

  // Force Text ('s' + '@') on barcode columns, and true numeric ('n') on number cells
  for (let rowIdx = 1; rowIdx < normalizedRows.length; rowIdx += 1) {
    const row = normalizedRows[rowIdx];
    for (let colIdx = 0; colIdx < row.length; colIdx += 1) {
      const addr = XLSX.utils.encode_cell({ r: rowIdx, c: colIdx });
      const rawCell = row[colIdx];

      if (textColSet.has(colIdx)) {
        const textVal = rawCell === null || rawCell === undefined ? '' : String(rawCell);
        worksheet[addr] = { t: 's', v: textVal, z: '@' };
      } else if (typeof rawCell === 'number' && Number.isFinite(rawCell)) {
        worksheet[addr] = {
          t: 'n',
          v: rawCell,
          z: Number.isInteger(rawCell) ? '0' : '0.##',
        };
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
    const minTextWidth = textColSet.has(c) ? 20 : 14;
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
