// Pure helpers for the host's auto-mix crossfade. Kept side-effect free so the timing
// decision is unit-testable without the Web Audio graph.

export interface CrossfadeCheck {
  currentTime: number;
  duration: number;
  crossfadeSec: number;
  autoMix: boolean;
  hasNext: boolean;
  alreadyFading: boolean;
}

/**
 * True when the active track is close enough to its end to begin crossfading into the
 * next one: auto-mix is on, a next track exists, we are not already fading, the duration
 * is known, and the remaining time has fallen within the crossfade window.
 */
// A 0 s fade hands one file to the next with no overlap (premixed compilations). The next track is
// loaded this many seconds early, then started GAPLESS_LEAD_MS before the current one ends; the lead
// and the settle were measured on the host PC (spec 2026-12-11-fade-zero-gapless-design.md).
export const GAPLESS_PRELOAD_SEC = 2;
export const GAPLESS_LEAD_MS = 15;
export const GAPLESS_SETTLE_MS = 50;

export function gaplessStartDelayMs(remainingSec: number): number {
  return Math.max(0, remainingSec * 1000 - GAPLESS_LEAD_MS);
}

export function shouldStartCrossfade(c: CrossfadeCheck): boolean {
  if (!c.autoMix || !c.hasNext || c.alreadyFading) return false;
  if (!Number.isFinite(c.duration) || c.duration <= 0) return false;
  const remaining = c.duration - c.currentTime;
  const windowSec = c.crossfadeSec === 0 ? GAPLESS_PRELOAD_SEC : c.crossfadeSec;
  return remaining > 0 && remaining <= windowSec;
}

/** Clamp the crossfade length to the supported 0–30 second range (whole seconds); 0 is gapless. */
export function clampCrossfadeSec(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0, Math.min(30, Math.round(value)));
}
