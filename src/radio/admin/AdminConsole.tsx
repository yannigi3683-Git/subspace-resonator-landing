import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import GoLivePanel, { type BroadcastStatus, type GoLiveHandle } from './GoLivePanel';
import ScheduleRunnerBar from './ScheduleRunnerBar';
import SchedulePanel from './SchedulePanel';
import { usePresenceObserver } from '../hooks/usePresenceObserver';
import { useSchedule } from '../hooks/useSchedule';
import { useScheduleRunner } from '../hooks/useScheduleRunner';
import { useServerClock } from '../hooks/useServerClock';
import { ISRAEL, showToMarkAired, suggestTitle } from '../scheduleRules';
import { openShowFiles } from '../showFiles';

// A phone can run SCHEDULE RUNNER shows too (the owner's backup broadcaster); it only gets a warning to
// keep Chrome in front, since a hidden page holds back timers and audio.
const touchFirst = () => {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;
  } catch {
    return false;
  }
};

// Keeps a crash inside the Schedule tab. Without it a render error unmounts the whole console,
// GoLivePanel included, which orphans a live connection and takes END BROADCAST with it.
class ScheduleBoundary extends Component<{ children: ReactNode; label?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('[schedule] panel crashed', error);
  }
  render() {
    if (this.state.failed) {
      return (
        <section className="section-border p-6">
          <p className="font-mono text-xs text-red-400">{this.props.label ?? 'Schedule'} failed to load.</p>
        </section>
      );
    }
    return this.props.children;
  }
}

interface Props {
  supabase: SupabaseClient;
  authToken: () => Promise<string>;
}

type Tab = 'broadcast' | 'schedule' | 'moderation';

