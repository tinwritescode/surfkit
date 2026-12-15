import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/shared/types.ts";
import { parseTabPanelState } from "../src/ui/schemas.ts";

describe("parseTabPanelState (Zod boundary validation)", () => {
  it("accepts a valid TabPanelState payload from the service worker", () => {
    const raw = {
      tabId: 42,
      tabTitle: "Example Video",
      tabUrl: "https://example.com/en/hot?page=2",
      pagerState: {
        kind: "query",
        paramName: "page",
        page: 2,
        minPage: 1,
        inferredFromDom: false,
        label: "?page=2",
      },
      videoState: {
        hasVideo: true,
        playbackRate: 1.5,
        volumeBoost: 200,
        paused: false,
        pipActive: false,
        pipSupported: true,
        videoCount: 1,
      },
      scrollState: { active: false, paused: false, speed: 80 },
      media: [],
      downloads: [],
      history: [],
      settings: DEFAULT_SETTINGS,
    };

    const parsed = parseTabPanelState(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.tabId).toBe(42);
    expect(parsed?.videoState?.volumeBoost).toBe(200);
    expect(parsed?.pagerState?.kind).toBe("query");
  });

  it("rejects malformed payloads safely without throwing", () => {
    expect(parseTabPanelState(null)).toBeNull();
    expect(parseTabPanelState({ tabId: "bad" })).toBeNull();
  });
});
