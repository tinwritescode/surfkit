import type { MediaItem, PageMetadata } from "../shared/types.ts";

export interface SerializedTabStore {
  readonly mediaByTab: Record<string, readonly MediaItem[]>;
  readonly subPlaylistsByTab: Record<string, readonly string[]>;
  readonly metaByTab: Record<string, PageMetadata>;
}

/**
 * Cleans leading unread-count prefixes such as "(3) Video Title" or "• Live"
 * commonly added by web apps to browser tab titles.
 */
export function cleanTabTitle(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/^\(\d+\+?\)\s+/, "")
    .replace(/^[•·●]\s+/, "")
    .trim();
}

export function normalizeMediaKey(url: string): string {
  try {
    const u = new URL(url);
    for (const param of ["_", "cb", "cachebuster", "rnd", "nocache"]) {
      u.searchParams.delete(param);
    }
    return u.toString();
  } catch {
    return url;
  }
}

export class TabMediaStore {
  private readonly mediaByTab = new Map<number, Map<string, MediaItem>>();
  private readonly subPlaylistUrlsByTab = new Map<number, Set<string>>();
  private readonly metaByTab = new Map<number, PageMetadata>();

  setPageMeta(tabId: number, meta: PageMetadata): boolean {
    const cleanedTitle = cleanTabTitle(meta.title);
    const prev = this.metaByTab.get(tabId);
    const next: PageMetadata = {
      title: cleanedTitle || prev?.title || "",
      pageUrl: meta.pageUrl || prev?.pageUrl || "",
      thumbnailUrl: meta.thumbnailUrl ?? prev?.thumbnailUrl,
    };
    this.metaByTab.set(tabId, next);

    let updated = false;
    const items = this.mediaByTab.get(tabId);
    if (!items) return false;

    for (const [key, item] of items) {
      const shouldUpdateTitle =
        Boolean(next.title) &&
        item.title !== next.title &&
        (item.titleFromTab === true ||
          !item.title ||
          item.title === "Untitled video" ||
          item.title.startsWith("http"));
      const shouldUpdateThumb = !item.thumbnailUrl && Boolean(next.thumbnailUrl);
      const shouldUpdatePageUrl = Boolean(next.pageUrl) && !item.pageUrl;

      if (shouldUpdateTitle || shouldUpdateThumb || shouldUpdatePageUrl) {
        items.set(key, {
          ...item,
          title: shouldUpdateTitle ? next.title : item.title,
          thumbnailUrl: item.thumbnailUrl ?? next.thumbnailUrl,
          pageUrl: item.pageUrl || next.pageUrl,
        });
        updated = true;
      }
    }
    return updated;
  }

  getPageMeta(tabId: number): PageMetadata | undefined {
    return this.metaByTab.get(tabId);
  }

  addMedia(tabId: number, item: MediaItem): boolean {
    const key = normalizeMediaKey(item.url);

    // If this is a single HLS media playlist already listed inside a master playlist on this tab, skip clutter
    if (item.kind === "hls" && !item.isMaster) {
      const knownSubs = this.subPlaylistUrlsByTab.get(tabId);
      if (knownSubs?.has(key)) return false;
    }

    let bucket = this.mediaByTab.get(tabId);
    if (!bucket) {
      bucket = new Map();
      this.mediaByTab.set(tabId, bucket);
    }

    // If this is an HLS master playlist, record its child variant URLs and prune any previously detected sub-playlists
    if (item.kind === "hls" && item.isMaster) {
      let subs = this.subPlaylistUrlsByTab.get(tabId);
      if (!subs) {
        subs = new Set();
        this.subPlaylistUrlsByTab.set(tabId, subs);
      }
      for (const v of item.variants) {
        const subKey = normalizeMediaKey(v.url);
        subs.add(subKey);
        if (subKey !== key) {
          bucket.delete(subKey);
        }
        if (v.audioUrl) {
          const audioKey = normalizeMediaKey(v.audioUrl);
          subs.add(audioKey);
          if (audioKey !== key) {
            bucket.delete(audioKey);
          }
        }
      }
    }

    const existing = bucket.get(key);
    if (existing) {
      const keepExistingExplicitTitle = !existing.titleFromTab && item.titleFromTab;
      const mergedTitle = keepExistingExplicitTitle ? existing.title : item.title || existing.title;
      const mergedTitleFromTab = keepExistingExplicitTitle
        ? false
        : item.titleFromTab ?? existing.titleFromTab;

      const merged: MediaItem =
        item.kind === "hls" && existing.kind === "hls"
          ? {
              ...existing,
              ...item,
              id: existing.id,
              title: mergedTitle,
              titleFromTab: mergedTitleFromTab,
              headers: item.headers.length > 0 ? item.headers : existing.headers,
              thumbnailUrl: item.thumbnailUrl ?? existing.thumbnailUrl,
              durationSec: item.durationSec ?? existing.durationSec,
              variants: item.variants.length > 0 ? item.variants : existing.variants,
            }
          : item.kind === "dash" && existing.kind === "dash"
            ? {
                ...existing,
                ...item,
                id: existing.id,
                title: mergedTitle,
                titleFromTab: mergedTitleFromTab,
                headers: item.headers.length > 0 ? item.headers : existing.headers,
                thumbnailUrl: item.thumbnailUrl ?? existing.thumbnailUrl,
                durationSec: item.durationSec ?? existing.durationSec,
                variants: item.variants.length > 0 ? item.variants : existing.variants,
              }
            : {
                ...existing,
                ...item,
                id: existing.id,
                title: mergedTitle,
                titleFromTab: mergedTitleFromTab,
                headers: item.headers.length > 0 ? item.headers : existing.headers,
                thumbnailUrl: item.thumbnailUrl ?? existing.thumbnailUrl,
                sizeBytes: item.sizeBytes ?? existing.sizeBytes,
                durationSec: item.durationSec ?? existing.durationSec,
              };
      bucket.set(key, merged);
      return true;
    }

    bucket.set(key, item);
    return true;
  }

