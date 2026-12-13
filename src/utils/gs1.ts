export interface ParsedGs1Result {
  barcode: string;
  gtin14: string;
  expiryDate: string; // YYYY-MM-DD or ''
  batchNumber: string;
  serialNumber: string;
  isGs1: boolean;
}

function formatGs1YyMmDd(yymmdd: string): string {
  if (!/^\d{6}$/.test(yymmdd)) return '';
  const yy = Number.parseInt(yymmdd.slice(0, 2), 10);
  const mm = Number.parseInt(yymmdd.slice(2, 4), 10);
  let dd = Number.parseInt(yymmdd.slice(4, 6), 10);

  if (mm < 1 || mm > 12) return '';
  const year = 2000 + yy;

  // GS1 standard: day '00' means last day of the given month
  if (dd === 0) {
    dd = new Date(year, mm, 0).getDate();
  }
  const maxDay = new Date(year, mm, 0).getDate();
  if (dd < 1 || dd > maxDay) return '';

  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export function normalizeGtinToBarcode(gtin: string): string {
  const digits = gtin.trim();
  // Strip single leading '0' on GTIN-14 to produce standard EAN-13 used in retail/pharmacy systems
  if (digits.length === 14 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export function expandBarcodeCandidates(rawCode: string): string[] {
  const clean = rawCode
    .replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '')
    .trim();
  if (!clean) return [];
  const candidates = new Set<string>([clean]);
  if (/^\d{14}$/.test(clean) && clean.startsWith('0')) {
    candidates.add(clean.slice(1));
  } else if (/^\d{13}$/.test(clean)) {
    candidates.add(`0${clean}`);
  } else if (/^\d{12}$/.test(clean)) {
    candidates.add(`0${clean}`);
    candidates.add(`00${clean}`);
  }
  if (/^0+\d{4,}$/.test(clean)) {
    const stripped = clean.replace(/^0+/, '');
    if (stripped) candidates.add(stripped);
  }
  return Array.from(candidates);
}

/**
 * Parses GS1-128 / GS1 DataMatrix barcodes (both parenthesized HRI format and raw FNC1 / unbracketed AI strings)
 * extracting GTIN (01), Expiry Date (17 / 15), Batch/Lot (10), and Serial (21) regardless of AI ordering.
 */
export function parseGs1Barcode(rawInput: string): ParsedGs1Result {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      barcode: '',
      gtin14: '',
      expiryDate: '',
      batchNumber: '',
      serialNumber: '',
      isGs1: false,
    };
  }

  // Strip common scanner AIM symbology prefixes (]d2 DataMatrix, ]C1 GS1-128, ]Q3 QR, ]e0 / ]E0 EAN)
  // and normalize textual <GS> tokens some Android PDAs inject instead of ASCII 29 (\u001d)
  const cleaned = trimmed
    .replace(/^\](d2|C1|Q3|e0|E0)/i, '')
    .replace(/<GS>|\[GS\]|\{GS\}/gi, '\u001d')
    .trim();

  // 1. Parenthesized human-readable GS1 format, e.g. (01)06281001001015(17)270531(10)ABC(21)991
  if (/\((01|17|15|10|21)\)/.test(cleaned)) {
    const gtinMatch = cleaned.match(/\(01\)(\d{14})/);
    const expMatch = cleaned.match(/\(17\)(\d{6})/) || cleaned.match(/\(15\)(\d{6})/);
    const lotMatch = cleaned.match(/\(10\)([^\(\u001d]+)/);
    const serialMatch = cleaned.match(/\(21\)([^\(\u001d]+)/);

    const gtin14 = gtinMatch ? gtinMatch[1] : '';
    const barcode = gtinMatch ? normalizeGtinToBarcode(gtinMatch[1]) : cleaned;
    const expiryDate = expMatch ? formatGs1YyMmDd(expMatch[1]) : '';
    const batchNumber = lotMatch ? lotMatch[1].trim() : '';
    const serialNumber = serialMatch ? serialMatch[1].trim() : '';

    return {
      barcode,
      gtin14,
      expiryDate,
      batchNumber,
      serialNumber,
      isGs1: Boolean(gtinMatch || expMatch || lotMatch),
    };
  }

  // 2. Unbracketed raw GS1 DataMatrix / GS1-128 FNC1 stream
  // Handles flexible AI orderings such as 01+17+10, 01+21<GS>17+10, 01+10<GS>17, etc.
  if (cleaned.length > 16 && (cleaned.startsWith('01') || cleaned.includes('\u001d'))) {
    let cursor = 0;
    let gtin14 = '';
    let expiryDate = '';
    let batchNumber = '';
    let serialNumber = '';
    let parsedAnyAi = false;

    while (cursor < cleaned.length) {
      if (cleaned[cursor] === '\u001d') {
        cursor += 1;
        continue;
      }

      const ai2 = cleaned.slice(cursor, cursor + 2);
      if (ai2 === '01' && /^\d{14}/.test(cleaned.slice(cursor + 2, cursor + 16))) {
        gtin14 = cleaned.slice(cursor + 2, cursor + 16);
        parsedAnyAi = true;
        cursor += 16;
      } else if (
        (ai2 === '17' || ai2 === '15') &&
        /^\d{6}/.test(cleaned.slice(cursor + 2, cursor + 8))
      ) {
        const formatted = formatGs1YyMmDd(cleaned.slice(cursor + 2, cursor + 8));
        if (formatted && (!expiryDate || ai2 === '17')) {
          expiryDate = formatted;
        }
        parsedAnyAi = true;
        cursor += 8;
      } else if (
        (ai2 === '11' || ai2 === '13') &&
        /^\d{6}/.test(cleaned.slice(cursor + 2, cursor + 8))
      ) {
        parsedAnyAi = true;
        cursor += 8;
      } else if (ai2 === '10') {
        const gsIdx = cleaned.indexOf('\u001d', cursor + 2);
        if (gsIdx === -1) {
          batchNumber = cleaned.slice(cursor + 2).trim();
          parsedAnyAi = true;
          break;
        }
        batchNumber = cleaned.slice(cursor + 2, gsIdx).trim();
        parsedAnyAi = true;
        cursor = gsIdx + 1;
      } else if (ai2 === '21') {
        const gsIdx = cleaned.indexOf('\u001d', cursor + 2);
        if (gsIdx === -1) {
          serialNumber = cleaned.slice(cursor + 2).trim();
          parsedAnyAi = true;
          break;
        }
        serialNumber = cleaned.slice(cursor + 2, gsIdx).trim();
        parsedAnyAi = true;
        cursor = gsIdx + 1;
      } else {
        break;
      }
    }

    if (parsedAnyAi && gtin14) {
      return {
        barcode: normalizeGtinToBarcode(gtin14),
        gtin14,
        expiryDate,
        batchNumber,
        serialNumber,
        isGs1: true,
      };
    }
  }

  const normalized = normalizeGtinToBarcode(cleaned);
  return {
    barcode: normalized,
    gtin14: /^\d{14}$/.test(cleaned) ? cleaned : '',
    expiryDate: '',
    batchNumber: '',
    serialNumber: '',
    isGs1: false,
  };
}
