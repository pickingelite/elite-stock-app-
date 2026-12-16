import { HierarchicalItemLike } from '../components/HierarchicalFilterBar';
import { Locale, StocktakeSession, SystemStockItem } from '../types/stocktaking';

export type HierarchyScopeLevel = 'location' | 'trax' | 'bin' | 'legacy';

export interface ParsedHierarchyScope {
  raw: string;
  level: HierarchyScopeLevel;
  actualLocation: string;
  traxLocation: string;
  bin: string;
}

export interface HierarchyNodeOption {
  token: string;
  level: Exclude<HierarchyScopeLevel, 'legacy'>;
  label: string;
  actualLocation: string;
  traxLocation: string;
  bin: string;
  count: number;
}

const norm = (s: string | undefined | null): string =>
  String(s || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

const cleanPart = (s: string | undefined | null): string =>
  String(s || '')
    .trim()
    .replace(/\|/g, '/')
    .replace(/\s+/g, ' ');

export function makeLocationToken(actualLocation: string): string {
  return `L::${cleanPart(actualLocation)}`;
}

export function makeTraxToken(actualLocation: string, traxLocation: string): string {
  return `T::${cleanPart(actualLocation)}|${cleanPart(traxLocation)}`;
}

export function makeBinToken(
  actualLocation: string,
  traxLocation: string,
  bin: string
): string {
  return `B::${cleanPart(actualLocation)}|${cleanPart(traxLocation)}|${cleanPart(bin)}`;
}

export function parseHierarchyScopeToken(rawToken: string): ParsedHierarchyScope {
  const raw = rawToken.trim();
  if (raw.startsWith('L::')) {
    return {
      raw,
      level: 'location',
      actualLocation: raw.slice(3).trim(),
      traxLocation: '',
      bin: '',
    };
  }
  if (raw.startsWith('T::')) {
    const [actualLocation = '', traxLocation = ''] = raw.slice(3).split('|');
    return {
      raw,
      level: 'trax',
      actualLocation: actualLocation.trim(),
      traxLocation: traxLocation.trim(),
      bin: '',
    };
  }
  if (raw.startsWith('B::')) {
    const [actualLocation = '', traxLocation = '', bin = ''] = raw.slice(3).split('|');
    return {
      raw,
      level: 'bin',
      actualLocation: actualLocation.trim(),
      traxLocation: traxLocation.trim(),
      bin: bin.trim(),
    };
  }
  return {
    raw,
    level: 'legacy',
    actualLocation: '',
    traxLocation: '',
    bin: raw,
  };
}

/**
 * Checks whether a single item matches a single parsed scope token.
 */
export function itemMatchesParsedScope(
  item: HierarchicalItemLike,
  scope: ParsedHierarchyScope
): boolean {
  const itemLoc = norm(item.actualLocation);
  const itemTrax = norm(item.traxLocation);
  const itemBin = norm(item.shelf);

  switch (scope.level) {
    case 'location':
      return Boolean(scope.actualLocation) && itemLoc === norm(scope.actualLocation);
    case 'trax':
      if (!scope.traxLocation) return false;
      if (scope.actualLocation && itemLoc !== norm(scope.actualLocation)) return false;
      return itemTrax === norm(scope.traxLocation);
    case 'bin':
      if (!scope.bin) return false;
      if (scope.actualLocation && itemLoc !== norm(scope.actualLocation)) return false;
      if (scope.traxLocation && itemTrax !== norm(scope.traxLocation)) return false;
      return itemBin === norm(scope.bin);
    case 'legacy': {
      const target = norm(scope.raw);
      if (!target) return false;
      return itemBin === target || itemTrax === target || itemLoc === target;
    }
  }
}

/**
 * Checks whether an inventory item matches ANY of the user's assigned hierarchy scope tokens.
 */
export function matchesAssignedHierarchyScope(
  item: HierarchicalItemLike,
  scopeTokens: string[]
): boolean {
  const cleanTokens = scopeTokens.map((t) => t.trim()).filter(Boolean);
  if (cleanTokens.length === 0) return true;
  for (const token of cleanTokens) {
    if (itemMatchesParsedScope(item, parseHierarchyScopeToken(token))) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether `ancestorToken` covers `candidateToken` (either equal or strict parent).
 */
export function isScopeCoveredByToken(
  candidateToken: string,
  ancestorToken: string
): boolean {
  if (norm(candidateToken) === norm(ancestorToken)) return true;
  const cand = parseHierarchyScopeToken(candidateToken);
  const anc = parseHierarchyScopeToken(ancestorToken);

  if (anc.level === 'location') {
    return (
      (cand.level === 'trax' || cand.level === 'bin') &&
      norm(cand.actualLocation) === norm(anc.actualLocation)
    );
  }
  if (anc.level === 'trax') {
    return (
      cand.level === 'bin' &&
      norm(cand.actualLocation) === norm(anc.actualLocation) &&
      norm(cand.traxLocation) === norm(anc.traxLocation)
    );
  }
  return false;
}

export function isScopeCoveredByAny(
  candidateToken: string,
  selectedTokens: string[]
): boolean {
  return selectedTokens.some((sel) => isScopeCoveredByToken(candidateToken, sel));
}

export function isScopeDirectlySelected(
  candidateToken: string,
  selectedTokens: string[]
): boolean {
  const target = norm(candidateToken);
  return selectedTokens.some((sel) => norm(sel) === target);
}

/**
 * Removes redundant descendants when an ancestor token is present and deduplicates tokens.
 */
export function compactHierarchyScopes(tokens: string[]): string[] {
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const raw of tokens) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = norm(clean);
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(clean);
    }
  }
  return deduped.filter(
    (tok) =>
      !deduped.some(
        (other) => norm(other) !== norm(tok) && isScopeCoveredByToken(tok, other)
      )
  );
}

