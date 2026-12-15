export interface Mp4Box {
  readonly type: string;
  readonly offset: number;
  readonly size: number;
  readonly headerSize: number;
  readonly data: Uint8Array;
}

function readU32(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset]! << 24) |
      (buf[offset + 1]! << 16) |
      (buf[offset + 2]! << 8) |
      buf[offset + 3]!) >>>
    0
  );
}

function writeU32(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function readType(buf: Uint8Array, offset: number): string {
  return String.fromCharCode(buf[offset]!, buf[offset + 1]!, buf[offset + 2]!, buf[offset + 3]!);
}

const CONTAINER_BOXES = new Set(["moov", "trak", "mdia", "minf", "stbl", "mvex", "edts", "dinf"]);

/**
 * Normalizes fragmented MP4 headers for strict players (QuickTime / macOS AVFoundation / Safari / VLC):
 * 1. Replaces MSE placeholder `0xFFFFFFFF` durations in mvhd/tkhd/mdhd with `0` (required by ISO-BMFF for fMP4).
 * 2. Renumbers `moof/mfhd.sequence_number` strictly monotonically starting at 1 (AVFoundation skips `seq=0` or duplicates).
 * 3. Ensures `moof/traf/tfhd` sets `default-base-is-moof` (`0x020000`) when `base-data-offset` (`0x000001`) is absent.
 * 4. Ensures `ftyp` advertises `iso5`/`iso6`/`mp41` brands alongside `isom`.
 */
export function normalizeFmp4ForPlayback(input: Uint8Array): Uint8Array {
  const topBoxes = parseBoxes(input);
  if (topBoxes.length === 0) return input;

  const outParts: Uint8Array[] = [];
  let seq = 1;

  const patchMoovTree = (buf: Uint8Array, start: number, end: number): void => {
    for (const box of parseBoxes(buf, start, end)) {
      if (box.type === "mvhd" || box.type === "mdhd") {
        const version = buf[box.offset + 8]!;
        if (version === 0 && box.offset + 28 <= end) {
          if (readU32(buf, box.offset + 24) === 0xffffffff) {
            writeU32(buf, box.offset + 24, 0);
          }
        } else if (version === 1 && box.offset + 40 <= end) {
          if (
            readU32(buf, box.offset + 32) === 0xffffffff &&
            readU32(buf, box.offset + 36) === 0xffffffff
          ) {
            writeU32(buf, box.offset + 32, 0);
            writeU32(buf, box.offset + 36, 0);
          }
        }
      } else if (box.type === "tkhd") {
        const version = buf[box.offset + 8]!;
        if (version === 0 && box.offset + 32 <= end) {
          if (readU32(buf, box.offset + 28) === 0xffffffff) {
            writeU32(buf, box.offset + 28, 0);
          }
        } else if (version === 1 && box.offset + 44 <= end) {
          if (
            readU32(buf, box.offset + 36) === 0xffffffff &&
            readU32(buf, box.offset + 40) === 0xffffffff
          ) {
            writeU32(buf, box.offset + 36, 0);
            writeU32(buf, box.offset + 40, 0);
          }
        }
      }
      if (CONTAINER_BOXES.has(box.type)) {
        patchMoovTree(buf, box.offset + box.headerSize, box.offset + box.size);
      }
    }
  };

  for (const box of topBoxes) {
    if (box.type === "ftyp") {
      // Ensure iso5/iso6/mp41 compatible brands are advertised for QuickTime/AVFoundation fMP4 support
      const brands = new Set<string>();
      for (let off = 16; off + 4 <= box.data.byteLength; off += 4) {
        brands.add(readType(box.data, off));
      }
      const needed = ["isom", "iso5", "iso6", "mp41"].filter((b) => !brands.has(b));
      if (needed.length === 0) {
        outParts.push(box.data);
      } else {
        const extra = new Uint8Array(needed.length * 4);
        needed.forEach((b, idx) => {
          for (let i = 0; i < 4; i++) extra[idx * 4 + i] = b.charCodeAt(i);
        });
        outParts.push(makeBox("ftyp", [box.data.subarray(8), extra]));
      }
      continue;
    }

    if (box.type === "moov") {
      const copy = new Uint8Array(box.data);
      patchMoovTree(copy, 8, copy.byteLength);
      outParts.push(copy);
      continue;
    }

    if (box.type === "moof") {
      const copy = new Uint8Array(box.data);
      for (const child of parseBoxes(copy, 8, copy.byteLength)) {
        if (child.type === "mfhd" && child.offset + 16 <= copy.byteLength) {
          writeU32(copy, child.offset + 12, seq++);
        } else if (child.type === "traf") {
          for (const tc of parseBoxes(copy, child.offset + child.headerSize, child.offset + child.size)) {
            if (tc.type === "tfhd" && tc.offset + 12 <= copy.byteLength) {
              const vf = readU32(copy, tc.offset + 8);
              const flags = vf & 0xffffff;
              if ((flags & 0x000001) === 0 && (flags & 0x020000) === 0) {
                writeU32(copy, tc.offset + 8, vf | 0x020000);
              }
            }
          }
        }
      }
      outParts.push(copy);
      continue;
    }

    outParts.push(box.data);
  }

  return concatBytes(outParts);
}

export function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

export function parseBoxes(buf: Uint8Array, start = 0, end = buf.byteLength): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = readU32(buf, offset);
    const type = readType(buf, offset + 4);
    let headerSize = 8;

    if (size === 1) {
      if (offset + 16 > end) break;
      const hi = readU32(buf, offset + 8);
      const lo = readU32(buf, offset + 12);
      size = hi * 0x100000000 + lo;
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }

    if (size < headerSize || offset + size > end) break;
    boxes.push({
      type,
      offset,
      size,
      headerSize,
      data: buf.subarray(offset, offset + size),
    });
    offset += size;
  }
  return boxes;
}

