import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { GRACE_MS, type NeonMode, type Show } from '../scheduleRules';

export type ShowPatch = { title?: string; starts_at?: string; neon_mode?: NeonMode; repeat_until?: string | null };

const RESYNC_MS = 60_000;
const PAST_SHOWN = 5;
const BASE_COLUMNS = 'id, title, starts_at, aired_at';
// neon_mode and repeat_until arrive with the Release 2 database change. Until that is applied, asking for it fails
// the whole read, so fall back to the Release 1 columns rather than lose the schedule.
const COLUMNS = `${BASE_COLUMNS}, neon_mode, repeat_until`;
const missingNeon = (r: Rows) => !!r.error && /neon_mode|repeat_until/.test(r.error.message);
const READ_FAILED = 'Could not load the schedule. Retrying every minute.';
const REFUSED = 'The server refused the change: your host sign-in may have expired. Reload the console and sign in again.';

export interface ScheduleApi {
  shows: Show[];
  error: string | null;
  saving: boolean;
  reload: () => Promise<void>;
  add: (title: string, startsAt: string) => Promise<boolean>;
  update: (id: string, patch: ShowPatch) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  markAired: (id: string) => Promise<void>;
}

type Rows = { data: unknown; error: { message: string } | null };

// The host console's view of the schedule. It reads the table directly (every upcoming show plus
// the last few past ones), never the guests' upcoming_shows function, whose limit would hide a
// show from the host. It opens no channel: AdminConsole's shared client must never carry one
// (see usePresenceObserver). Nothing here throws, because the console mounts it beside the live
// GoLivePanel, outside the Schedule tab's error boundary.
export function useSchedule(supabase: SupabaseClient): ScheduleApi {
  const [shows, setShows] = useState<Show[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    try {
      const cutoff = new Date(Date.now() - GRACE_MS).toISOString();
      const read = (cols: string) => Promise.all([
        supabase.from('scheduled_shows').select(cols).gte('starts_at', cutoff).order('starts_at', { ascending: true }),
        supabase.from('scheduled_shows').select(cols).lt('starts_at', cutoff).order('starts_at', { ascending: false }).limit(PAST_SHOWN),
      ]) as Promise<Rows[]>;
      let [up, past] = await read(COLUMNS);
      if (missingNeon(up) || missingNeon(past)) [up, past] = await read(BASE_COLUMNS);
      if (!alive.current) return;
      if (up.error || past.error) {
        setError(READ_FAILED);
        return;
      }
      const all = [...((past.data as Show[]) ?? []), ...((up.data as Show[]) ?? [])];
      all.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
      setShows(all);
      setError((e) => (e === READ_FAILED ? null : e));
    } catch {
      if (alive.current) setError(READ_FAILED);
    }
  }, [supabase]);

  // Every write asks for the changed rows back. RLS refuses an update or delete silently, as 200
  // with zero rows, so "no error" alone would report success for a change that never happened.
  const write = useCallback(
    async (verb: 'Not saved.' | 'Not deleted.', run: () => PromiseLike<Rows>): Promise<boolean> => {
      if (savingRef.current) return false;
      savingRef.current = true;
      setSaving(true);
      try {
        const { data, error: err } = await run();
        const changed = Array.isArray(data) && data.length > 0;
        if (err || !changed) {
          if (alive.current) setError(`${verb} ${REFUSED}`);
          return false;
        }
        if (alive.current) setError(null);
        await reload();
        return true;
      } catch {
        if (alive.current) setError(`${verb} ${REFUSED}`);
        return false;
      } finally {
        savingRef.current = false;
        if (alive.current) setSaving(false);
      }
    },
    [reload],
  );

  const add = useCallback(
    (title: string, startsAt: string) =>
      write('Not saved.', () => supabase.from('scheduled_shows').insert({ title, starts_at: startsAt }).select('id')),
    [supabase, write],
  );
  const update = useCallback(
    (id: string, patch: ShowPatch) =>
      write('Not saved.', () => supabase.from('scheduled_shows').update(patch).eq('id', id).select('id')),
    [supabase, write],
  );
  const remove = useCallback(
    (id: string) => write('Not deleted.', () => supabase.from('scheduled_shows').delete().eq('id', id).select('id')),
    [supabase, write],
  );

  // Fire-and-forget: marking a show aired must never get in the way of the broadcast going live.
  const markAired = useCallback(
    async (id: string) => {
      try {
        const { error: err } = (await supabase
          .from('scheduled_shows')
          .update({ aired_at: new Date().toISOString() })
          .eq('id', id)
          .is('aired_at', null)) as Rows;
        if (err) console.warn('[schedule] could not mark show aired', err.message);
        else void reload();
      } catch (e) {
        console.warn('[schedule] could not mark show aired', e);
      }
    },
    [supabase, reload],
  );

  useEffect(() => {
    alive.current = true;
    void reload();
    const resync = () => { if (!document.hidden) void reload(); };
    const timer = setInterval(resync, RESYNC_MS);
    document.addEventListener('visibilitychange', resync);
    return () => {
      alive.current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', resync);
    };
  }, [reload]);

  return { shows, error, saving, reload, add, update, remove, markAired };
}