/**
 * Determines whether a session contains items matching the counter's assigned scope.
 */
export function sessionMatchesAssignedScope(
  session: StocktakeSession,
  sessionItems: SystemStockItem[],
  scopeTokens: string[]
): boolean {
  const cleanTokens = scopeTokens.map((t) => t.trim()).filter(Boolean);
  if (cleanTokens.length === 0) return true;

  if (sessionItems.length > 0) {
    return sessionItems.some((item) => matchesAssignedHierarchyScope(item, cleanTokens));
  }

  const sessCat = norm(session.defaultCategory || session.clientName);
  const sessName = norm(session.clientName);
  return cleanTokens.some((token) => {
    const parsed = parseHierarchyScopeToken(token);
    if (parsed.actualLocation) {
      const targetLoc = norm(parsed.actualLocation);
      if (sessCat === targetLoc || sessName === targetLoc) return true;
    }
    if (parsed.level === 'legacy') {
      const t = norm(parsed.raw);
      return sessCat === t || sessName === t;
    }
    return false;
  });
}

/**
 * Extracts concrete bin/shelf names matching the counter's scope from the active session's items.
 */
export function extractConcreteBinsForScope(
  scopeTokens: string[],
  items: SystemStockItem[]
): string[] {
  const seen = new Map<string, string>();
  const addBin = (raw: string | undefined | null) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const key = norm(clean);
    if (!seen.has(key)) seen.set(key, clean);
  };

  for (const item of items) {
    if (matchesAssignedHierarchyScope(item, scopeTokens)) {
      addBin(item.shelf);
    }
  }

  for (const tok of scopeTokens) {
    const parsed = parseHierarchyScopeToken(tok);
    if (parsed.level === 'bin' && parsed.bin) {
      addBin(parsed.bin);
    } else if (parsed.level === 'legacy' && parsed.raw) {
      addBin(parsed.raw);
    }
  }

  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );
}

/**
 * Formats a stored scope token into a clean user-facing badge label & level tag.
 */
