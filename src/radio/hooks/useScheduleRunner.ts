import { useEffect, useRef, useState, type RefObject } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GoLiveHandle } from '../admin/GoLivePanel';
import type { Show } from '../scheduleRules';
import type { ShowFiles } from '../showFiles';
import {
  END_DELAY_MS, initialRunner, nextRunnerShow, stepRunner,
  type RunnerAction, type RunnerCtx, type RunnerEvent, type RunnerOutcome, type RunnerState, type ShowFilesInfo,
} from '../scheduleRunner';
import {
  beatLease, claimLease, deviceLabel, readRunnerStatus, releaseLease, startTicker, tokenAal, unlockAudio,
} from '../runnerClient';
import { beatMessage } from '../runnerLine';

// SCHEDULE RUNNER's driver (Release 2, task 6). A ticker (a worker, so a hidden page keeps time)
// fires every second; each tick builds the context, steps the pure state machine and carries out
// its actions through GoLivePanel's handle. Everything is caught: this runs beside the live panel.

const HEARTBEAT_MS = 60_000;
const FILES_EVERY_MS = 30_000;
const STATION_FAST_MS = 5_000;
const STATION_SLOW_MS = 30_000;
const END_REQUEST_TIMEOUT_MS = 20_000;

export interface RunnerLast {
  title: string;
  outcome: RunnerOutcome;
  at: number;
}

export interface OnAirInfo {
  repeating: boolean;
  endsAt: number | null;
  deckPlaying: boolean | null;
  endNote: string | null;
}

export interface RunnerView {
  phase: RunnerState['phase'];
  armed: boolean;
  next: Show | null;
  nextFiles: ShowFilesInfo | null;
  failure: string | null;
  lastCheckAt: number | null;
  last: RunnerLast | null;
  otherConsole: { label: string; seenAt: string | null } | null;
  notice: string | null;
  busy: boolean;
  onAir: OnAirInfo | null;
}

export interface ScheduleRunnerApi extends RunnerView {
  arm(): Promise<void>;
  disarm(): Promise<void>;
  queueFinished(): void;
}

interface Opts {
  supabase: SupabaseClient;
  handle: RefObject<GoLiveHandle | null>;
  shows: Show[];
  lib: ShowFiles;
  getNow: () => number;
  authToken: () => Promise<string>;
  ticker?: typeof startTicker;
  label?: string;
  endTimeoutMs?: number;
}

const EMPTY_VIEW: RunnerView = {
  phase: 'off', armed: false, next: null, nextFiles: null, failure: null, lastCheckAt: null, last: null,
  otherConsole: null, notice: null, busy: false, onAir: null,
};