export default function AdminConsole({ supabase, authToken }: Props) {
  const [activeTab, setActiveTab] = useState<Tab>('broadcast');
  const [broadcastStatus, setBroadcastStatus] = useState<BroadcastStatus>('idle');

  // Presence is read through a rejoining observer on its own client; see usePresenceObserver.
  // Measured 2026-08-22: this badge read 21 while the server held 12.
  const listenerCount = usePresenceObserver(authToken).length;

  const getServerTime = useServerClock(supabase);
  const getNow = useCallback(() => getServerTime().getTime(), [getServerTime]);
  const schedule = useSchedule(supabase);
  const [showFiles] = useState(() => ({ ...openShowFiles(), onPhone: touchFirst() }));
  const panelRef = useRef<GoLiveHandle>(null);
  const deviceZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || ISRAEL;
    } catch {
      return ISRAEL;
    }
  }, []);
  const runner = useScheduleRunner({ supabase, handle: panelRef, shows: schedule.shows, lib: showFiles.lib, getNow, authToken });
  const { update: updateShow } = schedule;
  const setRepeat = useCallback((id: string, until: string | null) => updateShow(id, { repeat_until: until }), [updateShow]);

  // Mark the show this broadcast is for as aired, once per broadcast, so guests never see
  // STARTING SOON or a countdown for a show that already happened. A reconnect passes through
  // 'error' and back to 'live' without reaching 'idle', so it does not mark again.
  const markedRef = useRef(false);
  const { shows, markAired } = schedule;
  useEffect(() => {
    if (broadcastStatus === 'idle') {
      markedRef.current = false;
      return;
    }
    if (broadcastStatus !== 'live' || markedRef.current) return;
    const show = showToMarkAired(shows, getNow());
    if (!show) return;
    markedRef.current = true;
    void markAired(show.id);
  }, [broadcastStatus, shows, markAired, getNow]);

  const suggestion = suggestTitle(shows, getNow());
  const suggestedTitleText = suggestion?.title ?? null;
  const suggestedWhen = suggestion
    ? `${new Intl.DateTimeFormat('en-GB', { timeZone: ISRAEL, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(suggestion.starts_at))} Israel`
    : null;
  const suggestedTitle = useMemo(
    () => (suggestedTitleText && suggestedWhen ? { title: suggestedTitleText, when: suggestedWhen } : null),
    [suggestedTitleText, suggestedWhen],
  );

  // Truthful live indicator: only 'live' means audio is actually going out.
  // 'starting'/'ending' are transitional; 'idle'/'error' are off the air.
  const onAir = broadcastStatus === 'live';
  const transitioning = broadcastStatus === 'starting' || broadcastStatus === 'ending';

  return (
    <main className="min-h-screen bg-background text-foreground px-4 py-8 max-w-2xl mx-auto">
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <p className="font-mono text-[11px] tracking-[0.35em] text-muted-foreground mb-2">
            // SUBSPACE RADIO LIVE
          </p>
          <h1 className="font-display text-2xl">HOST CONSOLE</h1>
        </div>

        {/* Persistent ON AIR / OFF AIR badge — visible on every tab so the host always
            knows whether audio is going out, and can jump back to stop it. */}
        <button
          type="button"
          onClick={() => setActiveTab('broadcast')}
          data-testid="broadcast-status-badge"
          aria-live="polite"
          className={[
            'font-mono text-[11px] tracking-widest px-3 min-h-[44px] border transition-colors shrink-0',
            onAir
              ? 'border-red-500 text-red-400 hover:bg-red-500/10'
              : transitioning
                ? 'border-amber-500 text-amber-400 hover:bg-amber-500/10'
                : 'border-border text-muted-foreground hover:bg-primary/10',
          ].join(' ')}
        >
          {onAir ? (
            <span className="inline-flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
              ON AIR
            </span>
          ) : transitioning ? (
            broadcastStatus === 'starting' ? 'CONNECTING…' : 'ENDING…'
          ) : (
            'OFF AIR'
          )}
        </button>
      </div>

      {/* SCHEDULE RUNNER on every tab, in its own boundary: a crash here must never touch the
          broadcast panel below. */}
      <ScheduleBoundary label="SCHEDULE RUNNER">
        <ScheduleRunnerBar runner={runner} getNow={getNow} zone={deviceZone} onPhone={showFiles.onPhone} onRepeat={setRepeat} />
      </ScheduleBoundary>

      {/* Tab bar */}
      <nav className="flex gap-0 mb-6 border border-border w-fit">
        {(['broadcast', 'schedule', 'moderation'] as Tab[]).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={[
              'font-mono text-[11px] tracking-widest px-5 min-h-[44px] transition-colors',
              activeTab === tab
                ? 'bg-primary/20 text-foreground'
                : 'text-muted-foreground hover:text-foreground hover:bg-primary/10',
            ].join(' ')}
            aria-current={activeTab === tab ? 'page' : undefined}
          >
            {tab.toUpperCase()}
          </button>
        ))}
      </nav>

      {/* GoLivePanel stays MOUNTED across tab changes — unmounting it would silently
          orphan a live RTCPeerConnection/AudioContext (audio keeps streaming) while the
          remounted panel resets to GO LIVE, lying about the broadcast state. */}
      <div className={activeTab === 'broadcast' ? '' : 'hidden'}>
        <GoLivePanel
          ref={panelRef}
          onQueueFinished={runner.queueFinished}
          supabase={supabase}
          authToken={authToken}
          listenerCount={listenerCount}
          onStatusChange={setBroadcastStatus}
          suggestedTitle={suggestedTitle}
        />
      </div>

      {activeTab === 'schedule' && (
        <ScheduleBoundary>
          <SchedulePanel schedule={schedule} getNow={getNow} files={showFiles} />
        </ScheduleBoundary>
      )}

      {activeTab === 'moderation' && (
        <section className="section-border p-6">
          <p className="font-mono text-[11px] tracking-[0.35em] text-muted-foreground mb-4">
            // MODERATION
          </p>
          <p className="font-mono text-xs text-muted-foreground">Kick / ban controls - coming in M8.</p>
        </section>
      )}
    </main>
  );
}