export function formatHierarchyScopeTag(
  token: string,
  locale: Locale
): { badge: string; label: string; fullPath: string; level: HierarchyScopeLevel } {
  const parsed = parseHierarchyScopeToken(token);
  switch (parsed.level) {
    case 'location':
      return {
        level: 'location',
        badge: locale === 'ar' ? 'موقع' : 'Loc',
        label: parsed.actualLocation,
        fullPath: parsed.actualLocation,
      };
    case 'trax':
      return {
        level: 'trax',
        badge: 'Trax',
        label: parsed.actualLocation
          ? `${parsed.actualLocation} ➔ ${parsed.traxLocation}`
          : parsed.traxLocation,
        fullPath: [parsed.actualLocation, parsed.traxLocation]
          .filter(Boolean)
          .join(' ➔ '),
      };
    case 'bin':
      return {
        level: 'bin',
        badge: 'bin',
        label: parsed.traxLocation
          ? `${parsed.traxLocation} ➔ ${parsed.bin}`
          : parsed.bin,
        fullPath: [parsed.actualLocation, parsed.traxLocation, parsed.bin]
          .filter(Boolean)
          .join(' ➔ '),
      };
    case 'legacy':
      return {
        level: 'legacy',
        badge: 'bin',
        label: parsed.raw,
        fullPath: parsed.raw,
      };
  }
}

export interface ExtractedHierarchyIndex {
  locations: HierarchyNodeOption[];
  traxByLoc: Map<string, HierarchyNodeOption[]>;
  binsByLocTrax: Map<string, HierarchyNodeOption[]>;
  allNodes: HierarchyNodeOption[];
}

/**
 * Builds the complete 3-level unique hierarchy index from all available items
 * starting from Actual Location -> Trax location -> bin.
 */
export function buildHierarchyIndex(items: HierarchicalItemLike[]): ExtractedHierarchyIndex {
  const locMap = new Map<string, HierarchyNodeOption>();
  const traxMap = new Map<string, HierarchyNodeOption>();
  const binMap = new Map<string, HierarchyNodeOption>();

  for (const item of items) {
    const loc = cleanPart(item.actualLocation);
    const trax = cleanPart(item.traxLocation);
    const bin = cleanPart(item.shelf);

    if (!loc && !trax && !bin) continue;

    const effLoc = loc || 'General Location';
    const locToken = makeLocationToken(effLoc);
    const locKey = norm(locToken);
    const existingLoc = locMap.get(locKey);
    if (existingLoc) {
      existingLoc.count += 1;
    } else {
      locMap.set(locKey, {
        token: locToken,
        level: 'location',
        label: effLoc,
        actualLocation: effLoc,
        traxLocation: '',
        bin: '',
        count: 1,
      });
    }

    if (trax) {
      const traxToken = makeTraxToken(effLoc, trax);
      const traxKey = norm(traxToken);
      const existingTrax = traxMap.get(traxKey);
      if (existingTrax) {
        existingTrax.count += 1;
      } else {
        traxMap.set(traxKey, {
          token: traxToken,
          level: 'trax',
          label: trax,
          actualLocation: effLoc,
          traxLocation: trax,
          bin: '',
          count: 1,
        });
      }
    }

    if (bin) {
      const binToken = makeBinToken(effLoc, trax, bin);
      const binKey = norm(binToken);
      const existingBin = binMap.get(binKey);
      if (existingBin) {
        existingBin.count += 1;
      } else {
        binMap.set(binKey, {
          token: binToken,
          level: 'bin',
          label: bin,
          actualLocation: effLoc,
          traxLocation: trax,
          bin,
          count: 1,
        });
      }
    }
  }

  const sortNodes = (list: HierarchyNodeOption[]) =>
    list.sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
    );

  const locations = sortNodes(Array.from(locMap.values()));

  const traxByLoc = new Map<string, HierarchyNodeOption[]>();
  for (const node of traxMap.values()) {
    const k = norm(node.actualLocation);
    const list = traxByLoc.get(k);
    if (list) list.push(node);
    else traxByLoc.set(k, [node]);
  }
  traxByLoc.forEach(sortNodes);

  const binsByLocTrax = new Map<string, HierarchyNodeOption[]>();
  for (const node of binMap.values()) {
    const k = `${norm(node.actualLocation)}|${norm(node.traxLocation)}`;
    const list = binsByLocTrax.get(k);
    if (list) list.push(node);
    else binsByLocTrax.set(k, [node]);
  }
  binsByLocTrax.forEach(sortNodes);

  const allNodes: HierarchyNodeOption[] = [
    ...locations,
    ...sortNodes(Array.from(traxMap.values())),
    ...sortNodes(Array.from(binMap.values())),
  ];

  return {
    locations,
    traxByLoc,
    binsByLocTrax,
    allNodes,
  };
}