const newLease = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function useScheduleRunner({ supabase, handle, shows, lib, getNow, authToken, ticker = startTicker, label, endTimeoutMs = END_REQUEST_TIMEOUT_MS }: Opts): ScheduleRunnerApi {
  const [view, setView] = useState<RunnerView>(EMPTY_VIEW);
  const leaseRef = useRef(newLease());
  const stateRef = useRef<RunnerState>(initialRunner());
  const showsRef = useRef(shows);
  showsRef.current = shows;
  const filesRef = useRef<Record<string, ShowFilesInfo>>({});
  const stationRef = useRef<RunnerCtx['station']>(null);
  const extraRef = useRef<Pick<RunnerView, 'failure' | 'lastCheckAt' | 'last' | 'otherConsole' | 'notice' | 'busy'> & { endNote: string | null }>({
    failure: null, lastCheckAt: null, last: null, otherConsole: null, notice: null, busy: false, endNote: null,
  });
  const timesRef = useRef({ files: -Infinity, station: -Infinity, beat: -Infinity, tick: 0 });
  const pausedRef = useRef(0);
  const inFlight = useRef(new Set<string>());
  const tickingRef = useRef(false);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const mounted = useRef(true);
  const deviceName = label ?? deviceLabel();

  function publish() {
    if (!mounted.current) return;
    const state = stateRef.current;
    const ctx = buildCtx();
    const next = nextRunnerShow(state.phase === 'off' ? { ...state, phase: 'armed' } : state, ctx) as Show | null;
    const nextId = state.showId ?? next?.id ?? null;
    const shown = nextId ? (showsRef.current.find((s) => s.id === nextId) ?? next) : null;
    const nextView: RunnerView = {
      phase: state.phase,
      armed: state.phase !== 'off',
      next: shown,
      nextFiles: shown ? filesRef.current[shown.id] ?? null : null,
      failure: state.failure ?? extraRef.current.failure,
      lastCheckAt: extraRef.current.lastCheckAt,
      last: extraRef.current.last,
      otherConsole: extraRef.current.otherConsole,
      notice: extraRef.current.notice,
      busy: extraRef.current.busy,
      onAir: onAirInfo(state),
    };
    setView((prev) => (JSON.stringify(prev) === JSON.stringify(nextView) ? prev : nextView));
  }

  function onAirInfo(state: RunnerState): OnAirInfo | null {
    if (state.phase !== 'on_air' && state.phase !== 'ending') return null;
    const repeating = state.showRepeatUntil !== null;
    const endsAt = repeating
      ? state.showRepeatUntil
      : state.deckStartedAt !== null ? state.deckStartedAt + state.showTotalMs + Math.max(0, pausedRef.current) + END_DELAY_MS : null;
    const panel = handle.current?.status();
    return {
      repeating,
      endsAt,
      deckPlaying: state.deckStartedAt !== null && panel ? panel.playing : null,
      endNote: extraRef.current.endNote,
    };
  }

  function buildCtx(): RunnerCtx {
    const st = handle.current?.status();
    return {
      now: getNow(),
      shows: showsRef.current,
      files: filesRef.current,
      station: stationRef.current,
      connection: st?.connection ?? 'idle',
      pausedMs: pausedRef.current,
    };
  }

  async function readStation(): Promise<void> {
    try {
      const { data, error } = await supabase.from('station').select('mode, live_session').eq('id', true).maybeSingle();
      if (error || !data) return;
      const row = data as { mode: string; live_session: { startedAt?: string } | null };
      stationRef.current = { mode: row.mode === 'live' ? 'live' : 'off', broadcastId: row.live_session?.startedAt ?? null };
    } catch {
      // Keep the last good row; the next read tries again.
    }
  }

  async function refreshFiles(): Promise<void> {
    const out: Record<string, ShowFilesInfo> = {};
    for (const s of showsRef.current) {
      if (s.aired_at) continue;
      try {
        const sum = await lib.summary(s.id);
        if (sum.count > 0) out[s.id] = sum;
      } catch {
        // A storage hiccup reads as "no files" for this pass only.
      }
    }
    filesRef.current = out;
  }

  function dispatch(event: RunnerEvent): void {
    const before = stateRef.current;
    let out: { state: RunnerState; actions: RunnerAction[] };
    try {
      out = stepRunner(before, event, buildCtx());
    } catch {
      return;
    }
    for (const [id, outcome] of Object.entries(out.state.outcomes)) {
      if (before.outcomes[id]) continue;
      const title = showsRef.current.find((s) => s.id === id)?.title ?? before.showTitle;
      extraRef.current = { ...extraRef.current, last: { title, outcome, at: getNow() }, endNote: null };
    }
    stateRef.current = out.state;
    for (const action of out.actions) void perform(action);
    publish();
  }

  async function once(key: string, run: () => Promise<void>): Promise<void> {
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    try {
      await run();
    } catch {
      // Reported through the state machine's own retries.
    } finally {
      inFlight.current.delete(key);
    }
  }

  async function preflight(showId: string): Promise<{ ok: boolean; reason?: string }> {
    let token = '';
    try { token = await authToken(); } catch { /* treated as signed out */ }
    if (tokenAal(token) !== 'aal2') return { ok: false, reason: 'Sign-in expired. Reload the console and sign in again.' };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'No network' };
    const check = await lib.verify(showId).catch(() => ({ ok: false, missing: [] as string[], damaged: [] as string[] }));
    if (!check.ok) {
      const names = [...check.missing, ...check.damaged];
      return { ok: false, reason: names.length ? `Files missing or damaged: ${names.join(', ')}` : 'Files could not be read' };
    }
    await readStation();
    const st = stationRef.current;
    if (!st) return { ok: false, reason: 'Could not read the station' };
    const mine = stateRef.current.ownBroadcast;
    if (st.mode === 'live' && !(mine && st.broadcastId === mine)) return { ok: false, reason: 'Station already live' };
    if (!(await unlockAudio(3000))) return { ok: false, reason: 'Audio blocked. Click ARM again on this device.' };
    return { ok: true };
  }

  async function perform(action: RunnerAction): Promise<void> {
    const panel = handle.current;
    switch (action.type) {
      case 'preflight':
        return once('preflight', async () => {
          const res = await preflight(action.showId);
          extraRef.current = { ...extraRef.current, lastCheckAt: getNow() };
          dispatch({ type: 'preflightResult', ok: res.ok, reason: res.reason });
        });
      case 'goLive':
        return once('goLive', async () => {
          if (!panel) return;
          await panel.goLiveAuto({ title: action.title, neonMode: action.neonMode, expect: action.expect });
        });
      case 'loadAndPlay':
        return once('loadAndPlay', async () => {
          const tracks = await lib.playable(action.showId).catch(() => []);
          if (!tracks.length) {
            dispatch({ type: 'queueFinished' });
            return;
          }
          pausedRef.current = 0;
          panel?.loadAndPlay(tracks, { repeat: action.repeat });
        });
      case 'setRepeat':
        panel?.setRepeat(action.on);
        return;
      case 'reconnect':
        panel?.reconnect();
        return;
      case 'end':
        return once('end', async () => {
          if (!panel) return;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const res = await Promise.race([
            panel.endAuto(action.expect),
            new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), endTimeoutMs); }),
          ]).finally(() => clearTimeout(timer));
          const endNote = res === 'timeout' ? 'The end request got no answer. Trying again.'
            : res.ok ? null : res.busy ? 'The server says the station belongs to another broadcast.' : 'The end request failed. Trying again.';
          extraRef.current = { ...extraRef.current, endNote };
          await readStation();
        });
      case 'skipFile':
        return;
    }
  }

  async function heartbeat(): Promise<void> {
    const state = stateRef.current;
    if (state.phase === 'off') return;
    const res = await beatLease(supabase, leaseRef.current, {
      state: state.failure ? 'failed' : state.phase,
      next: state.showId,
      broadcast: state.ownBroadcast,
      message: beatMessage(state.failure, extraRef.current.last, getNow()),
    });
    void handle.current?.refreshToken();
    if (res.ok) {
      const stale = extraRef.current.notice?.startsWith('Heartbeat failed');
      if (stale) extraRef.current = { ...extraRef.current, notice: null };
    } else if (res.error === null) {
      const row = await readRunnerStatus(supabase);
      extraRef.current = {
        ...extraRef.current,
        otherConsole: { label: row?.device_label || 'another device', seenAt: row?.heartbeat_at ?? null },
        notice: 'SCHEDULE RUNNER was taken over by another console.',
      };
      stateRef.current = stepRunner(stateRef.current, { type: 'disarm' }, buildCtx()).state;
      await releaseWake();
    } else {
      extraRef.current = { ...extraRef.current, notice: `Heartbeat failed: ${res.error}` };
    }
    publish();
  }

  async function runTick(): Promise<void> {
    if (tickingRef.current) return;
    tickingRef.current = true;
    try {
      const now = getNow();
      const t = timesRef.current;
      const state = stateRef.current;
      if (now - t.files >= FILES_EVERY_MS) {
        t.files = now;
        await refreshFiles();
      }
      if (state.phase === 'off') {
        publish();
        return;
      }
      const fast = state.phase === 'starting' || state.phase === 'on_air' || state.phase === 'ending';
      if (now - t.station >= (fast ? STATION_FAST_MS : STATION_SLOW_MS)) {
        t.station = now;
        await readStation();
      }
      const panel = handle.current?.status();
      if (state.phase === 'on_air' && state.deckStartedAt !== null && panel && !panel.playing && t.tick) {
        pausedRef.current += Math.max(0, now - t.tick);
      }
      t.tick = now;
      if (state.phase === 'starting' && state.awaitingGoLive && panel) {
        const st = stationRef.current;
        if (panel.broadcast === 'live' && st?.mode === 'live' && st.broadcastId) {
          handle.current?.setExpect(st.broadcastId);
          dispatch({ type: 'goLiveResult', ok: true, broadcastId: st.broadcastId });
        } else if (panel.broadcast === 'error') {
          dispatch({ type: 'goLiveResult', ok: false, reason: /already live/i.test(panel.error) ? 'station_busy' : panel.error || 'Start failed' });
        }
      }
      dispatch({ type: 'tick' });
      if (now - t.beat >= HEARTBEAT_MS) {
        t.beat = now;
        await heartbeat();
      }
    } catch {
      // A failed tick is retried by the next one.
    } finally {
      tickingRef.current = false;
    }
  }

  async function requestWake(): Promise<void> {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release: () => Promise<void> }> } };
      if (!nav.wakeLock || document.visibilityState !== 'visible' || wakeRef.current) return;
      wakeRef.current = await nav.wakeLock.request('screen');
    } catch {
      wakeRef.current = null;
    }
  }
  async function releaseWake(): Promise<void> {
    const lock = wakeRef.current;
    wakeRef.current = null;
    await lock?.release().catch(() => {});
  }

  // The ticker and the listeners outlive this render, so they call through a ref to the latest
  // functions: a stale closure would hold the first render's props.
  const latest = useRef({ runTick, requestWake, releaseWake });
  latest.current = { runTick, requestWake, releaseWake };

  useEffect(() => {
    mounted.current = true;
    const stop = ticker(() => { void latest.current.runTick(); }, 1000);
    void latest.current.runTick();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && stateRef.current.phase !== 'off') {
        wakeRef.current = null;
        void latest.current.requestWake();
      }
    };
    const onHide = () => {
      if (stateRef.current.phase !== 'off') void releaseLease(supabase, leaseRef.current);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pagehide', onHide);
    return () => {
      mounted.current = false;
      stop();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pagehide', onHide);
      void latest.current.releaseWake();
    };
  }, []);

  useEffect(() => {
    timesRef.current.files = -Infinity;
    void latest.current.runTick();
  }, [shows]);

  async function arm() {
    if (stateRef.current.phase !== 'off' || extraRef.current.busy) return;
    // Inside the click: this is what lets the page start sound later with nobody there.
    const audio = unlockAudio(3000);
    extraRef.current = { ...extraRef.current, busy: true, notice: null };
    publish();
    const [audioOk, claim] = await Promise.all([audio, claimLease(supabase, leaseRef.current, deviceName)]);
    if (claim.ok) {
      extraRef.current = { ...extraRef.current, busy: false, otherConsole: null, failure: null,
        notice: audioOk ? null : 'Audio is blocked on this device. Click ARM again, or the show may start silent.' };
      dispatch({ type: 'arm' });
      timesRef.current.beat = -Infinity;
      await requestWake();
      await runTick();
    } else if (claim.error === null) {
      const row = await readRunnerStatus(supabase);
      extraRef.current = { ...extraRef.current, busy: false,
        otherConsole: { label: row?.device_label || 'another device', seenAt: row?.heartbeat_at ?? null }, notice: null };
    } else {
      extraRef.current = { ...extraRef.current, busy: false, notice: `Could not arm: ${claim.error}` };
    }
    publish();
  }

  async function disarm() {
    dispatch({ type: 'disarm' });
    await releaseLease(supabase, leaseRef.current);
    await releaseWake();
    publish();
  }

  function queueFinished() {
    dispatch({ type: 'queueFinished' });
  }

  return { ...view, arm, disarm, queueFinished };
}
