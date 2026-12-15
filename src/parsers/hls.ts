import type { MediaVariant } from "../shared/types.ts";
import { formatBitrate } from "../shared/filename.ts";

export interface HlsByteRange {
  readonly length: number;
  readonly offset: number;
}

export interface HlsKeyInfo {
  readonly method: "NONE" | "AES-128" | "SAMPLE-AES" | "OTHER";
  readonly uri?: string;
  readonly ivHex?: string;
}

export interface HlsInitMap {
  readonly uri: string;
  readonly byteRange?: HlsByteRange;
}

export interface HlsSegment {
  readonly index: number;
  readonly sequence: number;
  readonly uri: string;
  readonly duration: number;
  readonly byteRange?: HlsByteRange;
  readonly key?: HlsKeyInfo;
  readonly map?: HlsInitMap;
}

export interface HlsMasterPlaylist {
  readonly kind: "master";
  readonly variants: readonly MediaVariant[];
  readonly audioGroups: ReadonlyMap<string, string>;
}

export interface HlsMediaPlaylist {
  readonly kind: "media";
  readonly segments: readonly HlsSegment[];
  readonly totalDuration: number;
  readonly isLive: boolean;
  readonly mediaSequence: number;
  readonly encrypted: boolean;
  readonly hasDrm: boolean;
  readonly isFmp4: boolean;
  readonly isSubtitleOnly: boolean;
}

export type ParsedHlsPlaylist = HlsMasterPlaylist | HlsMediaPlaylist;

const SUBTITLE_EXT_RE = /\.(vtt|webvtt|srt|ttml|dfxp|xml)$/i;

export function parseAttributeList(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  while (i < raw.length) {
    while (i < raw.length && (raw[i] === "," || raw[i] === " " || raw[i] === "\t")) i++;
    const eq = raw.indexOf("=", i);
    if (eq === -1) break;
    const key = raw.slice(i, eq).trim().toUpperCase();
    i = eq + 1;
    let value = "";
    if (raw[i] === '"') {
      i++;
      const start = i;
      while (i < raw.length && raw[i] !== '"') i++;
      value = raw.slice(start, i);
      if (raw[i] === '"') i++;
    } else {
      const start = i;
      while (i < raw.length && raw[i] !== ",") i++;
      value = raw.slice(start, i).trim();
    }
    if (key) attrs[key] = value;
  }
  return attrs;
}

export function resolvePlaylistUrl(uri: string, baseUrl: string): string {
  try {
    return new URL(uri, baseUrl).toString();
  } catch {
    return uri;
  }
}

function parseByteRange(raw: string, prevEnd: number): HlsByteRange | undefined {
  const [lenStr, offStr] = raw.split("@");
  const length = Number.parseInt(lenStr ?? "", 10);
  if (!Number.isFinite(length) || length <= 0) return undefined;
  const offset = offStr !== undefined ? Number.parseInt(offStr, 10) : prevEnd;
  if (!Number.isFinite(offset) || offset < 0) return undefined;
  return { length, offset };
}

function buildVariantLabel(params: {
  height?: number;
  width?: number;
  bandwidth?: number;
  frameRate?: number;
  audioOnly?: boolean;
  name?: string;
}): string {
  if (params.audioOnly) {
    const bw = formatBitrate(params.bandwidth);
    return params.name ? `Audio (${params.name})` : bw ? `Audio ${bw}` : "Audio";
  }
  const parts: string[] = [];
  if (params.height) {
    const fps = params.frameRate && params.frameRate > 45 ? `${Math.round(params.frameRate)}fps` : "";
    parts.push(`${params.height}p${fps}`);
  } else if (params.width) {
    parts.push(`${params.width}w`);
  }
  const bw = formatBitrate(params.bandwidth);
  if (bw) parts.push(bw);
  return parts.length > 0 ? parts.join(" · ") : "HLS Stream";
}

export function parseHlsPlaylist(content: string, baseUrl: string): ParsedHlsPlaylist | null {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0 || !lines[0]!.startsWith("#EXTM3U")) {
    return null;
  }

  const isMaster = lines.some(
    (l) => l.startsWith("#EXT-X-STREAM-INF:") || l.startsWith("#EXT-X-I-FRAME-STREAM-INF:"),
  );

  if (isMaster) {
    return parseMaster(lines, baseUrl);
  }
  return parseMedia(lines, baseUrl);
}

