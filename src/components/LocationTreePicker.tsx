import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FolderTree, Search } from 'lucide-react';
import { StocktakingStrings } from '../data/stocktakingStrings';
import {
  buildHierarchyTree,
  HierarchySourceItem,
  TreeCategoryNode,
  TreeLocationNode,
  TreeTraxNode,
} from '../utils/hierarchy';

interface LocationTreePickerProps {
  strings: StocktakingStrings;
  items: HierarchySourceItem[];
  selectedTokens: string[];
  onChange: (nextTokens: string[]) => void;
}

function getAllLeafTokensForTrax(trax: TreeTraxNode): string[] {
  return trax.bins.map((b) => b.token).filter(Boolean);
}

function getAllLeafTokensForLoc(loc: TreeLocationNode): string[] {
  return loc.traxLocations.flatMap((t) => getAllLeafTokensForTrax(t));
}

function getAllLeafTokensForCat(cat: TreeCategoryNode): string[] {
  return cat.locations.flatMap((l) => getAllLeafTokensForLoc(l));
}

/**
 * Compactly encodes a selected bin set using @cat:/@loc:/@trax: scoped tokens
 * whenever an entire branch is selected (staying well within Firestore array size limits)
 * while storing exact `bin` names for individual shelf picks.
 */
function compressSelectedTokens(
  selectedBinTokens: Set<string>,
  tree: TreeCategoryNode[]
): string[] {
  if (selectedBinTokens.size === 0) return [];
  const out: string[] = [];

  for (const cat of tree) {
    const catLeafs = getAllLeafTokensForCat(cat);
    if (catLeafs.length > 1 && catLeafs.every((t) => selectedBinTokens.has(t))) {
      out.push(cat.token);
      continue;
    }

    for (const loc of cat.locations) {
      const locLeafs = getAllLeafTokensForLoc(loc);
      if (locLeafs.length > 1 && locLeafs.every((t) => selectedBinTokens.has(t))) {
        out.push(loc.token);
        continue;
      }

      for (const trax of loc.traxLocations) {
        const traxLeafs = getAllLeafTokensForTrax(trax);
        if (traxLeafs.length > 1 && traxLeafs.every((t) => selectedBinTokens.has(t))) {
          out.push(trax.token);
          continue;
        }

        for (const bin of trax.bins) {
          if (bin.token && selectedBinTokens.has(bin.token)) {
            out.push(bin.token);
          }
        }
      }
    }
  }

  return Array.from(new Set(out));
}

/**
 * Expands stored tokens (exact bins OR @cat:/@loc:/@trax: tokens) into concrete leaf bin tokens.
 */
function expandTokensToBinSet(tokens: string[], tree: TreeCategoryNode[]): Set<string> {
  const result = new Set<string>();
  const norm = (v: string) => v.trim().toLowerCase();
  const cleanTokens = tokens.map((t) => t.trim()).filter(Boolean);
  if (cleanTokens.length === 0) return result;

  for (const raw of cleanTokens) {
    const lower = raw.toLowerCase();
    if (lower.startsWith('@cat:')) {
      const target = norm(raw.slice(5));
      for (const cat of tree) {
        if (norm(cat.actualCategory) === target) {
          for (const t of getAllLeafTokensForCat(cat)) result.add(t);
        }
      }
      continue;
    }
    if (lower.startsWith('@loc:')) {
      const target = norm(raw.slice(5));
      for (const cat of tree) {
        for (const loc of cat.locations) {
          if (norm(loc.actualLocation) === target) {
            for (const t of getAllLeafTokensForLoc(loc)) result.add(t);
          }
        }
      }
      continue;
    }
    if (lower.startsWith('@trax:')) {
      const body = raw.slice(6);
      const pipeIdx = body.indexOf('|');
      const targetLoc = pipeIdx !== -1 ? norm(body.slice(0, pipeIdx)) : '';
      const targetTrax = pipeIdx !== -1 ? norm(body.slice(pipeIdx + 1)) : norm(body);
      for (const cat of tree) {
        for (const loc of cat.locations) {
          if (targetLoc && norm(loc.actualLocation) !== targetLoc) continue;
          for (const trax of loc.traxLocations) {
            if (norm(trax.traxLocation) === targetTrax) {
              for (const t of getAllLeafTokensForTrax(trax)) result.add(t);
            }
          }
        }
      }
      continue;
    }
    result.add(raw);
  }
  return result;
}

