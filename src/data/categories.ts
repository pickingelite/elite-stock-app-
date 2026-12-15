import { Locale, ProductCategory } from '../types/stocktaking';

export const AVIATION_CORE_CATEGORIES: ProductCategory[] = [
  { id: 'expendables', nameAr: 'Expendables (مستهلكات طيران)', nameEn: 'Expendables', isBuiltin: true },
  { id: 'rotables', nameAr: 'Rotables (قطع دوارة)', nameEn: 'Rotables', isBuiltin: true },
  { id: 'consumables', nameAr: 'Consumables (مواد استهلاكية)', nameEn: 'Consumables', isBuiltin: true },
  { id: 'tools', nameAr: 'Tools (عدد وأدوات)', nameEn: 'Tools', isBuiltin: true },
];

export const BUILTIN_CATEGORIES: ProductCategory[] = [
  ...AVIATION_CORE_CATEGORIES,
  { id: 'pharmacy', nameAr: 'أدوية', nameEn: 'Pharmacy', isBuiltin: true },
  { id: 'grocery', nameAr: 'بقالة ومواد غذائية', nameEn: 'Grocery & Food', isBuiltin: true },
  { id: 'beverages', nameAr: 'مشروبات', nameEn: 'Beverages', isBuiltin: true },
  { id: 'dairy', nameAr: 'ألبان ومبردات', nameEn: 'Dairy & Chilled', isBuiltin: true },
  { id: 'cosmetics', nameAr: 'تجميل وعناية', nameEn: 'Personal Care', isBuiltin: true },
  { id: 'electronics', nameAr: 'إلكترونيات', nameEn: 'Electronics', isBuiltin: true },
  { id: 'stationery', nameAr: 'قرطاسية', nameEn: 'Stationery', isBuiltin: true },
  { id: 'other', nameAr: 'أخرى', nameEn: 'Other', isBuiltin: true },
];

export function normalizeAviationCategoryLabel(raw: string | undefined | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  if (/^expend|\bexpendables?\b|مستهلكات طيران/.test(lower) || lower === 'exp') return 'Expendables';
  if (/^rotab|\brotable?s?\b|قطع دوارة/.test(lower) || lower === 'rot') return 'Rotables';
  if (/^consum|\bconsumables?\b|مواد استهلاكية/.test(lower) || lower === 'con') return 'Consumables';
  if (/^tool|\btools?\b|عدد وأدوات/.test(lower) || lower === 'tl') return 'Tools';
  return clean;
}

export function normalizeAviationCategoryId(raw: string | undefined | null): string {
  const label = normalizeAviationCategoryLabel(raw);
  if (!label) return 'other';
  const lower = label.toLowerCase();
  const hit = BUILTIN_CATEGORIES.find(
    (c) =>
      c.id.toLowerCase() === lower ||
      c.nameEn.toLowerCase() === lower ||
      c.nameAr.toLowerCase() === lower
  );
  return hit ? hit.id : label;
}

export function getCategoryLabel(
  categoryId: string,
  categories: ProductCategory[],
  locale: Locale
): string {
  const clean = (categoryId || '').trim();
  if (!clean) {
    return locale === 'ar' ? 'أخرى' : 'Other';
  }
  const match = categories.find(
    (c) =>
      c.id.toLowerCase() === clean.toLowerCase() ||
      c.nameAr.toLowerCase() === clean.toLowerCase() ||
      c.nameEn.toLowerCase() === clean.toLowerCase()
  );
  if (match) {
    return locale === 'ar' ? match.nameAr : match.nameEn;
  }
  return clean;
}
