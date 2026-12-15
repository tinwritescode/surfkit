import type { ContentToServiceMessage, DetectedDomMedia, PageMetadata } from "../shared/types.ts";

const MAIN_CHANNEL_TAG = "__vidgrab_v1__";
const RESCAN_TAG = "__vidgrab_rescan_v1__";

const reportedDomUrls = new Set<string>();

function getPageMetadata(): PageMetadata {
  const ogTitle = document
    .querySelector<HTMLMetaElement>('meta[property="og:title"], meta[name="twitter:title"]')
    ?.content?.trim();
  const title = ogTitle || document.title?.trim() || window.location.hostname;

  const thumbnailSelectors = [
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
    'link[rel="image_src"]',
    'link[rel="thumbnail"]',
  ];
  let thumbnailUrl: string | undefined;
  for (const sel of thumbnailSelectors) {
    const el = document.querySelector(sel);
    const val = el?.getAttribute("content") ?? el?.getAttribute("href");
    if (val) {
      try {
        thumbnailUrl = new URL(val, window.location.href).toString();
        break;
      } catch {
        // skip
      }
    }
  }
  if (!thumbnailUrl) {
    const poster = document.querySelector<HTMLVideoElement>("video[poster]")?.poster;
    if (poster) thumbnailUrl = poster;
  }

  return {
    title,
    pageUrl: window.location.href,
    thumbnailUrl,
  };
}

function sendToService(msg: ContentToServiceMessage): void {
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {
      // extension context may reload
    });
  } catch {
    // ignore invalidated context
  }
}

function extractDataSources(el: HTMLMediaElement): Array<{ src: string; type?: string }> {
  const raw = el.getAttribute("data-sources");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: Array<{ src: string; type?: string }> = [];
    for (const entry of parsed) {
      if (typeof entry !== "object" || entry === null) continue;
      const src = (entry as Record<string, unknown>)["src"];
      const type = (entry as Record<string, unknown>)["type"];
      if (typeof src === "string" && (src.startsWith("http://") || src.startsWith("https://"))) {
        out.push({ src, type: typeof type === "string" ? type : undefined });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function scanDomMedia(force = false): void {
  if (force) reportedDomUrls.clear();
  const isTopFrame = window.top === window;
  const meta = getPageMetadata();
  const found: DetectedDomMedia[] = [];

  const elements = document.querySelectorAll<HTMLMediaElement>("video, audio");
  for (const el of elements) {
    const isVideo = el.tagName.toLowerCase() === "video";
    const videoEl = isVideo ? (el as HTMLVideoElement) : null;
    const sources = new Map<string, string | undefined>();
    if (el.currentSrc) sources.set(el.currentSrc, undefined);
    if (el.src) sources.set(el.src, undefined);
    for (const source of el.querySelectorAll<HTMLSourceElement>("source[src]")) {
      if (source.src) sources.set(source.src, source.type || undefined);
    }
    for (const ds of extractDataSources(el)) {
      sources.set(ds.src, ds.type);
    }

    for (const [raw, mimeType] of sources) {
      if (!raw.startsWith("http://") && !raw.startsWith("https://")) continue;
      if (reportedDomUrls.has(raw)) continue;
      reportedDomUrls.add(raw);

      const kindHint =
        /\.m3u8(\?|$)/i.test(raw) || mimeType?.includes("mpegurl")
          ? "hls"
          : /\.mpd(\?|$)/i.test(raw) || mimeType?.includes("dash+xml")
            ? "dash"
            : "progressive";

      found.push({
        url: raw,
        kindHint,
        title: el.title?.trim() || (isTopFrame ? meta.title : undefined),
        thumbnailUrl: videoEl?.poster || (isTopFrame ? meta.thumbnailUrl : undefined),
        width: videoEl && videoEl.videoWidth > 0 ? videoEl.videoWidth : undefined,
        height: videoEl && videoEl.videoHeight > 0 ? videoEl.videoHeight : undefined,
        durationSec: Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined,
        mimeType,
        audioOnly: !isVideo,
        source: "dom",
      });
    }
  }

  if (found.length > 0) {
    sendToService({ type: "content:mediaFound", items: found, meta: isTopFrame ? meta : undefined });
  } else if (isTopFrame) {
    sendToService({ type: "content:pageMeta", meta });
  }
}

// Bridge messages from MAIN world site extractors
window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  const data = event.data as unknown;
  if (
    typeof data === "object" &&
    data !== null &&
    (data as Record<string, unknown>)["__vidgrab"] === MAIN_CHANNEL_TAG
  ) {
    const items = (data as { items?: unknown }).items;
    if (Array.isArray(items) && items.length > 0) {
      sendToService({
        type: "content:mediaFound",
        items: items as DetectedDomMedia[],
        meta: getPageMetadata(),
      });
    }
  }
});

// Listen for explicit rescan requests from the service worker / UI
chrome.runtime.onMessage.addListener((msg: unknown) => {
  if (
    typeof msg === "object" &&
    msg !== null &&
    (msg as { type?: unknown }).type === "service:rescanDom"
  ) {
    scanDomMedia(true);
    window.postMessage({ __vidgrab: RESCAN_TAG }, "*");
  }
});

let scanTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleScan(): void {
  if (scanTimer !== undefined) return;
  scanTimer = setTimeout(() => {
    scanTimer = undefined;
    scanDomMedia();
  }, 600);
}

function init(): void {
  scanDomMedia();
  const observer = new MutationObserver(() => scheduleScan());
  if (document.documentElement) {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src"],
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
