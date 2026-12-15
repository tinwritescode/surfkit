export const MIN_PLAYBACK_RATE = 0.25;
export const MAX_PLAYBACK_RATE = 16;
export const SPEED_PRESETS = [0.5, 1, 1.25, 1.5, 2, 3] as const;

export const MIN_VOLUME_BOOST = 100;
export const MAX_VOLUME_BOOST = 300;
export const VOLUME_BOOST_PRESETS = [100, 150, 200, 300] as const;

export function clampPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  const clamped = Math.max(MIN_PLAYBACK_RATE, Math.min(MAX_PLAYBACK_RATE, rate));
  return Math.round(clamped * 100) / 100;
}

export function stepPlaybackRate(current: number, delta: number): number {
  return clampPlaybackRate(current + delta);
}

export function formatPlaybackRate(rate: number): string {
  const clean = clampPlaybackRate(rate);
  if (Number.isInteger(clean)) return `${clean.toFixed(1)}×`;
  return `${clean.toFixed(2).replace(/0$/, "")}×`;
}

export function clampVolumeBoost(percent: number): number {
  if (!Number.isFinite(percent)) return MIN_VOLUME_BOOST;
  return Math.round(Math.max(MIN_VOLUME_BOOST, Math.min(MAX_VOLUME_BOOST, percent)));
}

