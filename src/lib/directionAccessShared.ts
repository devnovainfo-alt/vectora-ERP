import {
  CRM_PAGE_OPTIONS,
  DEFAULT_QUICK_ACCESS_KEYS,
  DIRECTION_CATALOG_MARKER,
  LEGACY_DIRECTION_PAGE_KEYS,
  QUICK_ACCESS_MARKER,
} from "@/lib/constants";

export type DirectionPageKey = (typeof CRM_PAGE_OPTIONS)[number]["key"];

const PAGE_PREFIXES: { key: DirectionPageKey; href: string }[] = CRM_PAGE_OPTIONS.map((page) => ({
  key: page.key,
  href: page.href,
})).sort((a, b) => b.href.length - a.href.length);

const LEGACY_KEYS = new Set<string>(LEGACY_DIRECTION_PAGE_KEYS);

export function directionPageAllowed(pageKey: string, pageKeys: string[]): boolean {
  if (pageKeys.includes(pageKey)) return true;
  const catalogSaved = pageKeys.includes(DIRECTION_CATALOG_MARKER);
  if (!catalogSaved && !LEGACY_KEYS.has(pageKey)) return true;
  return false;
}

export function visibleQuickActionKeys(quickActionKeys: string[] | null | undefined): string[] {
  const keys = Array.isArray(quickActionKeys) ? quickActionKeys : [];
  if (keys.includes(QUICK_ACCESS_MARKER)) {
    return keys.filter((key) => key !== QUICK_ACCESS_MARKER);
  }
  return [...DEFAULT_QUICK_ACCESS_KEYS];
}

export function visibleDirectionPageKeys(pageKeys: string[]): string[] {
  const selected = pageKeys.filter((key) => key !== DIRECTION_CATALOG_MARKER);
  if (pageKeys.includes(DIRECTION_CATALOG_MARKER)) {
    return selected;
  }
  const missingNewPages = CRM_PAGE_OPTIONS
    .filter((page) => !LEGACY_KEYS.has(page.key) && !selected.includes(page.key))
    .map((page) => page.key);
  return [...selected, ...missingNewPages];
}

export function hrefAllowedByDirection(href: string, allowedHrefs: string[] | null): boolean {
  if (!allowedHrefs) return true;
  const path = href.split("?")[0];
  const guarded = PAGE_PREFIXES.some((page) => path === page.href || path.startsWith(`${page.href}/`));
  if (!guarded) return true;
  return allowedHrefs.some((allowed) => path === allowed || path.startsWith(`${allowed}/`));
}
