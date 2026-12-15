import { describe, expect, it } from "vitest";
import {
  clampPlaybackRate,
  formatPlaybackRate,
  MAX_PLAYBACK_RATE,
  MIN_PLAYBACK_RATE,
  stepPlaybackRate,
} from "../src/shared/video-speed.ts";
import { mergeUserSettings } from "../src/shared/settings-storage.ts";
import { DEFAULT_SETTINGS } from "../src/shared/types.ts";

describe("video-speed helpers", () => {
  it("clamps playback rates within supported browser bounds and rounds cleanly", () => {
    expect(clampPlaybackRate(0.05)).toBe(MIN_PLAYBACK_RATE);
    expect(clampPlaybackRate(25)).toBe(MAX_PLAYBACK_RATE);
    expect(clampPlaybackRate(Number.NaN)).toBe(1);
    expect(clampPlaybackRate(1.2500001)).toBe(1.25);
  });

  it("steps playback rate accurately without floating-point drift", () => {
    expect(stepPlaybackRate(1, 0.25)).toBe(1.25);
    expect(stepPlaybackRate(1.25, -0.25)).toBe(1);
    expect(stepPlaybackRate(0.25, -0.25)).toBe(0.25);
    expect(stepPlaybackRate(1.1, 0.1)).toBe(1.2);
  });

  it("formats playback rates for compact HUD badges", () => {
    expect(formatPlaybackRate(1)).toBe("1.0×");
    expect(formatPlaybackRate(1.5)).toBe("1.5×");
    expect(formatPlaybackRate(1.25)).toBe("1.25×");
    expect(formatPlaybackRate(2)).toBe("2.0×");
  });
});

describe("mergeUserSettings", () => {
  it("deep-merges nested pager and videoController patches without clobbering sibling fields", () => {
    const first = mergeUserSettings(DEFAULT_SETTINGS, {
      videoController: { hostRates: { "youtube.com": 1.5 } },
    });
    const second = mergeUserSettings(first, {
      videoController: { hostRates: { "vimeo.com": 2 } },
      pager: { stepSize: 5 },
    });

    expect(second.videoController.hostRates).toEqual({
      "youtube.com": 1.5,
      "vimeo.com": 2,
    });
    expect(second.videoController.speedStep).toBe(DEFAULT_SETTINGS.videoController.speedStep);
    expect(second.pager.stepSize).toBe(5);
    expect(second.pager.position).toEqual(DEFAULT_SETTINGS.pager.position);
  });
});