function parseMaster(lines: readonly string[], baseUrl: string): HlsMasterPlaylist {
  const audioGroups = new Map<string, string>();
  const audioOnlyVariants: MediaVariant[] = [];

  // First pass: collect #EXT-X-MEDIA audio renditions
  for (const line of lines) {
    if (!line.startsWith("#EXT-X-MEDIA:")) continue;
    const attrs = parseAttributeList(line.slice("#EXT-X-MEDIA:".length));
    if (attrs["TYPE"] !== "AUDIO" || !attrs["URI"]) continue;
    const groupId = attrs["GROUP-ID"] ?? "default";
    const resolved = resolvePlaylistUrl(attrs["URI"], baseUrl);
    const isDefault = attrs["DEFAULT"] === "YES" || attrs["AUTOSELECT"] === "YES";
    if (!audioGroups.has(groupId) || isDefault) {
      audioGroups.set(groupId, resolved);
    }
    audioOnlyVariants.push({
      id: `audio-${audioOnlyVariants.length}`,
      label: buildVariantLabel({ audioOnly: true, name: attrs["NAME"] ?? attrs["LANGUAGE"] }),
      url: resolved,
      audioOnly: true,
    });
  }

  // Second pass: collect #EXT-X-STREAM-INF variants
  const variants: MediaVariant[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
    const attrs = parseAttributeList(line.slice("#EXT-X-STREAM-INF:".length));
    let uriLine: string | undefined;
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j]!.startsWith("#")) {
        uriLine = lines[j];
        i = j;
        break;
      }
    }
    if (!uriLine) continue;

    const url = resolvePlaylistUrl(uriLine, baseUrl);
    const bandwidth = attrs["BANDWIDTH"] ? Number.parseInt(attrs["BANDWIDTH"], 10) : undefined;
    const frameRate = attrs["FRAME-RATE"] ? Number.parseFloat(attrs["FRAME-RATE"]) : undefined;
    let width: number | undefined;
    let height: number | undefined;
    if (attrs["RESOLUTION"]) {
      const m = /^(\d+)x(\d+)$/i.exec(attrs["RESOLUTION"]);
      if (m) {
        width = Number.parseInt(m[1]!, 10);
        height = Number.parseInt(m[2]!, 10);
      }
    }
    const codecs = attrs["CODECS"];
    const audioOnly = Boolean(codecs && !/(avc|hvc|hev|vp09|vp9|av01)/i.test(codecs) && /(mp4a|opus|ac-3|ec-3|mp3)/i.test(codecs));
    const audioGroupId = attrs["AUDIO"];
    const audioUrl = !audioOnly && audioGroupId ? audioGroups.get(audioGroupId) : undefined;

    variants.push({
      id: `hls-${variants.length}`,
      label: buildVariantLabel({ height, width, bandwidth, frameRate, audioOnly }),
      url,
      audioUrl,
      bandwidth: Number.isFinite(bandwidth) ? bandwidth : undefined,
      width,
      height,
      codecs,
      frameRate: Number.isFinite(frameRate) ? frameRate : undefined,
      audioOnly,
    });
  }

  // Sort highest resolution / bandwidth first
  variants.sort((a, b) => {
    const hDiff = (b.height ?? 0) - (a.height ?? 0);
    if (hDiff !== 0) return hDiff;
    return (b.bandwidth ?? 0) - (a.bandwidth ?? 0);
  });

  // Deduplicate exact URL matches
  const seenUrls = new Set<string>();
  const unique: MediaVariant[] = [];
  for (const v of [...variants, ...audioOnlyVariants]) {
    const dedupeKey = `${v.url}|${v.audioUrl ?? ""}`;
    if (seenUrls.has(dedupeKey)) continue;
    seenUrls.add(dedupeKey);
    unique.push(v);
  }

  return {
    kind: "master",
    variants: unique,
    audioGroups,
  };
}

