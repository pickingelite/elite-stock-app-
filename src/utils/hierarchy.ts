import { normalizeAviationCategoryLabel } from '../data/categories';
import { Locale } from '../types/stocktaking';

export interface HierarchySourceItem {
  actualCategory?: string;
  category?: string;
  actualLocation?: string;
  traxLocation?: string;
  traxCategory?: string;
  bin?: string;
  shelf?: string;
}

export interface HierarchyFilterState {
  actualCategory: string;
  actualLocation: string;
  traxLocation: string;
  bin: string;
}

export const EMPTY_HIERARCHY_FILTER: HierarchyFilterState = {
  actualCategory: 'ALL',
  actualLocation: 'ALL',
  traxLocation: 'ALL',
  bin: 'ALL',
};

export interface HierarchyOption {
  value: string;
  label: string;
  count: number;
}

export interface TreeBinNode {
  id: string;
  bin: string;
  token: string;
  count: number;
}

export interface TreeTraxNode {
  id: string;
  traxLocation: string;
  token: string;
  count: number;
  bins: TreeBinNode[];
}

export interface TreeLocationNode {
  id: string;
  actualLocation: string;
  token: string;
  count: number;
  traxLocations: TreeTraxNode[];
}

export interface TreeCategoryNode {
  id: string;
  actualCategory: string;
  token: string;
  count: number;
  locations: TreeLocationNode[];
}

export const CORE_FOUR_CATEGORIES = [
  'Expendables',
  'Rotables',
  'Consumables',
  'Tools',
] as const;

export function extractHierarchyTuple(item: HierarchySourceItem): {
  actualCategory: string;
  actualLocation: string;
  traxLocation: string;
  bin: string;
} {
  const rawCat = (item.actualCategory || '').trim() || (item.category || '').trim();
  let actualCategory = normalizeAviationCategoryLabel(rawCat);
  if (!actualCategory || actualCategory.toLowerCase() === 'other') {
    actualCategory = 'Other';
  }

  const actualLocation = (item.actualLocation || '').trim();
  const traxLocation = (item.traxLocation || '').trim();
  const bin = (item.bin || item.shelf || '').trim();

  return {
    actualCategory,
    actualLocation,
    traxLocation,
    bin,
  };
}

