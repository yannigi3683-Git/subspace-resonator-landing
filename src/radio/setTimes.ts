// Estimated start times for the host's file deck. Pure, so the maths is testable without a deck.
// Each transition overlaps by min(fade, outgoing length) with AUTO-MIX on, which is when
// `shouldStartCrossfade` fires (remaining <= fade). Everything here is an estimate.

export interface SetTimesInput {
  /** Track lengths in queue order, in seconds; null when the length could not be read. */
  lengths: readonly (number | null)[];
  currentIndex: number;
  /** Whether a deck track is on air (live and the file deck playing). */
  playing: boolean;
  /** Seconds into the current track. Ignored unless `playing`. */
  positionSec: number;
  autoMix: boolean;
  fadeSec: number;
  repeat: boolean;
  /** Wall clock in ms. */
  now: number;
}

export interface SetTimes {
  /** Estimated start (ms) per row; null for played rows and rows after an unknown length. */
  startAt: (number | null)[];
  /** Tracks after the current one (or the whole queue when nothing is playing). */
  left: number;
  /** Seconds until the set ends; null when unknown or REPEAT is on. */
  toGoSec: number | null;
  /** Estimated end (ms); null when unknown or REPEAT is on. */
  endAt: number | null;
  /** True when some length still to play is unknown. */
  unknown: boolean;
}

const usable = (x: number | null): x is number => x !== null && Number.isFinite(x) && x > 0;

export function computeSetTimes(i: SetTimesInput): SetTimes {
  const n = i.lengths.length;
  const first = i.playing ? Math.min(Math.max(i.currentIndex, 0), Math.max(n - 1, 0)) : Math.max(i.currentIndex, 0);
  const overlap = (len: number) => (i.autoMix ? Math.min(i.fadeSec, len) : 0);
  const startAt: (number | null)[] = new Array(n).fill(null);

  let t = i.now - (i.playing ? Math.max(i.positionSec, 0) * 1000 : 0);
  let known = true;
  let toGo = 0;
  for (let k = first; k < n; k++) {
    const len = i.lengths[k];
    startAt[k] = known ? t : null;
    if (!usable(len)) { known = false; continue; }
    const isLast = k === n - 1;
    const step = len - (isLast ? 0 : overlap(len));
    t += step * 1000;
    toGo += step;
  }
  if (i.playing && known) toGo -= Math.max(i.positionSec, 0);

  const unknown = !known;
  const ends = !unknown && !i.repeat && n > 0;
  return {
    startAt,
    left: i.playing ? Math.max(n - first - 1, 0) : n,
    toGoSec: ends ? Math.max(toGo, 0) : null,
    endAt: ends ? i.now + Math.max(toGo, 0) * 1000 : null,
    unknown,
  };
}

/** HH:MM in local time, with "+1" when the moment falls on a later calendar day than `now`. */
export function formatClockTime(ms: number, now: number): string {
  const d = new Date(ms);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x: number) => { const y = new Date(x); return new Date(y.getFullYear(), y.getMonth(), y.getDate()).getTime(); };
  const days = Math.round((day(ms) - day(now)) / 86_400_000);
  return days > 0 ? `${hhmm}+${days}` : hhmm;
}
