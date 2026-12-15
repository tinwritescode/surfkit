import type { MediaVariant } from "../shared/types.ts";
import { formatBitrate } from "../shared/filename.ts";

export interface DashSegmentRef {
  readonly url: string;
  readonly byteRange?: { readonly start: number; readonly end: number };
}

export interface DashRepresentation {
  readonly id: string;
  readonly kind: "video" | "audio";
  readonly mimeType: string;
  readonly codecs?: string;
  readonly bandwidth: number;
  readonly width?: number;
  readonly height?: number;
  readonly frameRate?: number;
  readonly initUrl?: string;
  readonly segments: readonly DashSegmentRef[];
}

export interface ParsedDashManifest {
  readonly durationSec?: number;
  readonly isLive: boolean;
  readonly drmProtected: boolean;
  readonly videoReps: readonly DashRepresentation[];
  readonly audioReps: readonly DashRepresentation[];
  readonly variants: readonly MediaVariant[];
}

interface XmlNode {
  readonly tag: string;
  readonly attrs: Record<string, string>;
  readonly text: string;
  readonly children: XmlNode[];
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseXmlAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    attrs[m[1]!] = decodeXmlEntities(m[2] ?? m[3] ?? "");
  }
  return attrs;
}

/**
 * Lightweight zero-dependency XML tree parser so MPD parsing works cleanly in
 * Service Workers (no DOMParser), Offscreen Documents, and Vitest Node tests.
 */
