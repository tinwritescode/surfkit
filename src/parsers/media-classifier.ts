import { getHeaderValue } from "../shared/headers.ts";
import type { HeaderPair } from "../shared/types.ts";

export type ClassificationResult =
  | { readonly kind: "ignore" }
  | { readonly kind: "hls"; readonly mimeType: string }
  | { readonly kind: "dash"; readonly mimeType: string }
  | {
      readonly kind: "progressive";
      readonly mimeType: string;
      readonly extension: string;
      readonly sizeBytes?: number;
      readonly audioOnly: boolean;
    };

const HLS_MIME_SET = new Set([
  "application/vnd.apple.mpegurl",
  "application/x-mpegurl",
  "audio/mpegurl",
  "audio/x-mpegurl",
]);

const DASH_MIME_SET = new Set(["application/dash+xml"]);

const PROGRESSIVE_MIME_TO_EXT: Readonly<Record<string, { ext: string; audioOnly: boolean }>> = {
  "video/mp4": { ext: "mp4", audioOnly: false },
  "video/webm": { ext: "webm", audioOnly: false },
  "video/x-matroska": { ext: "mkv", audioOnly: false },
  "video/quicktime": { ext: "mov", audioOnly: false },
  "video/x-flv": { ext: "flv", audioOnly: false },
  "video/ogg": { ext: "ogv", audioOnly: false },
  "video/3gpp": { ext: "3gp", audioOnly: false },
  "audio/mpeg": { ext: "mp3", audioOnly: true },
  "audio/mp4": { ext: "m4a", audioOnly: true },
  "audio/aac": { ext: "aac", audioOnly: true },
  "audio/webm": { ext: "webm", audioOnly: true },
  "audio/ogg": { ext: "ogg", audioOnly: true },
  "audio/flac": { ext: "flac", audioOnly: true },
  "audio/wav": { ext: "wav", audioOnly: true },
};

const SEGMENT_PATH_RE =
  /\.(ts|m4s|m4f|cmfv|cmfa|vtt|srt|ttml|key|jpg|jpeg|png|webp|gif|svg|css|js|woff2?)(\?|$)/i;

const SEGMENT_NAME_HINT_RE =
  /(?:^|[/_-])(seg|segment|chunk|frag|init|part)[-_]?\d+\.(mp4|m4s|m4a|webm|ts)(\?|$)/i;

const PROGRESSIVE_EXT_RE = /\.(mp4|webm|mkv|mov|flv|m4v|mp3|m4a|ogg|flac|wav|aac)(\?|$)/i;

function parseContentType(raw: string | undefined): string {
  if (!raw) return "";
  return (raw.split(";")[0] ?? "").trim().toLowerCase();
}

function parseTotalSize(responseHeaders: readonly HeaderPair[]): number | undefined {
  const contentRange = getHeaderValue(responseHeaders, "content-range");
  if (contentRange) {
    const m = /\/(\d+)$/.exec(contentRange.trim());
    if (m) {
      const total = Number.parseInt(m[1]!, 10);
      if (Number.isFinite(total) && total > 0) return total;
    }
  }
  const contentLength = getHeaderValue(responseHeaders, "content-length");
  if (contentLength) {
    const len = Number.parseInt(contentLength.trim(), 10);
    if (Number.isFinite(len) && len > 0) return len;
  }
  return undefined;
}

export function classifyNetworkMedia(params: {
  readonly url: string;
  readonly responseHeaders: readonly HeaderPair[];
  readonly minProgressiveBytes: number;
}): ClassificationResult {
  let pathname = "";
  try {
    const u = new URL(params.url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return { kind: "ignore" };
    pathname = u.pathname;
  } catch {
    return { kind: "ignore" };
  }

  const mime = parseContentType(getHeaderValue(params.responseHeaders, "content-type"));

  // 1. HLS playlists
  if (HLS_MIME_SET.has(mime) || /\.m3u8(\?|$)/i.test(pathname)) {
    return { kind: "hls", mimeType: mime || "application/vnd.apple.mpegurl" };
  }

  // 2. DASH manifests
  if (DASH_MIME_SET.has(mime) || /\.mpd(\?|$)/i.test(pathname)) {
    return { kind: "dash", mimeType: mime || "application/dash+xml" };
  }

  // 3. Skip individual media segments (HLS .ts / DASH .m4s / numbered chunks)
  if (SEGMENT_PATH_RE.test(pathname) || SEGMENT_NAME_HINT_RE.test(pathname)) {
    return { kind: "ignore" };
  }

  // Skip YouTube adaptive chunked videoplayback requests that have byte-range query params
  // (those are partial MSE chunks, not whole downloadable files unless extracted properly)
  if (/\/videoplayback\b/i.test(pathname) && /[?&]range=/i.test(params.url)) {
    return { kind: "ignore" };
  }

  const sizeBytes = parseTotalSize(params.responseHeaders);

  // 4. Progressive media by MIME type
  const mapped = PROGRESSIVE_MIME_TO_EXT[mime];
  if (mapped) {
    if (sizeBytes !== undefined && sizeBytes < params.minProgressiveBytes) {
      return { kind: "ignore" };
    }
    return {
      kind: "progressive",
      mimeType: mime,
      extension: mapped.ext,
      sizeBytes,
      audioOnly: mapped.audioOnly,
    };
  }

  // 5. Fallback: octet-stream or missing MIME with clear progressive extension
  if (mime === "" || mime === "application/octet-stream" || mime === "binary/octet-stream") {
    const extMatch = PROGRESSIVE_EXT_RE.exec(pathname);
    if (extMatch) {
      if (sizeBytes !== undefined && sizeBytes < params.minProgressiveBytes) {
        return { kind: "ignore" };
      }
      const ext = extMatch[1]!.toLowerCase();
      const audioOnly = ["mp3", "m4a", "ogg", "flac", "wav", "aac"].includes(ext);
      return {
        kind: "progressive",
        mimeType: audioOnly ? `audio/${ext}` : `video/${ext}`,
        extension: ext,
        sizeBytes,
        audioOnly,
      };
    }
  }

  return { kind: "ignore" };
}
