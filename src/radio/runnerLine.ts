// The one line the host's phone shows about SCHEDULE RUNNER (spec 4.5), from the runner_status row.
// Pure and total: it runs in the guest room beside the audio.

import { ISRAEL } from './scheduleRules';
import type { RunnerStatusRow } from './runnerClient';

export type LineTone = 'green' | 'amber' | 'red' | 'grey';

const STALE_MS = 3 * 60_000;
const TITLE_MAX = 24;
const clip = (t: string) => (t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1).trimEnd()}\u2026` : t);
const MISSED_FOR_MS = 24 * 60 * 60_000;

const hhmm = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: ISRAEL, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));

function ago(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return 'a while ago';
  if (ms < 60_000) return `${Math.round(ms / 1000)} s ago`;
  const min = Math.floor(ms / 60_000);
  return min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
}

export function runnerLine(
  row: RunnerStatusRow | null,
  now: number,
  next: { title: string; starts_at: string } | null,
): { tone: LineTone; text: string; parts: string[] } | null {
  const out = (tone: LineTone, parts: Array<string | null | undefined | false>) => {
    const kept = parts.filter((p): p is string => !!p);
    return { tone, text: kept.join(' · '), parts: kept };
  };
  try {
    if (!row) return null;
    const where = row.device_label || 'another device';
    const message = row.message ?? '';
    if (row.state === 'failed') return out('red', ['SCHEDULE RUNNER', message || 'failed']);
    if (!row.armed) return out('grey', ['SCHEDULE RUNNER off']);
    const age = now - Date.parse(row.heartbeat_at ?? '');
    if (!(age <= STALE_MS)) {
      return out('amber', ['SCHEDULE RUNNER', `armed on ${where}`, `last seen ${ago(age)}`]);
    }
    if (message.startsWith('MISSED')) return out('red', ['SCHEDULE RUNNER', message]);
    const seen = `seen ${ago(age)}`;
    if (row.state === 'on_air' || row.state === 'ending') {
      return out('green', ['SCHEDULE RUNNER', `on air on ${where}`, next && clip(next.title), seen]);
    }
    const nextStart = next ? Date.parse(next.starts_at) : NaN;
    const nextPart = next && Number.isFinite(nextStart) ? `next ${clip(next.title)} ${hhmm(nextStart)}` : null;
    return out('green', ['SCHEDULE RUNNER', `armed on ${where}`, nextPart, seen]);
  } catch {
    return null;
  }
}

// What the armed console puts in runner_status.message on each heartbeat, for the phone.
export function beatMessage(
  failure: string | null,
  last: { title: string; outcome: string; at: number } | null,
  now: number,
): string | null {
  if (failure) return `START FAILED: ${failure}`;
  if (last && last.outcome === 'missed' && now - last.at < MISSED_FOR_MS) return `MISSED: ${last.title} ${hhmm(last.at)}`;
  return null;
}
