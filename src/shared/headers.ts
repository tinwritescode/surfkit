import type { HeaderPair } from "./types.ts";

const REPLAYABLE_HEADERS = new Set([
  "referer",
  "origin",
  "user-agent",
  "cookie",
  "authorization",
  "accept-language",
]);

/**
 * Keeps only request headers that CDNs check when serving media playlists/segments.
 */
export function filterReplayHeaders(
  headers: readonly { readonly name: string; readonly value?: string }[] | undefined,
): HeaderPair[] {
  if (!headers) return [];
  const seen = new Map<string, HeaderPair>();
  for (const h of headers) {
    const lower = h.name.toLowerCase();
    if (!REPLAYABLE_HEADERS.has(lower) || !h.value) continue;
    seen.set(lower, { name: h.name, value: h.value });
  }
  return Array.from(seen.values());
}

export function getHeaderValue(
  headers: readonly { readonly name: string; readonly value?: string }[] | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const h of headers) {
    if (h.name.toLowerCase() === target && h.value !== undefined) {
      return h.value;
    }
  }
  return undefined;
}

/**
 * Extracts origins/hosts that a download will hit so temporary DNR session rules
 * cover both the manifest host and optional separate audio host.
 */
export function collectTargetDomains(urls: readonly string[]): string[] {
  const domains = new Set<string>();
  for (const raw of urls) {
    try {
      const parsed = new URL(raw);
      if (parsed.hostname) domains.add(parsed.hostname);
    } catch {
      // ignore invalid url
    }
  }
  return Array.from(domains);
}
