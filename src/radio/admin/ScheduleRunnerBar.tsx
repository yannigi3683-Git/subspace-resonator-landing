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
const BTN = 'font-mono text-[11px] tracking-widest min-h-[32px] [@media(pointer:coarse)]:min-h-[44px] px-4 border rounded-[5px] shrink-0';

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
  const { phase, armed, next, nextFiles, failure, lastCheckAt, last, otherConsole, notice, busy, onAir: airInfo } = runner;
  const nextStart = next ? Date.parse(next.starts_at) : NaN;
  const nextLine = next && Number.isFinite(nextStart) ? `${next.title} at ${hhmm(nextStart)} Israel` : null;
  // No reminder while another console holds the lease: the show is armed, just not here.
  const remind = !armed && !otherConsole && !onPhone && !!next && !!nextFiles && Number.isFinite(nextStart)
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
  const idle = armed && !failed && !onAir && !next;
  // Red tint is for a failure (or a show minutes away that will not start); red border alone is on
  // air; amber is "act before it matters" or armed with nothing to play.
  const tone = failed || urgent ? 'border-[#FF8A84] bg-[rgba(217,43,37,.10)]'
    : remind || idle ? 'border-[#FF9F1C]'
      : !armed ? 'border-[#9A9DA5]'
        : onAir ? 'border-[#FF8A84]' : 'border-[#34D399] bg-[rgba(52,211,153,.08)]';
  const labelTone = failed || onAir ? 'text-[#FF8A84]' : idle ? 'text-[#FFC877]' : !armed ? 'text-[#C2BDB1]' : 'text-[#6EE7B7]';
  const lamp = failed || onAir ? 'bg-[#D92B25] animate-pulse' : idle ? 'bg-[#FF9F1C]' : !armed ? 'border border-[#9A9DA5]' : 'bg-[#34D399]';
  const statusText = armed
    ? next && Number.isFinite(nextStart)
      ? onAir ? `Now: ${next.title}, started ${hhmm(nextStart)} Israel` : `Next: ${nextLine}`
      : 'Nothing to play: no upcoming show has files on this device.'
    : !remind
      ? nextLine && nextFiles ? `Next with files: ${nextLine}` : 'No upcoming show has files on this device.'
      : null;

  return (
    <section aria-label="SCHEDULE RUNNER" className={`rounded-[5px] border border-l-4 ${tone} bg-[#141518] px-3 py-1.5 flex flex-col gap-1.5`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex flex-col lg:flex-row lg:items-center gap-x-3 gap-y-0.5">
          <span className={`flex items-center gap-2 shrink-0 font-mono text-[12px] tracking-widest ${labelTone}`}>
            <span aria-hidden="true" className={`inline-block w-2.5 h-2.5 rounded-full ${lamp}`} />
            {label}
          </span>
          {statusText && (
            <span className="font-mono text-[11px] text-[#F5F1E8] lg:truncate break-words min-w-0 lg:[flex-shrink:1]">{statusText}</span>
          )}
          {armed && lastCheckAt !== null && (phase === 'preflight' || phase === 'armed') && (
            <span className="font-mono text-[10px] text-[#C2BDB1] shrink-0">Checks OK {ago(now - lastCheckAt)}</span>
          )}
          <span className="font-mono text-[11px] text-[#C2BDB1] lg:truncate min-w-0 lg:[flex-shrink:1000]">
            {armed ? (onAir ? '' : 'Scheduled shows start and end by themselves.') : onPhone ? '' : 'Scheduled shows will NOT start by themselves.'}
          </span>
        </div>
        {armed ? (
          <button type="button" onClick={() => void runner.disarm()} className={`${BTN} border-[#9A9DA5] text-[#C2BDB1] hover:text-[#F5F1E8] hover:border-[#EDE5CF]`}>
            DISARM
          </button>
        ) : (
          <button type="button" disabled={busy || onPhone} aria-describedby={onPhone ? 'runner-phone-note' : undefined} onClick={() => void runner.arm()}
            className={`${BTN} ${busy || onPhone ? 'border-[#9A9DA5] text-[#C2BDB1]/70 cursor-not-allowed' : 'border-[#EDE5CF] text-[#EDE5CF] hover:bg-[#EDE5CF]/10'}`}>
            {busy ? 'ARMING...' : 'ARM'}
          </button>
        )}
      </div>

      {armed && onAir && airInfo && (
        <p className="font-mono text-[11px] text-[#F5F1E8] leading-relaxed">
          {phase === 'ending' ? 'Ending the show now. ' : ''}
          {airInfo.endsAt === null ? 'Waiting for the files to start.'
            : airInfo.repeating ? `Repeating until ${hhmm(airInfo.endsAt)} Israel (END AT).`
              : `Plays once, ends about ${hhmm(airInfo.endsAt)} Israel.`}
        </p>
      )}
      {armed && onAir && airInfo?.deckPlaying === false && (
        <p className="font-mono text-[11px] text-[#FFC877] leading-relaxed">The deck is not playing right now.</p>
      )}
      {armed && onAir && airInfo?.endNote && (
        <p role="alert" className="font-mono text-[11px] text-[#FF8A84] leading-relaxed">{airInfo.endNote}</p>
      )}
      {armed && onAir && (
        <p className="font-mono text-[10px] text-[#C2BDB1] leading-relaxed">DISARM keeps the show on air. You end it.</p>
      )}
      {(failed || remind) && (
        <p role="alert" className={`font-mono text-[11px] flex gap-2 leading-relaxed ${failed || urgent ? 'text-[#FF8A84]' : 'text-[#FFC877]'}`}>
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{failed ? `START FAILED: ${failure}` : `${next?.title}, ${hhmm(nextStart)} Israel. Not armed: it will not start.`}</span>
        </p>
      )}
      {otherConsole && (
        <p className="font-mono text-[11px] text-[#FFC877] leading-relaxed">
          Armed on another console ({otherConsole.label}){otherConsole.seenAt ? `, seen ${ago(now - Date.parse(otherConsole.seenAt))}` : ''}
        </p>
      )}
      {notice && <p className="font-mono text-[11px] text-[#FFC877] leading-relaxed">{notice}</p>}
      {!armed && onPhone && (
        <p id="runner-phone-note" className="font-mono text-[11px] text-[#F5F1E8] leading-relaxed">
          Scheduled shows only start from the PC. On a phone, press GO{NB}LIVE below to broadcast by hand.
        </p>
      )}
      {last && (
        <p className="font-mono text-[11px] text-[#C2BDB1] leading-relaxed">
          {last.outcome === 'ended' && `Last: ${last.title} ended ${hhmm(last.at)}, chat log saved`}
          {last.outcome === 'missed' && `MISSED: ${last.title} (did not start by ${hhmm(last.at)})`}
          {last.outcome === 'host_ended' && `Last: ${last.title}, taken over at ${hhmm(last.at)}`}
        </p>
      )}

      {next && nextFiles && (
        <RepeatControl inline show={next} totalMs={nextFiles.totalMs} zone={zone} idPrefix="arm-end-at"
          onRepeat={(until) => onRepeat(next.id, until)} />
      )}

      {!armed && !onPhone && (
        <p className="[@media(max-height:820px)]:hidden font-mono text-[10px] text-[#C2BDB1] leading-relaxed">
          Arm on the device holding the files. Reloading the page disarms.
        </p>
      )}
    </section>
  );
}
