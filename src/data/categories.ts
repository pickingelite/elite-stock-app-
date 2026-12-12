import { Locale, ProductCategory } from '../types/stocktaking';

export const BUILTIN_CATEGORIES: ProductCategory[] = [
  { id: 'pharmacy', nameAr: 'أدوية', nameEn: 'Pharmacy', isBuiltin: true },
  { id: 'grocery', nameAr: 'بقالة ومواد غذائية', nameEn: 'Grocery & Food', isBuiltin: true },
  { id: 'beverages', nameAr: 'مشروبات', nameEn: 'Beverages', isBuiltin: true },
  { id: 'dairy', nameAr: 'ألبان ومبردات', nameEn: 'Dairy & Chilled', isBuiltin: true },
  { id: 'cosmetics', nameAr: 'تجميل وعناية', nameEn: 'Personal Care', isBuiltin: true },
  { id: 'electronics', nameAr: 'إلكترونيات', nameEn: 'Electronics', isBuiltin: true },
  { id: 'stationery', nameAr: 'قرطاسية', nameEn: 'Stationery', isBuiltin: true },
  { id: 'other', nameAr: 'أخرى', nameEn: 'Other', isBuiltin: true },
];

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
      c.id === clean ||
      c.nameAr.toLowerCase() === clean.toLowerCase() ||
      c.nameEn.toLowerCase() === clean.toLowerCase()
  );
  if (match) {
    return locale === 'ar' ? match.nameAr : match.nameEn;
  }
  return clean;
}