  getTabMedia(tabId: number): MediaItem[] {
    const bucket = this.mediaByTab.get(tabId);
    if (!bucket) return [];
    const list = Array.from(bucket.values());
    list.sort((a, b) => {
      const rank = (m: MediaItem): number =>
        m.kind === "hls" && m.isMaster ? 3 : m.kind === "dash" ? 3 : m.kind === "hls" ? 2 : 1;
      const rDiff = rank(b) - rank(a);
      if (rDiff !== 0) return rDiff;
      return b.detectedAt - a.detectedAt;
    });
    return list;
  }

  findById(tabId: number, mediaId: string): MediaItem | undefined {
    const bucket = this.mediaByTab.get(tabId);
    if (!bucket) return undefined;
    for (const item of bucket.values()) {
      if (item.id === mediaId) return item;
    }
    return undefined;
  }

  clearTab(tabId: number): void {
    this.mediaByTab.delete(tabId);
    this.subPlaylistUrlsByTab.delete(tabId);
    this.metaByTab.delete(tabId);
  }

  count(tabId: number): number {
    return this.mediaByTab.get(tabId)?.size ?? 0;
  }

  serialize(): SerializedTabStore {
    const mediaByTab: Record<string, readonly MediaItem[]> = {};
    for (const [tabId, bucket] of this.mediaByTab) {
      if (bucket.size > 0) {
        mediaByTab[String(tabId)] = Array.from(bucket.values());
      }
    }
    const subPlaylistsByTab: Record<string, readonly string[]> = {};
    for (const [tabId, subs] of this.subPlaylistUrlsByTab) {
      if (subs.size > 0) {
        subPlaylistsByTab[String(tabId)] = Array.from(subs);
      }
    }
    const metaByTab: Record<string, PageMetadata> = {};
    for (const [tabId, meta] of this.metaByTab) {
      metaByTab[String(tabId)] = meta;
    }
    return { mediaByTab, subPlaylistsByTab, metaByTab };
  }

  hydrate(snapshot: SerializedTabStore | undefined): void {
    if (!snapshot) return;
    for (const [rawTabId, meta] of Object.entries(snapshot.metaByTab ?? {})) {
      const tabId = Number.parseInt(rawTabId, 10);
      if (Number.isFinite(tabId) && !this.metaByTab.has(tabId)) {
        this.metaByTab.set(tabId, meta);
      }
    }
    for (const [rawTabId, subs] of Object.entries(snapshot.subPlaylistsByTab ?? {})) {
      const tabId = Number.parseInt(rawTabId, 10);
      if (!Number.isFinite(tabId)) continue;
      let set = this.subPlaylistUrlsByTab.get(tabId);
      if (!set) {
        set = new Set();
        this.subPlaylistUrlsByTab.set(tabId, set);
      }
      for (const s of subs) set.add(s);
    }
    for (const [rawTabId, items] of Object.entries(snapshot.mediaByTab ?? {})) {
      const tabId = Number.parseInt(rawTabId, 10);
      if (!Number.isFinite(tabId)) continue;
      for (const item of items) {
        this.addMedia(tabId, item);
      }
    }
  }
}
