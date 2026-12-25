import { CRM_PAGE_OPTIONS } from "@/lib/constants";

export type DirectionPageKey = (typeof CRM_PAGE_OPTIONS)[number]["key"];

const PAGE_PREFIXES: { key: DirectionPageKey; href: string }[] = CRM_PAGE_OPTIONS.map((page) => ({
  key: page.key,
  href: page.href,
}));

export function hrefAllowedByDirection(href: string, allowedHrefs: string[] | null): boolean {
  if (!allowedHrefs) return true;
  const path = href.split("?")[0];
  const guarded = PAGE_PREFIXES.some((page) => path === page.href || path.startsWith(`${page.href}/`));
  if (!guarded) return true;
  return allowedHrefs.some((allowed) => path === allowed || path.startsWith(`${allowed}/`));
}
