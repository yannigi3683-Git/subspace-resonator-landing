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

  // Header slots the broadcast panel renders its deep-buffer status and chat-log button into.
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const headerSlots = useMemo(() => ({ status: statusSlot, actions: actionsSlot }), [statusSlot, actionsSlot]);
  const onBroadcastTab = activeTab === 'broadcast';

  return (
    <main
      className={`min-h-screen text-[#F5F1E8] px-3 py-3 md:px-4 max-w-[1840px] mx-auto flex flex-col gap-3 ${onBroadcastTab ? 'lg:h-[100dvh] lg:min-h-0' : ''}`}
      style={{ background: 'radial-gradient(ellipse at 50% 0%,rgba(244,226,184,.06),transparent 60%),#141210' }}
    >
      <header className="shrink-0 flex flex-wrap lg:grid lg:[grid-template-columns:minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 lg:gap-x-4">
        <div className="min-w-0 w-full lg:w-auto">
          <h1 className="font-display text-[19px] font-bold tracking-[0.04em] leading-tight">HOST CONSOLE</h1>
          <p className="max-md:hidden [@media(max-height:820px)]:hidden font-mono text-[11px] tracking-[0.3em] text-[#C2BDB1]">// SUBSPACE RADIO LIVE</p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Persistent ON AIR / OFF AIR badge — visible on every tab so the host always
              knows whether audio is going out, and can jump back to stop it. */}
          <button
            type="button"
            onClick={() => setActiveTab('broadcast')}
            data-testid="broadcast-status-badge"
            aria-live="polite"
            className={[
              'font-mono text-[11px] tracking-[0.2em] px-3 min-h-[32px] [@media(pointer:coarse)]:min-h-[44px] border rounded-[5px] shrink-0 bg-[#141518]',
              onAir ? 'border-[#FF8A84] text-[#FF8A84]' : transitioning ? 'border-[#FF9F1C] text-[#FF9F1C]' : 'border-[#9A9DA5] text-[#C2BDB1]',
            ].join(' ')}
          >
            {onAir ? (
              <span className="inline-flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#D92B25] animate-pulse" aria-hidden="true" />
                ON AIR
              </span>
            ) : transitioning ? (
              broadcastStatus === 'starting' ? 'CONNECTING…' : 'ENDING…'
            ) : (
              'OFF AIR'
            )}
          </button>
          <span ref={setStatusSlot} className="contents" />
        </div>

        <div className="contents lg:flex items-center gap-3 flex-wrap lg:justify-end">
          <span ref={setActionsSlot} className="contents" />
          <nav className="flex border border-[#9A9DA5] rounded-[5px] overflow-hidden">
            {(['broadcast', 'schedule', 'moderation'] as Tab[]).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={[
                  'font-mono text-[11px] tracking-[0.15em] px-3.5 min-h-[32px] [@media(pointer:coarse)]:min-h-[44px]',
                  activeTab === tab ? 'bg-[#45474D] text-[#F5F1E8] shadow-[inset_0_-2px_0_#EDE5CF]' : 'text-[#C2BDB1] hover:text-[#F5F1E8]',
                ].join(' ')}
                aria-current={activeTab === tab ? 'page' : undefined}
              >
                {tab.toUpperCase()}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* SCHEDULE RUNNER on every tab, in its own boundary: a crash here must never touch the
          broadcast panel below. */}
      <div className={`shrink-0 ${onBroadcastTab ? '' : 'w-full max-w-2xl lg:max-w-4xl mx-auto'}`}>
        <ScheduleBoundary label="SCHEDULE RUNNER">
          <ScheduleRunnerBar runner={runner} getNow={getNow} zone={deviceZone} onPhone={showFiles.onPhone} onRepeat={setRepeat} />
        </ScheduleBoundary>
      </div>

      {/* GoLivePanel stays MOUNTED across tab changes — unmounting it would silently
          orphan a live RTCPeerConnection/AudioContext (audio keeps streaming) while the
          remounted panel resets to GO LIVE, lying about the broadcast state. */}
      <div className={onBroadcastTab ? 'flex flex-col lg:flex-1 lg:min-h-0' : 'hidden'}>
        <GoLivePanel
          ref={panelRef}
          onQueueFinished={runner.queueFinished}
          supabase={supabase}
          authToken={authToken}
          listenerCount={listenerCount}
          onStatusChange={setBroadcastStatus}
          suggestedTitle={suggestedTitle}
          headerSlots={headerSlots}
        />
      </div>

      {activeTab === 'schedule' && (
        <div className="w-full max-w-2xl mx-auto">
          <ScheduleBoundary>
            <SchedulePanel schedule={schedule} getNow={getNow} files={showFiles} />
          </ScheduleBoundary>
        </div>
      )}

      {activeTab === 'moderation' && (
        <section className="section-border p-6 w-full max-w-2xl mx-auto">
          <p className="font-mono text-[11px] tracking-[0.35em] text-muted-foreground mb-4">
            // MODERATION
          </p>
          <p className="font-mono text-xs text-muted-foreground">Kick / ban controls - coming in M8.</p>
        </section>
      )}
    </main>
  );
}