export function makeBox(type: string, payloads: readonly Uint8Array[]): Uint8Array {
  let bodyLen = 0;
  for (const p of payloads) bodyLen += p.byteLength;
  const total = 8 + bodyLen;
  const out = new Uint8Array(total);
  writeU32(out, 0, total);
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  let pos = 8;
  for (const p of payloads) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out;
}

function getTkhdTrackId(trakBox: Mp4Box): number {
  const children = parseBoxes(trakBox.data, trakBox.headerSize);
  const tkhd = children.find((b) => b.type === "tkhd");
  if (!tkhd || tkhd.data.byteLength < 24) return 1;
  const version = tkhd.data[tkhd.headerSize]!;
  // FullBox header = 8 + 4 (version+flags) = 12
  // v0: creation(4) + mod(4) + track_ID(4) => offset 20
  // v1: creation(8) + mod(8) + track_ID(4) => offset 28
  const idOffset = tkhd.headerSize + 4 + (version === 1 ? 16 : 8);
  if (idOffset + 4 > tkhd.data.byteLength) return 1;
  return readU32(tkhd.data, idOffset);
}

function remapTrakTrackId(trakData: Uint8Array, newTrackId: number): Uint8Array {
  const copy = new Uint8Array(trakData);
  const children = parseBoxes(copy, 8);
  const tkhd = children.find((b) => b.type === "tkhd");
  if (tkhd) {
    const version = copy[tkhd.offset + tkhd.headerSize]!;
    const idOffset = tkhd.offset + tkhd.headerSize + 4 + (version === 1 ? 16 : 8);
    if (idOffset + 4 <= copy.byteLength) {
      writeU32(copy, idOffset, newTrackId);
    }
  }
  return copy;
}

function remapTrexTrackId(trexData: Uint8Array, newTrackId: number): Uint8Array {
  const copy = new Uint8Array(trexData);
  // FullBox: 8 (box header) + 4 (version+flags) => track_ID at offset 12
  if (copy.byteLength >= 16) {
    writeU32(copy, 12, newTrackId);
  }
  return copy;
}

function updateMvhdNextTrackId(mvhdData: Uint8Array, nextTrackId: number): Uint8Array {
  const copy = new Uint8Array(mvhdData);
  // next_track_ID is always the last 4 bytes of mvhd
  if (copy.byteLength >= 16) {
    writeU32(copy, copy.byteLength - 4, nextTrackId);
  }
  return copy;
}

export function remapMoofTrackId(fragment: Uint8Array, newTrackId: number): Uint8Array {
  const copy = new Uint8Array(fragment);
  const topBoxes = parseBoxes(copy);
  for (const box of topBoxes) {
    if (box.type !== "moof") continue;
    const moofChildren = parseBoxes(copy, box.offset + box.headerSize, box.offset + box.size);
    for (const child of moofChildren) {
      if (child.type !== "traf") continue;
      const trafChildren = parseBoxes(
        copy,
        child.offset + child.headerSize,
        child.offset + child.size,
      );
      for (const tc of trafChildren) {
        if (tc.type === "tfhd") {
          // FullBox: header(8) + version/flags(4) => track_ID at +12
          const idOff = tc.offset + tc.headerSize + 4;
          if (idOff + 4 <= copy.byteLength) {
            writeU32(copy, idOff, newTrackId);
          }
        }
      }
    }
  }
  return copy;
}

/**
 * Splits a stream of fMP4 bytes into its initialization part (ftyp+moov) and media fragments (moof+mdat...).
 */