function parseXml(xml: string): XmlNode | null {
  const cleaned = xml
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  const tokenRe = /<(\/?)([A-Za-z0-9_:-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;

  while ((m = tokenRe.exec(cleaned)) !== null) {
    if (m[5] !== undefined) {
      const top = stack[stack.length - 1];
      if (top) {
        const trimmed = m[5].trim();
        if (trimmed) {
          (top as { text: string }).text += decodeXmlEntities(trimmed);
        }
      }
      continue;
    }

    const isClose = m[1] === "/";
    const rawTag = m[2]!;
    const tag = rawTag.includes(":") ? rawTag.split(":").pop()! : rawTag;
    const attrStr = m[3] ?? "";
    const isSelfClose = m[4] === "/";

    if (isClose) {
      while (stack.length > 0) {
        const popped = stack.pop()!;
        if (popped.tag === tag) break;
      }
      continue;
    }

    const node: XmlNode = {
      tag,
      attrs: parseXmlAttrs(attrStr),
      text: "",
      children: [],
    };
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(node);
    } else if (!root) {
      root = node;
    }
    if (!isSelfClose) {
      stack.push(node);
    }
  }
  return root;
}

function findChildren(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((c) => c.tag === tag);
}

function findFirst(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

export function parseIsoDuration(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(raw.trim());
  if (!m) return undefined;
  const days = Number.parseFloat(m[1] ?? "0");
  const hours = Number.parseFloat(m[2] ?? "0");
  const minutes = Number.parseFloat(m[3] ?? "0");
  const seconds = Number.parseFloat(m[4] ?? "0");
  const total = days * 86400 + hours * 3600 + minutes * 60 + seconds;
  return total > 0 ? total : undefined;
}

function resolveDashUrl(rel: string, base: string): string {
  try {
    return new URL(rel, base).toString();
  } catch {
    return rel;
  }
}

function substituteTemplate(
  template: string,
  vars: { repId: string; bandwidth: number; number?: number; time?: number },
): string {
  return template.replace(/\$([A-Za-z]+)(?:%0(\d+)d)?\$/g, (_match, name: string, padWidth?: string) => {
    const pad = (n: number): string =>
      padWidth ? String(n).padStart(Number.parseInt(padWidth, 10), "0") : String(n);
    switch (name) {
      case "RepresentationID":
        return vars.repId;
      case "Bandwidth":
        return pad(vars.bandwidth);
      case "Number":
        return vars.number !== undefined ? pad(vars.number) : "";
      case "Time":
        return vars.time !== undefined ? pad(vars.time) : "";
      default:
        return "";
    }
  });
}

function extractBaseUrl(node: XmlNode, inherited: string): string {
  const baseNode = findFirst(node, "BaseURL");
  if (!baseNode || !baseNode.text) return inherited;
  return resolveDashUrl(baseNode.text, inherited);
}

function buildSegmentsFromTemplate(
  tpl: XmlNode,
  baseUrl: string,
  repId: string,
  bandwidth: number,
  periodDurationSec: number | undefined,
): { initUrl?: string; segments: DashSegmentRef[] } {
  const initTpl = tpl.attrs["initialization"];
  const mediaTpl = tpl.attrs["media"];
  const timescale = Number.parseInt(tpl.attrs["timescale"] ?? "1", 10) || 1;
  const startNumber = Number.parseInt(tpl.attrs["startNumber"] ?? "1", 10);
  const segDuration = tpl.attrs["duration"] ? Number.parseInt(tpl.attrs["duration"], 10) : undefined;

  const initUrl = initTpl
    ? resolveDashUrl(substituteTemplate(initTpl, { repId, bandwidth }), baseUrl)
    : undefined;

  if (!mediaTpl) return { initUrl, segments: [] };

  const segments: DashSegmentRef[] = [];
  const timeline = findFirst(tpl, "SegmentTimeline");

  if (timeline) {
    let currentTime = 0;
    let currentNum = Number.isFinite(startNumber) ? startNumber : 1;
    for (const sNode of findChildren(timeline, "S")) {
      if (sNode.attrs["t"] !== undefined) {
        currentTime = Number.parseInt(sNode.attrs["t"]!, 10);
      }
      const d = Number.parseInt(sNode.attrs["d"] ?? "0", 10);
      const r = Number.parseInt(sNode.attrs["r"] ?? "0", 10);
      const repeatCount = r >= 0 ? r + 1 : 1;
      for (let i = 0; i < repeatCount; i++) {
        const uri = substituteTemplate(mediaTpl, {
          repId,
          bandwidth,
          number: currentNum,
          time: currentTime,
        });
        segments.push({ url: resolveDashUrl(uri, baseUrl) });
        currentNum++;
        currentTime += d;
      }
    }
    return { initUrl, segments };
  }

  if (segDuration && segDuration > 0 && periodDurationSec && periodDurationSec > 0) {
    const count = Math.ceil((periodDurationSec * timescale) / segDuration);
    const maxSegments = Math.min(count, 20_000);
    const start = Number.isFinite(startNumber) ? startNumber : 1;
    for (let i = 0; i < maxSegments; i++) {
      const num = start + i;
      const uri = substituteTemplate(mediaTpl, {
        repId,
        bandwidth,
        number: num,
        time: i * segDuration,
      });
      segments.push({ url: resolveDashUrl(uri, baseUrl) });
    }
  }

  return { initUrl, segments };
}

function buildSegmentsFromList(
  listNode: XmlNode,
  baseUrl: string,
): { initUrl?: string; segments: DashSegmentRef[] } {
  const initNode = findFirst(listNode, "Initialization");
  const initUrl = initNode?.attrs["sourceURL"]
    ? resolveDashUrl(initNode.attrs["sourceURL"], baseUrl)
    : undefined;

  const segments: DashSegmentRef[] = [];
  for (const su of findChildren(listNode, "SegmentURL")) {
    const media = su.attrs["media"];
    if (!media) continue;
    let byteRange: { start: number; end: number } | undefined;
    if (su.attrs["mediaRange"]) {
      const [s, e] = su.attrs["mediaRange"].split("-").map((n) => Number.parseInt(n, 10));
      if (s !== undefined && e !== undefined && Number.isFinite(s) && Number.isFinite(e)) {
        byteRange = { start: s, end: e };
      }
    }
    segments.push({ url: resolveDashUrl(media, baseUrl), byteRange });
  }
  return { initUrl, segments };
}

export function parseDashManifest(xml: string, mpdUrl: string): ParsedDashManifest | null {
  const root = parseXml(xml);
  if (!root || root.tag !== "MPD") return null;

  const isLive = (root.attrs["type"] ?? "static").toLowerCase() === "dynamic";
  const mpdDuration = parseIsoDuration(root.attrs["mediaPresentationDuration"]);
  const mpdBase = extractBaseUrl(root, mpdUrl);

  let drmProtected = false;
  const videoReps: DashRepresentation[] = [];
  const audioReps: DashRepresentation[] = [];

  for (const period of findChildren(root, "Period")) {
    const periodBase = extractBaseUrl(period, mpdBase);
    const periodDuration = parseIsoDuration(period.attrs["duration"]) ?? mpdDuration;

    for (const adaptation of findChildren(period, "AdaptationSet")) {
      const adaptBase = extractBaseUrl(adaptation, periodBase);
      const adaptMime = adaptation.attrs["mimeType"] ?? "";
      const adaptContentType = adaptation.attrs["contentType"] ?? "";
      const adaptTemplate = findFirst(adaptation, "SegmentTemplate");
      const adaptList = findFirst(adaptation, "SegmentList");

      if (findChildren(adaptation, "ContentProtection").some((cp) => {
        const scheme = (cp.attrs["schemeIdUri"] ?? "").toLowerCase();
        return scheme.includes("edef8ba9") || scheme.includes("9a04f079") || scheme.includes("mp4protection");
      })) {
        drmProtected = true;
      }

      for (const rep of findChildren(adaptation, "Representation")) {
        if (findChildren(rep, "ContentProtection").length > 0) {
          drmProtected = true;
        }
        const mimeType = rep.attrs["mimeType"] ?? adaptMime;
        const isVideo =
          adaptContentType === "video" ||
          mimeType.startsWith("video/") ||
          Boolean(rep.attrs["height"] || rep.attrs["width"]);
        const isAudio = !isVideo && (adaptContentType === "audio" || mimeType.startsWith("audio/"));
        if (!isVideo && !isAudio) continue;

        const repId = rep.attrs["id"] ?? `${isVideo ? "v" : "a"}-${videoReps.length + audioReps.length}`;
        const bandwidth = Number.parseInt(rep.attrs["bandwidth"] ?? "0", 10) || 0;
        const width = rep.attrs["width"] ? Number.parseInt(rep.attrs["width"], 10) : undefined;
        const height = rep.attrs["height"] ? Number.parseInt(rep.attrs["height"], 10) : undefined;
        const codecs = rep.attrs["codecs"] ?? adaptation.attrs["codecs"];
        const repBase = extractBaseUrl(rep, adaptBase);

        const repTemplate = findFirst(rep, "SegmentTemplate") ?? adaptTemplate;
        const repList = findFirst(rep, "SegmentList") ?? adaptList;

        let initUrl: string | undefined;
        let segments: DashSegmentRef[] = [];

        if (repTemplate) {
          const built = buildSegmentsFromTemplate(repTemplate, repBase, repId, bandwidth, periodDuration);
          initUrl = built.initUrl;
          segments = built.segments;
        } else if (repList) {
          const built = buildSegmentsFromList(repList, repBase);
          initUrl = built.initUrl;
          segments = built.segments;
        } else if (findFirst(rep, "BaseURL")) {
          // Single-file (SegmentBase / progressive DASH)
          segments = [{ url: repBase }];
        }

        const parsedRep: DashRepresentation = {
          id: repId,
          kind: isVideo ? "video" : "audio",
          mimeType: mimeType || (isVideo ? "video/mp4" : "audio/mp4"),
          codecs,
          bandwidth,
          width,
          height,
          initUrl,
          segments,
        };

        if (isVideo) {
          videoReps.push(parsedRep);
        } else {
          audioReps.push(parsedRep);
        }
      }
    }
  }

  videoReps.sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || b.bandwidth - a.bandwidth);
  audioReps.sort((a, b) => b.bandwidth - a.bandwidth);

  const bestAudio = audioReps[0];
  const variants: MediaVariant[] = [];

  for (const v of videoReps) {
    const labelParts: string[] = [];
    if (v.height) labelParts.push(`${v.height}p`);
    const bw = formatBitrate(v.bandwidth);
    if (bw) labelParts.push(bw);
    variants.push({
      id: bestAudio ? `${v.id}::${bestAudio.id}` : v.id,
      label: labelParts.join(" · ") || "DASH Video",
      url: mpdUrl,
      audioUrl: bestAudio ? `${mpdUrl}#audio=${bestAudio.id}` : undefined,
      bandwidth: v.bandwidth + (bestAudio?.bandwidth ?? 0),
      width: v.width,
      height: v.height,
      codecs: v.codecs,
      mimeType: v.mimeType,
    });
  }

  for (const a of audioReps) {
    const bw = formatBitrate(a.bandwidth);
    variants.push({
      id: `audio::${a.id}`,
      label: bw ? `Audio ${bw}` : "DASH Audio",
      url: mpdUrl,
      bandwidth: a.bandwidth,
      codecs: a.codecs,
      audioOnly: true,
      mimeType: a.mimeType,
    });
  }

  return {
    durationSec: mpdDuration,
    isLive,
    drmProtected,
    videoReps,
    audioReps,
    variants,
  };
}
