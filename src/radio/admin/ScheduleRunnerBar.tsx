import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { ScheduleRunnerApi } from '../hooks/useScheduleRunner';
import { ISRAEL } from '../scheduleRules';
import RepeatControl from './RepeatControl';

// The SCHEDULE RUNNER bar, on every console tab (spec 4.2). It only shows state and passes clicks
// to the hook; the hook and the state machine decide everything.
interface Props {
  runner: ScheduleRunnerApi;
  getNow: () => number;
  zone: string;
  onPhone: boolean;
  onRepeat: (showId: string, until: string | null) => Promise<boolean>;
}

const REMIND_WITHIN_MS = 3 * 60 * 60_000;
const URGENT_WITHIN_MS = 15 * 60_000;
const NB = '\u00a0';
const BTN = 'font-mono text-[11px] tracking-widest min-h-[44px] px-4 border shrink-0';

const hhmm = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: ISRAEL, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
const ago = (ms: number) => {
  if (ms < 60_000) return `${Math.max(0, Math.round(ms / 1000))}${NB}s ago`;
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min}${NB}min ago`;
  return `${Math.floor(min / 60)}${NB}h ago`;
};

export default function ScheduleRunnerBar({ runner, getNow, zone, onPhone, onRepeat }: Props) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  const now = getNow();
  const { phase, armed, next, nextFiles, failure, lastCheckAt, last, otherConsole, notice, busy } = runner;
  const nextStart = next ? Date.parse(next.starts_at) : NaN;
  const nextLine = next && Number.isFinite(nextStart) ? `${next.title} at ${hhmm(nextStart)} Israel` : null;
  // No reminder while another console holds the lease: the show is armed, just not here.
  const remind = !armed && !otherConsole && !!next && !!nextFiles && Number.isFinite(nextStart)
    && nextStart - now <= REMIND_WITHIN_MS && nextStart > now - 30 * 60_000;
  const urgent = remind && nextStart - now <= URGENT_WITHIN_MS;
  const failed = !!failure && (phase === 'preflight' || phase === 'starting');
  const onAir = phase === 'on_air' || phase === 'ending';

  const label = !armed ? 'SCHEDULE RUNNER OFF'
    : failed ? 'SCHEDULE RUNNER FAILED'
      : phase === 'on_air' ? 'SCHEDULE RUNNER ON AIR'
        : phase === 'starting' ? 'SCHEDULE RUNNER STARTING'
          : phase === 'ending' ? 'SCHEDULE RUNNER ENDING'
            : 'SCHEDULE RUNNER ARMED';
  // Red tint is for a failure (or a show minutes away that will not start); red border alone is on
  // air; amber is "act before it matters".
  const tone = failed || urgent ? 'border-red-500/70 bg-red-500/[0.06]'
    : remind ? 'border-amber-500/60'
      : !armed ? 'border-border'
        : onAir ? 'border-red-500/50' : 'border-emerald-500/50';
  const labelTone = failed ? 'text-red-400' : !armed ? 'text-muted-foreground' : onAir ? 'text-red-400' : 'text-emerald-300';

  return (
    <section aria-label="SCHEDULE RUNNER" className={`border ${tone} p-3 flex flex-col gap-3 mb-6`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex flex-col gap-0.5">
          <span className={`font-mono text-[11px] tracking-widest ${labelTone}`}>{label}</span>
          {armed ? (
            <>
              <span className="font-mono text-[11px] text-white break-words">
                {next && Number.isFinite(nextStart)
                  ? onAir ? `Now: ${next.title}, started ${hhmm(nextStart)} Israel` : `Next: ${nextLine}`
                  : 'No upcoming show has files on this device.'}
              </span>
              {lastCheckAt !== null && (phase === 'preflight' || phase === 'armed') && (
                <span className="font-mono text-[10px] text-muted-foreground">Checks OK {ago(now - lastCheckAt)}</span>
              )}
            </>
          ) : !remind && (
            <span className="font-mono text-[11px] text-muted-foreground break-words">
              {nextLine && nextFiles ? `Next with files: ${nextLine}` : 'No upcoming show has files on this device.'}
            </span>
          )}
        </div>
        {armed ? (
          <div className="flex flex-col items-end gap-1 shrink-0">
            <button type="button" onClick={() => void runner.disarm()} className={`${BTN} border-border text-muted-foreground hover:text-white hover:border-white/40`}>
              DISARM
            </button>
          </div>
        ) : (
          <button type="button" disabled={busy} onClick={() => void runner.arm()}
            className={`${BTN} ${busy ? 'border-border text-muted-foreground/60' : 'border-primary text-white bg-primary/20 hover:bg-primary/30'}`}>
            {busy ? 'ARMING...' : 'ARM'}
          </button>
        )}
      </div>

      {armed && onAir && (
        <p className="font-mono text-[10px] text-muted-foreground leading-relaxed">DISARM keeps the show on air. You end it.</p>
      )}
      {(failed || remind) && (
        <p role="alert" className={`font-mono text-[11px] flex gap-2 leading-relaxed ${failed || urgent ? 'text-red-400' : 'text-amber-400'}`}>
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{failed ? `START FAILED: ${failure}` : `${next?.title}, ${hhmm(nextStart)} Israel. Not armed: it will not start.`}</span>
        </p>
      )}
      {otherConsole && (
        <p className="font-mono text-[11px] text-amber-400 leading-relaxed">
          Armed on another console ({otherConsole.label}){otherConsole.seenAt ? `, seen ${ago(now - Date.parse(otherConsole.seenAt))}` : ''}
        </p>
      )}
      {notice && <p className="font-mono text-[11px] text-amber-400 leading-relaxed">{notice}</p>}
      {armed && onPhone && (
        <p className="font-mono text-[11px] text-amber-400 leading-relaxed">Keep Chrome in front until the show ends.</p>
      )}
      {last && (
        <p className="font-mono text-[11px] text-muted-foreground leading-relaxed">
          {last.outcome === 'ended' && `Last: ${last.title} ended ${hhmm(last.at)}, chat log saved`}
          {last.outcome === 'missed' && `MISSED: ${last.title} (did not start by ${hhmm(last.at)})`}
          {last.outcome === 'host_ended' && `Last: ${last.title}, taken over at ${hhmm(last.at)}`}
        </p>
      )}

      {next && nextFiles && (
        <div className="border-t border-border pt-3">
          <RepeatControl show={next} totalMs={nextFiles.totalMs} zone={zone} idPrefix="arm-end-at"
            onRepeat={(until) => onRepeat(next.id, until)} />
        </div>
      )}

      {!armed && (
        <p className="font-mono text-[10px] text-muted-foreground leading-relaxed">
          Arm on the device holding the files. Reload disarms.
        </p>
      )}
    </section>
  );
}
