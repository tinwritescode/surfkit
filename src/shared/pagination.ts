import type { LinkHint, PaginationState } from "./types.ts";

const QUERY_PAGE_PARAMS = [
  "page",
  "p",
  "pg",
  "paged",
  "pagenum",
  "page_no",
  "pagenumber",
];

const PATH_PAGE_RE = /^(.*\/(?:page|pages|p)\/)(\d+)(\/?)$/i;

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(n) || n < 1 || n > 1_000_000) return null;
  return n;
}

function normalizePathname(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}

/**
 * Detects pagination directly from the URL itself (e.g. `https://.../en/hot?page=2` or `/page/2`).
 */
export function detectPaginationFromUrl(rawUrl: string): PaginationState | null {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;

  const keysByLower = new Map<string, string>();
  for (const [k] of u.searchParams.entries()) {
    const lower = k.toLowerCase();
    if (!keysByLower.has(lower)) keysByLower.set(lower, k);
  }

  for (const candidate of QUERY_PAGE_PARAMS) {
    const actualKey = keysByLower.get(candidate);
    if (!actualKey) continue;
    const val = u.searchParams.get(actualKey);
    if (val === null) continue;
    const page = parsePositiveInt(val.trim());
    if (page !== null) {
      return {
        kind: "query",
        paramName: actualKey,
        page,
        minPage: 1,
        inferredFromDom: false,
        label: `?${actualKey}=${page}`,
      };
    }
  }

  const pathMatch = PATH_PAGE_RE.exec(u.pathname);
  if (pathMatch) {
    const page = parsePositiveInt(pathMatch[2]!);
    if (page !== null) {
      return {
        kind: "path",
        page,
        minPage: 1,
        prefix: pathMatch[1]!,
        suffix: pathMatch[3]!,
        label: `page/${page}`,
      };
    }
  }

  return null;
}

/**
 * Fallback detection for Page 1 URLs (e.g. `https://.../en/hot` before `?page=2` is in the URL)
 * by inspecting links on the page that share the same path and add `?page=2`, or `rel="next"/"prev"`.
 */
export function detectPaginationFromLinks(
  rawUrl: string,
  links: readonly LinkHint[],
): PaginationState | null {
  let current: URL;
  try {
    current = new URL(rawUrl);
  } catch {
    return null;
  }
  if (current.protocol !== "http:" && current.protocol !== "https:") return null;

  const currentNormPath = normalizePathname(current.pathname);
  let relPrev: string | undefined;
  let relNext: string | undefined;

  for (const link of links) {
    let target: URL;
    try {
      target = new URL(link.href, current);
    } catch {
      continue;
    }
    if (target.origin !== current.origin) continue;

    const relTokens = (link.rel ?? "").toLowerCase().split(/\s+/);
    if (relTokens.includes("next") && !relNext) relNext = target.toString();
    if ((relTokens.includes("prev") || relTokens.includes("previous")) && !relPrev) {
      relPrev = target.toString();
    }

    if (normalizePathname(target.pathname) === currentNormPath) {
      const detected = detectPaginationFromUrl(target.toString());
      if (detected?.kind === "query" && detected.page === 2) {
        return {
          kind: "query",
          paramName: detected.paramName,
          page: 1,
          minPage: 1,
          inferredFromDom: true,
          label: `?${detected.paramName}=1`,
        };
      }
    }

    const targetPath = target.pathname;
    if (targetPath.startsWith(`${currentNormPath === "/" ? "" : currentNormPath}/`)) {
      const detected = detectPaginationFromUrl(target.toString());
      if (detected?.kind === "path" && detected.page === 2) {
        return {
          kind: "path",
          page: 1,
          minPage: 1,
          prefix: detected.prefix,
          suffix: detected.suffix,
          label: "page/1",
        };
      }
    }
  }

  if (relNext || relPrev) {
    return {
      kind: "rel",
      prevUrl: relPrev,
      nextUrl: relNext,
      label: "rel",
    };
  }

  return null;
}

export function buildPageUrl(
  rawUrl: string,
  state: PaginationState,
  targetPage: number,
): string | null {
  if (state.kind === "rel") return null;
  const safePage = Math.max(state.minPage, Math.floor(targetPage));
  if (!Number.isSafeInteger(safePage)) return null;

  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }

  if (state.kind === "query") {
    u.searchParams.set(state.paramName, String(safePage));
    return u.toString();
  }

  u.pathname = `${state.prefix}${safePage}${state.suffix}`;
  return u.toString();
}

export function stepPageUrl(
  rawUrl: string,
  state: PaginationState,
  delta: number,
): string | null {
  if (delta === 0) return null;

  switch (state.kind) {
    case "query":
    case "path": {
      const next = state.page + delta;
      if (next < state.minPage) return null;
      return buildPageUrl(rawUrl, state, next);
    }
    case "rel":
      return delta > 0 ? (state.nextUrl ?? null) : (state.prevUrl ?? null);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

export function canStepPrev(state: PaginationState): boolean {
  switch (state.kind) {
    case "query":
    case "path":
      return state.page > state.minPage;
    case "rel":
      return Boolean(state.prevUrl);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

export function canStepNext(state: PaginationState): boolean {
  switch (state.kind) {
    case "query":
    case "path":
      return true;
    case "rel":
      return Boolean(state.nextUrl);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}
