import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  Layers,
  MapPin,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Locale } from '../types/stocktaking';
import {
  buildHierarchyIndex,
  compactHierarchyScopes,
  formatHierarchyScopeTag,
  HierarchyNodeOption,
  isScopeCoveredByAny,
  isScopeCoveredByToken,
  isScopeDirectlySelected,
  makeBinToken,
  makeLocationToken,
  makeTraxToken,
} from '../utils/hierarchyScope';
import { HierarchicalItemLike } from './HierarchicalFilterBar';

interface HierarchicalLocationSelectorProps {
  items: HierarchicalItemLike[];
  value: string[];
  onChange: (next: string[]) => void;
  locale: Locale;
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

const LEVEL_BADGE_STYLES: Record<string, string> = {
  location:
    'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800/80',
  trax:
    'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/80',
  bin:
    'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700',
  legacy:
    'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700',
};

export function HierarchicalLocationSelector({
  items,
  value,
  onChange,
  locale,
}: HierarchicalLocationSelectorProps) {
  const index = useMemo(() => buildHierarchyIndex(items), [items]);

  const [searchQuery, setSearchQuery] = useState('');
  const [focusedLoc, setFocusedLoc] = useState<string>('');
  const [focusedTrax, setFocusedTrax] = useState<string>('');

  // Auto-focus first location so Level 2/3 immediately show real options
  useEffect(() => {
    if (index.locations.length === 0) {
      setFocusedLoc('');
      setFocusedTrax('');
      return;
    }
    if (
      !focusedLoc ||
      !index.locations.some((l) => norm(l.actualLocation) === norm(focusedLoc))
    ) {
      setFocusedLoc(index.locations[0].actualLocation);
      setFocusedTrax('');
    }
  }, [index.locations, focusedLoc]);

  const level2Options = useMemo(() => {
    if (!focusedLoc) return [];
    return index.traxByLoc.get(norm(focusedLoc)) || [];
  }, [index.traxByLoc, focusedLoc]);

  // Keep focusedTrax aligned with current focusedLoc
  useEffect(() => {
    if (level2Options.length === 0) {
      setFocusedTrax('');
      return;
    }
    if (
      !focusedTrax ||
      !level2Options.some((t) => norm(t.traxLocation) === norm(focusedTrax))
    ) {
      setFocusedTrax(level2Options[0].traxLocation);
    }
  }, [level2Options, focusedTrax]);

  const level3Options = useMemo(() => {
    if (!focusedLoc) return [];
    const direct =
      index.binsByLocTrax.get(`${norm(focusedLoc)}|${norm(focusedTrax)}`) || [];
    if (direct.length > 0) return direct;
    return index.binsByLocTrax.get(`${norm(focusedLoc)}|`) || [];
  }, [index.binsByLocTrax, focusedLoc, focusedTrax]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return index.allNodes
      .filter((node) => {
        return (
          node.label.toLowerCase().includes(q) ||
          node.actualLocation.toLowerCase().includes(q) ||
          node.traxLocation.toLowerCase().includes(q) ||
          node.bin.toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [index.allNodes, searchQuery]);

  /**
   * Toggles a node cleanly:
   * For bins ('bin'), selection is completely independent per bin box.
   */
  const toggleNode = (node: HierarchyNodeOption) => {
    if (node.level === 'bin') {
      // Independent bin selection
      const binTok = makeBinToken(node.actualLocation, node.traxLocation, node.bin);
      const isSelected = value.some((sel) => norm(sel) === norm(binTok) || norm(sel) === norm(node.token));
      if (isSelected) {
        onChange(value.filter((t) => norm(t) !== norm(binTok) && norm(t) !== norm(node.token)));
      } else {
        onChange(compactHierarchyScopes([...value, binTok]));
      }
      return;
    }

    if (isScopeDirectlySelected(node.token, value)) {
      onChange(value.filter((t) => norm(t) !== norm(node.token)));
      return;
    }

    const coveringAncestor = value.find(
      (sel) => norm(sel) !== norm(node.token) && isScopeCoveredByToken(node.token, sel)
    );

    if (coveringAncestor) {
      let next = value.filter((t) => norm(t) !== norm(coveringAncestor));
      const locTok = makeLocationToken(node.actualLocation);
      const traxTok = node.traxLocation
        ? makeTraxToken(node.actualLocation, node.traxLocation)
        : '';

      if (norm(coveringAncestor) === norm(locTok)) {
        const siblingTrax = index.traxByLoc.get(norm(node.actualLocation)) || [];
        if (node.level === 'trax') {
          next.push(
            ...siblingTrax
              .filter((t) => norm(t.token) !== norm(node.token))
              .map((t) => t.token)
          );
        }
      } else if (traxTok && norm(coveringAncestor) === norm(traxTok)) {
        const siblingBins =
          index.binsByLocTrax.get(
            `${norm(node.actualLocation)}|${norm(node.traxLocation)}`
          ) || [];
        next.push(
          ...siblingBins
            .filter((b) => norm(b.token) !== norm(node.token))
            .map((b) => b.token)
        );
      }

      onChange(compactHierarchyScopes(next));
      return;
    }

    onChange(compactHierarchyScopes([...value, node.token]));
  };

  const handleToggleSelectAllColumn = (options: HierarchyNodeOption[]) => {
    if (options.length === 0) return;
    // For bins, selecting all independent bins
    const binOptions = options.filter(o => o.level === 'bin');
    if (binOptions.length > 0) {
      const allBinsSelected = binOptions.every(o => isScopeCoveredByAny(makeBinToken(o.actualLocation, o.traxLocation, o.bin), value));
      if (allBinsSelected) {
        const binTokens = new Set(binOptions.map(o => norm(makeBinToken(o.actualLocation, o.traxLocation, o.bin))));
        onChange(value.filter(sel => !binTokens.has(norm(sel))));
      } else {
        const newBinTokens = binOptions.map(o => makeBinToken(o.actualLocation, o.traxLocation, o.bin));
        onChange(compactHierarchyScopes([...value, ...newBinTokens]));
      }
      return;
    }

    const allCovered = options.every((opt) => isScopeCoveredByAny(opt.token, value));
    if (allCovered) {
      const optTokens = new Set(options.map((o) => norm(o.token)));
      const next = value.filter((sel) => {
        if (optTokens.has(norm(sel))) return false;
        if (options.some((o) => isScopeCoveredByToken(sel, o.token))) return false;
        if (options.every((o) => isScopeCoveredByToken(o.token, sel))) return false;
        return true;
      });
      onChange(compactHierarchyScopes(next));
    } else {
      onChange(compactHierarchyScopes([...value, ...options.map((o) => o.token)]));
    }
  };

  const removeTag = (token: string) => {
    onChange(value.filter((t) => norm(t) !== norm(token)));
  };

  const renderLevelColumn = (params: {
    stepNumber: number;
    title: string;
    subtitleAr: string;
    subtitleEn: string;
    options: HierarchyNodeOption[];
    focusedValue: string;
    onFocusNode?: (node: HierarchyNodeOption) => void;
    emptyTextAr: string;
    emptyTextEn: string;
  }) => {
    const allSelected =
      params.options.length > 0 &&
      params.options.every((opt) => {
        if (opt.level === 'bin') {
          return isScopeCoveredByAny(makeBinToken(opt.actualLocation, opt.traxLocation, opt.bin), value);
        }
        return isScopeCoveredByAny(opt.token, value);
      });

    return (
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex flex-col overflow-hidden">
        <div className="px-2.5 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/90 dark:bg-neutral-950/70 flex items-center justify-between gap-1.5">
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold text-neutral-800 dark:text-neutral-100 truncate">
              {params.stepNumber}. {params.title}
            </div>
            <div className="text-[10px] text-neutral-500 truncate">
              {locale === 'ar' ? params.subtitleAr : params.subtitleEn} (
              {params.options.length})
            </div>
          </div>
          {params.options.length > 0 && (
            <button
              type="button"
              onClick={() => handleToggleSelectAllColumn(params.options)}
              className={`shrink-0 px-2 py-1 rounded-md text-[10px] font-extrabold border transition-colors cursor-pointer ${
                allSelected
                  ? 'border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30'
                  : 'border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 bg-white dark:bg-neutral-900 hover:border-[#F75D08] hover:text-[#F75D08]'
              }`}
            >
              {allSelected
                ? locale === 'ar'
                  ? 'إلغاء الكل'
                  : 'Clear'
                : locale === 'ar'
                  ? 'تحديد الكل'
                  : 'Select All'}
            </button>
          )}
        </div>

        <div className="max-h-52 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/70">
          {params.options.length === 0 ? (
            <div className="px-2.5 py-5 text-center text-[11px] text-neutral-400">
              {locale === 'ar' ? params.emptyTextAr : params.emptyTextEn}
            </div>
          ) : (
            params.options.map((opt) => {
              const binTok = opt.level === 'bin' ? makeBinToken(opt.actualLocation, opt.traxLocation, opt.bin) : '';
              const direct = opt.level === 'bin'
                ? value.some((sel) => norm(sel) === norm(binTok) || norm(sel) === norm(opt.token))
                : isScopeDirectlySelected(opt.token, value);
              const covered = opt.level === 'bin'
                ? direct
                : isScopeCoveredByAny(opt.token, value);
              const inherited = covered && !direct;
              const isFocused =
                Boolean(params.onFocusNode) &&
                norm(params.focusedValue) === norm(opt.label);

              return (
                <div
                  key={opt.token}
                  className={`flex items-center gap-1.5 px-2 py-1.5 text-xs transition-colors ${
                    isFocused
                      ? 'bg-[#F75D08]/10 dark:bg-[#F75D08]/15'
                      : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleNode(opt)}
                    aria-label={opt.label}
                    aria-pressed={covered}
                    className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors cursor-pointer ${
                      direct
                        ? 'bg-[#F75D08] border-[#F75D08] text-white'
                        : inherited
                          ? 'bg-[#F75D08]/30 border-[#F75D08] text-[#F75D08]'
                          : 'bg-white dark:bg-neutral-950 border-neutral-300 dark:border-neutral-600 hover:border-[#F75D08]'
                    }`}
                  >
                    {covered && <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />}
                  </button>

                  <button
                    type="button"
                    dir="ltr"
                    onClick={() => {
                      if (params.onFocusNode) {
                        params.onFocusNode(opt);
                      } else {
                        toggleNode(opt);
                      }
                    }}
                    className={`flex-1 min-w-0 flex items-center justify-between gap-1 text-left cursor-pointer ${
                      isFocused
                        ? 'font-extrabold text-[#F75D08]'
                        : 'font-semibold text-neutral-800 dark:text-neutral-200'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    <span className="inline-flex items-center gap-0.5 shrink-0 text-[10px] font-mono text-neutral-400">
                      <span>{opt.count}</span>
                      {params.onFocusNode && (
                        <ChevronRight
                          className={`w-3 h-3 ${
                            isFocused ? 'text-[#F75D08]' : 'text-neutral-400'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const hasData = index.allNodes.length > 0;

  return (
    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/50 p-3 space-y-2.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-neutral-800 dark:text-neutral-100">
          <Layers className="w-4 h-4 text-[#F75D08] shrink-0" aria-hidden="true" />
          <span>
            {locale === 'ar'
              ? 'الرفوف / المواقع المخصصة (اختيار هرمي مستقل لكل رف)'
              : 'Assigned Locations / Bins (Independent Bin Selector)'}
          </span>
        </div>
        {value.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="min-h-[28px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-[11px] font-bold cursor-pointer"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>{locale === 'ar' ? 'إلغاء التقييد (مسح الكل)' : 'Clear All'}</span>
          </button>
        )}
      </div>

      {/* Selected Tags / Chips */}
      {value.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-lg border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/20">
          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-900 dark:text-amber-300 me-1">
            <MapPin className="w-3.5 h-3.5 text-[#F75D08]" aria-hidden="true" />
            <span>
              {locale === 'ar'
                ? `المحدد (${value.length}):`
                : `Selected (${value.length}):`}
            </span>
          </span>
          {value.map((token) => {
            const fmt = formatHierarchyScopeTag(token, locale);
            const badgeClass =
              LEVEL_BADGE_STYLES[fmt.level] || LEVEL_BADGE_STYLES.bin;
            return (
              <span
                key={token}
                title={fmt.fullPath}
                className="inline-flex items-center gap-1 ps-1.5 pe-1 py-0.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-[11px] font-bold text-neutral-800 dark:text-neutral-100 shadow-2xs"
              >
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold border ${badgeClass}`}
                >
                  {fmt.badge}
                </span>
                <span dir="ltr" className="max-w-[200px] truncate">
                  {fmt.label}
                </span>
                <button
                  type="button"
                  onClick={() => removeTag(token)}
                  aria-label={locale === 'ar' ? `إزالة ${fmt.label}` : `Remove ${fmt.label}`}
                  className="w-4 h-4 rounded-md inline-flex items-center justify-center text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-[11px] text-neutral-500">
          {locale === 'ar'
            ? 'غير مقيّد حالياً — اترك القائمة فارغة ليرى العضو جميع المواقع، أو اختر مواقع أو رفوفاً محددة أدناه بشكل مستقل تماماً.'
            : 'Currently unrestricted — leave empty for full access, or pick specific locations, Trax locations, or independent bins below.'}
        </p>
      )}

      {!hasData ? (
        <div className="rounded-lg border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-4 text-center text-xs text-neutral-500">
          {locale === 'ar'
            ? 'لا توجد بيانات مواقع أو رفوف في الجدول حالياً. قم برفع ملف إكسل أو إضافة أصناف للكتالوج أولاً لتظهر تلقائياً هنا.'
            : 'No location or bin records found yet. Import an Excel sheet or catalog items to populate the hierarchy automatically.'}
        </div>
      ) : (
        <>
          {/* Quick Search Bar */}
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                locale === 'ar'
                  ? 'بحث سريع عن أي رف (bin) أو Trax location أو موقع لتحديده بشكل مستقل...'
                  : 'Quick search any bin, Trax location, or actual location...'
              }
              className="w-full min-h-[36px] ps-8 pe-8 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs focus:outline-none focus:border-[#F75D08]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 -translate-y-1/2 end-2 p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Search Results View vs 3-Level Cascading Selector */}
          {searchQuery.trim() ? (
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
              <div className="px-3 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950/70 flex items-center justify-between text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                <span>
                  {locale === 'ar'
                    ? `نتائج البحث (${searchResults.length})`
                    : `Search Results (${searchResults.length})`}
                </span>
                {searchResults.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleToggleSelectAllColumn(searchResults)}
                    className="px-2 py-0.5 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] hover:text-[#F75D08] text-[10px] font-extrabold cursor-pointer"
                  >
                    {searchResults.every((r) => r.level === 'bin' ? isScopeCoveredByAny(makeBinToken(r.actualLocation, r.traxLocation, r.bin), value) : isScopeCoveredByAny(r.token, value))
                      ? locale === 'ar'
                        ? 'إلغاء الكل'
                        : 'Clear Matches'
                      : locale === 'ar'
                        ? 'تحديد كل النتائج'
                        : 'Select All Matches'}
                  </button>
                )}
              </div>
              <div className="max-h-52 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/70">
                {searchResults.length === 0 ? (
                  <div className="px-3 py-5 text-center text-xs text-neutral-400">
                    {locale === 'ar'
                      ? 'لم يتم العثور على موقع أو رف مطابق.'
                      : 'No matching location or bin found.'}
                  </div>
                ) : (
                  searchResults.map((node) => {
                    const fmt = formatHierarchyScopeTag(node.token, locale);
                    const binTok = node.level === 'bin' ? makeBinToken(node.actualLocation, node.traxLocation, node.bin) : '';
                    const direct = node.level === 'bin'
                      ? value.some((sel) => norm(sel) === norm(binTok) || norm(sel) === norm(node.token))
                      : isScopeDirectlySelected(node.token, value);
                    const covered = node.level === 'bin'
                      ? direct
                      : isScopeCoveredByAny(node.token, value);
                    const badgeClass =
                      LEVEL_BADGE_STYLES[fmt.level] || LEVEL_BADGE_STYLES.bin;
                    return (
                      <button
                        key={node.token}
                        type="button"
                        onClick={() => toggleNode(node)}
                        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-neutral-50 dark:hover:bg-neutral-800/50 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                              direct
                                ? 'bg-[#F75D08] border-[#F75D08] text-white'
                                : covered
                                  ? 'bg-[#F75D08]/30 border-[#F75D08] text-[#F75D08]'
                                  : 'bg-white dark:bg-neutral-950 border-neutral-300 dark:border-neutral-600'
                            }`}
                          >
                            {covered && (
                              <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
                            )}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold border shrink-0 ${badgeClass}`}
                          >
                            {fmt.badge}
                          </span>
                          <span
                            dir="ltr"
                            className="font-bold text-neutral-800 dark:text-neutral-100 truncate"
                          >
                            {fmt.fullPath}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-neutral-400 shrink-0">
                          {node.count.toLocaleString('en-US')}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {renderLevelColumn({
                stepNumber: 1,
                title: 'Actual Location',
                subtitleAr: 'الموقع الفعلي',
                subtitleEn: 'Main Location',
                options: index.locations,
                focusedValue: focusedLoc,
                onFocusNode: (node) => {
                  setFocusedLoc(node.actualLocation);
                  setFocusedTrax('');
                },
                emptyTextAr: 'لا توجد مواقع',
                emptyTextEn: 'No locations',
              })}

              {renderLevelColumn({
                stepNumber: 2,
                title: 'Trax location',
                subtitleAr: 'الموقع الفرعي',
                subtitleEn: 'Sub-Location',
                options: level2Options,
                focusedValue: focusedTrax,
                onFocusNode: (node) => {
                  setFocusedTrax(node.traxLocation);
                },
                emptyTextAr: 'اختر موقعاً أولاً',
                emptyTextEn: 'Select a location',
              })}

              {renderLevelColumn({
                stepNumber: 3,
                title: 'bin',
                subtitleAr: 'الرفوف / الخانات (مستقلة تماماً)',
                subtitleEn: 'Bins / Shelves (Independent)',
                options: level3Options,
                focusedValue: '',
                emptyTextAr: 'لا توجد رفوف',
                emptyTextEn: 'No bins',
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
