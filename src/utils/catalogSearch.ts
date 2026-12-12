import { CatalogItem } from '../types/stocktaking';

export function searchCatalogInMemory(
  items: CatalogItem[],
  query: string,
  limit = 60
): CatalogItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, limit);

  const tokens = q.split(/\s+/).filter(Boolean);
  const matches: CatalogItem[] = [];

  for (const item of items) {
    const haystack = `${item.barcode} ${item.gtin14 ?? ''} ${item.nameAr} ${item.nameEn} ${item.shelf ?? ''} ${item.category}`.toLowerCase();
    const ok = tokens.every((tok) => haystack.includes(tok));
    if (ok) {
      matches.push(item);
      if (matches.length >= limit) break;
    }
  }

  return matches;
}
