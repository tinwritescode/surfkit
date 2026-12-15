import type {
  OffscreenToServiceMessage,
  ServiceToOffscreenMessage,
} from "../shared/types.ts";
import { parseHlsPlaylist, type HlsMediaPlaylist } from "../parsers/hls.ts";
import { parseDashManifest, type DashRepresentation } from "../parsers/dash.ts";
import { concatBytes, mergeFmp4Tracks, normalizeFmp4ForPlayback } from "../muxer/fmp4-merge.ts";
import { transmuxTsSegmentsToMp4 } from "../muxer/ts-to-mp4.ts";
import { decryptAes128Segment, importAes128Key } from "./aes128.ts";
import { fetchBytesWithRetry, runConcurrentPool } from "./fetcher.ts";

const activeControllers = new Map<string, AbortController>();

function sendToService(msg: OffscreenToServiceMessage): void {
  void chrome.runtime.sendMessage(msg).catch(() => {
    // service worker may restart
  });
}

async function ensureSegmentHeaders(downloadId: string, urls: readonly string[]): Promise<void> {
  const uniqueHosts = new Map<string, string>();
  for (const raw of urls) {
    try {
      const u = new URL(raw);
      if (!uniqueHosts.has(u.hostname)) {
        uniqueHosts.set(u.hostname, raw);
      }
    } catch {
      // ignore invalid url
    }
  }
  if (uniqueHosts.size === 0) return;
  try {
    await chrome.runtime.sendMessage({
      type: "offscreen:ensureHeaders",
      downloadId,
      urls: Array.from(uniqueHosts.values()),
    } satisfies OffscreenToServiceMessage);
  } catch {
    // ignore if rules unavailable
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function replaceExtension(filename: string, newExt: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx === -1) return `${filename}.${newExt}`;
  return `${filename.slice(0, idx)}.${newExt}`;
}

async function fetchText(url: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(url, { credentials: "include", signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching manifest`);
  return res.text();
}

async function resolveHlsMediaPlaylist(
  url: string,
  signal: AbortSignal,
): Promise<{ readonly playlist: HlsMediaPlaylist; readonly playlistUrl: string }> {
  const text = await fetchText(url, signal);
  const parsed = parseHlsPlaylist(text, url);
  if (!parsed) throw new Error("Invalid M3U8 playlist");
  if (parsed.kind === "media") {
    return { playlist: parsed, playlistUrl: url };
  }
  const first = parsed.variants[0];
  if (!first) throw new Error("Master HLS playlist contains no variants");
  return resolveHlsMediaPlaylist(first.url, signal);
}

async function downloadHlsTrack(params: {
  readonly playlist: HlsMediaPlaylist;
  readonly concurrency: number;
  readonly signal: AbortSignal;
  readonly onSegmentDone: (bytes: number) => void;
}): Promise<{ readonly init?: Uint8Array; readonly segments: Uint8Array[]; readonly isFmp4: boolean }> {
  if (params.playlist.hasDrm) {
    throw new Error("Stream uses DRM / SAMPLE-AES encryption which cannot be decrypted in browser");
  }
  if (params.playlist.segments.length === 0) {
    throw new Error("HLS playlist contains no media segments");
  }

  // Fetch optional fMP4 initialization segment (#EXT-X-MAP)
  let initBytes: Uint8Array | undefined;
  const firstMap = params.playlist.segments[0]?.map;
  if (firstMap) {
    const mapRange = firstMap.byteRange
      ? { start: firstMap.byteRange.offset, end: firstMap.byteRange.offset + firstMap.byteRange.length - 1 }
      : undefined;
    initBytes = await fetchBytesWithRetry(firstMap.uri, {
      signal: params.signal,
      byteRange: mapRange,
    });
  }

  // Cache AES-128 CryptoKeys by key URI
  const keyCache = new Map<string, Promise<CryptoKey>>();
  const getKey = (uri: string): Promise<CryptoKey> => {
    let existing = keyCache.get(uri);
    if (!existing) {
      existing = fetchBytesWithRetry(uri, { signal: params.signal }).then((raw) => {
        const buf = new ArrayBuffer(raw.byteLength);
        new Uint8Array(buf).set(raw);
        return importAes128Key(buf);
      });
      keyCache.set(uri, existing);
    }
    return existing;
  };

  const segments = await runConcurrentPool({
    items: params.playlist.segments,
    concurrency: params.concurrency,
    signal: params.signal,
    worker: async (seg) => {
      const byteRange = seg.byteRange
        ? { start: seg.byteRange.offset, end: seg.byteRange.offset + seg.byteRange.length - 1 }
        : undefined;
      let data = await fetchBytesWithRetry(seg.uri, {
        signal: params.signal,
        byteRange,
      });
      if (seg.key?.method === "AES-128" && seg.key.uri) {
        const key = await getKey(seg.key.uri);
        data = await decryptAes128Segment({
          ciphertext: data,
          key,
          ivHex: seg.key.ivHex,
          sequence: seg.sequence,
        });
      }
      params.onSegmentDone(data.byteLength);
      return data;
    },
  });

  return { init: initBytes, segments, isFmp4: params.playlist.isFmp4 };
}

async function handleDownloadHls(
  msg: Extract<ServiceToOffscreenMessage, { type: "offscreen:downloadHls" }>,
): Promise<void> {
  const controller = new AbortController();
  activeControllers.set(msg.downloadId, controller);

  try {
    const videoResolved = await resolveHlsMediaPlaylist(msg.url, controller.signal);
    const audioResolved = msg.audioUrl
      ? await resolveHlsMediaPlaylist(msg.audioUrl, controller.signal)
      : undefined;

    // Ensure DNR header rules cover any external CDN hostnames referenced by segments, keys, or init maps
    const extraUrls: string[] = [];
    for (const pl of [videoResolved.playlist, audioResolved?.playlist]) {
      if (!pl) continue;
      for (const seg of pl.segments) {
        extraUrls.push(seg.uri);
        if (seg.key?.uri) extraUrls.push(seg.key.uri);
        if (seg.map?.uri) extraUrls.push(seg.map.uri);
      }
    }
    await ensureSegmentHeaders(msg.downloadId, extraUrls);

    const totalSegments =
      videoResolved.playlist.segments.length + (audioResolved?.playlist.segments.length ?? 0);
    let completedSegments = 0;
    let downloadedBytes = 0;
    let lastReport = 0;

    const reportProgress = (force = false): void => {
      const now = Date.now();
      if (!force && now - lastReport < 150) return;
      lastReport = now;
      sendToService({
        type: "offscreen:progress",
        downloadId: msg.downloadId,
        status: "fetching",
        progress: totalSegments > 0 ? Math.min(0.95, completedSegments / totalSegments) : 0,
        completedSegments,
        totalSegments,
        downloadedBytes,
      });
    };

    const onSegmentDone = (bytes: number): void => {
      completedSegments++;
      downloadedBytes += bytes;
      reportProgress();
    };

    const videoTrack = await downloadHlsTrack({
      playlist: videoResolved.playlist,
      concurrency: msg.concurrency,
      signal: controller.signal,
      onSegmentDone,
    });

    const audioTrack = audioResolved
      ? await downloadHlsTrack({
          playlist: audioResolved.playlist,
          concurrency: msg.concurrency,
          signal: controller.signal,
          onSegmentDone,
        })
      : undefined;

    sendToService({
      type: "offscreen:progress",
      downloadId: msg.downloadId,
      status: "muxing",
      progress: 0.96,
      completedSegments,
      totalSegments,
      downloadedBytes,
    });

    let finalBytes: Uint8Array;
    let finalFilename = msg.filename;
    let finalMime = "video/mp4";

    if (videoTrack.isFmp4) {
      const vInit = videoTrack.init ?? videoTrack.segments[0] ?? new Uint8Array(0);
      const vSegs = videoTrack.init ? videoTrack.segments : videoTrack.segments.slice(1);
      if (audioTrack && audioTrack.isFmp4) {
        const aInit = audioTrack.init ?? audioTrack.segments[0] ?? new Uint8Array(0);
        const aSegs = audioTrack.init ? audioTrack.segments : audioTrack.segments.slice(1);
        finalBytes = mergeFmp4Tracks({
          videoInit: vInit,
          videoSegments: vSegs,
          audioInit: aInit,
          audioSegments: aSegs,
        });
      } else {
        finalBytes = normalizeFmp4ForPlayback(concatBytes([vInit, ...vSegs]));
      }
      finalFilename = replaceExtension(msg.filename, "mp4");
    } else if (msg.preferMp4Remux) {
      const vRemux = transmuxTsSegmentsToMp4(videoTrack.segments);
      if (audioTrack) {
        const aRemux = transmuxTsSegmentsToMp4(audioTrack.segments);
        if (vRemux.remuxed && aRemux.remuxed) {
          finalBytes = mergeFmp4Tracks({
            videoInit: vRemux.data,
            videoSegments: [],
            audioInit: aRemux.data,
            audioSegments: [],
          });
          finalFilename = replaceExtension(msg.filename, "mp4");
        } else {
          finalBytes = vRemux.data;
          finalFilename = replaceExtension(msg.filename, vRemux.extension);
          finalMime = vRemux.mimeType;
        }
      } else {
        finalBytes = vRemux.data;
        finalFilename = replaceExtension(msg.filename, vRemux.extension);
        finalMime = vRemux.mimeType;
      }
    } else {
      finalBytes = concatBytes(videoTrack.segments);
      finalFilename = replaceExtension(msg.filename, "ts");
      finalMime = "video/mp2t";
    }

    const blobBuf = new ArrayBuffer(finalBytes.byteLength);
    new Uint8Array(blobBuf).set(finalBytes);
    const blob = new Blob([blobBuf], { type: finalMime });
    const blobUrl = URL.createObjectURL(blob);

    sendToService({
      type: "offscreen:readyToSave",
      downloadId: msg.downloadId,
      blobUrl,
      filename: finalFilename,
      sizeBytes: finalBytes.byteLength,
    });
  } catch (err) {
    sendToService({
      type: "offscreen:failed",
      downloadId: msg.downloadId,
      error: isAbortError(err) ? "Cancelled by user" : err instanceof Error ? err.message : String(err),
      cancelled: isAbortError(err),
    });
  } finally {
    activeControllers.delete(msg.downloadId);
  }
}

async function downloadDashRep(params: {
  readonly rep: DashRepresentation;
  readonly concurrency: number;
  readonly signal: AbortSignal;
  readonly onSegmentDone: (bytes: number) => void;
}): Promise<{ readonly init?: Uint8Array; readonly segments: Uint8Array[] }> {
  const init = params.rep.initUrl
    ? await fetchBytesWithRetry(params.rep.initUrl, { signal: params.signal })
    : undefined;
  const segments = await runConcurrentPool({
    items: params.rep.segments,
    concurrency: params.concurrency,
    signal: params.signal,
    worker: async (seg) => {
      const data = await fetchBytesWithRetry(seg.url, {
        signal: params.signal,
        byteRange: seg.byteRange,
      });
      params.onSegmentDone(data.byteLength);
      return data;
    },
  });
  return { init, segments };
}

async function handleDownloadDash(
  msg: Extract<ServiceToOffscreenMessage, { type: "offscreen:downloadDash" }>,
): Promise<void> {
  const controller = new AbortController();
  activeControllers.set(msg.downloadId, controller);

  try {
    const xml = await fetchText(msg.mpdUrl, controller.signal);
    const parsed = parseDashManifest(xml, msg.mpdUrl);
    if (!parsed) throw new Error("Invalid DASH MPD manifest");
    if (parsed.drmProtected) {
      throw new Error("DASH stream is DRM-protected (Widevine/PlayReady)");
    }

    const videoRep =
      parsed.videoReps.find((r) => r.id === msg.videoRepId) ??
      parsed.audioReps.find((r) => r.id === msg.videoRepId);
    if (!videoRep) throw new Error(`DASH representation "${msg.videoRepId}" not found`);

    const audioRep = msg.audioRepId
      ? parsed.audioReps.find((r) => r.id === msg.audioRepId)
      : undefined;

    const dashUrls: string[] = [];
    for (const rep of [videoRep, audioRep]) {
      if (!rep) continue;
      if (rep.initUrl) dashUrls.push(rep.initUrl);
      for (const s of rep.segments) dashUrls.push(s.url);
    }
    await ensureSegmentHeaders(msg.downloadId, dashUrls);

    const totalSegments = videoRep.segments.length + (audioRep?.segments.length ?? 0);
    let completedSegments = 0;
    let downloadedBytes = 0;
    let lastReport = 0;

    const onSegmentDone = (bytes: number): void => {
      completedSegments++;
      downloadedBytes += bytes;
      const now = Date.now();
      if (now - lastReport >= 150 || completedSegments === totalSegments) {
        lastReport = now;
        sendToService({
          type: "offscreen:progress",
          downloadId: msg.downloadId,
          status: "fetching",
          progress: totalSegments > 0 ? Math.min(0.95, completedSegments / totalSegments) : 0,
          completedSegments,
          totalSegments,
          downloadedBytes,
        });
      }
    };

    const primary = await downloadDashRep({
      rep: videoRep,
      concurrency: msg.concurrency,
      signal: controller.signal,
      onSegmentDone,
    });

    const secondary = audioRep
      ? await downloadDashRep({
          rep: audioRep,
          concurrency: msg.concurrency,
          signal: controller.signal,
          onSegmentDone,
        })
      : undefined;

    sendToService({
      type: "offscreen:progress",
      downloadId: msg.downloadId,
      status: "muxing",
      progress: 0.96,
      completedSegments,
      totalSegments,
      downloadedBytes,
    });

    let finalBytes: Uint8Array;
    if (secondary && primary.init && secondary.init) {
      finalBytes = mergeFmp4Tracks({
        videoInit: primary.init,
        videoSegments: primary.segments,
        audioInit: secondary.init,
        audioSegments: secondary.segments,
      });
    } else if (primary.init) {
      finalBytes = normalizeFmp4ForPlayback(concatBytes([primary.init, ...primary.segments]));
    } else {
      finalBytes = concatBytes(primary.segments);
    }

    const blobBuf = new ArrayBuffer(finalBytes.byteLength);
    new Uint8Array(blobBuf).set(finalBytes);
    const mime = videoRep.kind === "audio" ? "audio/mp4" : "video/mp4";
    const ext = videoRep.kind === "audio" ? "m4a" : "mp4";
    const blobUrl = URL.createObjectURL(new Blob([blobBuf], { type: mime }));

    sendToService({
      type: "offscreen:readyToSave",
      downloadId: msg.downloadId,
      blobUrl,
      filename: replaceExtension(msg.filename, ext),
      sizeBytes: finalBytes.byteLength,
    });
  } catch (err) {
    sendToService({
      type: "offscreen:failed",
      downloadId: msg.downloadId,
      error: isAbortError(err) ? "Cancelled by user" : err instanceof Error ? err.message : String(err),
      cancelled: isAbortError(err),
    });
  } finally {
    activeControllers.delete(msg.downloadId);
  }
}

async function handleDownloadDirect(
  msg: Extract<ServiceToOffscreenMessage, { type: "offscreen:downloadDirect" }>,
): Promise<void> {
  const controller = new AbortController();
  activeControllers.set(msg.downloadId, controller);

  try {
    const res = await fetch(msg.url, { credentials: "include", signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} downloading file`);

    const totalBytesRaw = res.headers.get("content-length");
    const totalBytes = totalBytesRaw ? Number.parseInt(totalBytesRaw, 10) : undefined;

    const chunks: Uint8Array[] = [];
    let downloadedBytes = 0;
    let lastReport = 0;

    if (res.body) {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        downloadedBytes += value.byteLength;
        const now = Date.now();
        if (now - lastReport >= 150) {
          lastReport = now;
          sendToService({
            type: "offscreen:progress",
            downloadId: msg.downloadId,
            status: "fetching",
            progress: totalBytes && totalBytes > 0 ? Math.min(0.98, downloadedBytes / totalBytes) : 0.5,
            downloadedBytes,
            totalBytes,
          });
        }
      }
    } else {
      const buf = new Uint8Array(await res.arrayBuffer());
      chunks.push(buf);
      downloadedBytes = buf.byteLength;
    }

    const combined = concatBytes(chunks);
    const blobBuf = new ArrayBuffer(combined.byteLength);
    new Uint8Array(blobBuf).set(combined);
    const blobUrl = URL.createObjectURL(
      new Blob([blobBuf], { type: msg.mimeType || "application/octet-stream" }),
    );

    sendToService({
      type: "offscreen:readyToSave",
      downloadId: msg.downloadId,
      blobUrl,
      filename: msg.filename,
      sizeBytes: combined.byteLength,
    });
  } catch (err) {
    sendToService({
      type: "offscreen:failed",
      downloadId: msg.downloadId,
      error: isAbortError(err) ? "Cancelled by user" : err instanceof Error ? err.message : String(err),
      cancelled: isAbortError(err),
    });
  } finally {
    activeControllers.delete(msg.downloadId);
  }
}

chrome.runtime.onMessage.addListener((raw: unknown) => {
  if (typeof raw !== "object" || raw === null || !("type" in raw)) return;
  const msg = raw as ServiceToOffscreenMessage;

  switch (msg.type) {
    case "offscreen:downloadHls":
      void handleDownloadHls(msg);
      break;
    case "offscreen:downloadDash":
      void handleDownloadDash(msg);
      break;
    case "offscreen:downloadDirect":
      void handleDownloadDirect(msg);
      break;
    case "offscreen:cancel":
      activeControllers.get(msg.downloadId)?.abort();
      break;
    case "offscreen:revokeBlob":
      URL.revokeObjectURL(msg.blobUrl);
      break;
  }
});