function parseMedia(lines: readonly string[], baseUrl: string): HlsMediaPlaylist {
  let mediaSequence = 0;
  let isLive = true;
  let currentKey: HlsKeyInfo | undefined;
  let currentMap: HlsInitMap | undefined;
  let pendingDuration = 0;
  let pendingByteRange: HlsByteRange | undefined;
  let prevByteEnd = 0;
  let encrypted = false;
  let hasDrm = false;
  let isFmp4 = false;

  const segments: HlsSegment[] = [];

  for (const line of lines) {
    if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) {
      const val = Number.parseInt(line.slice("#EXT-X-MEDIA-SEQUENCE:".length), 10);
      if (Number.isFinite(val)) mediaSequence = val;
      continue;
    }

    if (line.startsWith("#EXT-X-ENDLIST")) {
      isLive = false;
      continue;
    }

    if (line.startsWith("#EXT-X-PLAYLIST-TYPE:")) {
      if (line.slice("#EXT-X-PLAYLIST-TYPE:".length).trim().toUpperCase() === "VOD") {
        isLive = false;
      }
      continue;
    }

    if (line.startsWith("#EXT-X-KEY:")) {
      const attrs = parseAttributeList(line.slice("#EXT-X-KEY:".length));
      const methodRaw = (attrs["METHOD"] ?? "NONE").toUpperCase();
      if (methodRaw === "NONE") {
        currentKey = undefined;
      } else if (methodRaw === "AES-128") {
        encrypted = true;
        currentKey = {
          method: "AES-128",
          uri: attrs["URI"] ? resolvePlaylistUrl(attrs["URI"], baseUrl) : undefined,
          ivHex: attrs["IV"],
        };
      } else if (methodRaw === "SAMPLE-AES" || methodRaw === "SAMPLE-AES-CTR") {
        encrypted = true;
        hasDrm = true;
        currentKey = {
          method: "SAMPLE-AES",
          uri: attrs["URI"] ? resolvePlaylistUrl(attrs["URI"], baseUrl) : undefined,
          ivHex: attrs["IV"],
        };
      } else {
        encrypted = true;
        hasDrm = true;
        currentKey = { method: "OTHER" };
      }
      continue;
    }

    if (line.startsWith("#EXT-X-MAP:")) {
      const attrs = parseAttributeList(line.slice("#EXT-X-MAP:".length));
      if (attrs["URI"]) {
        isFmp4 = true;
        const mapRange = attrs["BYTERANGE"] ? parseByteRange(attrs["BYTERANGE"], 0) : undefined;
        currentMap = {
          uri: resolvePlaylistUrl(attrs["URI"], baseUrl),
          byteRange: mapRange,
        };
      }
      continue;
    }

    if (line.startsWith("#EXT-X-BYTERANGE:")) {
      pendingByteRange = parseByteRange(line.slice("#EXT-X-BYTERANGE:".length).trim(), prevByteEnd);
      continue;
    }

    if (line.startsWith("#EXTINF:")) {
      const raw = line.slice("#EXTINF:".length).split(",")[0] ?? "0";
      const dur = Number.parseFloat(raw);
      pendingDuration = Number.isFinite(dur) ? dur : 0;
      continue;
    }

    if (line.startsWith("#")) continue;

    const uri = resolvePlaylistUrl(line, baseUrl);
    if (/\.(m4s|mp4|cmfv|cmfa)(\?|$)/i.test(uri)) {
      isFmp4 = true;
    }
    if (pendingByteRange) {
      prevByteEnd = pendingByteRange.offset + pendingByteRange.length;
    }

    segments.push({
      index: segments.length,
      sequence: mediaSequence + segments.length,
      uri,
      duration: pendingDuration,
      byteRange: pendingByteRange,
      key: currentKey,
      map: currentMap,
    });

    pendingDuration = 0;
    pendingByteRange = undefined;
  }

  const totalDuration = segments.reduce((acc, s) => acc + s.duration, 0);
  const isSubtitleOnly =
    segments.length > 0 &&
    segments.every((s) => {
      const cleanPath = s.uri.split(/[?#]/)[0] ?? "";
      return SUBTITLE_EXT_RE.test(cleanPath);
    });

  return {
    kind: "media",
    segments,
    totalDuration,
    isLive,
    mediaSequence,
    encrypted,
    hasDrm,
    isFmp4,
    isSubtitleOnly,
  };
}