export function LocationTreePicker({
  strings,
  items,
  selectedTokens,
  onChange,
}: LocationTreePickerProps) {
  const hr = strings.hierarchy;
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const tree = useMemo(() => buildHierarchyTree(items), [items]);

  const selectedBinSet = useMemo(
    () => expandTokensToBinSet(selectedTokens, tree),
    [selectedTokens, tree]
  );

  const filteredTree = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tree;
    const out: TreeCategoryNode[] = [];
    for (const cat of tree) {
      const catHit = cat.actualCategory.toLowerCase().includes(q);
      const nextLocs: TreeLocationNode[] = [];
      for (const loc of cat.locations) {
        const locHit = loc.actualLocation.toLowerCase().includes(q);
        const nextTrax: TreeTraxNode[] = [];
        for (const trax of loc.traxLocations) {
          const traxHit = trax.traxLocation.toLowerCase().includes(q);
          const matchingBins = trax.bins.filter(
            (b) => catHit || locHit || traxHit || b.bin.toLowerCase().includes(q)
          );
          if (catHit || locHit || traxHit || matchingBins.length > 0) {
            nextTrax.push({
              ...trax,
              bins: catHit || locHit || traxHit ? trax.bins : matchingBins,
            });
          }
        }
        if (catHit || locHit || nextTrax.length > 0) {
          nextLocs.push({
            ...loc,
            traxLocations: catHit || locHit ? loc.traxLocations : nextTrax,
          });
        }
      }
      if (catHit || nextLocs.length > 0) {
        out.push({
          ...cat,
          locations: catHit ? cat.locations : nextLocs,
        });
      }
    }
    return out;
  }, [tree, search]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleLeafSet = (leafTokens: string[]) => {
    if (leafTokens.length === 0) return;
    const allChecked = leafTokens.every((t) => selectedBinSet.has(t));
    const nextSet = new Set(selectedBinSet);
    if (allChecked) {
      for (const t of leafTokens) nextSet.delete(t);
    } else {
      for (const t of leafTokens) nextSet.add(t);
    }
    onChange(compressSelectedTokens(nextSet, tree));
  };

  const toggleSingleBin = (token: string) => {
    const nextSet = new Set(selectedBinSet);
    if (nextSet.has(token)) nextSet.delete(token);
    else nextSet.add(token);
    onChange(compressSelectedTokens(nextSet, tree));
  };

  const handleSelectAll = () => {
    const allTokens = tree.flatMap((c) => getAllLeafTokensForCat(c));
    onChange(compressSelectedTokens(new Set(allTokens), tree));
  };

  return (
    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/70 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-neutral-800 dark:text-neutral-200">
          <FolderTree className="w-4 h-4 text-[#F75D08]" aria-hidden="true" />
          <span>{hr.treeTitle}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[#F75D08]">
            {hr.treeSelectedCount(selectedTokens.length)}
          </span>
          {tree.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleSelectAll}
                className="text-[11px] font-bold px-2 py-1 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-[#F75D08] cursor-pointer"
              >
                {hr.treeSelectAllBtn}
              </button>
              {selectedTokens.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-[11px] font-bold px-2 py-1 rounded-md border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 bg-white dark:bg-neutral-900 cursor-pointer"
                >
                  {hr.treeClearBtn}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {tree.length === 0 ? (
        <p className="text-xs text-neutral-500 dark:text-neutral-400 py-2">
          {hr.treeEmptyHint}
        </p>
      ) : (
        <>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={hr.treeSearchPlaceholder}
              className="w-full min-h-[36px] ps-8 pe-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
            />
          </div>

          <div className="max-h-64 overflow-y-auto space-y-1.5 pe-1">
            {filteredTree.map((cat) => {
              const catLeafs = getAllLeafTokensForCat(cat);
              const catChecked =
                catLeafs.length > 0 && catLeafs.every((t) => selectedBinSet.has(t));
              const catPartial =
                !catChecked && catLeafs.some((t) => selectedBinSet.has(t));
              const catExpanded = Boolean(search.trim()) || expandedIds.has(cat.id);

              return (
                <div
                  key={cat.id}
                  className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-2 space-y-1"
                >
                  {/* Level 1: Actual Category */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleExpand(cat.id)}
                        className="w-6 h-6 inline-flex items-center justify-center rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer shrink-0"
                        aria-label={cat.actualCategory}
                      >
                        {catExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <label className="inline-flex items-center gap-2 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={catChecked}
                          ref={(el) => {
                            if (el) el.indeterminate = catPartial;
                          }}
                          onChange={() => toggleLeafSet(catLeafs)}
                          className="w-4 h-4 accent-[#F75D08] cursor-pointer shrink-0"
                        />
                        <span className="text-xs font-extrabold text-neutral-900 dark:text-white truncate">
                          {cat.actualCategory}
                        </span>
                      </label>
                    </div>
                    <span className="text-[11px] font-mono text-neutral-500 shrink-0">
                      {cat.count.toLocaleString('en-US')}
                    </span>
                  </div>

                  {/* Level 2: Actual Location */}
                  {catExpanded && (
                    <div className="ps-5 space-y-1 border-s border-neutral-200 dark:border-neutral-800 ms-3">
                      {cat.locations.map((loc) => {
                        const locLeafs = getAllLeafTokensForLoc(loc);
                        const locChecked =
                          locLeafs.length > 0 &&
                          locLeafs.every((t) => selectedBinSet.has(t));
                        const locPartial =
                          !locChecked && locLeafs.some((t) => selectedBinSet.has(t));
                        const locExpanded =
                          Boolean(search.trim()) || expandedIds.has(loc.id);

                        return (
                          <div key={loc.id} className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(loc.id)}
                                  className="w-5 h-5 inline-flex items-center justify-center rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer shrink-0"
                                >
                                  {locExpanded ? (
                                    <ChevronDown className="w-3 h-3" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
                                </button>
                                <label className="inline-flex items-center gap-1.5 cursor-pointer min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={locChecked}
                                    ref={(el) => {
                                      if (el) el.indeterminate = locPartial;
                                    }}
                                    onChange={() => toggleLeafSet(locLeafs)}
                                    className="w-3.5 h-3.5 accent-[#F75D08] cursor-pointer shrink-0"
                                  />
                                  <span className="text-[11px] font-bold text-neutral-800 dark:text-neutral-200 truncate">
                                    {loc.actualLocation}
                                  </span>
                                </label>
                              </div>
                              <span className="text-[10px] font-mono text-neutral-400 shrink-0">
                                {loc.count}
                              </span>
                            </div>

                            {/* Level 3: Trax location */}
                            {locExpanded && (
                              <div className="ps-4 space-y-1 border-s border-neutral-200 dark:border-neutral-800 ms-2.5">
                                {loc.traxLocations.map((trax) => {
                                  const traxLeafs = getAllLeafTokensForTrax(trax);
                                  const traxChecked =
                                    traxLeafs.length > 0 &&
                                    traxLeafs.every((t) => selectedBinSet.has(t));
                                  const traxPartial =
                                    !traxChecked &&
                                    traxLeafs.some((t) => selectedBinSet.has(t));
                                  const traxExpanded =
                                    Boolean(search.trim()) || expandedIds.has(trax.id);

                                  return (
                                    <div key={trax.id} className="space-y-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1 min-w-0">
                                          <button
                                            type="button"
                                            onClick={() => toggleExpand(trax.id)}
                                            className="w-5 h-5 inline-flex items-center justify-center rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer shrink-0"
                                          >
                                            {traxExpanded ? (
                                              <ChevronDown className="w-3 h-3" />
                                            ) : (
                                              <ChevronRight className="w-3 h-3" />
                                            )}
                                          </button>
                                          <label className="inline-flex items-center gap-1.5 cursor-pointer min-w-0">
                                            <input
                                              type="checkbox"
                                              checked={traxChecked}
                                              ref={(el) => {
                                                if (el) el.indeterminate = traxPartial;
                                              }}
                                              onChange={() => toggleLeafSet(traxLeafs)}
                                              className="w-3.5 h-3.5 accent-[#F75D08] cursor-pointer shrink-0"
                                            />
                                            <span className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 truncate">
                                              {trax.traxLocation}
                                            </span>
                                          </label>
                                        </div>
                                        <span className="text-[10px] font-mono text-neutral-400 shrink-0">
                                          {trax.count}
                                        </span>
                                      </div>

                                      {/* Level 4: bin */}
                                      {traxExpanded && (
                                        <div className="ps-5 flex flex-wrap gap-1.5 py-0.5">
                                          {trax.bins.map((b) => {
                                            const checked = selectedBinSet.has(b.token);
                                            return (
                                              <label
                                                key={b.id}
                                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono cursor-pointer transition-colors ${
                                                  checked
                                                    ? 'border-[#F75D08] bg-[#F75D08]/10 text-[#F75D08] font-bold'
                                                    : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                                                }`}
                                              >
                                                <input
                                                  type="checkbox"
                                                  checked={checked}
                                                  onChange={() => toggleSingleBin(b.token)}
                                                  className="w-3 h-3 accent-[#F75D08] cursor-pointer"
                                                />
                                                <span>{b.bin}</span>
                                                <span className="opacity-65">({b.count})</span>
                                              </label>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
