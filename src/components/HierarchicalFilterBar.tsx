import { useMemo } from 'react';
import { Layers, RotateCcw } from 'lucide-react';
import { StocktakingStrings } from '../data/stocktakingStrings';
import { Locale } from '../types/stocktaking';
import {
  buildCascadingHierarchyOptions,
  EMPTY_HIERARCHY_FILTER,
  HierarchyFilterState,
  HierarchySourceItem,
} from '../utils/hierarchy';

interface HierarchicalFilterBarProps {
  locale: Locale;
  strings: StocktakingStrings;
  items: HierarchySourceItem[];
  value: HierarchyFilterState;
  onChange: (next: HierarchyFilterState) => void;
  compact?: boolean;
}

export function HierarchicalFilterBar({
  locale,
  strings,
  items,
  value,
  onChange,
  compact = false,
}: HierarchicalFilterBarProps) {
  const hr = strings.hierarchy;

  const {
    level1Categories,
    level2Locations,
    level3TraxLocations,
    level4Bins,
  } = useMemo(
    () => buildCascadingHierarchyOptions(items, value, locale),
    [items, value, locale]
  );

  const hasActiveFilter =
    value.actualCategory !== 'ALL' ||
    value.actualLocation !== 'ALL' ||
    value.traxLocation !== 'ALL' ||
    value.bin !== 'ALL';

  const totalCount = items.length;

  return (
    <div
      className={`rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-950/70 ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 sm:p-4 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-neutral-900 dark:text-white">
          <Layers className="w-4 h-4 text-[#F75D08] shrink-0" aria-hidden="true" />
          <span>{hr.title}</span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300">
            {totalCount.toLocaleString('en-US')}
          </span>
        </div>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={() => onChange(EMPTY_HIERARCHY_FILTER)}
            className="min-h-[30px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[11px] font-bold text-neutral-700 dark:text-neutral-200 hover:border-[#F75D08] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-[#F75D08]" aria-hidden="true" />
            <span>{hr.resetBtn}</span>
          </button>
        )}
      </div>

      {/* Level 1 Quick Category Chips (Expendables, Rotables, Consumables, Tools + any extras) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() =>
            onChange({
              actualCategory: 'ALL',
              actualLocation: 'ALL',
              traxLocation: 'ALL',
              bin: 'ALL',
            })
          }
          className={`min-h-[34px] px-3 inline-flex items-center gap-1.5 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
            value.actualCategory === 'ALL'
              ? 'bg-[#F75D08] text-white border-[#F75D08]'
              : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-[#F75D08]'
          }`}
        >
          <span>{hr.allOption}</span>
          <span className="font-mono text-[11px] opacity-85">
            ({totalCount.toLocaleString('en-US')})
          </span>
        </button>

        {level1Categories.map((opt) => {
          const active = value.actualCategory.toLowerCase() === opt.value.toLowerCase();
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() =>
                onChange({
                  actualCategory: active ? 'ALL' : opt.value,
                  actualLocation: 'ALL',
                  traxLocation: 'ALL',
                  bin: 'ALL',
                })
              }
              className={`min-h-[34px] px-3 inline-flex items-center gap-1.5 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#F75D08] text-white border-[#F75D08]'
                  : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-[#F75D08]'
              }`}
            >
              <span>{opt.label}</span>
              <span className="font-mono text-[11px] opacity-85">
                ({opt.count.toLocaleString('en-US')})
              </span>
            </button>
          );
        })}
      </div>

      {/* Cascading 4-Level Selectors */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        <div>
          <label className="block text-[11px] font-bold text-neutral-500 dark:text-neutral-400 mb-1">
            {hr.level1Label}
          </label>
          <select
            value={value.actualCategory}
            onChange={(e) =>
              onChange({
                actualCategory: e.target.value,
                actualLocation: 'ALL',
                traxLocation: 'ALL',
                bin: 'ALL',
              })
            }
            className="w-full min-h-[38px] px-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold"
          >
            <option value="ALL">
              {hr.allOption} ({totalCount.toLocaleString('en-US')})
            </option>
            {level1Categories.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} ({opt.count.toLocaleString('en-US')})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-neutral-500 dark:text-neutral-400 mb-1">
            {hr.level2Label}
          </label>
          <select
            value={value.actualLocation}
            onChange={(e) =>
              onChange({
                ...value,
                actualLocation: e.target.value,
                traxLocation: 'ALL',
                bin: 'ALL',
              })
            }
            className="w-full min-h-[38px] px-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold"
          >
            <option value="ALL">
              {hr.allOption} ({level2Locations.reduce((s, o) => s + o.count, 0).toLocaleString('en-US')})
            </option>
            {level2Locations.map((opt) => (
              <option key={opt.value || '__empty_loc__'} value={opt.value}>
                {opt.label} ({opt.count.toLocaleString('en-US')})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-neutral-500 dark:text-neutral-400 mb-1">
            {hr.level3Label}
          </label>
          <select
            value={value.traxLocation}
            onChange={(e) =>
              onChange({
                ...value,
                traxLocation: e.target.value,
                bin: 'ALL',
              })
            }
            className="w-full min-h-[38px] px-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold"
          >
            <option value="ALL">
              {hr.allOption} ({level3TraxLocations.reduce((s, o) => s + o.count, 0).toLocaleString('en-US')})
            </option>
            {level3TraxLocations.map((opt) => (
              <option key={opt.value || '__empty_trax__'} value={opt.value}>
                {opt.label} ({opt.count.toLocaleString('en-US')})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-neutral-500 dark:text-neutral-400 mb-1">
            {hr.level4Label}
          </label>
          <select
            value={value.bin}
            onChange={(e) =>
              onChange({
                ...value,
                bin: e.target.value,
              })
            }
            className="w-full min-h-[38px] px-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold"
          >
            <option value="ALL">
              {hr.allOption} ({level4Bins.reduce((s, o) => s + o.count, 0).toLocaleString('en-US')})
            </option>
            {level4Bins.map((opt) => (
              <option key={opt.value || '__empty_bin__'} value={opt.value}>
                {opt.label} ({opt.count.toLocaleString('en-US')})
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
