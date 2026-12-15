import { describe, expect, it } from "vitest";
import { transmuxTsSegmentsToMp4 } from "../src/muxer/ts-to-mp4.ts";

describe("transmuxTsSegmentsToMp4", () => {
  it("returns empty ts result when given no segments", () => {
    const res = transmuxTsSegmentsToMp4([]);
    expect(res.remuxed).toBe(false);
    expect(res.extension).toBe("ts");
    expect(res.data.byteLength).toBe(0);
  });

  it("falls back safely to raw .ts bytes when input is not H.264/AAC MPEG-TS", () => {
    const raw = new Uint8Array([0x47, 0x40, 0x00, 0x10, 0x01, 0x02, 0x03]);
    const res = transmuxTsSegmentsToMp4([raw]);
    expect(res.remuxed).toBe(false);
    expect(res.extension).toBe("ts");
    expect(res.mimeType).toBe("video/mp2t");
    expect(Array.from(res.data)).toEqual(Array.from(raw));
  });
});
