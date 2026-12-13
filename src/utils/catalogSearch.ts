import { CatalogItem } from '../types/stocktaking';

export function searchCatalogInMemory(
  items: CatalogItem[],
  query: string,
  limit?: number
): CatalogItem[] {
  const q = query.trim().toLowerCase();
  const hasLimit = typeof limit === 'number' && limit > 0;
  if (!q) return hasLimit ? items.slice(0, limit) : items;

  const tokens = q.split(/\s+/).filter(Boolean);
  const matches: CatalogItem[] = [];

  for (const item of items) {
    const haystack = `${item.barcode} ${item.gtin14 ?? ''} ${item.nameAr} ${item.nameEn} ${item.shelf ?? ''} ${item.category}`.toLowerCase();
    const ok = tokens.every((tok) => haystack.includes(tok));
    if (ok) {
      matches.push(item);
      if (hasLimit && matches.length >= limit) break;
    }
  }

  return matches;
}
