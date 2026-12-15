export const MIN_SCROLL_SPEED = 10;
export const MAX_SCROLL_SPEED = 600;

export const SCROLL_PRESETS = [
  { label: "Slow", pxPerSec: 40 },
  { label: "Read", pxPerSec: 80 },
  { label: "Medium", pxPerSec: 150 },
  { label: "Fast", pxPerSec: 280 },
  { label: "Turbo", pxPerSec: 450 },
] as const;

export function clampScrollSpeed(pxPerSec: number): number {
  if (!Number.isFinite(pxPerSec)) return 80;
  return Math.round(Math.max(MIN_SCROLL_SPEED, Math.min(MAX_SCROLL_SPEED, pxPerSec)));
}

export function stepScrollSpeed(current: number, delta: number): number {
  return clampScrollSpeed(current + delta);
}

/**
 * Pure sub-pixel accumulator step so slow scroll speeds stay smooth across any refresh rate.
 */
export function computeScrollDelta(params: {
  readonly pxPerSec: number;
  readonly dtSec: number;
  readonly carry: number;
}): { readonly wholePx: number; readonly nextCarry: number } {
  const safeDt = Math.max(0, Math.min(0.1, params.dtSec));
  const raw = params.carry + params.pxPerSec * safeDt;
  const wholePx = Math.trunc(raw);
  return { wholePx, nextCarry: raw - wholePx };
}
