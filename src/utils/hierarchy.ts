import { Locale } from '../types/stocktaking';

export interface HierarchySourceItem {
  actualLocation?: string;
  traxLocation?: string;
  bin?: string;
  shelf?: string;
}

export interface HierarchyFilterState {
  actualLocation: string;
  traxLocation: string;
  bin: string;
}

export const EMPTY_HIERARCHY_FILTER: HierarchyFilterState = {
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

export function extractHierarchyTuple(item: HierarchySourceItem): {
  actualLocation: string;
  traxLocation: string;
  bin: string;
} {
  const actualLocation = (item.actualLocation || '').trim();
  const traxLocation = (item.traxLocation || '').trim();
  const bin = (item.bin || item.shelf || '').trim();

  return {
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
  level1Locations: HierarchyOption[];
  level2TraxLocations: HierarchyOption[];
  level3Bins: HierarchyOption[];
} {
  const unspecifiedLabel = locale === 'ar' ? 'غير محدد' : 'Unspecified';

  const targetLoc = filter.actualLocation === 'ALL' ? null : normVal(filter.actualLocation);
  const targetTrax = filter.traxLocation === 'ALL' ? null : normVal(filter.traxLocation);

  const locMap = new Map<string, { value: string; label: string; count: number }>();
  const traxMap = new Map<string, { value: string; label: string; count: number }>();
  const binMap = new Map<string, { value: string; label: string; count: number }>();

  for (const item of items) {
    const h = extractHierarchyTuple(item);

    const locKey = normVal(h.actualLocation);
    const prevLoc = locMap.get(locKey);
    if (prevLoc) {
      prevLoc.count += 1;
    } else {
      locMap.set(locKey, {
        value: h.actualLocation,
        label: h.actualLocation || unspecifiedLabel,
        count: 1,
      });
    }

    if (targetLoc !== null && locKey !== targetLoc) continue;

    const traxKey = normVal(h.traxLocation);
    const prevTrax = traxMap.get(traxKey);
    if (prevTrax) {
      prevTrax.count += 1;
    } else {
      traxMap.set(traxKey, {
        value: h.traxLocation,
        label: h.traxLocation || unspecifiedLabel,
        count: 1,
      });
    }

    if (targetTrax !== null && traxKey !== targetTrax) continue;

    const binKey = normVal(h.bin);
    const prevBin = binMap.get(binKey);
    if (prevBin) {
      prevBin.count += 1;
    } else {
      binMap.set(binKey, {
        value: h.bin,
        label: h.bin || unspecifiedLabel,
        count: 1,
      });
    }
  }

  const level1Locations = Array.from(locMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
  );
  const level2TraxLocations = Array.from(traxMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
  );
  const level3Bins = Array.from(binMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
  );

  return {
    level1Locations,
    level2TraxLocations,
    level3Bins,
  };
}

export function sanitizeScopedToken(raw: string): string {
  return raw.trim().slice(0, 80);
}

export function buildHierarchyTree(items: HierarchySourceItem[]): TreeLocationNode[] {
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

  const locMap = new Map<string, LocAcc>();

  for (const item of items) {
    const h = extractHierarchyTuple(item);
    if (!h.actualLocation && !h.traxLocation && !h.bin) continue;

    const locLabel = h.actualLocation || '—';
    const locKey = normVal(locLabel);
    let locNode = locMap.get(locKey);
    if (!locNode) {
      locNode = {
        actualLocation: locLabel,
        traxLocations: new Map(),
        count: 0,
      };
      locMap.set(locKey, locNode);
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

  return Array.from(locMap.values())
    .sort((a, b) =>
      a.actualLocation.localeCompare(b.actualLocation, undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    )
    .map((l) => ({
      id: `loc:${l.actualLocation}`,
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
          id: `trax:${l.actualLocation}::${t.traxLocation}`,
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
              id: `bin:${l.actualLocation}::${t.traxLocation}::${b.bin}`,
              bin: b.bin,
              token: b.token,
              count: b.count,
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
  const locNorm = normVal(h.actualLocation);
  const traxNorm = normVal(h.traxLocation);
  const binNorm = normVal(h.bin);
  const shelfNorm = normVal(item.shelf || '');

  for (const rawToken of assignedShelves) {
    const clean = rawToken.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();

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

function formatArabicCountUnit(
  count: number,
  singular: string,
  dual: string,
  pluralFew: string,
  pluralMany: string
): string {
  if (count === 1) return `1 ${singular}`;
  if (count === 2) return dual;
  if (count >= 3 && count <= 10) return `${count.toLocaleString('en-US')} ${pluralFew}`;
  return `${count.toLocaleString('en-US')} ${pluralMany}`;
}

export function formatAssignedShelvesSummary(
  tokens: string[] | undefined,
  locale: Locale
): { summary: string; tooltip: string } {
  const cleanList = Array.from(
    new Set((tokens || []).map((t) => t.trim()).filter(Boolean))
  );
  if (cleanList.length === 0) {
    return {
      summary: locale === 'ar' ? 'بدون تقييد' : 'Unrestricted',
      tooltip: '',
    };
  }

  let locCount = 0;
  const readableLabels: string[] = [];

  for (const raw of cleanList) {
    const lower = raw.toLowerCase();
    if (lower.startsWith('@loc:')) {
      locCount += 1;
      readableLabels.push(raw.slice(5).trim());
    } else if (lower.startsWith('@trax:')) {
      locCount += 1;
      const body = raw.slice(6);
      const pipeIdx = body.indexOf('|');
      if (pipeIdx !== -1) {
        const locPart = body.slice(0, pipeIdx).trim();
        const traxPart = body.slice(pipeIdx + 1).trim();
        readableLabels.push(
          locPart && locPart !== '—' ? `${traxPart} (${locPart})` : traxPart
        );
      } else {
        readableLabels.push(body.trim());
      }
    } else {
      locCount += 1;
      readableLabels.push(raw);
    }
  }

  const tooltip = readableLabels.filter(Boolean).join(' • ');

  if (locale === 'ar') {
    const parts: string[] = [];
    if (locCount > 0) {
      parts.push(formatArabicCountUnit(locCount, 'موقع', 'موقعان', 'مواقع', 'موقعاً'));
    }
    return { summary: parts.join(' • '), tooltip };
  }

  const parts: string[] = [];
  if (locCount > 0) {
    parts.push(
      `${locCount.toLocaleString('en-US')} ${locCount === 1 ? 'location' : 'locations'}`
    );
  }
  return { summary: parts.join(' • '), tooltip };
}
