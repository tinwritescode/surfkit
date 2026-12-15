import { describe, expect, it } from "vitest";
import { classifyNetworkMedia } from "../src/parsers/media-classifier.ts";

describe("classifyNetworkMedia", () => {
  it("classifies HLS and DASH manifests regardless of size", () => {
    expect(
      classifyNetworkMedia({
        url: "https://cdn.example.com/master.m3u8?token=abc",
        responseHeaders: [{ name: "Content-Type", value: "application/vnd.apple.mpegurl" }],
        minProgressiveBytes: 150_000,
      }).kind,
    ).toBe("hls");

    expect(
      classifyNetworkMedia({
        url: "https://cdn.example.com/video.mpd",
        responseHeaders: [{ name: "Content-Type", value: "application/dash+xml" }],
        minProgressiveBytes: 150_000,
      }).kind,
    ).toBe("dash");
  });

  it("ignores individual HLS/DASH segments and tiny probe mp4s", () => {
    expect(
      classifyNetworkMedia({
        url: "https://cdn.example.com/seg-001.ts",
        responseHeaders: [{ name: "Content-Type", value: "video/mp2t" }],
        minProgressiveBytes: 150_000,
      }).kind,
    ).toBe("ignore");

    expect(
      classifyNetworkMedia({
        url: "https://cdn.example.com/tiny-preview.mp4",
        responseHeaders: [
          { name: "Content-Type", value: "video/mp4" },
          { name: "Content-Length", value: "25000" },
        ],
        minProgressiveBytes: 150_000,
      }).kind,
    ).toBe("ignore");
  });

  it("uses Content-Range total size for HTTP 206 partial video responses", () => {
    const res = classifyNetworkMedia({
      url: "https://cdn.example.com/movie.mp4",
      responseHeaders: [
        { name: "Content-Type", value: "video/mp4" },
        { name: "Content-Length", value: "65536" },
        { name: "Content-Range", value: "bytes 0-65535/52428800" },
      ],
      minProgressiveBytes: 150_000,
    });
    expect(res).toEqual({
      kind: "progressive",
      mimeType: "video/mp4",
      extension: "mp4",
      sizeBytes: 52428800,
      audioOnly: false,
    });
  });
});
