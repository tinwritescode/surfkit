import { describe, expect, it } from "vitest";
import {
  clampPlaybackRate,
  clampVolumeBoost,
  formatPlaybackRate,
  MAX_PLAYBACK_RATE,
  MAX_VOLUME_BOOST,
  MIN_PLAYBACK_RATE,
  MIN_VOLUME_BOOST,
  stepPlaybackRate,
} from "../src/shared/video-speed.ts";
import {
  clampScrollSpeed,
  computeScrollDelta,
  MAX_SCROLL_SPEED,
  MIN_SCROLL_SPEED,
  stepScrollSpeed,
} from "../src/shared/auto-scroll.ts";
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

  it("clamps volume boost strictly between 100% and 300%", () => {
    expect(clampVolumeBoost(50)).toBe(MIN_VOLUME_BOOST);
    expect(clampVolumeBoost(450)).toBe(MAX_VOLUME_BOOST);
    expect(clampVolumeBoost(175.4)).toBe(175);
    expect(clampVolumeBoost(Number.NaN)).toBe(100);
  });
});

describe("auto-scroll helpers", () => {
  it("clamps and steps scroll speed safely", () => {
    expect(clampScrollSpeed(2)).toBe(MIN_SCROLL_SPEED);
    expect(clampScrollSpeed(2000)).toBe(MAX_SCROLL_SPEED);
    expect(stepScrollSpeed(80, 25)).toBe(105);
    expect(stepScrollSpeed(20, -50)).toBe(MIN_SCROLL_SPEED);
  });

  it("accumulates sub-pixel scroll deltas smoothly at slow speeds", () => {
    // At 30 px/s and 60fps (dt = 1/60s), each frame adds 0.5px:
    const f1 = computeScrollDelta({ pxPerSec: 30, dtSec: 1 / 60, carry: 0 });
    expect(f1.wholePx).toBe(0);
    expect(f1.nextCarry).toBeCloseTo(0.5);

    const f2 = computeScrollDelta({ pxPerSec: 30, dtSec: 1 / 60, carry: f1.nextCarry });
    expect(f2.wholePx).toBe(1);
    expect(f2.nextCarry).toBeCloseTo(0);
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
