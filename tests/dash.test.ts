import { describe, expect, it } from "vitest";
import { parseDashManifest, parseIsoDuration } from "../src/parsers/dash.ts";

describe("parseDashManifest", () => {
  it("parses ISO-8601 durations accurately", () => {
    expect(parseIsoDuration("PT1H2M3.5S")).toBeCloseTo(3723.5);
    expect(parseIsoDuration("PT45S")).toBe(45);
    expect(parseIsoDuration("invalid")).toBeUndefined();
  });

  it("parses SegmentTemplate with SegmentTimeline and pairs best audio with video", () => {
    const mpd = `<?xml version="1.0" encoding="utf-8"?>
<MPD type="static" mediaPresentationDuration="PT12S">
  <Period>
    <AdaptationSet mimeType="video/mp4" contentType="video">
      <SegmentTemplate timescale="1000" initialization="$RepresentationID$/init.m4s" media="$RepresentationID$/seg-$Time$.m4s">
        <SegmentTimeline>
          <S t="0" d="4000" r="2" />
        </SegmentTimeline>
      </SegmentTemplate>
      <Representation id="v720" bandwidth="2500000" width="1280" height="720" codecs="avc1.64001f" />
      <Representation id="v1080" bandwidth="5000000" width="1920" height="1080" codecs="avc1.640028" />
    </AdaptationSet>
    <AdaptationSet mimeType="audio/mp4" contentType="audio">
      <SegmentTemplate timescale="1000" initialization="$RepresentationID$/init.m4s" media="$RepresentationID$/seg-$Number$.m4s" startNumber="1" duration="4000" />
      <Representation id="a128" bandwidth="128000" codecs="mp4a.40.2" />
    </AdaptationSet>
  </Period>
</MPD>`;

    const parsed = parseDashManifest(mpd, "https://cdn.example.com/dash/manifest.mpd");
    expect(parsed).not.toBeNull();
    if (!parsed) return;

    expect(parsed.isLive).toBe(false);
    expect(parsed.drmProtected).toBe(false);
    expect(parsed.durationSec).toBe(12);
    expect(parsed.videoReps).toHaveLength(2);
    expect(parsed.videoReps[0]?.id).toBe("v1080");
    expect(parsed.videoReps[0]?.segments.map((s) => s.url)).toEqual([
      "https://cdn.example.com/dash/v1080/seg-0.m4s",
      "https://cdn.example.com/dash/v1080/seg-4000.m4s",
      "https://cdn.example.com/dash/v1080/seg-8000.m4s",
    ]);
    expect(parsed.audioReps[0]?.segments).toHaveLength(3);
    expect(parsed.variants[0]?.id).toBe("v1080::a128");
  });

  it("detects Widevine DRM ContentProtection", () => {
    const mpd = `<MPD type="static"><Period><AdaptationSet mimeType="video/mp4">
      <ContentProtection schemeIdUri="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed" />
      <Representation id="v1" bandwidth="1000000" height="720"><BaseURL>v.mp4</BaseURL></Representation>
    </AdaptationSet></Period></MPD>`;
    const parsed = parseDashManifest(mpd, "https://cdn.example.com/drm.mpd");
    expect(parsed?.drmProtected).toBe(true);
  });
});