function normVal(v: string): string {
  return v.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function itemMatchesHierarchyFilter(
  item: HierarchySourceItem,
  filter: HierarchyFilterState
): boolean {
  const h = extractHierarchyTuple(item);
  if (
    filter.actualCategory !== 'ALL' &&
    normVal(h.actualCategory) !== normVal(filter.actualCategory)
  ) {
    return false;
  }
  if (
    filter.actualLocation !== 'ALL' &&
    normVal(h.actualLocation) !== normVal(filter.actualLocation)
  ) {
    return false;
  }
  if (
    filter.traxLocation !== 'ALL' &&
    normVal(h.traxLocation) !== normVal(filter.traxLocation)
  ) {
    return false;
  }
  if (filter.bin !== 'ALL' && normVal(h.bin) !== normVal(filter.bin)) {
    return false;
  }
  return true;
}

export function buildCascadingHierarchyOptions(
  items: HierarchySourceItem[],
  filter: HierarchyFilterState,
  locale: Locale
): {
  level1Categories: HierarchyOption[];
  level2Locations: HierarchyOption[];
  level3TraxLocations: HierarchyOption[];
  level4Bins: HierarchyOption[];
} {
  const unspecifiedLabel = locale === 'ar' ? 'غير محدد' : 'Unspecified';

  // Level 1: Actual Category (always include the 4 core aviation categories + any others present)
  const catCounts = new Map<string, { label: string; count: number }>();
  for (const core of CORE_FOUR_CATEGORIES) {
    catCounts.set(normVal(core), { label: core, count: 0 });
  }

  for (const item of items) {
    const h = extractHierarchyTuple(item);
    const key = normVal(h.actualCategory);
    const prev = catCounts.get(key);
    if (prev) {
      prev.count += 1;
    } else {
      catCounts.set(key, { label: h.actualCategory, count: 1 });
    }
  }

  const coreOrder = new Map<string, number>(
    CORE_FOUR_CATEGORIES.map((c, idx) => [normVal(c), idx])
  );
  const level1Categories: HierarchyOption[] = Array.from(catCounts.values())
    .filter((entry) => entry.count > 0 || coreOrder.has(normVal(entry.label)))
    .sort((a, b) => {
      const idxA = coreOrder.get(normVal(a.label));
      const idxB = coreOrder.get(normVal(b.label));
      if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
      if (idxA !== undefined) return -1;
      if (idxB !== undefined) return 1;
      return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
    })
    .map((e) => ({ value: e.label, label: e.label, count: e.count }));

  // Level 2: Actual Location (filtered by Level 1)
  const afterCat =
    filter.actualCategory === 'ALL'
      ? items
      : items.filter(
          (it) =>
            normVal(extractHierarchyTuple(it).actualCategory) ===
            normVal(filter.actualCategory)
        );

  const locMap = new Map<string, { value: string; label: string; count: number }>();
  for (const item of afterCat) {
    const h = extractHierarchyTuple(item);
    const key = normVal(h.actualLocation);
    const existing = locMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      locMap.set(key, {
        value: h.actualLocation,
        label: h.actualLocation || unspecifiedLabel,
        count: 1,
      });
    }
  }
  const level2Locations = Array.from(locMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
  );

  // Level 3: Trax location (filtered by Level 1 & Level 2)
  const afterLoc =
    filter.actualLocation === 'ALL'
      ? afterCat
      : afterCat.filter(
          (it) =>
            normVal(extractHierarchyTuple(it).actualLocation) ===
            normVal(filter.actualLocation)
        );

  const traxMap = new Map<string, { value: string; label: string; count: number }>();
  for (const item of afterLoc) {
    const h = extractHierarchyTuple(item);
    const key = normVal(h.traxLocation);
    const existing = traxMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      traxMap.set(key, {
        value: h.traxLocation,
        label: h.traxLocation || unspecifiedLabel,
        count: 1,
      });
    }
  }
  const level3TraxLocations = Array.from(traxMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
  );

  // Level 4: bin (filtered by Level 1, 2, 3)
  const afterTrax =
    filter.traxLocation === 'ALL'
      ? afterLoc
      : afterLoc.filter(
          (it) =>
            normVal(extractHierarchyTuple(it).traxLocation) ===
            normVal(filter.traxLocation)
        );

  const binMap = new Map<string, { value: string; label: string; count: number }>();
  for (const item of afterTrax) {
    const h = extractHierarchyTuple(item);
    const key = normVal(h.bin);
    const existing = binMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      binMap.set(key, {
        value: h.bin,
        label: h.bin || unspecifiedLabel,
        count: 1,
      });
    }
  }
  const level4Bins = Array.from(binMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
  );

  return {
    level1Categories,
    level2Locations,
    level3TraxLocations,
    level4Bins,
  };
}

export function sanitizeScopedToken(raw: string): string {
  return raw.trim().slice(0, 80);
}

