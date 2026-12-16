import { useMemo } from 'react';
import { ChevronRight, Layers, RotateCcw } from 'lucide-react';
import { Locale, TraxHierarchyFilter } from '../types/stocktaking';

export interface HierarchicalItemLike {
  actualCategory?: string;
  category?: string;
  actualLocation?: string;
  traxLocation?: string;
  shelf?: string;
}

export const EMPTY_TRAX_HIERARCHY_FILTER: TraxHierarchyFilter = {
  actualLocation: '',
  traxLocation: '',
  bin: '',
};

export function matchesTraxHierarchy(
  item: HierarchicalItemLike,
  filter: TraxHierarchyFilter
): boolean {
  if (filter.actualLocation) {
    if ((item.actualLocation || '').trim() !== filter.actualLocation) return false;
  }
  if (filter.traxLocation) {
    if ((item.traxLocation || '').trim() !== filter.traxLocation) return false;
  }
  if (filter.bin) {
    if ((item.shelf || '').trim() !== filter.bin) return false;
  }
  return true;
}

interface HierarchicalFilterBarProps {
  items: HierarchicalItemLike[];
  value: TraxHierarchyFilter;
  onChange: (next: TraxHierarchyFilter) => void;
  locale: Locale;
  titleAr?: string;
  titleEn?: string;
}

function countSortedOptions(values: string[]): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>();
  for (const raw of values) {
    const v = raw.trim();
    if (!v) continue;
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => a.value.localeCompare(b.value));
}

export function HierarchicalFilterBar({
  items,
  value,
  onChange,
  locale,
  titleAr = 'التصفية الهرمية (Actual Location ➔ Trax location ➔ bin)',
  titleEn = 'Hierarchical Filter (Actual Location ➔ Trax location ➔ bin)',
}: HierarchicalFilterBarProps) {
  const locationOptions = useMemo(
    () => countSortedOptions(items.map((it) => it.actualLocation || '')),
    [items]
  );

  const level1Items = useMemo(
    () =>
      value.actualLocation
        ? items.filter((it) => (it.actualLocation || '').trim() === value.actualLocation)
        : items,
    [items, value.actualLocation]
  );

  const traxLocationOptions = useMemo(
    () => countSortedOptions(level1Items.map((it) => it.traxLocation || '')),
    [level1Items]
  );

  const level2Items = useMemo(
    () =>
      value.traxLocation
        ? level1Items.filter((it) => (it.traxLocation || '').trim() === value.traxLocation)
        : level1Items,
    [level1Items, value.traxLocation]
  );

  const binOptions = useMemo(
    () => countSortedOptions(level2Items.map((it) => it.shelf || '')),
    [level2Items]
  );

  const hasAnyHierarchyData =
    locationOptions.length > 0 ||
    traxLocationOptions.length > 0 ||
    binOptions.length > 0;

  if (!hasAnyHierarchyData) return null;

  const hasSelection = Boolean(
    value.actualLocation || value.traxLocation || value.bin
  );

  const breadcrumbParts = [
    value.actualLocation,
    value.traxLocation,
    value.bin,
  ].filter(Boolean);

  return (
    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-950/60 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-neutral-800 dark:text-neutral-200">
          <Layers className="w-4 h-4 text-[#F75D08] shrink-0" aria-hidden="true" />
          <span>{locale === 'ar' ? titleAr : titleEn}</span>
        </div>

        {hasSelection && (
          <button
            type="button"
            onClick={() => onChange(EMPTY_TRAX_HIERARCHY_FILTER)}
            className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] text-[11px] font-bold cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-[#F75D08]" aria-hidden="true" />
            <span>{locale === 'ar' ? 'إعادة ضبط المسار' : 'Reset Hierarchy'}</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {/* Level 1: Actual Location */}
        <div className="space-y-1">
          <label className="block text-[11px] font-extrabold text-neutral-600 dark:text-neutral-400">
            1. Actual Location
          </label>
          <select
            dir="ltr"
            value={value.actualLocation}
            onChange={(e) =>
              onChange({
                actualLocation: e.target.value,
                traxLocation: '',
                bin: '',
              })
            }
            className="w-full min-h-[38px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold focus:outline-none focus:border-[#F75D08]"
          >
            <option value="">
              {locale === 'ar'
                ? `الكل (${locationOptions.length})`
                : `All Locations (${locationOptions.length})`}
            </option>
            {locationOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value} ({opt.count.toLocaleString('en-US')})
              </option>
            ))}
          </select>
        </div>

        {/* Level 2: Trax location */}
        <div className="space-y-1">
          <label className="block text-[11px] font-extrabold text-neutral-600 dark:text-neutral-400">
            2. Trax location
          </label>
          <select
            dir="ltr"
            value={value.traxLocation}
            disabled={traxLocationOptions.length === 0}
            onChange={(e) =>
              onChange({
                ...value,
                traxLocation: e.target.value,
                bin: '',
              })
            }
            className="w-full min-h-[38px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold focus:outline-none focus:border-[#F75D08] disabled:opacity-50"
          >
            <option value="">
              {locale === 'ar'
                ? `الكل (${traxLocationOptions.length})`
                : `All Trax Locations (${traxLocationOptions.length})`}
            </option>
            {traxLocationOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value} ({opt.count.toLocaleString('en-US')})
              </option>
            ))}
          </select>
        </div>

        {/* Level 3: bin */}
        <div className="space-y-1">
          <label className="block text-[11px] font-extrabold text-neutral-600 dark:text-neutral-400">
            3. bin
          </label>
          <select
            dir="ltr"
            value={value.bin}
            disabled={binOptions.length === 0}
            onChange={(e) =>
              onChange({
                ...value,
                bin: e.target.value,
              })
            }
            className="w-full min-h-[38px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold focus:outline-none focus:border-[#F75D08] disabled:opacity-50"
          >
            <option value="">
              {locale === 'ar'
                ? `الكل (${binOptions.length})`
                : `All Bins (${binOptions.length})`}
            </option>
            {binOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value} ({opt.count.toLocaleString('en-US')})
              </option>
            ))}
          </select>
        </div>
      </div>

      {breadcrumbParts.length > 0 && (
        <div
          dir="ltr"
          className="flex flex-wrap items-center gap-1 pt-1 text-[11px] font-bold text-[#F75D08]"
        >
          {breadcrumbParts.map((part, idx) => (
            <span key={`${part}-${idx}`} className="inline-flex items-center gap-1">
              {idx > 0 && <ChevronRight className="w-3 h-3 text-neutral-400" aria-hidden="true" />}
              <span className="px-2 py-0.5 rounded-md bg-white dark:bg-neutral-900 border border-[#F75D08]/30 text-neutral-800 dark:text-neutral-200">
                {part}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
