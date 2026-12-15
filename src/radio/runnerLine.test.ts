import { describe, it, expect } from 'vitest';
import { runnerLine, beatMessage } from './runnerLine';

const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 5, 18, 0); // 20:00 Israel
const iso = (ms: number) => new Date(ms).toISOString();
const row = (over: Record<string, unknown> = {}) => ({
  armed: true, device_label: 'Windows PC', heartbeat_at: iso(NOW - MIN), state: 'armed', lease_id: 'L',
  next_show_id: 's1', message: null, ...over,
});
const NEXT = { title: 'Psy Night Vol. 7', starts_at: iso(NOW + 2 * 60 * MIN) };

describe('runnerLine', () => {
  it('says nothing when the row cannot be read', () => {
    expect(runnerLine(null, NOW, null)).toBeNull();
  });

  it('green: armed, where, the next show and when it was last heard from', () => {
    expect(runnerLine(row(), NOW, NEXT)).toMatchObject({
      tone: 'green', text: 'SCHEDULE RUNNER · armed on Windows PC · next Psy Night Vol. 7 22:00 · seen 1 min ago',
    });
    expect(runnerLine(row(), NOW, NEXT)?.parts).toHaveLength(4);
  });

  it('shortens a long show title so the line stays short', () => {
    const long = { ...NEXT, title: 'Goa Classics 1998 Extended All Night Session' };
    expect(runnerLine(row(), NOW, long)?.text).toContain('next Goa Classics 1998 Exten\u2026 22:00');
  });

  it('green without a next show', () => {
    expect(runnerLine(row({ next_show_id: null }), NOW, null)?.text).toBe('SCHEDULE RUNNER · armed on Windows PC · seen 1 min ago');
  });

  it('on air names the show', () => {
    expect(runnerLine(row({ state: 'on_air' }), NOW, NEXT)?.text).toBe('SCHEDULE RUNNER · on air on Windows PC · Psy Night Vol. 7 · seen 1 min ago');
  });

  it('amber when the armed device has been silent over 3 minutes: probably off or asleep', () => {
    expect(runnerLine(row({ heartbeat_at: iso(NOW - 2 * 60 * MIN) }), NOW, NEXT)).toMatchObject({
      tone: 'amber', text: 'SCHEDULE RUNNER · armed on Windows PC · last seen 2 h ago',
    });
  });

  it('red on a failure, with the reason', () => {
    expect(runnerLine(row({ state: 'failed', message: 'START FAILED: Station already live' }), NOW, NEXT)).toMatchObject({
      tone: 'red', text: 'SCHEDULE RUNNER · START FAILED: Station already live',
    });
  });

  it('red for a missed show, even once armed again', () => {
    expect(runnerLine(row({ message: 'MISSED: Goa Classics 19:00' }), NOW, NEXT)?.tone).toBe('red');
  });

  it('red when the watchdog ended a show (disarmed, failed)', () => {
    expect(runnerLine(row({ armed: false, state: 'failed', message: 'Watchdog ended the show: no heartbeat for 5 min' }), NOW, null)).toMatchObject({
      tone: 'red', text: 'SCHEDULE RUNNER · Watchdog ended the show: no heartbeat for 5 min',
    });
  });

  it('grey when off', () => {
    expect(runnerLine(row({ armed: false, state: 'off' }), NOW, NEXT)).toMatchObject({ tone: 'grey', text: 'SCHEDULE RUNNER off' });
  });

  it('never throws on a broken row', () => {
    expect(runnerLine(row({ heartbeat_at: 'nonsense', device_label: null }), NOW, null)?.tone).toBe('amber');
  });
});

describe('beatMessage', () => {
  it('carries a failure as START FAILED', () => {
    expect(beatMessage('Station already live', null, NOW)).toBe('START FAILED: Station already live');
  });
  it('names a missed show for 24 hours', () => {
    const last = { title: 'Goa Classics', outcome: 'missed' as const, at: NOW - 60 * MIN };
    expect(beatMessage(null, last, NOW)).toBe('MISSED: Goa Classics 19:00');
    expect(beatMessage(null, { ...last, at: NOW - 25 * 60 * MIN }, NOW)).toBeNull();
  });
  it('says nothing for a show that ended normally', () => {
    expect(beatMessage(null, { title: 'X', outcome: 'ended', at: NOW }, NOW)).toBeNull();
  });
});
