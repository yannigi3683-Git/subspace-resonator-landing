// The Stage circle's rotation: PsyViz, Cosmic eye, PsyViz, Endless zoom, 60s each, with a 4s
// crossfade at the start of every segment. Total (never throws): it runs beside the audio.
export type StageScene = 'eye' | 'zoom';

export const SEGMENT_MS = 60_000;
export const FADE_MS = 4_000;
const SEGMENTS: (StageScene | null)[] = [null, 'eye', null, 'zoom'];
export const CYCLE_MS = SEGMENT_MS * SEGMENTS.length;

export interface Rotation {
  scene: StageScene | null;
  psyOpacity: number;
  sceneOpacity: number;
}

const PSY_ONLY: Rotation = { scene: null, psyOpacity: 1, sceneOpacity: 0 };

export function rotationAt(elapsedMs: number): Rotation {
  const ms = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  const t = ms % CYCLE_MS;
  const seg = Math.floor(t / SEGMENT_MS);
  const into = t - seg * SEGMENT_MS;
  const f = Math.min(1, into / FADE_MS);
  const here = SEGMENTS[seg];
  if (here) return { scene: here, psyOpacity: 1 - f, sceneOpacity: f };
  const prev = SEGMENTS[(seg + SEGMENTS.length - 1) % SEGMENTS.length];
  if (prev && f < 1 && ms >= SEGMENT_MS) return { scene: prev, psyOpacity: f, sceneOpacity: 1 - f };
  return PSY_ONLY;
}

export function msUntilNextScene(elapsedMs: number): number {
  const ms = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  if (rotationAt(ms).scene) return 0;
  const t = ms % CYCLE_MS;
  return (Math.floor(t / SEGMENT_MS) + 1) * SEGMENT_MS - t;
}
