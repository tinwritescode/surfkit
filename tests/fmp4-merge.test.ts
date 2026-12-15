import { describe, expect, it } from "vitest";
import {
  concatBytes,
  makeBox,
  mergeFmp4Tracks,
  normalizeFmp4ForPlayback,
  parseBoxes,
} from "../src/muxer/fmp4-merge.ts";

function u32Bytes(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, false);
  return b;
}

function makeFakeInit(trackId: number): Uint8Array {
  // ftyp
  const ftyp = makeBox("ftyp", [new TextEncoder().encode("isom\x00\x00\x02\x00isomiso6")]);
  // mvhd (v0 minimal 96-byte body ending with next_track_ID)
  const mvhdBody = new Uint8Array(96);
  new DataView(mvhdBody.buffer).setUint32(92, trackId + 1, false);
  const mvhd = makeBox("mvhd", [mvhdBody]);

  // tkhd (v0: 4 flags + 4 creation + 4 mod + 4 track_ID + 68 rest = 84 bytes)
  const tkhdBody = new Uint8Array(84);
  new DataView(tkhdBody.buffer).setUint32(12, trackId, false);
  const tkhd = makeBox("tkhd", [tkhdBody]);
  const trak = makeBox("trak", [tkhd]);

  // trex (FullBox: 4 flags + 4 track_ID + 16 defaults)
  const trexBody = new Uint8Array(24);
  new DataView(trexBody.buffer).setUint32(4, trackId, false);
  const trex = makeBox("trex", [trexBody]);
  const mvex = makeBox("mvex", [trex]);

  const moov = makeBox("moov", [mvhd, trak, mvex]);
  return concatBytes([ftyp, moov]);
}

function makeFakeFragment(trackId: number, payloadByte: number): Uint8Array {
  const tfhdBody = new Uint8Array(8);
  new DataView(tfhdBody.buffer).setUint32(4, trackId, false);
  const tfhd = makeBox("tfhd", [tfhdBody]);
  const traf = makeBox("traf", [tfhd]);
  const moof = makeBox("moof", [traf]);
  const mdat = makeBox("mdat", [u32Bytes(payloadByte)]);
  return concatBytes([moof, mdat]);
}

