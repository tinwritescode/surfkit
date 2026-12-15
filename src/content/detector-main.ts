import type { DetectedDomMedia } from "../shared/types.ts";

const CHANNEL_TAG = "__vidgrab_v1__";

interface BridgePayload {
  readonly __vidgrab: typeof CHANNEL_TAG;
  readonly items: readonly DetectedDomMedia[];
}

const reportedUrls = new Set<string>();

function emit(items: readonly DetectedDomMedia[]): void {
  const fresh = items.filter((item) => {
    if (!item.url || (!item.url.startsWith("http://") && !item.url.startsWith("https://"))) {
      return false;
    }
    if (reportedUrls.has(item.url)) return false;
    reportedUrls.add(item.url);
    return true;
  });
  if (fresh.length === 0) return;
  const payload: BridgePayload = { __vidgrab: CHANNEL_TAG, items: fresh };
  window.postMessage(payload, "*");
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asString(val: unknown): string | undefined {
  return typeof val === "string" && val.length > 0 ? val : undefined;
}

function asNumber(val: unknown): number | undefined {
  return typeof val === "number" && Number.isFinite(val) ? val : undefined;
}

function extractVimeoConfig(): void {
  const win = window as unknown as Record<string, unknown>;
  const cfg = asRecord(win["playerConfig"]);
  if (!cfg) return;
  const video = asRecord(cfg["video"]);
  const title = asString(video?.["title"]);
  const durationSec = asNumber(video?.["duration"]);
  const thumbs = asRecord(video?.["thumbs"]);
  const thumbnailUrl = asString(thumbs?.["640"]) ?? asString(thumbs?.["base"]);

  const request = asRecord(cfg["request"]);
  const files = asRecord(request?.["files"]);
  if (!files) return;

  const found: DetectedDomMedia[] = [];
  const progressive = files["progressive"];
  if (Array.isArray(progressive)) {
    for (const entry of progressive) {
      const rec = asRecord(entry);
      const url = asString(rec?.["url"]);
      if (!url) continue;
      found.push({
        url,
        kindHint: "progressive",
        title,
        thumbnailUrl,
        width: asNumber(rec?.["width"]),
        height: asNumber(rec?.["height"]),
        durationSec,
        mimeType: asString(rec?.["mime"]) ?? "video/mp4",
        source: "site-extractor",
      });
    }
  }

  for (const [key, kindHint] of [
    ["hls", "hls"],
    ["dash", "dash"],
  ] as const) {
    const group = asRecord(files[key]);
    const cdns = asRecord(group?.["cdns"]);
    const defaultCdn = asString(group?.["default_cdn"]);
    const preferred = defaultCdn ? asRecord(cdns?.[defaultCdn]) : undefined;
    const url = asString(preferred?.["url"]);
    if (url) {
      found.push({
        url,
        kindHint,
        title,
        thumbnailUrl,
        durationSec,
        source: "site-extractor",
      });
    }
  }

  emit(found);
}

function extractYouTubeConfig(): void {
  const win = window as unknown as Record<string, unknown>;
  const resp = asRecord(win["ytInitialPlayerResponse"]);
  if (!resp) return;
  const details = asRecord(resp["videoDetails"]);
  const title = asString(details?.["title"]);
  const lengthRaw = asString(details?.["lengthSeconds"]);
  const durationSec = lengthRaw ? Number.parseInt(lengthRaw, 10) : undefined;
  const thumbObj = asRecord(details?.["thumbnail"]);
  const thumbList = Array.isArray(thumbObj?.["thumbnails"]) ? thumbObj["thumbnails"] : [];
  const lastThumb = asRecord(thumbList[thumbList.length - 1]);
  const thumbnailUrl = asString(lastThumb?.["url"]);

  const streaming = asRecord(resp["streamingData"]);
  if (!streaming) return;

  const found: DetectedDomMedia[] = [];
  const hlsUrl = asString(streaming["hlsManifestUrl"]);
  if (hlsUrl) {
    found.push({ url: hlsUrl, kindHint: "hls", title, thumbnailUrl, durationSec, source: "site-extractor" });
  }
  const dashUrl = asString(streaming["dashManifestUrl"]);
  if (dashUrl) {
    found.push({ url: dashUrl, kindHint: "dash", title, thumbnailUrl, durationSec, source: "site-extractor" });
  }

  const formats = streaming["formats"];
  if (Array.isArray(formats)) {
    for (const entry of formats) {
      const rec = asRecord(entry);
      const url = asString(rec?.["url"]);
      if (!url) continue;
      const mimeRaw = asString(rec?.["mimeType"]) ?? "video/mp4";
      found.push({
        url,
        kindHint: "progressive",
        title,
        thumbnailUrl,
        width: asNumber(rec?.["width"]),
        height: asNumber(rec?.["height"]),
        durationSec,
        mimeType: mimeRaw.split(";")[0]?.trim() ?? "video/mp4",
        source: "site-extractor",
      });
    }
  }

  emit(found);
}

function extractBilibiliConfig(): void {
  const win = window as unknown as Record<string, unknown>;
  const playinfo = asRecord(win["__playinfo__"]);
  const data = asRecord(playinfo?.["data"]);
  if (!data) return;

  const initState = asRecord(win["__INITIAL_STATE__"]);
  const videoData = asRecord(initState?.["videoData"]);
  const title = asString(videoData?.["title"]);
  const thumbnailUrl = asString(videoData?.["pic"]);

  const found: DetectedDomMedia[] = [];
  const durl = data["durl"];
  if (Array.isArray(durl)) {
    for (const item of durl) {
      const rec = asRecord(item);
      const url = asString(rec?.["url"]);
      if (url) {
        found.push({
          url,
          kindHint: "progressive",
          title,
          thumbnailUrl,
          mimeType: "video/mp4",
          source: "site-extractor",
        });
      }
    }
  }
  emit(found);
}

function sniffManifestUrl(rawUrl: string): void {
  try {
    const resolved = new URL(rawUrl, window.location.href).toString();
    if (/\.m3u8(\?|$)/i.test(resolved)) {
      emit([{ url: resolved, kindHint: "hls", source: "site-extractor" }]);
    } else if (/\.mpd(\?|$)/i.test(resolved)) {
      emit([{ url: resolved, kindHint: "dash", source: "site-extractor" }]);
    }
  } catch {
    // ignore malformed URLs
  }
}

function installLightweightNetworkSniffer(): void {
  try {
    const origFetch = window.fetch;
    if (typeof origFetch === "function") {
      window.fetch = function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
        try {
          const rawUrl =
            typeof input === "string"
              ? input
              : input instanceof URL
                ? input.toString()
                : input.url;
          if (rawUrl) sniffManifestUrl(rawUrl);
        } catch {
          // never interfere with page fetch
        }
        return origFetch.call(this, input, init);
      };
    }

    const origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null,
    ): void {
      try {
        sniffManifestUrl(typeof url === "string" ? url : url.toString());
      } catch {
        // ignore
      }
      return origOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
    };
  } catch {
    // ignore if page freezes globals
  }
}

function runSiteExtractors(): void {
  try {
    extractVimeoConfig();
    extractYouTubeConfig();
    extractBilibiliConfig();
  } catch {
    // ignore site script errors
  }
}

installLightweightNetworkSniffer();

window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  const data = asRecord(event.data);
  if (data?.["__vidgrab"] === "__vidgrab_rescan_v1__") {
    reportedUrls.clear();
    runSiteExtractors();
  }
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    runSiteExtractors();
    setTimeout(runSiteExtractors, 1500);
  });
} else {
  runSiteExtractors();
  setTimeout(runSiteExtractors, 1500);
}
