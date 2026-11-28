import { Fragment, useContext, useEffect, useState } from 'react';
import { RadioContext } from '../RadioContext';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useHostAal } from '../hooks/useModeration';
import { readRunnerStatus, type RunnerStatusRow } from '../runnerClient';
import { runnerLine, type LineTone } from '../runnerLine';

// SCHEDULE RUNNER, read-only, on the host's phone (spec 4.5). Rendered for everyone but shows and
// reads nothing unless this browser holds the host's 2FA session, so listeners never query
// runner_status (RLS would refuse them anyway). One row read a minute, no Realtime channel:
// nothing here costs a listener slot.

const READ_EVERY_MS = 60_000;
const TONE: Record<LineTone, string> = {
  green: 'text-emerald-300 border-emerald-500/40',
  amber: 'text-amber-400 border-amber-500/50',
  red: 'text-red-400 border-red-500/60',
  grey: 'text-white/60 border-white/15',
};

interface Props {
  supabase: SupabaseClient;
  getNow?: () => number;
}

export function RunnerStatusLine({ supabase, getNow }: Props) {
  const isHost = useHostAal(supabase);
  // The server clock, like the console's heartbeat: a phone with a wrong clock must not read a
  // healthy runner as silent.
  const radio = useContext(RadioContext);
  const now = getNow ? getNow() : radio ? radio.getServerTime().getTime() : Date.now();
  const [row, setRow] = useState<RunnerStatusRow | null>(null);
  const [next, setNext] = useState<{ title: string; starts_at: string } | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!isHost) {
      setRow(null);
      return;
    }
    let live = true;
    const read = async () => {
      const r = await readRunnerStatus(supabase);
      let n: { title: string; starts_at: string } | null = null;
      if (r?.next_show_id) {
        try {
          const { data } = await supabase.from('scheduled_shows').select('title, starts_at').eq('id', r.next_show_id).maybeSingle();
          n = (data as { title: string; starts_at: string } | null) ?? null;
        } catch {
          n = null;
        }
      }
      if (live) {
        setRow(r);
        setNext(n);
      }
    };
    void read();
    const timer = setInterval(() => { void read(); setTick((t) => t + 1); }, READ_EVERY_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void read(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isHost, supabase]);

  if (!isHost) return null;
  const line = runnerLine(row, now, next);
  if (!line) return null;
  return (
    <p role="status" className={`font-mono text-[11px] leading-snug px-3 py-2 border-b bg-black/80 ${TONE[line.tone]}`}>
      {line.parts.map((p, i) => (
        <Fragment key={i}>{i > 0 && ' · '}<span className="whitespace-nowrap">{p}</span></Fragment>
      ))}
    </p>
  );
}
