import mp4 from "mux.js/lib/mp4/transmuxer.js";
import { concatBytes, mergeFmp4Tracks, normalizeFmp4ForPlayback } from "./fmp4-merge.ts";

export interface RemuxResult {
  readonly remuxed: boolean;
  readonly data: Uint8Array;
  readonly extension: "mp4" | "ts";
  readonly mimeType: string;
}

/**
 * Transmuxes MPEG-TS segments (H.264 + AAC) into a valid, QuickTime/VLC/Chrome-playable MP4
 * using mux.js, flushing per segment so fragments stay small and cleanly interleaved.
 * Automatically falls back to raw .ts if codecs are unsupported (e.g., HEVC/AC-3).
 */
export function transmuxTsSegmentsToMp4(segments: readonly Uint8Array[]): RemuxResult {
  const validSegments = segments.filter((s) => s.byteLength > 0);
  if (validSegments.length === 0) {
    return { remuxed: false, data: new Uint8Array(0), extension: "ts", mimeType: "video/mp2t" };
  }

  try {
    const transmuxer = new mp4.Transmuxer({
      keepOriginalTimestamps: false,
      remux: true,
    });

    let combinedInit: Uint8Array | undefined;
    const combinedData: Uint8Array[] = [];

    let videoInit: Uint8Array | undefined;
    const videoData: Uint8Array[] = [];
    let audioInit: Uint8Array | undefined;
    const audioData: Uint8Array[] = [];

    transmuxer.on("data", (seg) => {
      if (seg.type === "combined") {
        if (!combinedInit && seg.initSegment?.byteLength) {
          combinedInit = new Uint8Array(seg.initSegment);
        }
        if (seg.data?.byteLength) combinedData.push(new Uint8Array(seg.data));
      } else if (seg.type === "video") {
        if (!videoInit && seg.initSegment?.byteLength) {
          videoInit = new Uint8Array(seg.initSegment);
        }
        if (seg.data?.byteLength) videoData.push(new Uint8Array(seg.data));
      } else if (seg.type === "audio") {
        if (!audioInit && seg.initSegment?.byteLength) {
          audioInit = new Uint8Array(seg.initSegment);
        }
        if (seg.data?.byteLength) audioData.push(new Uint8Array(seg.data));
      }
    });

    // Flush per TS segment so mux.js emits compact, interleaved moof+mdat fragments
    // for instant seeking and smooth playback across all players.
    for (const seg of validSegments) {
      transmuxer.push(seg);
      transmuxer.flush();
    }

    if (combinedInit && combinedData.length > 0) {
      return {
        remuxed: true,
        data: normalizeFmp4ForPlayback(concatBytes([combinedInit, ...combinedData])),
        extension: "mp4",
        mimeType: "video/mp4",
      };
    }

    if (videoInit && audioInit && videoData.length > 0 && audioData.length > 0) {
      return {
        remuxed: true,
        data: mergeFmp4Tracks({
          videoInit,
          videoSegments: videoData,
          audioInit,
          audioSegments: audioData,
        }),
        extension: "mp4",
        mimeType: "video/mp4",
      };
    }

    if (videoInit && videoData.length > 0) {
      return {
        remuxed: true,
        data: normalizeFmp4ForPlayback(concatBytes([videoInit, ...videoData])),
        extension: "mp4",
        mimeType: "video/mp4",
      };
    }

    if (audioInit && audioData.length > 0) {
      return {
        remuxed: true,
        data: normalizeFmp4ForPlayback(concatBytes([audioInit, ...audioData])),
        extension: "mp4",
        mimeType: "audio/mp4",
      };
    }
  } catch {
    // Fall back safely to raw MPEG-TS if mux.js rejects non-H.264/AAC payloads
  }

  return {
    remuxed: false,
    data: concatBytes(validSegments),
    extension: "ts",
    mimeType: "video/mp2t",
  };
}