export function splitFmp4InitAndMedia(data: Uint8Array): {
  readonly ftyp?: Uint8Array;
  readonly moov?: Uint8Array;
  readonly fragments: readonly Uint8Array[];
} {
  const boxes = parseBoxes(data);
  let ftyp: Uint8Array | undefined;
  let moov: Uint8Array | undefined;
  const fragments: Uint8Array[] = [];

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!;
    if (b.type === "ftyp" && !ftyp) {
      ftyp = b.data;
    } else if (b.type === "moov" && !moov) {
      moov = b.data;
    } else if (b.type === "moof") {
      // Group moof with its following mdat (if present)
      const next = boxes[i + 1];
      if (next && next.type === "mdat") {
        fragments.push(data.subarray(b.offset, next.offset + next.size));
        i++;
      } else {
        fragments.push(b.data);
      }
    }
  }
  return { ftyp, moov, fragments };
}

/**
 * Merges a video fMP4 track and an audio fMP4 track into a single valid dual-track fMP4.
 * Works for DASH separate video/audio representations and HLS fMP4 with EXT-X-MEDIA audio.
 */
export function mergeFmp4Tracks(params: {
  readonly videoInit: Uint8Array;
  readonly videoSegments: readonly Uint8Array[];
  readonly audioInit: Uint8Array;
  readonly audioSegments: readonly Uint8Array[];
}): Uint8Array {
  const vSplit = splitFmp4InitAndMedia(params.videoInit);
  const aSplit = splitFmp4InitAndMedia(params.audioInit);

  if (!vSplit.moov || !aSplit.moov) {
    throw new Error("Missing moov box in video or audio initialization segment");
  }

  const vMoovChildren = parseBoxes(vSplit.moov, 8);
  const aMoovChildren = parseBoxes(aSplit.moov, 8);

  const vTraks = vMoovChildren.filter((b) => b.type === "trak");
  const aTraks = aMoovChildren.filter((b) => b.type === "trak");
  if (vTraks.length === 0 || aTraks.length === 0) {
    throw new Error("Missing trak box in video or audio moov");
  }

  const maxVideoTrackId = vTraks.reduce((max, t) => Math.max(max, getTkhdTrackId(t)), 1);
  const newAudioTrackId = maxVideoTrackId + 1;

  // Build merged mvex (combining trex boxes from both tracks)
  const vMvex = vMoovChildren.find((b) => b.type === "mvex");
  const aMvex = aMoovChildren.find((b) => b.type === "mvex");
  const vMvexChildren = vMvex ? parseBoxes(vMvex.data, vMvex.headerSize) : [];
  const aMvexChildren = aMvex ? parseBoxes(aMvex.data, aMvex.headerSize) : [];

  const mergedMvexPayloads: Uint8Array[] = vMvexChildren.map((b) => b.data);
  for (const child of aMvexChildren) {
    if (child.type === "trex") {
      mergedMvexPayloads.push(remapTrexTrackId(child.data, newAudioTrackId));
    }
  }
  const mergedMvex = mergedMvexPayloads.length > 0 ? makeBox("mvex", mergedMvexPayloads) : null;

  // Build merged moov
  const mergedMoovPayloads: Uint8Array[] = [];
  for (const child of vMoovChildren) {
    if (child.type === "mvhd") {
      mergedMoovPayloads.push(updateMvhdNextTrackId(child.data, newAudioTrackId + 1));
    } else if (child.type === "mvex") {
      // replaced below
      continue;
    } else {
      mergedMoovPayloads.push(child.data);
    }
  }
  for (const aTrak of aTraks) {
    mergedMoovPayloads.push(remapTrakTrackId(aTrak.data, newAudioTrackId));
  }
  if (mergedMvex) {
    mergedMoovPayloads.push(mergedMvex);
  }

  const mergedMoov = makeBox("moov", mergedMoovPayloads);

  // Collect all video & remapped audio fragments, interleaving them cleanly
  const vFrags: Uint8Array[] = [...vSplit.fragments];
  for (const seg of params.videoSegments) {
    const s = splitFmp4InitAndMedia(seg);
    if (s.fragments.length > 0) {
      vFrags.push(...s.fragments);
    } else {
      vFrags.push(seg);
    }
  }

  const aFrags: Uint8Array[] = [];
  for (const f of aSplit.fragments) {
    aFrags.push(remapMoofTrackId(f, newAudioTrackId));
  }
  for (const seg of params.audioSegments) {
    const s = splitFmp4InitAndMedia(seg);
    const list = s.fragments.length > 0 ? s.fragments : [seg];
    for (const f of list) {
      aFrags.push(remapMoofTrackId(f, newAudioTrackId));
    }
  }

  const outputParts: Uint8Array[] = [];
  if (vSplit.ftyp) {
    outputParts.push(vSplit.ftyp);
  }
  outputParts.push(mergedMoov);

  const maxLen = Math.max(vFrags.length, aFrags.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < vFrags.length) outputParts.push(vFrags[i]!);
    if (i < aFrags.length) outputParts.push(aFrags[i]!);
  }

  return normalizeFmp4ForPlayback(concatBytes(outputParts));
}
