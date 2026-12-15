import { describe, expect, it } from "vitest";
import { parseHlsPlaylist } from "../src/parsers/hls.ts";

describe("parseHlsPlaylist", () => {
  it("parses master playlists, sorts by resolution, and links default audio groups", () => {
    const m3u8 = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",NAME="English",DEFAULT=YES,URI="audio/en.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=854x480,CODECS="avc1.4d401f,mp4a.40.2",AUDIO="aac"
480p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=4500000,RESOLUTION=1920x1080,FRAME-RATE=60.000,CODECS="avc1.64002a,mp4a.40.2",AUDIO="aac"
1080p/index.m3u8
`;
    const parsed = parseHlsPlaylist(m3u8, "https://cdn.example.com/videos/master.m3u8");
    expect(parsed?.kind).toBe("master");
    if (parsed?.kind !== "master") return;

    expect(parsed.variants).toHaveLength(3); // 1080p, 480p, + audio-only
    expect(parsed.variants[0]?.height).toBe(1080);
    expect(parsed.variants[0]?.label).toContain("1080p60fps");
    expect(parsed.variants[0]?.url).toBe("https://cdn.example.com/videos/1080p/index.m3u8");
    expect(parsed.variants[0]?.audioUrl).toBe("https://cdn.example.com/videos/audio/en.m3u8");
    expect(parsed.variants[1]?.height).toBe(480);
    expect(parsed.variants[2]?.audioOnly).toBe(true);
  });

  it("parses encrypted fMP4 media playlists with EXT-X-MAP, AES-128 keys, and byte ranges", () => {
    const m3u8 = `#EXTM3U
#EXT-X-VERSION:7
#EXT-X-MEDIA-SEQUENCE:10
#EXT-X-MAP:URI="init.mp4",BYTERANGE="720@0"
#EXT-X-KEY:METHOD=AES-128,URI="https://keys.example.com/k.bin",IV=0x0000000000000000000000000000000a
#EXTINF:4.0,
#EXT-X-BYTERANGE:1000@720
seg.m4s
#EXTINF:4.5,
#EXT-X-BYTERANGE:1200
seg.m4s
#EXT-X-ENDLIST
`;
    const parsed = parseHlsPlaylist(m3u8, "https://cdn.example.com/stream/index.m3u8");
    expect(parsed?.kind).toBe("media");
    if (parsed?.kind !== "media") return;

    expect(parsed.isLive).toBe(false);
    expect(parsed.isFmp4).toBe(true);
    expect(parsed.encrypted).toBe(true);
    expect(parsed.hasDrm).toBe(false);
    expect(parsed.isSubtitleOnly).toBe(false);
    expect(parsed.totalDuration).toBeCloseTo(8.5);
    expect(parsed.segments).toHaveLength(2);
    expect(parsed.segments[0]?.sequence).toBe(10);
    expect(parsed.segments[0]?.map?.uri).toBe("https://cdn.example.com/stream/init.mp4");
    expect(parsed.segments[0]?.byteRange).toEqual({ length: 1000, offset: 720 });
    expect(parsed.segments[1]?.byteRange).toEqual({ length: 1200, offset: 1720 });
  });

  it("flags subtitle-only playlists so they are ignored", () => {
    const m3u8 = `#EXTM3U
#EXTINF:6.0,
sub_0.vtt
#EXTINF:6.0,
sub_1.vtt
#EXT-X-ENDLIST
`;
    const parsed = parseHlsPlaylist(m3u8, "https://cdn.example.com/subs.m3u8");
    expect(parsed?.kind).toBe("media");
    if (parsed?.kind === "media") {
      expect(parsed.isSubtitleOnly).toBe(true);
    }
  });
});
