import { describe, it, expect } from 'vitest';
import { computeSetTimes, formatClockTime, type SetTimesInput } from './setTimes';

const NOW = new Date(2026, 11, 8, 21, 40, 0).getTime();
const base = (over: Partial<SetTimesInput> = {}): SetTimesInput => ({
  lengths: [600, 300, 300],
  currentIndex: 0,
  playing: false,
  positionSec: 0,
  autoMix: false,
  fadeSec: 12,
  repeat: false,
  now: NOW,
  ...over,
});
const min = (ms: number | null) => (ms === null ? null : (ms - NOW) / 1000);

describe('computeSetTimes', () => {
  it('before going live: starts now, back to back, whole queue left', () => {
    const r = computeSetTimes(base());
    expect(r.startAt.map(min)).toEqual([0, 600, 900]);
    expect(r.left).toBe(3);
    expect(r.toGoSec).toBe(1200);
    expect(r.endAt).toBe(NOW + 1_200_000);
  });

  it('subtracts the crossfade at each transition when AUTO-MIX is on, not after the last track', () => {
    const r = computeSetTimes(base({ autoMix: true }));
    expect(r.startAt.map(min)).toEqual([0, 588, 876]);
    expect(r.toGoSec).toBe(1200 - 24);
  });

  it('a track shorter than the fade overlaps by its own length', () => {
    const r = computeSetTimes(base({ lengths: [5, 300], autoMix: true }));
    expect(r.startAt.map(min)).toEqual([0, 0]);
    expect(r.toGoSec).toBe(300);
  });

  it('while playing: played rows are null, the current row started positionSec ago', () => {
    const r = computeSetTimes(base({ currentIndex: 1, playing: true, positionSec: 100 }));
    expect(r.startAt.map(min)).toEqual([null, -100, 200]);
    expect(r.left).toBe(1);
    expect(r.toGoSec).toBe(500);
  });

  it('an unknown length makes every later start and the end unknown', () => {
    const r = computeSetTimes(base({ lengths: [600, null, 300] }));
    expect(r.startAt.map(min)).toEqual([0, 600, null]);
    expect(r.unknown).toBe(true);
    expect(r.toGoSec).toBeNull();
    expect(r.endAt).toBeNull();
  });

  it('an unknown length above the current track does not matter', () => {
    const r = computeSetTimes(base({ lengths: [null, 300, 300], currentIndex: 1, playing: true }));
    expect(r.unknown).toBe(false);
    expect(r.toGoSec).toBe(600);
  });

  it('REPEAT on: no end time, starts still shown', () => {
    const r = computeSetTimes(base({ repeat: true }));
    expect(r.endAt).toBeNull();
    expect(r.toGoSec).toBeNull();
    expect(r.startAt.map(min)).toEqual([0, 600, 900]);
  });

  it('empty queue', () => {
    const r = computeSetTimes(base({ lengths: [] }));
    expect(r).toEqual({ startAt: [], left: 0, toGoSec: null, endAt: null, unknown: false });
  });
});

describe('formatClockTime', () => {
  it('HH:MM on the same day, +1 after midnight', () => {
    expect(formatClockTime(NOW, NOW)).toBe('21:40');
    expect(formatClockTime(NOW + 3 * 3_600_000, NOW)).toBe('00:40+1');
  });
});
