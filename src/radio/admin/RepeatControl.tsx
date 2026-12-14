import { useEffect, useState } from 'react';
import { ISRAEL, msToWallTime, wallTimeToMs, type Show } from '../scheduleRules';

// PLAY ONCE / REPEAT + END AT for one show (owner, 2026-11-28). Shared by the FILES editor and the
// ARM bar, so the two can never disagree about how REPEAT is set.
interface Props {
  show: Show;
  totalMs: number;
  zone: string;
  onRepeat: (until: string | null) => Promise<boolean>;
  idPrefix?: string;
  inline?: boolean;
}

const HOUR = 60 * 60_000;
const FIVE_MIN = 5 * 60_000;
const BTN = 'font-mono text-[11px] tracking-widest min-h-[44px] border';
const BTN_INLINE = 'font-mono text-[11px] tracking-widest min-h-[44px] [@media(pointer:fine)]:min-h-[32px] border';

const israelHhmm = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: ISRAEL, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));

export function repeatUntilMs(show: Show): number | null {
  const start = Date.parse(show.starts_at);
  const until = show.repeat_until ? Date.parse(show.repeat_until) : NaN;
  return Number.isFinite(until) && until > start ? until : null;
}

export default function RepeatControl({ show, totalMs, zone, onRepeat, idPrefix = 'end-at', inline = false }: Props) {
  const startMs = Date.parse(show.starts_at);
  const untilMs = repeatUntilMs(show);
  const repeating = untilMs !== null;
  const [endDraft, setEndDraft] = useState('');
  const [endError, setEndError] = useState<string | null>(null);
  useEffect(() => {
    setEndDraft(untilMs !== null ? msToWallTime(untilMs, zone) : '');
    setEndError(null);
  }, [untilMs, zone]);

  function turnRepeatOn() {
    if (repeating || !Number.isFinite(startMs)) return;
    const until = Math.ceil((startMs + Math.max(totalMs, HOUR)) / FIVE_MIN) * FIVE_MIN;
    void onRepeat(new Date(until).toISOString());
  }
  function commitEnd() {
    const ms = wallTimeToMs(endDraft, zone);
    if (!Number.isFinite(ms) || ms <= startMs) {
      setEndError('END AT must be after the show starts.');
      return;
    }
    setEndError(null);
    if (ms !== untilMs) void onRepeat(new Date(ms).toISOString());
  }

  return (
    <div className={inline ? 'flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-x-3 gap-y-1' : 'flex flex-col gap-1'}>
      <span className="font-mono text-[11px] tracking-widest text-muted-foreground">PLAYBACK</span>
      <div className={`grid grid-cols-2 gap-2 ${inline ? 'lg:w-64' : ''}`}>
        <button type="button" aria-pressed={!repeating} onClick={() => { if (repeating) void onRepeat(null); }}
          className={`${inline ? BTN_INLINE : BTN} ${!repeating ? 'border-primary text-white bg-primary/20' : 'border-border text-muted-foreground'}`}>
          PLAY ONCE
        </button>
        <button type="button" aria-pressed={repeating} onClick={turnRepeatOn}
          className={`${inline ? BTN_INLINE : BTN} ${repeating ? 'border-primary text-white bg-primary/20' : 'border-border text-muted-foreground'}`}>
          REPEAT
        </button>
      </div>
      {repeating && (
        <div className={inline ? 'flex flex-col lg:flex-row lg:items-center gap-1 lg:gap-3 mt-2 lg:mt-0' : 'flex flex-col gap-1 mt-2 border-l-2 border-primary/40 pl-3'}>
          <label htmlFor={`${idPrefix}-${show.id}`} className="font-mono text-[11px] tracking-widest text-muted-foreground">END AT</label>
          <input id={`${idPrefix}-${show.id}`} type="datetime-local" value={endDraft}
            onChange={(ev) => setEndDraft(ev.target.value)}
            onBlur={commitEnd}
            onKeyDown={(ev) => { if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur(); }}
            className={`w-full min-w-0 bg-transparent border border-border px-2 text-xs sm:px-3 sm:text-sm font-mono min-h-[44px] ${inline ? 'lg:w-60 [@media(pointer:fine)]:min-h-[32px]' : ''} text-white focus:outline-none focus:ring-1 focus:ring-primary [color-scheme:dark]`} />
          {endError
            ? <span role="alert" className="font-mono text-[11px] text-red-400">{endError}</span>
            : <span className="font-mono text-[10px] text-muted-foreground">
                Device time{zone !== ISRAEL && untilMs !== null ? ` (= ${israelHhmm(untilMs)} Israel)` : ''}. Files loop until then, then the show ends.
              </span>}
        </div>
      )}
    </div>
  );
}
