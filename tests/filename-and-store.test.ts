import { describe, expect, it } from "vitest";
import { buildDownloadFilename, formatBytes, formatDuration } from "../src/shared/filename.ts";
import { buildFfmpegCommand, buildYtDlpCommand } from "../src/shared/commands.ts";
import { cleanTabTitle, TabMediaStore } from "../src/service/tab-store.ts";

describe("filename and CLI command builders", () => {
  it("sanitizes illegal characters and collapses empty template tokens", () => {
    const name = buildDownloadFilename({
      template: "{date}_{title}_{quality}",
      title: 'My: Awesome / Video? "HD"',
      quality: "1080p",
      extension: "mp4",
      date: new Date("2026-12-16T00:00:00Z"),
    });
    expect(name).toBe("2026-12-16_My Awesome Video HD_1080p.mp4");

    const noQuality = buildDownloadFilename({
      template: "{title}_{quality}",
      title: "Clip",
      extension: ".MP4",
    });
    expect(noQuality).toBe("Clip.mp4");
  });

  it("formats bytes and durations cleanly", () => {
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(12 * 1024 * 1024)).toBe("12 MB");
    expect(formatDuration(125)).toBe("2:05");
    expect(formatDuration(3661)).toBe("1:01:01");
  });

  it("generates quoted ffmpeg and yt-dlp commands with captured headers", () => {
    const headers = [
      { name: "Referer", value: "https://example.com/watch?v=1" },
      { name: "Cookie", value: "secret=1" },
    ];
    const ff = buildFfmpegCommand({
      url: "https://cdn.example.com/v.m3u8",
      audioUrl: "https://cdn.example.com/a.m3u8",
      headers,
      outputFilename: "out.mp4",
    });
    expect(ff).toContain("Referer: https://example.com/watch?v=1");
    expect(ff).not.toContain("secret=1");
    expect(ff).toContain("-i 'https://cdn.example.com/v.m3u8'");
    expect(ff).toContain("-i 'https://cdn.example.com/a.m3u8'");

    const yt = buildYtDlpCommand({
      url: "https://example.com/watch?v=1",
      headers,
      outputFilename: "out.mp4",
    });
    expect(yt).toContain("--add-header 'Referer: https://example.com/watch?v=1'");
  });
});

describe("TabMediaStore", () => {
  it("prunes child HLS media playlists once their parent master playlist is registered", () => {
    const store = new TabMediaStore();
    store.addMedia(1, {
      id: "sub1",
      kind: "hls",
      tabId: 1,
      url: "https://cdn.example.com/1080p.m3u8",
      title: "Video",
      pageUrl: "https://example.com",
      headers: [],
      detectedAt: 100,
      source: "webRequest",
      isMaster: false,
      isLive: false,
      encrypted: false,
      variants: [{ id: "v0", label: "HLS", url: "https://cdn.example.com/1080p.m3u8" }],
    });
    expect(store.count(1)).toBe(1);

    store.addMedia(1, {
      id: "master1",
      kind: "hls",
      tabId: 1,
      url: "https://cdn.example.com/master.m3u8",
      title: "Video",
      pageUrl: "https://example.com",
      headers: [],
      detectedAt: 200,
      source: "webRequest",
      isMaster: true,
      isLive: false,
      encrypted: false,
      variants: [{ id: "v1080", label: "1080p", url: "https://cdn.example.com/1080p.m3u8" }],
    });

    const items = store.getTabMedia(1);
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe("master1");

    // Re-adding the child playlist later is ignored
    const addedAgain = store.addMedia(1, {
      id: "sub2",
      kind: "hls",
      tabId: 1,
      url: "https://cdn.example.com/1080p.m3u8",
      title: "Video",
      pageUrl: "https://example.com",
      headers: [],
      detectedAt: 300,
      source: "webRequest",
      isMaster: false,
      isLive: false,
      encrypted: false,
      variants: [],
    });
    expect(addedAgain).toBe(false);
    expect(store.count(1)).toBe(1);
  });

  it("cleans unread notification prefixes from tab titles and updates tab-derived items live", () => {
    expect(cleanTabTitle("(3) Example Profile | LinkedIn")).toBe("Example Profile | LinkedIn");
    expect(cleanTabTitle("• Live Stream")).toBe("Live Stream");

    const store = new TabMediaStore();
    store.addMedia(5, {
      id: "m1",
      kind: "progressive",
      tabId: 5,
      url: "https://cdn.example.com/video.mp4",
      title: "Loading...",
      titleFromTab: true,
      pageUrl: "https://example.com/in/example-user/",
      headers: [],
      detectedAt: 100,
      source: "webRequest",
      extension: "mp4",
    });
    store.addMedia(5, {
      id: "m2",
      kind: "progressive",
      tabId: 5,
      url: "https://cdn.example.com/video2.mp4",
      title: "Explicit Extractor Title",
      titleFromTab: false,
      pageUrl: "https://example.com/in/example-user/",
      headers: [],
      detectedAt: 101,
      source: "site-extractor",
      extension: "mp4",
    });

    store.setPageMeta(5, {
      title: "(2) Example Profile | LinkedIn",
      pageUrl: "https://example.com/in/example-user/",
    });

    expect(store.findById(5, "m1")?.title).toBe("Example Profile | LinkedIn");
    expect(store.findById(5, "m2")?.title).toBe("Explicit Extractor Title");

    // Verify serialize/hydrate roundtrip across MV3 service worker restarts
    const snapshot = store.serialize();
    const restored = new TabMediaStore();
    restored.hydrate(snapshot);
    expect(restored.count(5)).toBe(2);
    expect(restored.findById(5, "m1")?.title).toBe("Example Profile | LinkedIn");
  });
});