export function buildHierarchyTree(items: HierarchySourceItem[]): TreeCategoryNode[] {
  interface BinAcc {
    bin: string;
    token: string;
    count: number;
  }
  interface TraxAcc {
    traxLocation: string;
    bins: Map<string, BinAcc>;
    count: number;
  }
  interface LocAcc {
    actualLocation: string;
    traxLocations: Map<string, TraxAcc>;
    count: number;
  }
  interface CatAcc {
    actualCategory: string;
    locations: Map<string, LocAcc>;
    count: number;
  }

  const catMap = new Map<string, CatAcc>();

  for (const item of items) {
    const h = extractHierarchyTuple(item);
    if (!h.actualCategory && !h.actualLocation && !h.traxLocation && !h.bin) continue;

    const catKey = normVal(h.actualCategory) || 'other';
    let catNode = catMap.get(catKey);
    if (!catNode) {
      catNode = {
        actualCategory: h.actualCategory || 'Other',
        locations: new Map(),
        count: 0,
      };
      catMap.set(catKey, catNode);
    }
    catNode.count += 1;

    const locLabel = h.actualLocation || '—';
    const locKey = normVal(locLabel);
    let locNode = catNode.locations.get(locKey);
    if (!locNode) {
      locNode = {
        actualLocation: locLabel,
        traxLocations: new Map(),
        count: 0,
      };
      catNode.locations.set(locKey, locNode);
    }
    locNode.count += 1;

    const traxLabel = h.traxLocation || '—';
    const traxKey = normVal(traxLabel);
    let traxNode = locNode.traxLocations.get(traxKey);
    if (!traxNode) {
      traxNode = {
        traxLocation: traxLabel,
        bins: new Map(),
        count: 0,
      };
      locNode.traxLocations.set(traxKey, traxNode);
    }
    traxNode.count += 1;

    const binLabel = h.bin || h.traxLocation || h.actualLocation || '—';
    const binKey = normVal(binLabel);
    const leafToken = sanitizeScopedToken(
      h.bin || h.traxLocation || h.actualLocation || ''
    );
    let binNode = traxNode.bins.get(binKey);
    if (!binNode) {
      binNode = {
        bin: binLabel,
        token: leafToken || sanitizeScopedToken(binLabel),
        count: 0,
      };
      traxNode.bins.set(binKey, binNode);
    }
    binNode.count += 1;
  }

  const coreOrder = new Map<string, number>(
    CORE_FOUR_CATEGORIES.map((c, idx) => [normVal(c), idx])
  );

  return Array.from(catMap.values())
    .sort((a, b) => {
      const idxA = coreOrder.get(normVal(a.actualCategory));
      const idxB = coreOrder.get(normVal(b.actualCategory));
      if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
      if (idxA !== undefined) return -1;
      if (idxB !== undefined) return 1;
      return a.actualCategory.localeCompare(b.actualCategory, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    })
    .map((c) => ({
      id: `cat:${c.actualCategory}`,
      actualCategory: c.actualCategory,
      token: sanitizeScopedToken(`@cat:${c.actualCategory}`),
      count: c.count,
      locations: Array.from(c.locations.values())
        .sort((a, b) =>
          a.actualLocation.localeCompare(b.actualLocation, undefined, {
            numeric: true,
            sensitivity: 'base',
          })
        )
        .map((l) => ({
          id: `loc:${c.actualCategory}::${l.actualLocation}`,
          actualLocation: l.actualLocation,
          token: sanitizeScopedToken(`@loc:${l.actualLocation}`),
          count: l.count,
          traxLocations: Array.from(l.traxLocations.values())
            .sort((a, b) =>
              a.traxLocation.localeCompare(b.traxLocation, undefined, {
                numeric: true,
                sensitivity: 'base',
              })
            )
            .map((t) => ({
              id: `trax:${c.actualCategory}::${l.actualLocation}::${t.traxLocation}`,
              traxLocation: t.traxLocation,
              token: sanitizeScopedToken(
                l.actualLocation && l.actualLocation !== '—'
                  ? `@trax:${l.actualLocation}|${t.traxLocation}`
                  : `@trax:${t.traxLocation}`
              ),
              count: t.count,
              bins: Array.from(t.bins.values())
                .sort((a, b) =>
                  a.bin.localeCompare(b.bin, undefined, {
                    numeric: true,
                    sensitivity: 'base',
                  })
                )
                .map((b) => ({
                  id: `bin:${c.actualCategory}::${l.actualLocation}::${t.traxLocation}::${b.bin}`,
                  bin: b.bin,
                  token: b.token,
                  count: b.count,
                })),
            })),
        })),
    }));
}

export function itemMatchesAssignedShelves(
  item: HierarchySourceItem,
  assignedShelves: string[]
): boolean {
  if (!assignedShelves || assignedShelves.length === 0) return true;
  const h = extractHierarchyTuple(item);
  const catNorm = normVal(h.actualCategory);
  const locNorm = normVal(h.actualLocation);
  const traxNorm = normVal(h.traxLocation);
  const binNorm = normVal(h.bin);
  const shelfNorm = normVal(item.shelf || '');

  for (const rawToken of assignedShelves) {
    const clean = rawToken.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();

    if (lower.startsWith('@cat:')) {
      const targetCat = normVal(clean.slice(5));
      if (targetCat && catNorm === targetCat) return true;
      continue;
    }

    if (lower.startsWith('@loc:')) {
      const targetLoc = normVal(clean.slice(5));
      if (targetLoc && locNorm === targetLoc) return true;
      continue;
    }

    if (lower.startsWith('@trax:')) {
      const body = clean.slice(6);
      const pipeIdx = body.indexOf('|');
      if (pipeIdx !== -1) {
        const targetLoc = normVal(body.slice(0, pipeIdx));
        const targetTrax = normVal(body.slice(pipeIdx + 1));
        if (
          (!targetLoc || targetLoc === '—' || locNorm === targetLoc) &&
          targetTrax &&
          traxNorm === targetTrax
        ) {
          return true;
        }
      } else {
        const targetTrax = normVal(body);
        if (targetTrax && traxNorm === targetTrax) return true;
      }
      continue;
    }

    const tokenNorm = normVal(clean);
    if (
      (binNorm && binNorm === tokenNorm) ||
      (shelfNorm && shelfNorm === tokenNorm) ||
      (traxNorm && traxNorm === tokenNorm) ||
      (locNorm && locNorm === tokenNorm)
    ) {
      return true;
    }
  }
  return false;
}