describe("mergeFmp4Tracks", () => {
  it("merges video and audio fMP4 tracks and remaps audio track_ID in tkhd, trex, and tfhd", () => {
    const merged = mergeFmp4Tracks({
      videoInit: makeFakeInit(1),
      videoSegments: [makeFakeFragment(1, 0x11111111)],
      audioInit: makeFakeInit(1),
      audioSegments: [makeFakeFragment(1, 0x22222222)],
    });

    const topBoxes = parseBoxes(merged);
    expect(topBoxes.map((b) => b.type)).toEqual(["ftyp", "moov", "moof", "mdat", "moof", "mdat"]);

    // Verify merged moov has 2 traks with track IDs 1 and 2
    const moov = topBoxes[1]!;
    const moovChildren = parseBoxes(moov.data, 8);
    const traks = moovChildren.filter((b) => b.type === "trak");
    expect(traks).toHaveLength(2);

    const trakIds = traks.map((t) => {
      const tkhd = parseBoxes(t.data, 8).find((b) => b.type === "tkhd")!;
      return new DataView(tkhd.data.buffer, tkhd.data.byteOffset).getUint32(20, false);
    });
    expect(trakIds).toEqual([1, 2]);

    // Verify mvex has 2 trex entries with track IDs 1 and 2
    const mvex = moovChildren.find((b) => b.type === "mvex")!;
    const trexes = parseBoxes(mvex.data, 8).filter((b) => b.type === "trex");
    expect(trexes).toHaveLength(2);
    expect(
      trexes.map((tx) => new DataView(tx.data.buffer, tx.data.byteOffset).getUint32(12, false)),
    ).toEqual([1, 2]);

    // Verify fragment track IDs: video moof = 1, audio moof = 2
    const moofs = topBoxes.filter((b) => b.type === "moof");
    const moofTrackIds = moofs.map((m) => {
      const traf = parseBoxes(m.data, 8).find((b) => b.type === "traf")!;
      const tfhd = parseBoxes(traf.data, 8).find((b) => b.type === "tfhd")!;
      return new DataView(tfhd.data.buffer, tfhd.data.byteOffset).getUint32(12, false);
    });
    expect(moofTrackIds).toEqual([1, 2]);
  });

  it("normalizes 0xFFFFFFFF durations, renumbers mfhd sequentially, sets default-base-is-moof, and adds iso5/iso6 brands", () => {
    const ftyp = makeBox("ftyp", [new TextEncoder().encode("isom\x00\x00\x00\x01isomavc1")]);

    const mvhdBody = new Uint8Array(100);
    new DataView(mvhdBody.buffer).setUint32(12, 90000, false);
    new DataView(mvhdBody.buffer).setUint32(16, 0xffffffff, false);
    const mvhd = makeBox("mvhd", [mvhdBody]);

    const tkhdBody = new Uint8Array(84);
    new DataView(tkhdBody.buffer).setUint32(12, 256, false);
    new DataView(tkhdBody.buffer).setUint32(20, 0xffffffff, false);
    const tkhd = makeBox("tkhd", [tkhdBody]);

    const mdhdBody = new Uint8Array(24);
    new DataView(mdhdBody.buffer).setUint32(12, 90000, false);
    new DataView(mdhdBody.buffer).setUint32(16, 0xffffffff, false);
    const mdhd = makeBox("mdhd", [mdhdBody]);
    const mdia = makeBox("mdia", [mdhd]);
    const trak = makeBox("trak", [tkhd, mdia]);
    const moov = makeBox("moov", [mvhd, trak]);

    const makeSeqZeroMoof = (trackId: number): Uint8Array => {
      const mfhdBody = new Uint8Array(8); // flags=0, seq=0
      const mfhd = makeBox("mfhd", [mfhdBody]);
      const tfhdBody = new Uint8Array(8);
      new DataView(tfhdBody.buffer).setUint32(0, 0x00003a, false); // missing 0x020000
      new DataView(tfhdBody.buffer).setUint32(4, trackId, false);
      const tfhd = makeBox("tfhd", [tfhdBody]);
      const traf = makeBox("traf", [tfhd]);
      return makeBox("moof", [mfhd, traf]);
    };

    const raw = concatBytes([
      ftyp,
      moov,
      makeSeqZeroMoof(257),
      makeBox("mdat", [u32Bytes(1)]),
      makeSeqZeroMoof(256),
      makeBox("mdat", [u32Bytes(2)]),
    ]);

    const fixed = normalizeFmp4ForPlayback(raw);
    const top = parseBoxes(fixed);

    // ftyp now contains iso5 and iso6
    const ftypText = new TextDecoder().decode(top[0]!.data.subarray(8));
    expect(ftypText).toContain("iso5");
    expect(ftypText).toContain("iso6");

    // mvhd, tkhd, mdhd durations are all 0 (not 0xffffffff)
    const fixedMoov = top[1]!;
    const moovChildren = parseBoxes(fixedMoov.data, 8);
    const fixedMvhd = moovChildren.find((b) => b.type === "mvhd")!;
    expect(new DataView(fixedMvhd.data.buffer, fixedMvhd.data.byteOffset).getUint32(24, false)).toBe(0);

    const fixedTrak = moovChildren.find((b) => b.type === "trak")!;
    const fixedTkhd = parseBoxes(fixedTrak.data, 8).find((b) => b.type === "tkhd")!;
    expect(new DataView(fixedTkhd.data.buffer, fixedTkhd.data.byteOffset).getUint32(28, false)).toBe(0);

    const fixedMdia = parseBoxes(fixedTrak.data, 8).find((b) => b.type === "mdia")!;
    const fixedMdhd = parseBoxes(fixedMdia.data, 8).find((b) => b.type === "mdhd")!;
    expect(new DataView(fixedMdhd.data.buffer, fixedMdhd.data.byteOffset).getUint32(24, false)).toBe(0);

    // mfhd sequence numbers are 1 and 2, and tfhd has default-base-is-moof (0x020000)
    const moofs = top.filter((b) => b.type === "moof");
    const seqs = moofs.map((m) => {
      const mfhd = parseBoxes(m.data, 8).find((b) => b.type === "mfhd")!;
      return new DataView(mfhd.data.buffer, mfhd.data.byteOffset).getUint32(12, false);
    });
    expect(seqs).toEqual([1, 2]);

    for (const m of moofs) {
      const traf = parseBoxes(m.data, 8).find((b) => b.type === "traf")!;
      const tfhd = parseBoxes(traf.data, 8).find((b) => b.type === "tfhd")!;
      const vf = new DataView(tfhd.data.buffer, tfhd.data.byteOffset).getUint32(8, false);
      expect(vf & 0x020000).toBe(0x020000);
    }
  });
});
