import { useState, useRef, useEffect, useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { SkipBack, SkipForward, Play, Pause, Rewind, FastForward, Disc3, GripVertical, Upload, Square, Volume2, Minus, Plus, ChevronUp, ChevronDown } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { HostMixer, type MixerAnalysis } from '../rtc/hostMixer';
import { LocalDeck, type DeckTrack } from '../rtc/localDeck';
import { probeDuration } from '../rtc/trackDuration';
import { Publisher } from '../rtc/publisher';
import { transition, initialState, shouldResumeOnOnline, type FsmState, type ConnectionEvent } from '../rtc/connectionFsm';
import { shouldStartCrossfade, gaplessStartDelayMs, GAPLESS_SETTLE_MS } from '../rtc/crossfade';
import { QUALITY_PRESETS, QUALITY_LABELS, isBitrateAdapting, type QualityKey } from '../rtc/audioQuality';
import { formatClock, formatSetClock } from '../format';
import { loadHostPrefs, saveHostPrefs } from '../hostPrefs';
import { extractTrackMeta, type TrackTags } from '../artwork';
import { computeSetTimes, formatClockTime } from '../setTimes';
import { carriesFiles, collectDroppedAudio, isAudioFile } from '../dropFiles';
import type { NowPlayingMode } from '../nowPlaying';
import { TITLE_MAX } from '../scheduleRules';
import { useStation } from '../hooks/useStation';
import { useDeepBufferStatus } from '../hooks/useDeepBufferStatus';
import type { DeepBufferState } from '../hls/deepBufferProbe';
// Shared with the server so the manual download and the automatic one on END BROADCAST
// produce byte-identical files.
import { buildChatTranscript, transcriptFilename, type TranscriptRow } from '../../../api/chatTranscript';

export type BroadcastStatus = 'idle' | 'starting' | 'live' | 'ending' | 'error';

// What an element has LOADED is a source of truth the queue model cannot see. Revoking a blob URL
// does not unload a resource the element already fetched, so `el.src` being non-empty never meant
// "still a queued track" — that is what let a removed track keep playing and PLAY resume it
// (2026-10-10). Keyed by the element itself, so there is nothing to keep in sync.
const loadedTrackIds = new WeakMap<HTMLAudioElement, string>();

// Smoothing for a FILE fader move made while a crossfade is running: short enough to feel
// immediate, long enough not to click.
const FADER_RETARGET_SEC = 0.3;
const PHONE_DECK_ROWS = 7;

function loadInto(el: HTMLAudioElement, track: DeckTrack) {
  el.src = track.url;
  loadedTrackIds.set(el, track.id);
}

function holdsTrack(el: HTMLAudioElement | null, trackId: string | undefined): boolean {
  return !!el && !!trackId && loadedTrackIds.get(el) === trackId;
}

// Deep-buffer badge. Colour follows the ON AIR badge convention below: 400 for text, 500 for the dot.
const DEEP_BUFFER_UI: Record<DeepBufferState, { label: string; text: string; dot: string; glow: string }> = {
  off: { label: 'DEEP BUFFER: OFF', text: 'text-muted-foreground', dot: 'bg-muted-foreground', glow: 'none' },
  starting: { label: 'DEEP BUFFER: STARTING', text: 'text-amber-400', dot: 'bg-amber-500', glow: 'drop-shadow(0 0 4px #f59e0b)' },
  on: { label: 'DEEP BUFFER: ON', text: 'text-green-400', dot: 'bg-green-500', glow: 'drop-shadow(0 0 4px #22c55e)' },
  stalled: { label: 'DEEP BUFFER: STALLED', text: 'text-amber-400', dot: 'bg-amber-500', glow: 'drop-shadow(0 0 4px #f59e0b)' },
};

// Trigger a browser download of a text file (the broadcast's chat log) with no user prompt.
function downloadTextFile(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

interface Props {
  supabase: SupabaseClient;
  authToken: () => Promise<string>;
  listenerCount?: number;
  // Lifts broadcast status to the parent so a persistent ON AIR / OFF AIR indicator
  // can show on every tab (the panel itself is hidden when another tab is active).
  onStatusChange?: (status: BroadcastStatus) => void;
  // The show the schedule says is on now or soon, used to pre-fill BROADCAST TITLE off air.
  suggestedTitle?: { title: string; when: string } | null;
  // Called after a title edited on air is saved, so the console can mark that show aired.
  onTitleSaved?: (title: string) => void;
  // Elements in the console header that the deep-buffer status and DOWNLOAD CHAT LOG render
  // into. Absent (tests, standalone use) they render at the top of the panel instead.
  headerSlots?: { status: HTMLElement | null; actions: HTMLElement | null } | null;
}

const BTN = 'inline-flex items-center justify-center gap-1.5 min-h-[32px] [@media(pointer:coarse)]:min-h-[44px] px-3 bg-[#38393E] border border-[#9A9DA5] text-[#F5F1E8] font-mono text-[11px] tracking-[0.1em] rounded-[5px] whitespace-nowrap hover:enabled:border-[#EDE5CF] disabled:opacity-40 disabled:cursor-not-allowed';
const TOOL = 'inline-flex items-center justify-center min-h-[28px] [@media(pointer:coarse)]:min-h-[44px] px-[5px] bg-[#38393E] border border-[#9A9DA5] text-[#F5F1E8] font-mono text-[10px] tracking-[0.06em] rounded-[5px] whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed';
const DBTN = 'inline-flex items-center justify-center min-h-[30px] [@media(pointer:coarse)]:min-h-[44px] px-3 bg-[#38393E] border border-[#9A9DA5] text-[#EDE5CF] font-mono text-[10px] tracking-[0.1em] rounded-[5px]';
const ACTBTN = 'inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-4 bg-[#38393E] border border-[#9A9DA5] font-mono text-[11px] tracking-[0.1em] rounded-[5px] whitespace-nowrap';
const INPUT = 'min-h-[32px] [@media(pointer:coarse)]:min-h-[44px] px-2.5 bg-[#141518] border border-[#9A9DA5] text-[#F5F1E8] font-sans text-[14px] rounded-[5px] focus:outline-none focus:border-[#EDE5CF] disabled:opacity-50';
const LABEL = 'font-mono text-[11px] tracking-[0.18em] text-[#C2BDB1]';
const HINT = 'font-sans text-[12px] leading-[1.45] text-[#C2BDB1]';
const SEGS = 'flex rounded-[5px] border border-[#9A9DA5] overflow-hidden';
const segBtn = (on: boolean) =>
  `flex-1 min-h-[30px] [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:min-w-[44px] px-1.5 font-mono text-[10px] tracking-[0.08em] whitespace-nowrap border-r border-[#9A9DA5] last:border-r-0 ${on ? 'bg-[#EDE5CF] text-[#17140E] font-bold shadow-[inset_0_-3px_0_#8F8466]' : 'bg-[#38393E] text-[#F5F1E8]'}`;
const PRIM = 'w-full min-h-[46px] flex items-center justify-center gap-2 px-4 font-display text-[16px] font-bold tracking-[0.12em] rounded-[5px] disabled:opacity-50 disabled:cursor-not-allowed';
const PRIM_GO = 'bg-[#EDE5CF] text-[#17140E] border border-[#EDE5CF]';
const PRIM_QUIET = 'bg-transparent text-[#EDE5CF] border border-[#9A9DA5]';
const PRIM_END = 'bg-[rgba(217,43,37,.16)] text-[#FF8A84] border-[3px] border-[#FF8A84]';
type LampKind = 'live' | 'busy' | 'err' | 'orphan' | 'off';
/** One press of a phone volume button: 10% steps, clamped to the faders' 0-200% range. */
const stepGain = (v: number, d: number) => Math.min(2, Math.max(0, Math.round((v + d) * 100) / 100));
const LAMP: Record<LampKind, string> = {
  live: 'bg-[#D92B25] text-white shadow-[0_0_18px_rgba(217,43,37,.45)]',
  busy: 'bg-[#FF9F1C] text-[#1a1200]',
  err: 'border-[3px] border-[#FF8A84] text-[#FF8A84]',
  orphan: 'border-2 border-dashed border-[#FF9F1C] text-[#FFC877]',
  off: 'bg-[#2A2627] border border-[#9A9DA5] text-[#C2BDB1]',
};
const WOOD = 'linear-gradient(90deg,#3B2414,#5A3A22 18%,#4A2E1A 50%,#5E3D24 82%,#3B2414)';
const DEFAULT_TITLE = 'Subspace Radio Live';
const GRAIN = 'repeating-linear-gradient(90deg,rgba(0,0,0,.10) 0 1px,transparent 1px 7px)';
const GAIN_SCALE = [{ t: '+6' }, { t: '0', hot: true }, { t: '-∞' }] as const;
const FADE_SCALE = [{ t: '30s' }, { t: '15s' }, { t: '0s' }] as const;

interface AudioDevice {
  deviceId: string;
  label: string;
}

export default function GoLivePanel({ supabase, authToken, listenerCount = 0, onStatusChange, suggestedTitle, onTitleSaved, headerSlots }: Props) {
  const [status, setStatus] = useState<BroadcastStatus>('idle');
  const [confirmEnd, setConfirmEnd] = useState(false);
  useEffect(() => { if (status !== 'live') setConfirmEnd(false); }, [status]);
  const [title, setTitle] = useState('');
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [deviceGain, setDeviceGain] = useState(1);
  const [fileGain, setFileGain] = useState(1);
  const [queue, setQueue] = useState<DeckTrack[]>([]);
  const dragSrcIdx = useRef<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [currentTrackName, setCurrentTrackName] = useState('');
  const [currentTrackId, setCurrentTrackId] = useState('');
  const [currentArtUrl, setCurrentArtUrl] = useState<string | null>(null);
  const [npMode, setNpMode] = useState<NowPlayingMode>('peek');
  const [filePlaying, setFilePlaying] = useState(false);
  const [repeatAll, setRepeatAll] = useState(false);
  const [playlistExpanded, setPlaylistExpanded] = useState(false);
  const [durations, setDurations] = useState<Record<string, number>>({});
  // Mirrors crossfadingRef for rendering: while a fade runs, edits that would cancel it are locked.
  const [fading, setFading] = useState(false);
  const [currentTags, setCurrentTags] = useState<TrackTags>({});
  // A row picked to read its details. Selecting never touches playback; the row's number plays.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selMeta, setSelMeta] = useState<{ id: string; tags: TrackTags; art: string | null } | null>(null);
  // A pick only lasts while the air stays on the same track. Adjusting state during render (not in an
  // effect) clears it before paint, so no frame shows a stale SELECTED. Changes to '' (REMOVE ALL, END) keep it.
  const [seenTrackId, setSeenTrackId] = useState(currentTrackId);
  if (seenTrackId !== currentTrackId) {
    setSeenTrackId(currentTrackId);
    if (currentTrackId) setSelectedId(null);
  }
  const [dropActive, setDropActive] = useState(false);
  // Re-renders the estimated times while the deck is idle (position updates drive it when live).
  const [, setClockTick] = useState(0);
  const probedIdsRef = useRef<Set<string>>(new Set());
  // Host-saved defaults (crossfade / jitter buffer), falling back to the built-ins.
  const [savedPrefs, setSavedPrefs] = useState(loadHostPrefs);
  const [autoMix, setAutoMix] = useState(true);
  const [crossfadeSec, setCrossfadeSec] = useState(savedPrefs.crossfadeSec);
  const [quality, setQuality] = useState<QualityKey>('hq');
  const [autoPilot, setAutoPilot] = useState(true);
  const [stereoMode, setStereoMode] = useState(true);
  const [bufferSec, setBufferSec] = useState(savedPrefs.bufferSec);
  const [currentBitrate, setCurrentBitrate] = useState(0);
  const [broadcastLoss, setBroadcastLoss] = useState(0);
  const [position, setPosition] = useState<{ cur: number; dur: number }>({ cur: 0, dur: 0 });
  // Non-null while the seek bar is being dragged. It overrides the displayed position so
  // `handleTimeUpdate` cannot yank the thumb back out from under the host's finger, and it
  // is what defers the actual seek to release - a drag writing `currentTime` on every event
  // would send a burst of jumps out to listeners.
  const [scrub, setScrub] = useState<number | null>(null);
  const [deviceConnected, setDeviceConnected] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [chatLogMsg, setChatLogMsg] = useState('');
  // Browsers hide audio-input device names until microphone permission is granted,
  // so the dropdown is empty until the host unlocks access once.
  const [audioReady, setAudioReady] = useState(false);
  const [requestingAccess, setRequestingAccess] = useState(false);

  const mixerRef = useRef<HostMixer | null>(null);
  const publisherRef = useRef<Publisher | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const deckRef = useRef<LocalDeck>(new LocalDeck());
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const fsmRef = useRef<FsmState>(initialState());
  const titleRef = useRef('');
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deviceSourceIdRef = useRef<string | null>(null);
  const fileSourceIdRef = useRef<string | null>(null);
  const micSourceIdRef = useRef<string | null>(null);
  // Auto-mix uses a second "deck" element/source, created lazily on the first crossfade.
  // audioElRef/fileSourceIdRef always point at the ACTIVE deck; alt* is the incoming deck.
  const altElRef = useRef<HTMLAudioElement | null>(null);
  const altIdRef = useRef<string | null>(null);
  const crossfadingRef = useRef(false);
  const crossfadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The outgoing track reached its own end while a fade owned the transition; the abort finishes
  // the move instead of leaving the deck parked on a track that has stopped.
  const pendingEndRef = useRef(false);
  // Which track the incoming deck is actually playing, so finalize can refuse to promote it when
  // the queue moved under the fade.
  const fadingInIdRef = useRef<string | null>(null);
  // Set when a gapless preload gave up (next track not ready): the track's own `ended` does the hard cut,
  // and timeupdate must not reload the second deck every 250ms. Cleared when the next track starts.
  const gaplessGaveUpRef = useRef(false);
  // Every deck element ever created. Teardown silences all of them, so an element orphaned by a
  // path we have not found yet still cannot outlive the broadcast.
  const deckElsRef = useRef<HTMLAudioElement[]>([]);
  // Mirror gain/auto-mix state into refs so the audio element's persistent event handlers
  // (set once at GO LIVE) always read the latest values.
  // Control channel to listeners (jitter buffer setting; now-playing later). Re-broadcast on
  // an interval so late joiners pick up the current buffer.
  const npChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  // Separate broadcast channel for now-playing (track + art + display mode), kept off the
  // jitter-buffer control topic so the listener can subscribe to each independently.
  const nowPlayingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const controlHeartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Live now-playing facts read by publishNowPlaying() and the 4s heartbeat.
  const npModeRef = useRef<NowPlayingMode>('always');
  npModeRef.current = npMode;
  const currentNameRef = useRef('');
  const currentIdRef = useRef('');
  const artThumbRef = useRef<string | null>(null); // data URL broadcast to listeners
  const artObjUrlRef = useRef<string | null>(null); // object URL for the host's own display
  const bufferSecRef = useRef(savedPrefs.bufferSec);
  bufferSecRef.current = bufferSec;
  const autoMixRef = useRef(false);
  autoMixRef.current = autoMix;
  const crossfadeRef = useRef(savedPrefs.crossfadeSec);
  crossfadeRef.current = crossfadeSec;
  const fileGainRef = useRef(1);
  fileGainRef.current = fileGain;
  // Cached for the pagehide beacon: the unload handler must build the request synchronously,
  // so the auth token is captured at GO LIVE time rather than awaited during unload.
  const tokenRef = useRef('');
  const statusRef = useRef<BroadcastStatus>('idle');
  statusRef.current = status;
  // Screen wake lock held while live, so phone Chrome doesn't auto-lock the screen and
  // suspend the audio graph mid-broadcast. Auto-released when the tab hides; re-acquired
  // on return by the visibility handler below.
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  // Whether the deck is intended to be playing, so visibility-recovery only restarts
  // playback the OS paused (not a track the host deliberately paused).
  const filePlayingRef = useRef(false);
  filePlayingRef.current = filePlaying;

  // The DB station row. Detects a station left 'live' by a previous session (e.g. the host pressed
  // F5 mid-broadcast, which kills the connection but not the DB flag), and carries the restreamer's
  // advertised streamUrl.
  const station = useStation(supabase);
  const orphanedLive = status === 'idle' && station?.mode === 'live';

  // Schedule pre-fill. Only while idle with the station row known to be off air, and only until the
  // host edits the field (clearing it to get LIVE DJ counts). Never writes titleRef, which GO LIVE
  // sets and every reconnect re-sends, so a running show can never be re-titled from here.
  const prefilledRef = useRef<string | null>(null);
  const titleEditedRef = useRef(false);
  useEffect(() => {
    if (!suggestedTitle || status !== 'idle' || station?.mode !== 'off' || titleEditedRef.current) return;
    if (title !== '' && title !== prefilledRef.current) return;
    prefilledRef.current = suggestedTitle.title;
    if (title !== suggestedTitle.title) setTitle(suggestedTitle.title);
  }, [suggestedTitle, status, station?.mode, title]);

  // Title edit while live. null = editor closed.
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [titleSaving, setTitleSaving] = useState(false);
  const [titleError, setTitleError] = useState('');
  useEffect(() => { if (status !== 'live') setTitleDraft(null); }, [status]);

  function applyAirTitle(next: string) {
    titleRef.current = next; // re-sent by every reconnect
    prefilledRef.current = next === suggestedTitle?.title ? next : null;
    setTitle(next === DEFAULT_TITLE ? '' : next);
  }

  // Follow a title changed outside this console, so the bar shows what listeners get and a reconnect
  // does not bring the old one back. Only a CHANGE counts: at GO LIVE the row can still hold the
  // previous show's title for a moment.
  const seenAirTitleRef = useRef<string | null>(null);
  useEffect(() => {
    const next = station?.live_title ?? null;
    if (next === seenAirTitleRef.current) return;
    seenAirTitleRef.current = next;
    if (next && status === 'live' && station?.mode === 'live' && next !== titleRef.current) applyAirTitle(next);
  }, [station?.live_title, station?.mode, status]);

  // Writes live_title only. live_session is what listeners, chat and the restreamer key on, so they
  // see the same broadcast. RLS refuses an update as 200 with zero rows, hence the select.
  async function saveAirTitle(raw: string) {
    const next = raw.trim().slice(0, TITLE_MAX) || DEFAULT_TITLE;
    setTitleSaving(true);
    setTitleError('');
    try {
      const { data, error } = await supabase
        .from('station').update({ live_title: next }).eq('id', true).eq('mode', 'live').select('live_title');
      if (error || !data?.length) throw new Error(error?.message ?? 'refused');
      applyAirTitle(next);
      setTitleDraft(null);
      onTitleSaved?.(next);
    } catch (err) {
      console.warn('[title] not saved', err);
      setTitleError('Not saved. Listeners still see the old title. Try again.');
    } finally {
      setTitleSaving(false);
    }
  }

  // Track names go out only while a file plays, whatever SHOW TO LISTENERS says.
  const showsTitleOnly = npMode !== 'off' && !filePlaying;

  const editingTitle = status === 'live' && titleDraft !== null && !confirmEnd;

  function openTitleEditor() {
    setTitleError('');
    setTitleDraft(title);
  }

  // Whether listeners are actually on the deep-buffer stream. The restreamer runs on another
  // machine with no window to watch when the host is broadcasting from elsewhere, so this badge is
  // the only signal that it picked the show up — and that it is still alive.
  const deepBuffer = useDeepBufferStatus(
    station?.live_session?.streamUrl,
    status === 'live' || status === 'starting',
  );

  // Read audio inputs. Before mic permission, entries have a deviceId but a blank label;
  // returns true if at least one device has a real (non-empty) label.
  const refreshDevices = useCallback(async (): Promise<boolean> => {
    if (!navigator.mediaDevices?.enumerateDevices) return false;
    const infos = await navigator.mediaDevices.enumerateDevices();
    const audioIn = infos
      .filter((d) => d.kind === 'audioinput' && d.deviceId)
      .map((d) => ({ deviceId: d.deviceId, label: d.label || 'Microphone' }));
    setDevices(audioIn);
    setSelectedDeviceId((prev) => prev || (audioIn[0]?.deviceId ?? ''));
    return infos.some((d) => d.kind === 'audioinput' && d.label !== '');
  }, []);

  async function requestAudioAccess() {
    setRequestingAccess(true);
    setErrorMsg('');
    try {
      // One getUserMedia call grants permission, which unlocks the real device names.
      const tmp = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of tmp.getTracks()) track.stop();
      await refreshDevices();
      setAudioReady(true);
    } catch {
      setErrorMsg('Microphone access was blocked. Allow it in your browser, then try again.');
    } finally {
      setRequestingAccess(false);
    }
  }

  useEffect(() => {
    // No element is created here on purpose. One created outside the mixer plays to the OS default
    // output (Voicemeeter on the host rig, i.e. back into the broadcast) with FILE GAIN dead and
    // no crossfade. The deck element is created by ensureFileElement(), always attached.
    // navigator.mediaDevices is undefined in non-secure contexts / some embedded views;
    // guard so a missing API doesn't crash the whole console.
    if (!navigator.mediaDevices?.enumerateDevices) return;
    refreshDevices().then((labelled) => setAudioReady(labelled)).catch(() => {});
    const onChange = () => { refreshDevices().catch(() => {}); };
    navigator.mediaDevices.addEventListener?.('devicechange', onChange);
    return () => navigator.mediaDevices.removeEventListener?.('devicechange', onChange);
  }, [refreshDevices]);

  // Playlist totals: '~' while any track's length is still unknown or unreadable.
  const queueTotalSec = queue.reduce((sum, t) => sum + (durations[t.id] ?? 0), 0);
  const queueTotalPartial = queue.some((t) => !durations[t.id]);

  // Estimated start per row, time to go and end time (spec D4). Estimates only: `~` in the UI.
  const curIdx = queue.findIndex((t) => t.id === currentTrackId);
  const deckOnAir = status === 'live' && filePlaying && curIdx >= 0;
  const nowMs = Date.now();
  const setTimes = computeSetTimes({
    lengths: queue.map((t) => (durations[t.id] ? durations[t.id] : null)),
    currentIndex: Math.max(curIdx, 0),
    playing: deckOnAir,
    positionSec: position.cur,
    autoMix,
    fadeSec: crossfadeSec,
    repeat: repeatAll,
    now: nowMs,
  });
  const playedCount = curIdx > 0 ? curIdx : 0;
  const setLine = (() => {
    if (queue.length === 0) return '';
    if (status !== 'idle' && status !== 'live') return `${queue.length} TRACKS IN THE SET`;
    const end = repeatAll
      ? 'REPEAT ON · THE SET LOOPS'
      : setTimes.endAt === null
        ? 'END TIME UNKNOWN · A LENGTH IS UNREADABLE'
        : (() => {
            const t = formatClockTime(setTimes.endAt, nowMs);
            const [hhmm, plus] = t.split('+');
            return `ENDS ~${hhmm}${plus ? ` (+${plus} DAY)` : ''}`;
          })();
    const fades = autoMix && queue.length > 1 ? (crossfadeSec === 0 ? ' GAPLESS' : ` WITH ${crossfadeSec}s FADES`) : '';
    const togo = setTimes.toGoSec === null ? '' : ` · ${formatSetClock(setTimes.toGoSec)}${deckOnAir ? ' TO GO' : ''}${fades}`;
    if (deckOnAir) return `${setTimes.left} LEFT AFTER THIS${togo} · ${end}`;
    const when = setTimes.endAt === null ? '' : status === 'live' ? ' IF THE DECK STARTS NOW' : ' IF YOU GO LIVE NOW';
    return `${queue.length} TRACKS${togo} · ${end}${when}`;
  })();

  // Read the length of every newly queued file so the playlist can show per-track and
  // total set time. Started ids live in a ref, NOT in the effect deps: keying the effect on
  // `durations` restarts every still-pending probe each time one resolves, so a 50-file
  // folder costs ~1275 metadata loads on the broadcasting host instead of 50. Ids come from
  // a monotonic counter and are never reused, so a stale entry cannot be misattributed.
  //
  // There is deliberately NO per-run `alive` flag. Every deck mutation hands this effect a new
  // `queue` array (10 setQueue call sites, all spreads), so adding a second batch, SHUFFLE,
  // remove, jump-to-track or an auto-advance re-runs it. A cleanup that cancelled the previous
  // run's probes would drop their results while `probedIdsRef` still held their ids, so those
  // rows read --:-- and the header ~ for the rest of the session. Writing after unmount is a
  // no-op in React 19, which is the only thing such a flag would have bought.
  useEffect(() => {
    for (const t of queue) {
      if (probedIdsRef.current.has(t.id)) continue;
      probedIdsRef.current.add(t.id);
      void probeDuration(t.url).then((secs) => {
        setDurations((d) => ({ ...d, [t.id]: secs }));
      });
    }
  }, [queue]);

  useEffect(() => {
    if (queue.length === 0) return;
    const id = setInterval(() => setClockTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, [queue.length]);

  // Mirror status up to the parent (AdminConsole) for the cross-tab live indicator.
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  useEffect(() => { onStatusChangeRef.current?.(status); }, [status]);

  // A page reload/close (F5, tab close) destroys the WebRTC connection but leaves the DB
  // station 'live', stranding listeners on a silent room. Best-effort take it off air on
  // unload. keepalive lets the request outlive the page; the token is pre-cached because the
  // handler can't await during unload. If this misses, the recovery banner is the backstop.
  useEffect(() => {
    const handler = () => {
      const s = statusRef.current;
      if ((s === 'live' || s === 'starting') && tokenRef.current) {
        fetch('/api/rtc-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenRef.current}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ phase: 'end-broadcast' }),
          keepalive: true,
        }).catch(() => {});
      }
    };
    window.addEventListener('pagehide', handler);
    return () => window.removeEventListener('pagehide', handler);
  }, []);

  // While live, hold a screen wake lock and recover the audio graph when the tab returns
  // to foreground. This is the fix for broadcasting from a phone: mobile Chrome suspends the
  // AudioContext + pauses the deck element when the tab backgrounds (screen lock / app
  // switch), which silently kills the broadcast until the host returns and presses play.
  useEffect(() => {
    if (status !== 'live') return;

    const acquire = async () => {
      try {
        wakeLockRef.current = (await navigator.wakeLock?.request('screen')) ?? null;
      } catch {
        // Denied, unsupported (iOS Safari < 16.4), or not allowed while hidden — no-op.
      }
    };

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void mixerRef.current?.resume();
      const el = audioElRef.current;
      // Only resume what the deck still points at: after a queue edit the element can hold a
      // track that no longer exists, and resuming that is the bug this fix exists for.
      if (el && el.paused && filePlayingRef.current && holdsTrack(el, deckRef.current.current?.id)) {
        el.play().catch(() => {});
      }
      void acquire(); // the lock auto-released while hidden; take it again
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [status]);

  const dispatchFsm = useCallback((event: ConnectionEvent) => {
    const { next, effects } = transition(fsmRef.current, event);
    fsmRef.current = next;
    // Retry budget exhausted: stop showing CONNECTING forever — surface a real error
    // so the host can act instead of staring at a spinner.
    if (next.status === 'lost') {
      setStatus('error');
      setErrorMsg('Connection lost. Check your network and press GO LIVE to try again.');
    }
    for (const effect of effects) {
      if (effect.type === 'SCHEDULE_RETRY') {
        retryTimerRef.current = setTimeout(
          () => dispatchFsm({ type: 'RETRY_TIMER_FIRED' }),
          effect.delayMs,
        );
      } else if (effect.type === 'CANCEL_RETRY') {
        if (retryTimerRef.current !== null) {
          clearTimeout(retryTimerRef.current);
          retryTimerRef.current = null;
        }
      } else if (effect.type === 'CONNECT_RTC') {
        reconnectPublisher().catch(() => dispatchFsm({ type: 'ERROR' }));
      } else if (effect.type === 'DISCONNECT_RTC') {
        publisherRef.current?.disconnect();
      }
    }
  }, []);

  async function reconnectPublisher() {
    const stream = streamRef.current;
    const publisher = publisherRef.current;
    if (!stream || !publisher) return;
    await publisher.connect(stream, titleRef.current);
  }

  // The retry budget is 6 attempts over ~31s of backoff, and while the network is down every one
  // fails the instant it is made. A WiFi drop longer than half a minute therefore burns the whole
  // budget and parks the FSM in `lost`, which is terminal — reconnecting the network did nothing
  // and the host had to spot the error and press GO LIVE by hand (seen live 2026-07-31). Resume
  // when the browser tells us the network is back. Server-side the broadcast is untouched, so the
  // re-publish keeps the same startedAt: listeners keep their chat and never see the entry gate.
  useEffect(() => {
    const onOnline = () => {
      if (!shouldResumeOnOnline(fsmRef.current.status, !!streamRef.current && !!publisherRef.current)) return;
      setErrorMsg('');
      setStatus('starting');
      dispatchFsm({ type: 'CONNECT' });
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [dispatchFsm]);

  // Tear down the audio graph after a failed/ended session so a retry starts clean.
  // A leaked AudioContext (and its file source node) is what makes the second GO LIVE
  // throw createMediaElementSource errors.
  function teardownMixer() {
    mixerRef.current?.stop();
    mixerRef.current = null;
    streamRef.current = null;
    deviceSourceIdRef.current = null;
    fileSourceIdRef.current = null;
    micSourceIdRef.current = null;
    resetCrossfade();
    silenceAllDeckElements();
    closeControlChannel();
  }

  // Pause every element the panel ever built, not just the one audioElRef happens to point at.
  function silenceAllDeckElements() {
    for (const el of deckElsRef.current) {
      el.pause();
      loadedTrackIds.delete(el);
    }
    deckElsRef.current = [];
    audioElRef.current = null;
    pendingEndRef.current = false;
  }

  function closeControlChannel() {
    if (controlHeartbeatRef.current !== null) {
      clearInterval(controlHeartbeatRef.current);
      controlHeartbeatRef.current = null;
    }
    if (npChannelRef.current) {
      supabase.removeChannel(npChannelRef.current);
      npChannelRef.current = null;
    }
    if (nowPlayingChannelRef.current) {
      supabase.removeChannel(nowPlayingChannelRef.current);
      nowPlayingChannelRef.current = null;
    }
  }

  function clearArtwork() {
    if (artObjUrlRef.current) {
      URL.revokeObjectURL(artObjUrlRef.current);
      artObjUrlRef.current = null;
    }
    artThumbRef.current = null;
    setCurrentArtUrl(null);
    setCurrentTags({});
  }

  function resetCrossfade() {
    if (crossfadeTimerRef.current !== null) {
      clearTimeout(crossfadeTimerRef.current);
      crossfadeTimerRef.current = null;
    }
    crossfadingRef.current = false;
    setFading(false);
    altElRef.current?.pause();
    altElRef.current = null;
    altIdRef.current = null;
  }

  // Cancel a fade in flight and leave the OUTGOING deck as the one that is audible: once the host
  // edits the queue, the track being faded in may not be the next one any more. A no-op when no
  // fade is running, so an ordinary queue edit never touches audio. Returns true when the outgoing
  // track already ended, i.e. the caller owes the queue an advance.
  function abortCrossfade(): boolean {
    if (!crossfadingRef.current) return false;
    if (crossfadeTimerRef.current !== null) {
      clearTimeout(crossfadeTimerRef.current);
      crossfadeTimerRef.current = null;
    }
    crossfadingRef.current = false;
    setFading(false);
    const mixer = mixerRef.current;
    altElRef.current?.pause();
    if (altElRef.current) loadedTrackIds.delete(altElRef.current);
    if (mixer && altIdRef.current) mixer.setGain(altIdRef.current, 0);
    if (mixer && fileSourceIdRef.current) mixer.setGain(fileSourceIdRef.current, fileGainRef.current);
    fadingInIdRef.current = null;
    const owedAdvance = pendingEndRef.current;
    pendingEndRef.current = false;
    return owedAdvance;
  }

  // Abort any fade, apply a queue mutation, then finish a transition the fade owed.
  function withFadeAborted(mutate: () => void) {
    const owedAdvance = abortCrossfade();
    mutate();
    setQueue([...deckRef.current.state.queue]);
    if (owedAdvance) handleDeckNext();
  }

  // Stop any deck still holding a track that has just left the queue. The element keeps playing a
  // revoked blob URL otherwise, which is how a removed track stayed on the air.
  function dropOrphanedPlayback() {
    const queued = new Set(deckRef.current.state.queue.map((t) => t.id));
    let silenced = false;
    for (const el of [audioElRef.current, altElRef.current]) {
      if (!el) continue;
      const loaded = loadedTrackIds.get(el);
      if (loaded && !queued.has(loaded)) {
        el.pause();
        loadedTrackIds.delete(el);
        silenced = true;
      }
    }
    if (silenced) setFilePlaying(false);
  }

  async function handleGoLive() {
    // GO LIVE must be idempotent. The `lost` state does not tear down (connectionFsm emits only
    // CANCEL_RETRY), so pressing GO LIVE from the error banner used to build a second mixer while
    // the first one's elements were still playing — and HostMixer's source-id counter restarts at
    // 1, so a surviving altIdRef would then ramp a DIFFERENT source in the new mixer.
    publisherRef.current?.disconnect(); // idempotent; connect() calls it too
    teardownMixer();
    setStatus('starting');
    setErrorMsg('');
    titleRef.current = title || DEFAULT_TITLE;
    authToken().then((t) => { tokenRef.current = t; }).catch(() => {});

    // AudioContext must be created in the gesture handler for iOS compatibility
    const mixer = new HostMixer();
    mixerRef.current = mixer;

    const publisher = new Publisher(
      {
        onFatal: (reason) => {
          setErrorMsg(reason);
          setStatus('error');
          dispatchFsm({ type: 'RESET' });
          teardownMixer();
        },
        onSessionReady: () => {
          // The server set the station live during publish-offer (using the admin's
          // own token), so there is nothing to write here — just reflect the state.
          setStatus('live');
          dispatchFsm({ type: 'CONNECTED' });
        },
        onDispatch: dispatchFsm,
        onQualityChange: (degraded) => {
          dispatchFsm(degraded ? { type: 'QUALITY_DEGRADED' } : { type: 'QUALITY_RECOVERED' });
        },
        onBitrate: (kbps) => setCurrentBitrate(kbps),
        onStats: ({ lossFraction }) => setBroadcastLoss(lossFraction),
      },
      '/api/rtc-session',
      authToken,
      autoPilot ? QUALITY_PRESETS.hq : QUALITY_PRESETS[quality],
      autoPilot ? true : stereoMode,
    );
    publisherRef.current = publisher;

    try {
      const stream = await mixer.start();
      streamRef.current = stream;

      // Control channel: push the listener jitter-buffer setting (and re-push periodically
      // so late joiners get it).
      const channel = supabase.channel('room:control', { config: { broadcast: { self: false } } });
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') publishBuffer(Math.round(bufferSecRef.current * 1000));
      });
      npChannelRef.current = channel;

      // Now-playing channel (track + art + display mode), pushed on join and on the heartbeat.
      const npChannel = supabase.channel('room:nowplaying', { config: { broadcast: { self: false } } });
      npChannel.subscribe((status) => {
        if (status === 'SUBSCRIBED') publishNowPlaying();
      });
      nowPlayingChannelRef.current = npChannel;

      controlHeartbeatRef.current = setInterval(() => {
        publishBuffer(Math.round(bufferSecRef.current * 1000));
        publishNowPlaying();
      }, 4000);

      // Add selected line-in / virtual device (Traktor / Rekordbox virtual cable).
      // Track whether a device is actually in the mix so DISCONNECT INPUT reflects reality
      // (a file-only broadcast has no input device to disconnect).
      if (selectedDeviceId && audioReady) {
        const id = await mixer.addAudioDevice(selectedDeviceId, 'device');
        deviceSourceIdRef.current = id;
        mixer.setGain(id, deviceGain);
        setDeviceConnected(true);
      } else {
        setDeviceConnected(false);
      }

      // Add the local file deck source if there are files queued. If there are none, the element
      // is built later by ensureFileElement() the first time a track is played, so files added
      // mid-broadcast still reach the mixer instead of the OS default output.
      if (!deckRef.current.isEmpty) {
        ensureFileElement(mixer);
        loadAndPlayCurrent(true);
      }

      // FSM CONNECT triggers CONNECT_RTC effect → reconnectPublisher() → publisher.connect(stream)
      dispatchFsm({ type: 'CONNECT' });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start broadcast');
      setStatus('error');
      dispatchFsm({ type: 'ERROR' });
      teardownMixer();
    }
  }

  // Pull the chat log straight from the browser, as the admin. RLS lets an admin read every
  // message regardless of whether a broadcast is running, so this works after the fact and does
  // not depend on the END BROADCAST request succeeding or on the server's own read. Scope is
  // whatever the 48h retention still holds.
  async function handleDownloadChatLog() {
    setChatLogMsg('READING...');
    const { data, error } = await supabase
      .from('chat_messages')
      .select('display_name, body, is_host, created_at')
      .order('created_at', { ascending: true });
    if (error) {
      setChatLogMsg(`Could not read chat: ${error.message}`);
      return;
    }
    const rows = (data ?? []) as TranscriptRow[];
    const startedAt = rows[0]?.created_at ?? null;
    downloadTextFile(
      transcriptFilename(startedAt),
      buildChatTranscript(titleRef.current || title || 'Subspace Radio Live', startedAt, rows),
    );
    setChatLogMsg(`SAVED ${rows.length} MESSAGE${rows.length === 1 ? '' : 'S'}`);
  }

  async function handleEnd() {
    setStatus('ending');
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    // End sequence: cut off new subscribers FIRST (server takes the station off the air),
    // then tear down locally. Track whether the server write succeeded so we can warn the
    // host if the station stayed marked live in the DB (e.g. expired AAL2 session → 403).
    let endOk = false;
    try {
      const res = await fetch('/api/rtc-session', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await authToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phase: 'end-broadcast' }),
      });
      endOk = res.ok;
      if (res.ok) {
        // Server returns this broadcast's chat as text (nicknames + messages only). Auto-save
        // it to the host's device so the owner keeps a private copy without any manual step.
        const data = await res.json().catch(() => null);
        if (data?.transcript) downloadTextFile(data.filename || 'subspace-radio-chat.txt', data.transcript);
      }
    } catch {
      // Network error — fall through and tear down locally regardless.
    }
    publisherRef.current?.disconnect();
    mixerRef.current?.stop();
    mixerRef.current = null;
    publisherRef.current = null;
    streamRef.current = null;
    resetCrossfade();
    silenceAllDeckElements();
    closeControlChannel();
    setStatus('idle');
    titleEditedRef.current = false;
    if (!endOk) {
      setErrorMsg('Broadcast ended locally, but the station may still show as live. If the warning appears next visit, use "END PREVIOUS BROADCAST" to clear it.');
    }
    setCurrentTrackName('');
    setCurrentTrackId('');
    currentNameRef.current = '';
    currentIdRef.current = '';
    clearArtwork();
    setFilePlaying(false);
    setCurrentBitrate(0);
    setPosition({ cur: 0, dur: 0 });
    setDeviceConnected(false);
    dispatchFsm({ type: 'RESET' });
  }

  // ── File deck transport ──────────────────────────────────────────────
  // All transport swaps the .src of the single mixer-attached <audio> element; it never
  // creates a second MediaElementSource (forbidden per element by the Web Audio API).
  function publishNowPlaying() {
    nowPlayingChannelRef.current?.send({
      type: 'broadcast',
      event: 'np',
      // A paused deck is not on air (the input may be), so listeners fall back to the show title.
      payload: {
        name: filePlayingRef.current ? currentNameRef.current : '',
        art: filePlayingRef.current ? artThumbRef.current : null,
        mode: npModeRef.current,
      },
    });
  }

  function publishBuffer(ms: number) {
    npChannelRef.current?.send({ type: 'broadcast', event: 'buffer', payload: { bufferMs: ms } });
  }

  function handleNpMode(mode: NowPlayingMode) {
    setNpMode(mode);
    npModeRef.current = mode;
    publishNowPlaying();
  }

  // Parse + broadcast the current track's embedded cover art. Guarded by track id so a slow
  // parse from a previous track never overwrites the art of the one now playing.
  async function refreshArtwork(file: File, trackId: string) {
    clearArtwork();
    publishNowPlaying(); // name now, art (if any) follows
    try {
      const { art, tags } = await extractTrackMeta(file);
      if (currentIdRef.current !== trackId) {
        art?.objectUrl && URL.revokeObjectURL(art.objectUrl);
        return;
      }
      setCurrentTags(tags);
      if (!art) return;
      artObjUrlRef.current = art.objectUrl;
      artThumbRef.current = art.thumbDataUrl;
      setCurrentArtUrl(art.objectUrl);
      publishNowPlaying();
    } catch {
      // Art is optional — leave the name-only now-playing in place.
    }
  }

  function handleBufferChange(sec: number) {
    setBufferSec(sec);
    publishBuffer(Math.round(sec * 1000));
  }

  // Persist the current buffer + crossfade so the next broadcast opens at these values.
  function handleSaveDefaults() {
    const prefs = { bufferSec, crossfadeSec };
    saveHostPrefs(prefs);
    setSavedPrefs(prefs);
  }

  const defaultsDirty =
    bufferSec !== savedPrefs.bufferSec || crossfadeSec !== savedPrefs.crossfadeSec;

  function handleAutoPilot(on: boolean) {
    setAutoPilot(on);
    // Auto-pilot rides the full range up to HQ; manual pins the chosen ceiling.
    publisherRef.current?.setQualityCeiling(on ? QUALITY_PRESETS.hq : QUALITY_PRESETS[quality]);
  }

  // A new <audio> element per session, created once and then reused by swapping .src: an
  // HTMLMediaElement can back only ONE MediaElementSourceNode for its lifetime, so reusing it
  // across GO LIVE attempts throws "already connected to a different MediaElementSourceNode",
  // and creating one per track would leak a source node per track.
  function ensureFileElement(mixer: HostMixer): HTMLAudioElement {
    const existing = audioElRef.current;
    if (existing && fileSourceIdRef.current) return existing;
    const audioEl = new Audio();
    audioEl.onended = () => handleDeckEnded(audioEl);
    audioEl.ontimeupdate = () => handleTimeUpdate(audioEl); // drives auto-mix
    audioEl.onerror = () => handleDeckError(audioEl);
    audioElRef.current = audioEl;
    deckElsRef.current.push(audioEl);
    const id = mixer.addFileElement(audioEl);
    fileSourceIdRef.current = id;
    mixer.setGain(id, fileGainRef.current);
    return audioEl;
  }

  function loadAndPlayCurrent(autoplay: boolean) {
    const cur = deckRef.current.current;
    if (!cur) return;
    // The UI state is written before the element check so clicking a row off air still marks it
    // current, with no element in existence yet.
    setCurrentTrackName(cur.name);
    setCurrentTrackId(cur.id);
    currentNameRef.current = cur.name;
    currentIdRef.current = cur.id;
    gaplessGaveUpRef.current = false;
    void refreshArtwork(cur.file, cur.id); // sets art-less now-playing first, then art
    const mixer = mixerRef.current;
    const el = mixer ? ensureFileElement(mixer) : audioElRef.current;
    if (!el) return;
    loadInto(el, cur);
    if (autoplay) {
      el.play().catch(() => {});
      setFilePlaying(true);
    }
  }

  // A corrupt or unreadable file used to fail silently with the disc still spinning, because every
  // play() rejection is swallowed (an AbortError is normal when .src is replaced mid-load).
  function handleDeckError(el: HTMLAudioElement) {
    if (el !== audioElRef.current) return;
    setFilePlaying(false);
    setErrorMsg(`Could not play ${currentNameRef.current || 'the selected file'}. Skip it or pick another track.`);
  }

  // Only the ACTIVE element's end drives the queue. The idle deck can fire `ended` too (it keeps
  // playing to its natural end through a fade), and letting that advance the queue skips a track.
  function handleDeckEnded(el: HTMLAudioElement) {
    if (el !== audioElRef.current) return;
    if (crossfadingRef.current) {
      pendingEndRef.current = true; // the fade owns the transition; abort/finalize completes it
      return;
    }
    handleDeckNext();
  }

  function handleDeckNext() {
    abortCrossfade(); // the host asked for this transition; the fade no longer owns it
    const deck = deckRef.current;
    if (deck.advance()) {
      setQueue([...deck.state.queue]);
      loadAndPlayCurrent(true);
    } else {
      // End of the queue: stop the file deck (live inputs keep going).
      audioElRef.current?.pause();
      setFilePlaying(false);
    }
  }

  function handleDeckPrev() {
    abortCrossfade();
    if (deckRef.current.previous()) {
      setQueue([...deckRef.current.state.queue]);
      loadAndPlayCurrent(true);
    }
  }

  function handleToggleRepeat() {
    const next = !repeatAll;
    deckRef.current.setRepeat(next);
    setRepeatAll(next);
  }

  function handleShuffle() {
    setSelectedId(null);
    withFadeAborted(() => deckRef.current.shuffle(!!currentIdRef.current));
  }

  function handleClearAll() {
    if (deckRef.current.isEmpty) return;
    if (!window.confirm('Remove all tracks from the file deck?')) return;
    abortCrossfade();
    deckRef.current.clear();
    setQueue([]);
    dropOrphanedPlayback(); // every track just left the queue, so this silences both decks
    setFilePlaying(false);
    setCurrentTrackId('');
    setCurrentTrackName('');
    currentIdRef.current = '';
    currentNameRef.current = '';
    clearArtwork(); // otherwise the deleted track's art keeps going out on the 4s heartbeat
  }

  // ── Auto-mix crossfade ────────────────────────────────────────────────
  // Driven by the active element's timeupdate. When the track nears its end, fade into
  // the next one on a second deck, then swap which deck is active.
  function handleTimeUpdate(el: HTMLAudioElement) {
    if (el !== audioElRef.current) return;
    setPosition({ cur: el.currentTime || 0, dur: Number.isFinite(el.duration) ? el.duration : 0 });
    const fire = shouldStartCrossfade({
      currentTime: el.currentTime,
      duration: el.duration,
      crossfadeSec: crossfadeRef.current,
      autoMix: autoMixRef.current,
      hasNext: !!deckRef.current.next,
      alreadyFading: crossfadingRef.current || gaplessGaveUpRef.current,
    });
    if (fire) startCrossfade();
  }

  function startCrossfade() {
    const mixer = mixerRef.current;
    const nextTrack = deckRef.current.next;
    const outId = fileSourceIdRef.current;
    if (!mixer || !nextTrack || !outId) return;

    // Lazily create the second deck the first time we ever crossfade. A given
    // HTMLMediaElement can back only one MediaElementSource, so we keep two for the session.
    if (!altElRef.current) {
      const el = new Audio();
      el.ontimeupdate = () => handleTimeUpdate(el);
      el.onended = () => handleDeckEnded(el);
      el.onerror = () => handleDeckError(el);
      altElRef.current = el;
      altIdRef.current = mixer.addFileElement(el);
      deckElsRef.current.push(el);
    }
    const inEl = altElRef.current;
    const inId = altIdRef.current;
    if (!inEl || !inId) return;

    crossfadingRef.current = true;
    setFading(true);
    fadingInIdRef.current = nextTrack.id;
    const sec = crossfadeRef.current;
    loadInto(inEl, nextTrack);
    inEl.currentTime = 0;
    if (sec === 0) {
      // Gapless: the next track waits, loaded and silent, and handoffGapless starts it just before the end.
      const outEl = audioElRef.current;
      const remaining = outEl ? outEl.duration - outEl.currentTime : 0;
      crossfadeTimerRef.current = setTimeout(handoffGapless, gaplessStartDelayMs(remaining));
      return;
    }
    inEl.play().catch(() => {});
    mixer.rampGain(outId, 0, sec);
    mixer.rampGain(inId, fileGainRef.current, sec);

    crossfadeTimerRef.current = setTimeout(() => finalizeCrossfade(), sec * 1000);
  }

  // FADE 0: start the preloaded track a hair before the current one ends, then let finalizeCrossfade swap
  // the decks. A deck that is not ready cancels the hand-over (the track's own end does a hard cut).
  function handoffGapless() {
    const inEl = altElRef.current;
    const inId = altIdRef.current;
    if (!inEl || !inId || !holdsTrack(inEl, fadingInIdRef.current ?? undefined) || !(inEl.readyState >= 3)) {
      gaplessGaveUpRef.current = true;
      if (abortCrossfade()) handleDeckNext();
      return;
    }
    mixerRef.current?.setGain(inId, fileGainRef.current);
    inEl.play().catch(() => {});
    crossfadeTimerRef.current = setTimeout(finalizeCrossfade, GAPLESS_SETTLE_MS);
  }

  function finalizeCrossfade() {
    const deck = deckRef.current;
    // The queue can have changed during the fade (remove, shuffle, drag, jump). Only promote the
    // incoming deck if what it is actually playing is still the track the queue says comes next;
    // otherwise cancel, which leaves the outgoing deck audible and the index untouched.
    if (deck.next?.id !== fadingInIdRef.current) {
      // If the outgoing track had already ended, the abort owes the queue its advance; otherwise
      // the deck would sit on a finished track in silence.
      if (abortCrossfade()) handleDeckNext();
      return;
    }
    deck.advance();
    setQueue([...deck.state.queue]);

    const oldEl = audioElRef.current;
    const oldId = fileSourceIdRef.current;
    oldEl?.pause();
    if (oldId) mixerRef.current?.setGain(oldId, 0);

    // The incoming deck is now active; swap the active/alt pointers.
    audioElRef.current = altElRef.current;
    fileSourceIdRef.current = altIdRef.current;
    altElRef.current = oldEl;
    altIdRef.current = oldId;

    const cur = deck.current;
    if (cur) {
      setCurrentTrackName(cur.name);
      setCurrentTrackId(cur.id);
      currentNameRef.current = cur.name;
      currentIdRef.current = cur.id;
      void refreshArtwork(cur.file, cur.id);
    }
    setFilePlaying(true);
    crossfadingRef.current = false;
    setFading(false);
    pendingEndRef.current = false;
  }

  function handleDeckPlayPause() {
    if (filePlaying) {
      abortCrossfade();
      audioElRef.current?.pause();
      altElRef.current?.pause();
      setFilePlaying(false);
      return;
    }
    const el = audioElRef.current;
    // Resume only what the deck still points at. The old guard was `!el.src`, which catches "never
    // loaded" but not "loaded a track that has since been deleted" — so PLAY resumed the removed
    // track, which is the fault reported on 2026-10-10.
    if (!el || !holdsTrack(el, deckRef.current.current?.id)) {
      loadAndPlayCurrent(true);
      return;
    }
    el.play().catch(() => {});
    setFilePlaying(true);
  }

  function handleSeek(deltaSeconds: number) {
    if (abortCrossfade()) { handleDeckNext(); return; } // outgoing track had already ended
    const el = audioElRef.current;
    if (!el) return;
    const dur = Number.isFinite(el.duration) ? el.duration : Infinity;
    el.currentTime = Math.max(0, Math.min(el.currentTime + deltaSeconds, dur));
  }

  function seekToSeconds(seconds: number) {
    if (abortCrossfade()) { handleDeckNext(); return; } // outgoing track had already ended
    const el = audioElRef.current;
    if (!el) return;
    const dur = Number.isFinite(el.duration) ? el.duration : 0;
    if (!dur) return;
    el.currentTime = Math.max(0, Math.min(seconds, dur));
    setPosition({ cur: el.currentTime, dur }); // a paused deck fires no timeupdate
  }

  function commitScrub() {
    if (scrub === null) return;
    seekToSeconds(scrub);
    setScrub(null);
  }

  function handleJumpTo(id: string) {
    abortCrossfade(); // without this the jump loads onto the deck whose gain is ramping to zero
    if (deckRef.current.jumpTo(id)) {
      setQueue([...deckRef.current.state.queue]);
      loadAndPlayCurrent(statusRef.current === 'live');
    }
  }

  function handleFileAdd(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.length) return;
    deckRef.current.add(e.target.files);
    setQueue([...deckRef.current.state.queue]);
    e.target.value = '';
  }

  // Folder picker (webkitdirectory) returns every file in the folder tree; keep only audio.
  function handleFolderAdd(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.length) return;
    const audio = Array.from(e.target.files).filter(isAudioFile);
    if (audio.length) {
      deckRef.current.add(audio);
      setQueue([...deckRef.current.state.queue]);
    }
    e.target.value = '';
  }

  // Drop / re-acquire the live input device (mic / virtual cable) mid-broadcast.
  async function handleToggleInput() {
    const mixer = mixerRef.current;
    if (!mixer) return;
    if (deviceConnected) {
      if (deviceSourceIdRef.current) mixer.removeSource(deviceSourceIdRef.current);
      deviceSourceIdRef.current = null;
      setDeviceConnected(false);
      return;
    }
    // (Re)connect the input device mid-broadcast.
    if (!selectedDeviceId || !audioReady) {
      setErrorMsg('Enable audio access and pick an input device first.');
      return;
    }
    try {
      const id = await mixer.addAudioDevice(selectedDeviceId, 'device');
      deviceSourceIdRef.current = id;
      mixer.setGain(id, deviceGain);
      setDeviceConnected(true);
      setErrorMsg('');
    } catch {
      setErrorMsg('Could not connect the input device. Check the browser mic permission.');
    }
  }

  function handleRemoveTrack(id: string) {
    withFadeAborted(() => deckRef.current.remove(id));
    dropOrphanedPlayback();
  }

  function handleMoveTrack(fromIdx: number, toIdx: number) {
    withFadeAborted(() => deckRef.current.move(fromIdx, toIdx));
  }

  // NEXT on a row: play this track right after the current one. Locked during a fade (the button
  // is not rendered), so it never cancels one; focus follows the moved row.
  function handleCueNext(id: string) {
    if (crossfadingRef.current) return;
    if (!deckRef.current.cueNext(id)) return;
    setQueue([...deckRef.current.state.queue]);
    setSelectedId(null);
    requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>(`[data-track-name="${id}"]`)?.focus();
    });
  }

  // Remove every track above the current one. Locked during a fade.
  function handleClearPlayed() {
    if (crossfadingRef.current) return;
    if (deckRef.current.clearPlayed() === 0) return;
    setQueue([...deckRef.current.state.queue]);
    dropOrphanedPlayback();
  }

  // Appending never changes deck.next, except with REPEAT on, where the queue wraps: then an add
  // during a fade could change the incoming track, so it waits for the fade like other edits.
  const addLocked = fading && repeatAll;

  async function handleDeckDrop(e: React.DragEvent) {
    if (!carriesFiles(e.dataTransfer?.types)) return; // a playlist row being moved, not files
    e.preventDefault();
    setDropActive(false);
    if (addLocked) return;
    const audio = await collectDroppedAudio(e.dataTransfer);
    if (!audio.length) return;
    deckRef.current.add(audio);
    setQueue([...deckRef.current.state.queue]);
  }

  function handleDeckDragOver(e: React.DragEvent) {
    if (!carriesFiles(e.dataTransfer?.types)) return;
    e.preventDefault();
    if (!dropActive) setDropActive(true);
  }

  function handleTrackGainChange(source: 'device' | 'file' | 'mic', value: number) {
    if (source === 'device') {
      setDeviceGain(value);
      if (deviceSourceIdRef.current) mixerRef.current?.setGain(deviceSourceIdRef.current, value);
    } else if (source === 'file') {
      setFileGain(value);
      const mixer = mixerRef.current;
      if (!mixer) return;
      if (crossfadingRef.current) {
        // Mid-fade the outgoing deck is ramping to zero and must stay on that ramp (setting it
        // here un-muted it, so both tracks went out loud). Re-target the INCOMING deck instead,
        // so the level the host just chose is the one that survives the swap.
        if (altIdRef.current) mixer.rampGain(altIdRef.current, value, FADER_RETARGET_SEC);
      } else {
        // Both decks: the idle one is the next fade's incoming, and it kept a stale gain.
        if (fileSourceIdRef.current) mixer.setGain(fileSourceIdRef.current, value);
        if (altIdRef.current) mixer.setGain(altIdRef.current, value);
      }
    } else {
      if (micSourceIdRef.current) mixerRef.current?.setGain(micSourceIdRef.current, value);
    }
  }

  function handleQualityChange(key: QualityKey) {
    setQuality(key);
    publisherRef.current?.setQualityCeiling(QUALITY_PRESETS[key]);
  }

  const isBusy = status === 'starting' || status === 'ending';
  // The bitrate ceiling actually in force: auto-pilot rides up to HQ, manual pins the chosen tier.
  const activeCeiling = autoPilot ? QUALITY_PRESETS.hq : QUALITY_PRESETS[quality];
  const isLive = status === 'live';
  const deckFocus = playlistExpanded && queue.length > 0;
  // Phones: the list is one page scroll, so collapsed it shows the playing track and the next few
  // (what the host acts on) and counts the rest. Hidden by CSS below md only; EXPAND shows all.
  const phoneFrom = Math.max(curIdx, 0);
  const phoneRowHidden = (i: number, id: string) => !deckFocus && id !== selectedId && (i < phoneFrom || i >= phoneFrom + PHONE_DECK_ROWS);
  const phoneHiddenAbove = queue.filter((t, i) => i < phoneFrom && phoneRowHidden(i, t.id)).length;
  const phoneHiddenBelow = queue.filter((t, i) => i >= phoneFrom && phoneRowHidden(i, t.id)).length;

  const lampKind: LampKind = isLive ? 'live' : isBusy ? 'busy' : status === 'error' ? 'err' : orphanedLive ? 'orphan' : 'off';
  const lampText = isLive ? 'ON AIR' : status === 'starting' ? 'CONNECTING…' : status === 'ending' ? 'ENDING…' : 'OFF AIR';
  const lampSub = isLive && deepBuffer === 'stalled'
    ? 'DEEP BUFFER: STALLED'
    : status === 'error' ? 'CONNECTION LOST' : orphanedLive ? 'STILL MARKED LIVE' : '';
  const statusTone = status === 'error' ? 'text-[#FF8A84]' : isBusy ? 'text-[#FF9F1C]' : orphanedLive ? 'text-[#FFC877]' : 'text-[#C2BDB1]';

  // The track the info panel describes: the selected row, else the one on air, else the one that would play first.
  const selTrack = selectedId ? queue.find((t) => t.id === selectedId) : undefined;
  const metaTrack = selTrack ?? (curIdx >= 0 ? queue[curIdx] : queue[0]);
  const metaIsCurrent = !!metaTrack && metaTrack.id === currentTrackId;
  const metaHead = selTrack && !metaIsCurrent ? 'SELECTED'
    : isLive ? (curIdx >= 0 ? 'ON AIR' : 'UP FIRST') : status === 'error' ? 'LAST PLAYED' : status === 'ending' ? 'ENDING' : 'UP FIRST';
  const metaTags: TrackTags = metaIsCurrent ? currentTags : selMeta && selMeta.id === metaTrack?.id ? selMeta.tags : {};
  const metaArt = metaIsCurrent ? currentArtUrl : selMeta && selMeta.id === metaTrack?.id ? selMeta.art : null;
  const selFile = selTrack && !metaIsCurrent ? selTrack.file : null;
  useEffect(() => {
    if (!selFile || !selectedId) { setSelMeta(null); return; }
    let cancelled = false;
    let url: string | null = null;
    extractTrackMeta(selFile).then(({ art, tags }) => {
      url = art?.objectUrl ?? null;
      if (cancelled) { if (url) URL.revokeObjectURL(url); return; }
      setSelMeta({ id: selectedId, tags, art: url });
    }).catch(() => {});
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [selFile, selectedId]);
  const nextTrack = deckRef.current.next;

  const fileInput = (label: string, folder: boolean, className: string) => (
    <label className={`relative cursor-pointer ${className} ${addLocked ? 'opacity-45 pointer-events-none' : ''}`}>
      {label}
      <input
        type="file"
        {...(folder ? { webkitdirectory: '', directory: '' } as Record<string, string> : { accept: 'audio/*', multiple: true })}
        disabled={addLocked}
        onChange={folder ? handleFolderAdd : handleFileAdd}
        className="absolute inset-0 opacity-0 cursor-pointer"
      />
    </label>
  );

  const deepNode = isLive ? (
    <span
      data-testid="deep-buffer-status"
      role={deepBuffer === 'stalled' ? 'alert' : 'status'}
      className={`flex items-center gap-1.5 font-mono text-[12px] whitespace-nowrap ${DEEP_BUFFER_UI[deepBuffer].text}`}
    >
      <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${DEEP_BUFFER_UI[deepBuffer].dot}`} style={{ filter: DEEP_BUFFER_UI[deepBuffer].glow }} aria-hidden="true" />
      {DEEP_BUFFER_UI[deepBuffer].label}
    </span>
  ) : null;

  const chatNode = (
    <div className="flex items-center gap-2.5 flex-wrap">
      <button type="button" onClick={handleDownloadChatLog} data-testid="download-chat-btn" className={BTN}>
        <span className="max-md:hidden">DOWNLOAD&nbsp;</span>CHAT LOG
      </button>
      {chatLogMsg && <span role="status" className="font-mono text-[11px] text-[#4ADE80]">{chatLogMsg}</span>}
    </div>
  );

  return (
    <section data-testid="go-live-panel" className="flex flex-col gap-2 lg:flex-1 lg:min-h-0 text-[#F5F1E8]">
      {headerSlots?.status && deepNode && createPortal(deepNode, headerSlots.status)}
      {headerSlots?.actions && createPortal(chatNode, headerSlots.actions)}
      {!headerSlots && (
        <div className="flex items-center justify-end gap-3 flex-wrap">{deepNode}{chatNode}</div>
      )}

      {isLive && (
        <p className="hidden [@media(pointer:coarse)_and_(min-height:501px)]:block font-mono text-[12px] leading-relaxed text-[#FFC877]">
          Keep this tab open and the screen on while broadcasting.
        </p>
      )}

      {errorMsg && (
        <p role="alert" className="border border-[#FF8A84] bg-[rgba(217,43,37,.16)] px-3.5 py-2.5 font-sans text-[14px] font-semibold text-[#FF8A84] rounded-[5px]">
          {errorMsg}
        </p>
      )}

      {/* Walnut desk frame around the three columns. */}
      <div
        className="lg:flex-1 lg:min-h-0 flex rounded-[10px] p-1 md:px-[11px] md:py-[7px]"
        style={{ background: `${GRAIN},${WOOD}`, boxShadow: 'inset 0 0 0 1px #2A170B,0 8px 24px rgba(0,0,0,.45)' }}
      >
        <div
          className="flex-1 min-w-0 min-h-0 flex p-1 md:p-1.5 rounded-md"
          style={{ background: 'linear-gradient(180deg,#1F1C19,#171513)', boxShadow: 'inset 0 2px 8px rgba(0,0,0,.6)' }}
        >
          <div
            className={[
              'flex-1 min-w-0 min-h-0 grid gap-2.5 grid-cols-1 lg:grid-rows-[minmax(0,1fr)]',
              deckFocus ? '' : 'lg:[grid-template-columns:clamp(222px,16vw,290px)_minmax(0,1fr)_clamp(300px,22vw,350px)]',
            ].join(' ')}
          >
            {/* LEFT: input channel, file channel, fader bay */}
            <div className={`${deckFocus ? 'hidden' : 'flex'} order-2 lg:order-none flex-col gap-2.5 min-h-0 min-w-0 lg:overflow-y-auto`}>
              <Rack label="Channel 1" strip="#B08D57" tag="CH 1" title="AUDIO INPUT" className="shrink-0">
                {!isLive && <p className={HINT}>Microphone, or a virtual device from Traktor / Rekordbox.</p>}
                {!audioReady ? (
                  <button
                    type="button"
                    onClick={requestAudioAccess}
                    disabled={requestingAccess}
                    data-testid="enable-audio-btn"
                    className={BTN}
                  >
                    {requestingAccess ? 'REQUESTING...' : 'ENABLE AUDIO ACCESS'}
                  </button>
                ) : (
                  <select
                    value={selectedDeviceId}
                    onChange={(e) => setSelectedDeviceId(e.target.value)}
                    disabled={isLive || isBusy}
                    aria-label="Audio input device"
                    className={`${INPUT} w-full min-w-0`}
                  >
                    {devices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
                    ))}
                  </select>
                )}
                {audioReady && !isLive && (
                  <div className="flex flex-col gap-1.5">
                    <span className="font-mono text-[11px] tracking-[0.18em] text-[#C2BDB1]">INPUT LEVEL</span>
                    <PreviewMeter deviceId={selectedDeviceId} />
                  </div>
                )}
                {isLive && (deviceConnected || (audioReady && selectedDeviceId)) && (
                  <button
                    type="button"
                    onClick={handleToggleInput}
                    data-testid="toggle-input-btn"
                    className={`${BTN} ${deviceConnected ? '!border-[#FF8A84] !text-[#FF8A84]' : '!border-[#EDE5CF] !text-[#EDE5CF]'}`}
                  >
                    {deviceConnected ? 'DISCONNECT INPUT' : 'CONNECT INPUT'}
                  </button>
                )}
                {isLive && deviceConnected && (
                  <div className="flex flex-col gap-1.5">
                    <span className="font-mono text-[11px] tracking-[0.18em] text-[#C2BDB1]">INPUT LEVEL</span>
                    <LiveInputMeter getLevel={() => mixerRef.current?.sourceLevel(deviceSourceIdRef.current ?? '') ?? 0} />
                  </div>
                )}
                {isLive && audioReady && (
                  <div role="group" aria-label="Input volume" className="md:hidden flex items-center gap-2">
                    <span className={LABEL}>INPUT</span>
                    <TransportBtn onClick={() => handleTrackGainChange('device', stepGain(deviceGain, -0.1))} label="Input volume down">
                      <Minus className="w-4 h-4" aria-hidden="true" />
                    </TransportBtn>
                    <span className="w-11 text-center font-mono text-[12px] text-[#F5F1E8] tabular-nums">{Math.round(deviceGain * 100)}%</span>
                    <TransportBtn onClick={() => handleTrackGainChange('device', stepGain(deviceGain, 0.1))} label="Input volume up">
                      <Plus className="w-4 h-4" aria-hidden="true" />
                    </TransportBtn>
                  </div>
                )}
              </Rack>

              <Rack label="Channel 2" strip="#C9A66B" tag="CH 2" title="FILE DECK" className="shrink-0">
                {queue.length > 0 ? (
                  <label className="flex items-center gap-2.5 min-h-[30px] font-mono text-[11px] tracking-[0.1em] text-[#F5F1E8] whitespace-nowrap cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoMix}
                      onChange={(e) => setAutoMix(e.target.checked)}
                      className="w-4 h-4 accent-[#EDE5CF]"
                    />
                    AUTO-MIX (CROSSFADE)
                  </label>
                ) : (
                  <p className={HINT}>Add files to the deck to use this channel.</p>
                )}
              </Rack>

              {(audioReady || queue.length > 0) && (
                <Rack label="Fader bay" strip="#9A7B4F" className={`flex-1 min-h-[220px] overflow-hidden ${isLive ? 'max-md:hidden' : ''}`}>
                  <div className="flex-1 min-h-0 flex justify-around items-stretch">
                    {audioReady && (
                      <Fader
                        name="INPUT"
                        label="Audio input gain"
                        min={0} max={2} step={0.05}
                        value={deviceGain}
                        scale={GAIN_SCALE}
                        unity
                        display={`${Math.round(deviceGain * 100)}%`}
                        onChange={(v) => handleTrackGainChange('device', v)}
                      />
                    )}
                    {queue.length > 0 && (
                      <Fader
                        name="FILE"
                        label="FILE GAIN"
                        min={0} max={2} step={0.05}
                        value={fileGain}
                        scale={GAIN_SCALE}
                        unity
                        display={`${Math.round(fileGain * 100)}%`}
                        onChange={(v) => handleTrackGainChange('file', v)}
                      />
                    )}
                    {queue.length > 0 && autoMix && (
                      <Fader
                        name="FADE"
                        label="Crossfade seconds"
                        min={0} max={30} step={1}
                        value={crossfadeSec}
                        scale={FADE_SCALE}
                        amber
                        display={`${crossfadeSec}s`}
                        onChange={setCrossfadeSec}
                      />
                    )}
                  </div>
                </Rack>
              )}
            </div>

            {/* CENTRE: program dial + file deck */}
            <Rack label="Program" strip="#E8D3A0" className="order-1 lg:order-none max-md:overflow-x-clip">
              <div className={`shrink-0 rounded-[10px] ${deckFocus ? 'p-1' : 'p-2.5'}`} style={{ background: WOOD }}>
                <div
                  className={`relative flex flex-col border border-[#9A9DA5] rounded-md ${deckFocus ? 'gap-1 px-3 py-1.5' : 'gap-1.5 px-4 py-2.5'}`}
                  style={{ background: 'linear-gradient(180deg,#1E1C19,#121110)' }}
                >
                  {(['top-[5px] left-[5px]', 'top-[5px] right-[5px]', 'bottom-[5px] left-[5px]', 'bottom-[5px] right-[5px]'] as const).map((pos) => (
                    <span
                      key={pos}
                      aria-hidden="true"
                      className={`absolute w-2 h-2 rounded-full ${pos}`}
                      style={{ background: 'radial-gradient(circle at 35% 35%,#F1D9A0,#8A6A34)', boxShadow: '0 0 0 1px #2A1C0E' }}
                    />
                  ))}
                  {isLive && !deckFocus && <span className={`${LABEL} [@media(max-height:820px)]:hidden`}>WHAT&apos;S GOING OUT</span>}
                  <div
                    className="relative shrink-0 min-h-[34px] border-2 border-[#9A9DA5] rounded-md overflow-hidden px-[18px] pt-1.5 flex flex-col gap-0.5"
                    style={{ background: '#050403', boxShadow: 'inset 0 0 40px rgba(244,226,184,.10),inset 0 0 0 1px rgba(244,226,184,.15)' }}
                  >
                    <div className="shrink-0 min-h-[20px] pb-1 flex justify-between gap-3 items-baseline">
                      {isLive && currentTrackName ? (
                        <>
                          <span className="min-w-0 font-sans text-[15px] font-semibold text-[#F4E2B8] truncate" style={{ textShadow: '0 0 8px #F4E2B880' }}>
                            <span className="font-mono text-[10px] font-normal">NOW </span>
                            {currentTrackName}
                          </span>
                          {position.dur > 0 && (
                            <span className="shrink-0 font-mono text-[12px] text-[#F4E2B8] tabular-nums">
                              {formatClock(scrub ?? position.cur)} / -{formatClock(position.dur - (scrub ?? position.cur))}
                            </span>
                          )}
                        </>
                      ) : isLive ? (
                        <span className="font-mono text-[12px] text-[#F4E2B8]">Live input (mic / device)</span>
                      ) : (
                        <span aria-hidden="true" className={`w-full text-center font-mono text-[13px] tracking-[0.25em] ${statusTone}`}>{lampText}</span>
                      )}
                    </div>
                    {isLive && currentTrackName && position.dur > 0 && (
                      <>
                        {!deckFocus && (<>
                        <div aria-hidden="true" className="shrink-0 h-3 flex justify-between [@media(max-height:820px)]:hidden font-mono text-[10px] text-[#F4E2B8] opacity-75">
                          {Array.from({ length: 10 }, (_, i) => (
                            <span key={i}>{formatClock((position.dur * i) / 9)}</span>
                          ))}
                        </div>
                        <div aria-hidden="true" className="shrink-0 h-2 flex justify-between items-start opacity-55 [@media(max-height:820px)]:hidden">
                          {Array.from({ length: 37 }, (_, i) => (
                            <span key={i} className={`w-px bg-[#F4E2B8] ${i % 4 === 0 ? 'h-2' : 'h-1'}`} />
                          ))}
                        </div>
                        </>)}
                        {/* Scrub bar. Native range input, so drag / touch / arrows / Home / End and the
                            slider role all come for free. The seek commits on release (see `scrub`). */}
                        <div className="-mx-1.5 -mt-1">
                          <input
                            type="range"
                            min={0}
                            max={Math.floor(position.dur)}
                            step={1}
                            value={Math.floor(scrub ?? position.cur)}
                            onChange={(e) => setScrub(Number(e.target.value))}
                            onPointerUp={commitScrub}
                            onKeyUp={commitScrub}
                            onBlur={commitScrub}
                            className="dialseek w-full m-0"
                            aria-label="Seek within track"
                            aria-valuetext={formatClock(scrub ?? position.cur)}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {deckFocus && !isLive && (
                    <p className={`${HINT} text-center`}>Deck focus: input, tuning and faders are folded away. COLLAPSE brings them back.</p>
                  )}
                  {/* Transport: rendered for the whole broadcast, NOT only while the queue has
                      tracks — REMOVE ALL used to delete the only PAUSE button from the page, which
                      left the host with no way to stop the deck short of ending the show. */}
                  {isLive && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="flex items-center gap-1.5 flex-nowrap max-md:flex-wrap" role="group" aria-label="Playback controls">
                        <span className="flex items-center gap-1.5">
                        <TransportBtn onClick={handleDeckPrev} label="Previous track" disabled={queue.length === 0}>
                          <SkipBack className="w-[15px] h-[15px]" aria-hidden="true" />
                        </TransportBtn>
                        <TransportBtn onClick={handleDeckPlayPause} label={filePlaying ? 'Pause' : 'Play'} disabled={queue.length === 0 && !filePlaying}>
                          {filePlaying ? <Pause className="w-[15px] h-[15px]" aria-hidden="true" /> : <Play className="w-[15px] h-[15px]" aria-hidden="true" />}
                        </TransportBtn>
                        <TransportBtn onClick={handleDeckNext} label="Next track" disabled={queue.length === 0}>
                          <SkipForward className="w-[15px] h-[15px]" aria-hidden="true" />
                        </TransportBtn>
                        </span>
                        <span aria-hidden="true" className="w-2 max-md:hidden" />
                        <span className="flex items-center gap-1.5">
                        <TransportBtn onClick={() => handleSeek(-30)} label="Back 30 seconds" disabled={queue.length === 0}>
                          <Rewind className="w-4 h-4" aria-hidden="true" />
                          <span className="font-mono text-[11px]">30</span>
                        </TransportBtn>
                        <TransportBtn onClick={() => handleSeek(30)} label="Forward 30 seconds" disabled={queue.length === 0}>
                          <FastForward className="w-4 h-4" aria-hidden="true" />
                          <span className="font-mono text-[11px]">30</span>
                        </TransportBtn>
                        </span>
                      </div>
                      <span className={`${LABEL} [@media(max-height:820px)]:hidden`}>SHOW TO LISTENERS</span>
                      <div className={SEGS} role="group" aria-label="Now playing visibility">
                        {([['OFF', 'off'], ['ALWAYS', 'always'], ['PEEK', 'peek']] as const).map(([label, val]) => (
                          <button key={val} type="button" onClick={() => handleNpMode(val)} aria-pressed={npMode === val} className={segBtn(npMode === val)}>
                            {label}
                          </button>
                        ))}
                      </div>
                      {!showsTitleOnly && (
                        <span className={`${HINT} [@media(max-height:820px)]:hidden`}>
                          {npMode === 'peek' ? 'Pops in 30s each minute + on track change.' : npMode === 'off' ? 'Hidden from listeners.' : 'Always visible to listeners.'}
                        </span>
                      )}
                      {/* Two short lines in the NEXT readout's place, so a short laptop loses no track row.
                          Phones (either way up) have no room for the title in the pinned bar, so there this
                          row always shows and carries the EDIT button. */}
                      <div className={`flex items-center gap-2 grow basis-0 min-w-[9rem] max-md:basis-full ${showsTitleOnly ? '' : 'md:hidden [@media(max-height:500px)]:!flex'}`}>
                        <span role="status" className={`flex-1 min-w-0 font-sans text-[12px] leading-[1.25] ${showsTitleOnly ? 'text-[#FFC877]' : 'text-[#F5F1E8]'}`}>
                          <span className={`block ${showsTitleOnly ? '' : 'text-[#C2BDB1]'}`}>{showsTitleOnly ? 'No file playing.' : 'TITLE ON AIR'}</span>
                          <span className="block truncate" title={title || 'LIVE DJ'}>{showsTitleOnly && 'Listeners see: '}{title || 'LIVE DJ'}</span>
                        </span>
                        <button type="button" aria-label="Edit title" onClick={openTitleEditor} className={`${BTN} shrink-0 [@media(pointer:coarse)]:min-w-[44px] md:hidden [@media(max-height:500px)]:!inline-flex`}>EDIT</button>
                      </div>
                      {nextTrack && !showsTitleOnly && (
                        <span className="ml-auto grow basis-0 min-w-[6rem] font-mono text-[12px] text-[#C2BDB1] truncate">
                          NEXT <span className="text-[#F5F1E8]">{nextTrack.name}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div aria-hidden="true" className="shrink-0 h-px bg-[#9A9DA5]" />

              <div className="flex-1 min-h-0 flex flex-col gap-2">
                <div className="shrink-0 flex items-center flex-wrap gap-x-1.5 gap-y-1">
                  <span className="font-mono text-[11px] tracking-[0.16em] font-bold text-[#F5F1E8] whitespace-nowrap">
                    FILE DECK {queue.length > 0 && `(${queue.length})`}
                    {queueTotalSec > 0 && (
                      <span className="font-normal text-[#C2BDB1] tabular-nums"> · TOTAL {queueTotalPartial ? '~' : ''}{formatSetClock(queueTotalSec)}</span>
                    )}
                  </span>
                  {queue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPlaylistExpanded((v) => !v)}
                      aria-expanded={deckFocus}
                      title={deckFocus ? 'Bring back input, faders and tuning' : 'Fold input, faders and tuning away so the deck gets the whole desk'}
                      className={`${TOOL} !border-[#EDE5CF] !text-[#EDE5CF]`}
                    >
                      {deckFocus ? 'COLLAPSE' : 'EXPAND'}
                    </button>
                  )}
                  <span className="ml-auto flex flex-wrap justify-end gap-1.5 max-md:w-full max-md:grid max-md:grid-cols-3 max-md:gap-2">
                  {queue.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleRepeat}
                      aria-label={repeatAll ? 'Repeat all: on' : 'Repeat all: off'}
                      aria-pressed={repeatAll}
                      className={`${TOOL} ${repeatAll ? '!bg-[#EDE5CF] !text-[#17140E] !border-[#EDE5CF] font-bold' : ''}`}
                    >
                      REPEAT
                    </button>
                  )}
                  {fading ? (
                    <span
                      role="status"
                      data-testid="fade-lock"
                      title="Shuffle, remove, reorder, NEXT and CLEAR PLAYED come back when the fade ends"
                      className="inline-flex items-center max-md:col-span-3 max-md:justify-center min-h-[28px] [@media(pointer:coarse)]:min-h-[44px] px-2 border border-[#FF9F1C] rounded-[5px] bg-[rgba(255,159,28,.13)] text-[#FFC877] font-mono text-[10px] tracking-[0.06em] whitespace-nowrap"
                    >
                      CROSSFADING · EDITS LOCKED
                    </span>
                  ) : queue.length > 0 && (
                    <>
                      <button type="button" onClick={handleShuffle} disabled={queue.length < 2} className={TOOL}>
                        SHUFFLE
                      </button>
                      <button
                        type="button"
                        onClick={handleClearPlayed}
                        disabled={playedCount === 0}
                        title={playedCount ? `Remove the ${playedCount} tracks above the one playing` : 'No played tracks to remove'}
                        className={`${TOOL} max-md:whitespace-normal`}
                      >
                        CLEAR PLAYED{playedCount > 0 && ` (${playedCount})`}
                      </button>
                      <button type="button" onClick={handleClearAll} disabled={queue.length === 0} className={TOOL}>
                        REMOVE ALL
                      </button>
                    </>
                  )}
                  {fileInput('ADD FILES', false, `${TOOL} ${queue.length === 0 ? 'hidden' : `md:hidden lg:inline-flex ${deckFocus ? '' : 'xl:hidden'}`}`)}
                  {fileInput('ADD FOLDER', true, `${TOOL} ${queue.length === 0 ? 'hidden' : `md:hidden lg:inline-flex ${deckFocus ? '' : 'xl:hidden'}`}`)}
                  </span>
                </div>

                <div
                  data-testid="deck-drop"
                  onDragOver={handleDeckDragOver}
                  onDragLeave={() => setDropActive(false)}
                  onDrop={(e) => { void handleDeckDrop(e); }}
                  className="flex-1 min-h-0 flex flex-col gap-2"
                >
                  {queue.length > 0 ? (
                    <div className="flex-1 min-h-[152px] min-w-0 flex gap-3">
                      <div className="flex-1 min-w-0 min-h-0 overflow-y-auto max-h-[60vh] lg:max-h-none max-md:max-h-none max-md:overflow-visible [scrollbar-gutter:stable]">
                        <div aria-hidden="true" className={`sticky top-0 z-[1] ${deckFocus ? 'lg:hidden' : ''} max-md:hidden flex items-center gap-1.5 h-5 pl-1 pr-0.5 bg-[#2A2723] border-b border-[#8E8574] font-mono text-[10px] tracking-[0.04em] text-[#C2BDB1] whitespace-nowrap`}>
                          <span className="w-2.5 shrink-0 [@media(pointer:coarse)]:hidden" />
                          <span className="w-7 shrink-0 text-center [@media(pointer:coarse)]:hidden">#</span>
                          <span className="flex-1 min-w-0 pl-1">TRACK</span>
                          <span className="w-14 shrink-0 text-right" title="Estimated start times">AIRS AT</span>
                          <span className="w-11 shrink-0 text-right">LENGTH</span>
                          <span className="w-[26px] shrink-0 [@media(pointer:coarse)]:hidden" />
                        </div>
                        <ul aria-label="Playlist" className={`list-none m-0 p-0 ${deckFocus ? 'lg:[columns:4_340px] lg:[column-gap:24px] lg:[column-rule:1px_solid_rgba(142,133,116,.5)]' : ''}`}>
                          {phoneHiddenAbove > 0 && (
                            <li className="md:hidden">
                              <PhoneCountLine n={phoneHiddenAbove} what="played above" total={queue.length} up onClick={() => setPlaylistExpanded(true)} />
                            </li>
                          )}
                          {queue.map((t, i) => {
                            const isCurrent = t.id === currentTrackId;
                            const played = curIdx >= 0 && i < curIdx;
                            const at = setTimes.startAt[i];
                            const airs = played ? 'PLAYED' : at === null || at === undefined ? '--:--' : `~${formatClockTime(at, nowMs)}`;
                            const canCue = !fading && i > Math.max(curIdx, 0) + 1;
                            const len = durations[t.id] ? formatSetClock(durations[t.id]) : '--:--';
                            const selected = selectedId === t.id;
                            const onAir = isCurrent && (isLive || status === 'error');
                            return (
                              <li
                                key={t.id}
                                draggable={!fading}
                                onDragStart={() => { dragSrcIdx.current = i; }}
                                onDragOver={(e) => { e.preventDefault(); setDragOverIdx(i); }}
                                onDrop={() => {
                                  if (dragSrcIdx.current !== null) handleMoveTrack(dragSrcIdx.current, i);
                                  dragSrcIdx.current = null;
                                  setDragOverIdx(null);
                                }}
                                onDragEnd={() => { dragSrcIdx.current = null; setDragOverIdx(null); }}
                                className={[
                                  phoneRowHidden(i, t.id) ? 'max-md:hidden' : '',
                                  'group relative break-inside-avoid flex items-center gap-1.5 h-[30px] max-md:h-auto max-md:min-h-[30px] max-md:flex-wrap [@media(pointer:coarse)]:h-auto [@media(pointer:coarse)]:min-h-[44px] pl-1 pr-0.5 border-b border-white/[0.06] min-w-0',
                                  isCurrent ? 'bg-[#46474C] rounded-[5px]' : '',
                                  selected ? 'bg-[#A8D8EA]/[0.10] shadow-[inset_2px_0_0_#A8D8EA]' : '',
                                  dragOverIdx === i && dragSrcIdx.current !== i ? 'border-t-2 border-t-[#EDE5CF]' : '',
                                ].join(' ')}
                              >
                                <GripVertical className="w-2.5 h-3 shrink-0 text-[#C2BDB1] cursor-grab [@media(pointer:coarse)]:hidden" aria-hidden="true" />
                                <button
                                  type="button"
                                  onClick={() => handleJumpTo(t.id)}
                                  data-track-row={t.id}
                                  aria-current={isCurrent ? 'true' : undefined}
                                  aria-label={`Play ${t.name}`}
                                  title="Play this track now"
                                  className="group/play w-7 h-[30px] shrink-0 flex items-center justify-center rounded font-mono text-[10px] text-[#C2BDB1] tabular-nums bg-transparent hover:bg-[#EDE5CF] hover:text-[#17140E] [@media(pointer:coarse)]:hidden"
                                >
                                  {isCurrent && filePlaying ? (
                                    <>
                                      <Volume2 className="w-3 h-3 text-[#F4E2B8] [@media(hover:hover)]:group-hover/play:hidden" aria-hidden="true" />
                                      <Play className="hidden [@media(hover:hover)]:group-hover/play:block w-3 h-3 fill-current" aria-hidden="true" />
                                    </>
                                  ) : (
                                    <>
                                      <span className="group-hover/play:hidden [@media(pointer:coarse)]:hidden">{String(i + 1).padStart(2, '0')}</span>
                                      <Play className="hidden group-hover/play:block [@media(pointer:coarse)]:block w-3 h-3 fill-current" aria-hidden="true" />
                                    </>
                                  )}
                                </button>
                                <span aria-hidden="true" className="hidden [@media(pointer:coarse)]:block w-6 shrink-0 text-center font-mono text-[10px] text-[#C2BDB1] tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                                <button
                                  type="button"
                                  onClick={() => setSelectedId((s) => (s === t.id ? null : t.id))}
                                  data-track-name={t.id}
                                  aria-pressed={selected}
                                  title="Show details (does not play)"
                                  className={[
                                    'flex-1 min-w-0 flex items-center max-md:flex-col max-md:items-stretch max-md:justify-center min-h-7 [@media(pointer:coarse)]:min-h-11 px-1 text-left font-sans text-[13px] bg-transparent rounded cursor-pointer hover:bg-white/[0.06]',
                                    isCurrent ? 'text-[#F5F1E8] font-semibold' : played ? 'text-[#C2BDB1]' : 'text-[#DCD7CC]',
                                  ].join(' ')}
                                >
                                  <span className={`truncate max-md:whitespace-normal max-md:break-words max-md:leading-tight max-md:pt-1 ${selected ? '' : 'max-md:line-clamp-2'}`} title={t.name}>{t.name}</span>
                                  <span data-testid="row-meta" aria-hidden="true" className="md:hidden pb-1 font-mono text-[11px] text-[#C2BDB1] tabular-nums">{`${airs} · ${len}`}</span>
                                </button>
                                {canCue && (
                                  <button
                                    type="button"
                                    onClick={() => handleCueNext(t.id)}
                                    aria-label={`Play ${t.name} next`}
                                    title="Play next (the latest NEXT pick plays first)"
                                    className={`absolute right-[160px] max-md:right-[34px] top-1/2 -translate-y-1/2 h-[22px] px-[7px] bg-[#38393E] border border-[#9A9DA5] text-[#EDE5CF] font-mono text-[10px] tracking-[0.08em] rounded whitespace-nowrap shadow-[0_0_0_4px_#24211E] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:!bg-[#EDE5CF] hover:!text-[#17140E] transition-opacity [@media(pointer:coarse)]:hidden`}
                                  >
                                    NEXT
                                  </button>
                                )}
                                <span
                                  data-testid="airs-at"
                                  title={played ? 'Already played' : at == null ? 'Start time unknown' : 'Estimated start time'}
                                  className={`w-14 shrink-0 max-md:hidden text-right font-mono tabular-nums ${played ? 'text-[10px] text-[#B4AB9A]' : isCurrent ? 'text-[11px] text-[#F4E2B8]' : at == null ? 'text-[11px] text-[#C2BDB1]' : 'text-[11px] text-[#A8D8EA]'}`}
                                >
                                  {airs}
                                </span>
                                <span className="w-11 shrink-0 max-md:hidden text-right font-mono text-[11px] text-[#C2BDB1] tabular-nums">
                                  {len}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveTrack(t.id)}
                                  disabled={fading}
                                  title="Remove"
                                  aria-label={`Remove ${t.name}`}
                                  className="shrink-0 w-[26px] h-[26px] [@media(pointer:coarse)]:hidden p-0 bg-transparent border-0 text-[#C2BDB1] font-mono text-[13px] leading-none hover:enabled:text-[#FF8A84] disabled:opacity-30 disabled:cursor-not-allowed"
                                >
                                  &#10005;
                                </button>
                                {selected && (
                                  // Touch rows carry no play / NEXT / remove buttons: a thumb scrolling the list must never
                                  // cut or silence the show. A tapped name opens this line instead. Mouse users keep the row buttons.
                                  <div data-testid="row-actions" className="basis-full [@media(pointer:fine)]:hidden flex flex-col gap-2 pl-1 pb-2">
                                    <div className="flex flex-wrap gap-2">
                                      {!onAir && (
                                        <button type="button" onClick={() => { setSelectedId(null); handleJumpTo(t.id); }} aria-label={`Play ${t.name} now`} className={`${ACTBTN} text-[#F5F1E8]`}>PLAY NOW</button>
                                      )}
                                      {canCue && (
                                        <button type="button" onClick={() => handleCueNext(t.id)} aria-label={`Cue ${t.name} to play next`} className={`${ACTBTN} text-[#F5F1E8]`}>PLAY NEXT</button>
                                      )}
                                      {!onAir && (
                                        <button type="button" onClick={() => handleRemoveTrack(t.id)} disabled={fading} aria-label={`Remove ${t.name} from the set`} className={`${ACTBTN} ml-auto text-[#FF8A84] disabled:opacity-30`}>REMOVE</button>
                                      )}
                                    </div>
                                    {(metaTags.artist || metaTags.album || metaTags.year) && (
                                      <p className="m-0 font-sans text-[12px] text-[#DCD7CC]">
                                        {[metaTags.artist, metaTags.album, metaTags.year].filter(Boolean).join(' · ')}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </li>
                            );
                          })}
                          {phoneHiddenBelow > 0 && (
                            <li className="md:hidden">
                              <PhoneCountLine n={phoneHiddenBelow} what="more below" total={queue.length} onClick={() => setPlaylistExpanded(true)} />
                            </li>
                          )}
                        </ul>
                      </div>

                      <div className={`hidden md:flex ${deckFocus ? 'lg:hidden' : 'lg:hidden xl:flex'} flex-col gap-2.5 w-[200px] xl:w-[260px] shrink-0 min-h-0`}>
                        {metaTrack && (
                          <section aria-label="Track info" className="shrink min-h-0 overflow-hidden flex flex-col gap-2 p-2.5 bg-[#141518] border border-[#8E8574] rounded-md">
                            <div className="shrink-0 flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] tracking-[0.16em] font-bold text-[#F4E2B8]">{metaHead}</span>
                              <span className="font-mono text-[10px] text-[#C2BDB1] tabular-nums">
                                {durations[metaTrack.id] ? formatSetClock(durations[metaTrack.id]) : '--:--'}
                              </span>
                            </div>
                            <div
                              className="shrink min-h-0 self-center w-full max-w-[240px] aspect-square [@media(max-height:820px)]:hidden rounded border border-[#8E8574] overflow-hidden flex items-center justify-center"
                              style={{ background: 'radial-gradient(circle,#3A1A5C,#140B26 55%,#05040A)', boxShadow: '0 6px 18px rgba(0,0,0,.45)' }}
                            >
                              {metaArt ? (
                                <img src={metaArt} alt={`Cover art for ${metaTrack.name}`} className="w-full h-full object-cover" />
                              ) : (
                                <Disc3
                                  className={`w-1/3 h-1/3 text-[#F4E2B8] ${metaIsCurrent && filePlaying ? 'animate-spin' : ''}`}
                                  aria-hidden="true"
                                  strokeWidth={1.2}
                                  style={{ animationDuration: '3s' }}
                                />
                              )}
                            </div>
                            <dl data-testid="now-tags" className="shrink-0 min-w-0 m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 items-baseline">
                              <dt className={META_DT}>TITLE</dt>
                              <dd className="m-0 font-sans text-[13px] font-semibold text-[#F5F1E8] truncate" title={metaTrack.name}>{metaTrack.name}</dd>
                              {metaTags.artist && (<><dt className={META_DT}>ARTIST</dt><dd className={META_DD}>{metaTags.artist}</dd></>)}
                              {metaTags.album && (<><dt className={META_DT}>ALBUM</dt><dd className={META_DD}>{metaTags.album}</dd></>)}
                              {metaTags.year && (<><dt className={META_DT}>YEAR</dt><dd className={META_DD}>{metaTags.year}</dd></>)}
                              <dt className={META_DT}>FILE</dt>
                              <dd className="m-0 font-mono text-[11px] text-[#DCD7CC] truncate">{describeFile(metaTrack.file)}</dd>
                            </dl>
                          </section>
                        )}
                        <div
                          className={[
                            'flex-1 min-h-[88px] flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-md border-2 text-center transition-colors',
                            dropActive ? 'border-solid border-[#F4E2B8] bg-[rgba(244,226,184,.08)] text-[#F4E2B8]' : 'border-dashed border-[rgba(194,189,177,.45)] bg-black/[0.12] text-[#C2BDB1]',
                            addLocked ? 'opacity-45' : '',
                          ].join(' ')}
                          title="Drop audio files or a folder here, or use FILES / FOLDER. Added to the end of the set. Files stay on this device."
                        >
                          <Upload className="shrink-0 w-5 h-5 [@media(max-height:820px)]:hidden" aria-hidden="true" strokeWidth={1.8} />
                          <span className="font-mono text-[11px] tracking-[0.1em] font-bold">
                            {isLive ? 'DROP AUDIO HERE' : 'DROP AUDIO FILES OR A FOLDER HERE'}
                          </span>
                          {!isLive && <span className="font-sans text-[11px] text-[#C2BDB1]">added to the end · files stay on this device</span>}
                          <span className="flex gap-1.5 flex-wrap justify-center">
                            {fileInput('FILES', false, DBTN)}
                            {fileInput('FOLDER', true, DBTN)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className={`${HINT} shrink-0`}>Add audio files to build a set, or broadcast a live input only.</p>
                      <div
                        className={[
                          'flex-1 min-h-[140px] flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-md border-2 text-center transition-colors',
                          dropActive ? 'border-solid border-[#F4E2B8] bg-[rgba(244,226,184,.08)] text-[#F4E2B8]' : 'border-dashed border-[rgba(194,189,177,.45)] bg-black/[0.12] text-[#C2BDB1]',
                          addLocked ? 'opacity-45' : '',
                        ].join(' ')}
                      >
                        <Upload className="w-5 h-5" aria-hidden="true" strokeWidth={1.8} />
                        <span className="hidden md:block font-mono text-[11px] tracking-[0.14em] font-bold">DROP AUDIO FILES OR A FOLDER HERE</span>
                        <span className="font-sans text-[11px] text-[#C2BDB1]">Plays from your device. Nothing is uploaded.</span>
                        <span className="flex gap-1.5 flex-wrap justify-center">
                          {fileInput('FILES', false, DBTN)}
                          {fileInput('FOLDER', true, DBTN)}
                        </span>
                      </div>
                    </>
                  )}
                  {queue.length > 0 && (
                    <p className="md:hidden font-sans text-[11px] text-[#C2BDB1]">Plays from your device. Nothing is uploaded.</p>
                  )}
                  {setLine && (
                    <p data-testid="set-line" className="shrink-0 m-0 flex items-center gap-2 px-2 py-1.5 bg-[#141518] border border-[#8E8574] rounded font-mono text-[11px] tracking-[0.08em] text-[#F5F1E8] tabular-nums truncate max-md:items-start">
                      <span className="shrink-0 text-[#A8D8EA]">SET</span><span className="min-w-0 truncate max-md:whitespace-normal">{setLine}</span>
                    </p>
                  )}
                </div>
              </div>
            </Rack>

            {/* RIGHT: broadcast tuning */}
            <Rack
              label="Processor"
              strip="#8C6E44"
              tag="PROC"
              title="BROADCAST TUNING"
              className={`${deckFocus ? '!hidden' : ''} order-3 lg:order-none lg:overflow-y-auto`}
            >
              <label className="flex items-center gap-2.5 min-h-[30px] font-mono text-[11px] tracking-[0.1em] text-[#F5F1E8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPilot}
                  onChange={(e) => handleAutoPilot(e.target.checked)}
                  className="w-4 h-4 accent-[#EDE5CF]"
                />
                <span className="flex flex-col gap-0.5 whitespace-nowrap">
                  AUTO-PILOT
                  <span className="font-sans text-[12px] tracking-normal text-[#C2BDB1]">(auto-tunes quality to your line)</span>
                </span>
              </label>
              {autoPilot && (
                <p className={`${HINT} [@media(max-height:700px)]:hidden`}>
                  Continuously tunes the bitrate to your connection while you broadcast, in real time.
                  No need to stop and restart. You see it move in the readout below when live.
                </p>
              )}

              <div className={`flex flex-col gap-1.5 ${autoPilot ? '[&>[role=group]]:opacity-40 pointer-events-none select-none' : ''}`}>
                <span className={LABEL}>
                  QUALITY {autoPilot && <span className="tracking-normal">(managed by AUTO-PILOT)</span>}
                </span>
                <div className={SEGS} role="group" aria-label="Audio quality">
                  {(['stable', 'balanced', 'hq'] as QualityKey[]).map((k) => (
                    <button key={k} type="button" onClick={() => handleQualityChange(k)} aria-pressed={quality === k} className={segBtn(quality === k)}>
                      {QUALITY_LABELS[k]}
                    </button>
                  ))}
                </div>
                {!autoPilot && isLive && <span className={HINT}>Applies live. No restart needed.</span>}
                <span className={LABEL}>CHANNELS</span>
                <div className={SEGS} role="group" aria-label="Channels">
                  {([['STEREO', true], ['MONO', false]] as const).map(([label, val]) => (
                    <button key={label} type="button" onClick={() => setStereoMode(val)} aria-pressed={stereoMode === val} className={segBtn(stereoMode === val)}>
                      {label}
                    </button>
                  ))}
                </div>
                {isLive && (
                  <span className={HINT}>Switching stereo / mono takes effect on your next GO LIVE only. Bitrate adapts live.</span>
                )}
              </div>

              {/* Listener buffer — always available; the main anti-cut lever */}
              <label className="flex flex-col gap-1">
                <span className={LABEL}>LISTENER BUFFER {bufferSec.toFixed(1)}s</span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={0.1}
                  value={bufferSec}
                  onChange={(e) => handleBufferChange(Number(e.target.value))}
                  className="w-full h-6 accent-[#EDE5CF] [@media(pointer:coarse)]:h-11"
                  aria-label="Listener buffer seconds"
                />
                <span className={`${HINT} [@media(max-height:700px)]:hidden`}>
                  Higher = fewer cuts but more delay (and occasional speed-up "warp" on bursts).
                  Lower = tighter timing but more risk of cuts. Tune to taste.
                </span>
              </label>

              {/* Persist buffer + crossfade as the opening defaults for future broadcasts. */}
              <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
                <button type="button" onClick={handleSaveDefaults} disabled={!defaultsDirty} data-testid="save-defaults-btn" className={BTN}>
                  SAVE AS MY DEFAULT
                </button>
                <span className={HINT}>
                  {defaultsDirty
                    ? 'Save current values as the default for future broadcasts.'
                    : `Default: ${savedPrefs.bufferSec.toFixed(1)}s buffer, ${savedPrefs.crossfadeSec === 0 ? 'gapless' : `${savedPrefs.crossfadeSec}s fade`}.`}
                </span>
              </div>
            </Rack>
          </div>
        </div>
      </div>

      {/* Broadcast bar: lamp, live readout or title, and the one primary action. Pinned to the
          bottom so GO LIVE / END is always in reach. */}
      <div
        className="sticky bottom-0 z-10 shrink-0 flex flex-col rounded-[5px] border border-[#8E8574] border-x-[6px] md:border-x-[14px] border-x-[#4E301B] pb-[env(safe-area-inset-bottom)]"
        style={{ background: 'linear-gradient(180deg,#34302B,#26231F)', boxShadow: '0 -6px 20px rgba(0,0,0,.35)' }}
      >
        <div className={`grid grid-cols-1 ${editingTitle ? 'md:[grid-template-columns:minmax(0,1fr)_clamp(230px,18vw,280px)] lg:[grid-template-columns:clamp(190px,15vw,240px)_minmax(0,1fr)_clamp(230px,18vw,280px)]' : 'md:[grid-template-columns:clamp(190px,15vw,240px)_minmax(0,1fr)_clamp(230px,18vw,280px)]'} gap-3 md:gap-[clamp(14px,1.6vw,26px)] items-center px-2.5 py-2 md:px-3`}>
          <div aria-hidden="true" className={`hidden ${editingTitle ? 'lg:flex' : 'md:flex'} flex-col justify-center gap-1 w-full min-h-[46px] px-3.5 py-1.5 rounded-sm ${LAMP[lampKind]}`} style={lampKind === 'err' ? { background: 'repeating-linear-gradient(135deg,rgba(217,43,37,.16) 0 10px,transparent 10px 20px)' } : undefined}>
            <span className="flex items-center gap-3 font-display font-bold text-[18px] tracking-[0.18em]">
              <span className={`inline-block w-2.5 h-2.5 rounded-full bg-current ${isLive ? 'animate-pulse' : 'opacity-60'}`} />
              {lampText}
            </span>
            {lampSub && <span className="font-mono text-[10px] tracking-[0.14em]">{lampSub}</span>}
          </div>

          <div className="min-w-0">
            {confirmEnd ? (
              <div role="alertdialog" aria-labelledby="end-q" className="flex items-center flex-wrap gap-3.5 border-2 border-[#FF8A84] bg-[rgba(217,43,37,.16)] px-3 py-1.5 rounded-[5px]">
                <button
                  type="button"
                  onClick={() => { setConfirmEnd(false); void handleEnd(); }}
                  data-testid="end-confirm-btn"
                  className="min-h-[40px] [@media(pointer:coarse)]:min-h-[44px] px-3.5 flex items-center gap-2 bg-[#0B0B0E] text-[#FF8A84] border-2 border-[#FF8A84] font-display text-[14px] font-bold tracking-[0.08em] whitespace-nowrap rounded-[5px]"
                >
                  <Square className="w-[18px] h-[18px] fill-current" aria-hidden="true" />
                  YES, END BROADCAST
                </button>
                <p id="end-q" className="m-0 font-sans text-[14px] leading-[1.4] text-[#F5F1E8]">
                  <b>End the broadcast for all listeners?</b>
                  <br />
                  <span className="text-[13px] text-[#DCD7CC]">Nothing has ended yet. The show stays on air until you confirm.</span>
                </p>
              </div>
            ) : editingTitle ? (
              <form
                onSubmit={(e) => { e.preventDefault(); void saveAirTitle(titleDraft ?? ''); }}
                onKeyDown={(e) => { if (e.key === 'Escape' && !titleSaving) setTitleDraft(null); }}
                className="flex flex-col gap-1.5"
              >
                <div className="flex items-center flex-wrap gap-2">
                  <div className="flex-1 min-w-[15rem] flex items-center gap-2">
                    <label htmlFor="air-title-input" className={`${LABEL} shrink-0 sr-only 2xl:not-sr-only`}>TITLE ON AIR</label>
                    <input
                      id="air-title-input"
                      type="text"
                      autoFocus
                      enterKeyHint="done"
                      maxLength={TITLE_MAX}
                      value={titleDraft ?? ''}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      placeholder="LIVE DJ"
                      disabled={titleSaving}
                      className={`${INPUT} flex-1 min-w-0`}
                    />
                    <button type="submit" disabled={titleSaving} className={`${BTN} shrink-0 !bg-[#EDE5CF] !text-[#17140E] font-bold`}>{titleSaving ? 'SAVING...' : 'SAVE'}</button>
                  </div>
                  <div className="flex items-center gap-2 min-w-0 max-md:w-full">
                    <button type="button" disabled={titleSaving} onClick={() => setTitleDraft(null)} className={`${BTN} shrink-0`}>CANCEL</button>
                    {/* Fills the field; only SAVE puts a title on air. */}
                    {suggestedTitle && suggestedTitle.title !== titleDraft && (
                      <button type="button" disabled={titleSaving} onClick={() => setTitleDraft(suggestedTitle.title)} title={`${suggestedTitle.title} · ${suggestedTitle.when}`} className={`${BTN} min-w-0 max-md:flex-1`}>
                        <span className="truncate max-w-[16rem]">USE SCHEDULED: {suggestedTitle.title}</span>
                      </button>
                    )}
                  </div>
                </div>
                {titleError && <p role="alert" className="m-0 font-sans text-[12px] text-[#FF8A84]">{titleError}</p>}
              </form>
            ) : isLive ? (
              <div className="flex flex-col max-md:flex-row max-md:items-center gap-1.5 max-md:gap-3">
                <div className="max-md:hidden flex items-baseline justify-between gap-x-2.5 flex-wrap">
                  <span className="[@media(max-height:820px)]:hidden font-mono text-[11px] tracking-[0.18em] text-[#C2BDB1]">OUTPUT LEVEL</span>
                </div>
                <div className="max-md:flex-1 max-md:min-w-[56px]">
                  <LevelMeter getAnalysis={() => mixerRef.current?.analysis ?? null} />
                </div>
                <div className="flex items-center flex-wrap [@media(max-height:500px)]:flex-nowrap gap-x-[18px] gap-y-1 font-mono text-[12px] text-[#C2BDB1]">
                  <span className="flex items-center gap-1">
                    LISTENERS:{' '}
                    <motion.span
                      key={listenerCount}
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className="text-[#F5F1E8]"
                    >
                      {listenerCount}
                    </motion.span>
                  </span>
                  <span className="flex items-center gap-1 tabular-nums whitespace-nowrap">
                    {(() => {
                      const bars = currentBitrate && activeCeiling
                        ? Math.max(0, Math.min(5, Math.round((currentBitrate / activeCeiling) * 5)))
                        : 0;
                      return (
                        <svg width="18" height="12" viewBox="0 0 18 12" className="inline-block mr-1 align-middle" aria-hidden="true">
                          {[0, 1, 2, 3, 4].map((i) => (
                            <rect key={i} x={i * 4} y={12 - (i + 1) * 2} width={3} height={(i + 1) * 2} rx={0.5} fill={i < bars ? '#EDE5CF' : 'rgba(194,189,177,.2)'} />
                          ))}
                        </svg>
                      );
                    })()}
                    {autoPilot && <span className="text-[#EDE5CF]">AUTO </span>}
                    <span className="text-[#F5F1E8]">{currentBitrate ? `${currentBitrate} kbps` : '-- kbps'}</span>
                    {isBitrateAdapting(currentBitrate, activeCeiling) && <span className="text-[#FF9F1C]"> (adapting)</span>}
                    {broadcastLoss > 0 && (
                      <span className={broadcastLoss > 0.05 ? 'text-[#FF8A84]' : 'text-[#FF9F1C]'}>
                        {' '}{(broadcastLoss * 100).toFixed(1)}% loss
                      </span>
                    )}
                  </span>
                  <span className="max-md:hidden min-w-0 flex items-center gap-2">
                    <span className="min-w-0 truncate" title={title || 'LIVE DJ'}>
                      TITLE <span data-testid="air-title" className="text-[#F5F1E8]">{title || 'LIVE DJ'}</span>
                    </span>
                    <button type="button" aria-label="Edit title" onClick={openTitleEditor} className={`${TOOL} shrink-0 [@media(pointer:coarse)]:min-w-[44px] [@media(max-height:500px)]:hidden`}>EDIT</button>
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {orphanedLive && (
                  <div role="alert" className="flex items-center flex-wrap gap-3 border-2 border-dashed border-[#FF9F1C] bg-[rgba(255,159,28,.13)] px-3 py-2 rounded-[5px]">
                    <p className="m-0 flex-1 min-w-[14rem] font-sans text-[12px] leading-[1.4] text-[#FFC877]">
                      This station is still marked LIVE from a previous session, but this device is not
                      broadcasting (a refresh or closed tab can cause this). End it to clear the signal,
                      then GO LIVE again.
                    </p>
                    <button type="button" onClick={handleEnd} data-testid="force-end-btn" className={`${BTN} !border-[#FF9F1C] !text-[#FFC877]`}>
                      END PREVIOUS BROADCAST
                    </button>
                  </div>
                )}
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>BROADCAST TITLE</span>
                  <input
                    type="text"
                    maxLength={TITLE_MAX}
                    value={title}
                    onChange={(e) => { titleEditedRef.current = true; prefilledRef.current = null; setTitle(e.target.value); }}
                    placeholder="Subspace Radio Live"
                    disabled={isBusy}
                    className={`${INPUT} w-full`}
                  />
                  {suggestedTitle && title === suggestedTitle.title && prefilledRef.current === title && (
                    <span className="font-mono text-[11px] text-[#A8D8EA]">From schedule: {suggestedTitle.title} · {suggestedTitle.when}</span>
                  )}
                </label>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isLive && !confirmEnd && (
              // Phones: the controls a host needs mid-show ride in the pinned bar, so they are in reach
              // wherever the long track list is scrolled. Volume steps instead of a slider a stray tap could jump.
              <div className="md:hidden shrink-0 flex items-center gap-1.5">
                <TransportBtn onClick={handleDeckPlayPause} label="Play or pause the deck" disabled={queue.length === 0 && !filePlaying}>
                  {filePlaying ? <Pause className="w-[15px] h-[15px]" aria-hidden="true" /> : <Play className="w-[15px] h-[15px]" aria-hidden="true" />}
                </TransportBtn>
                <TransportBtn onClick={handleDeckNext} label="Skip to next track" disabled={queue.length === 0}>
                  <SkipForward className="w-[15px] h-[15px]" aria-hidden="true" />
                </TransportBtn>
                <div role="group" aria-label="File volume" className="flex items-center">
                  <TransportBtn onClick={() => handleTrackGainChange('file', stepGain(fileGain, -0.1))} label="File volume down" disabled={queue.length === 0}>
                    <Minus className="w-4 h-4" aria-hidden="true" />
                  </TransportBtn>
                  <span data-testid="bar-file-gain" className="w-10 flex flex-col items-center font-mono tabular-nums leading-tight">
                    <span className="text-[10px] text-[#C2BDB1]">FILE</span>
                    <span className="text-[12px] text-[#F5F1E8]">{Math.round(fileGain * 100)}%</span>
                  </span>
                  <TransportBtn onClick={() => handleTrackGainChange('file', stepGain(fileGain, 0.1))} label="File volume up" disabled={queue.length === 0}>
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </TransportBtn>
                </div>
                <span aria-hidden="true" className="w-px self-stretch ml-1.5 bg-[#8E8574]" />
              </div>
            )}
            {confirmEnd ? (
              <button type="button" onClick={() => setConfirmEnd(false)} className={`${PRIM} ${PRIM_GO}`}>
                KEEP BROADCASTING
              </button>
            ) : (status === 'idle' || status === 'starting' || status === 'error') ? (
              <button
                type="button"
                onClick={handleGoLive}
                disabled={isBusy}
                data-testid="go-live-btn"
                className={`${PRIM} ${orphanedLive ? PRIM_QUIET : PRIM_GO}`}
              >
                {status === 'starting' ? 'CONNECTING...' : 'GO LIVE'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmEnd(true)}
                disabled={isBusy}
                data-testid="end-btn"
                className={`${PRIM} ${PRIM_END} min-w-0 max-md:px-2 max-md:max-w-[160px] max-md:ml-auto`}
              >
                <Square className="w-[18px] h-[18px] fill-current max-md:hidden" aria-hidden="true" />
                {status === 'ending' ? 'ENDING...' : <>END<span className="max-md:hidden"> BROADCAST</span></>}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const META_DT = 'font-mono text-[10px] tracking-[0.12em] text-[#C2BDB1]';
const META_DD = 'm-0 font-sans text-[12px] text-[#DCD7CC] truncate';

function describeFile(file: File): string {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toUpperCase() : 'AUDIO';
  return file.size ? `${ext} · ${(file.size / 1e6).toFixed(1)} MB` : ext;
}

function Rack({
  label,
  strip,
  tag,
  title,
  className = '',
  children,
}: {
  label: string;
  strip: string;
  tag?: string;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={`flex flex-col gap-2 px-3 py-2.5 min-h-0 min-w-0 overflow-x-hidden rounded-[5px] border border-[#8E8574] ${className}`}
      style={{ background: 'linear-gradient(180deg,#2F2B27,#24211E)', boxShadow: 'inset 0 1px 0 rgba(244,226,184,.10)' }}
    >
      <div aria-hidden="true" className="shrink-0 h-1 -mx-3 -mt-2.5 mb-0.5 rounded-t-[5px]" style={{ background: strip }} />
      {tag && (
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className="font-mono text-[11px] px-1.5 py-0.5 border border-[#9A9DA5] text-[#C2BDB1] rounded-[3px] whitespace-nowrap">
            {tag}
          </span>
          {title && <span className="font-mono text-[11px] tracking-[0.16em] font-bold text-[#F5F1E8]">{title}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

// A vertical channel fader. The range input is laid out horizontally and rotated, sized from its
// track box through container units, which is what keeps it the full height of the bay.
function Fader({
  name,
  label,
  value,
  min,
  max,
  step,
  scale,
  unity = false,
  amber = false,
  display,
  onChange,
}: {
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  scale: readonly { t: string; hot?: boolean }[];
  unity?: boolean;
  amber?: boolean;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col items-center gap-1 flex-1 min-w-0 min-h-0">
      <span className="font-mono text-[10px] tracking-[0.04em] text-[#F5F1E8] whitespace-nowrap">{name}</span>
      <span className="flex-1 min-h-[96px] flex gap-1.5 items-stretch">
        <span aria-hidden="true" className="flex flex-col justify-between items-end font-mono text-[10px] leading-none text-[#C2BDB1] py-[5px]">
          {scale.map((s) => (
            <span key={s.t} className={s.hot ? 'text-[#F4E2B8]' : ''}>{s.t}</span>
          ))}
        </span>
        <span className="relative block w-11" style={{ containerType: 'size' }}>
          <span
            aria-hidden="true"
            className="absolute left-0.5 right-0.5 top-2.5 bottom-2.5 border-b border-[rgba(194,189,177,.6)]"
            style={{ background: 'repeating-linear-gradient(180deg,rgba(194,189,177,.6) 0 1px,transparent 1px 10%)' }}
          />
          {unity && <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-0.5 -mt-px bg-[#F4E2B8]" />}
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(e) => onChange(Number(e.target.value))}
            aria-label={label}
            aria-orientation="vertical"
            className={`fader ${amber ? 'fader-b' : 'fader-a'}`}
            style={{ width: '100cqh', left: 'calc((44px - 100cqh) / 2)', top: 'calc((100cqh - 44px) / 2)' }}
          />
        </span>
      </span>
      <span className="font-mono text-[12px] font-bold text-[#F5F1E8] tabular-nums">{display}</span>
    </label>
  );
}

function SegmentMeter({ level, peakAt }: { level: number; peakAt?: number }) {
  const N = 18;
  return (
    <div className="flex gap-[2px] w-full h-full">
      {Array.from({ length: N }, (_, i) => {
        const lit = i / N <= level;
        const isRed = i >= N - 2;
        const isAmber = i >= N - 5 && i < N - 2;
        return (
          <div
            key={i}
            className={[
              'flex-1 h-full rounded-[1px] transition-none',
              lit ? (isRed ? 'bg-[#D92B25]' : isAmber ? 'bg-[#FF9F1C]' : 'bg-[#4ADE80]') : 'bg-[#3A3B41]',
            ].join(' ')}
          />
        );
      })}
      {peakAt !== undefined && (
        <div
          className="absolute top-0 h-full w-[2px] bg-white/75 pointer-events-none"
          style={{ left: `${Math.min(peakAt, 1) * 100}%`, transform: 'translateX(-1px)' }}
        />
      )}
    </div>
  );
}

// Pre-broadcast monitor: opens the selected device to show input level before going live.
// Stops automatically when unmounted (before HostMixer opens the same device).
function PreviewMeter({ deviceId }: { deviceId: string }) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!deviceId || !navigator.mediaDevices?.getUserMedia) return;
    let cancelled = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    // The effect's own cleanup releases what was opened: a cleanup returned from inside the async
    // body is never called, which left a capture and an AudioContext open on every device change
    // and every GO LIVE (Chrome caps AudioContexts).
    const release = () => {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      ctx?.close().catch(() => {});
      ctx = null;
    };

    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: { deviceId: { exact: deviceId }, echoCancellation: false, autoGainControl: false, noiseSuppression: false },
        });
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        ctx = new AudioContext();
        const source = ctx.createMediaStreamSource(s);
        const analyser = ctx.createAnalyser();
        source.connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        const tick = () => {
          if (cancelled) return;
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 2.5));
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch {
        release(); // getUserMedia blocked or no audio engine - show a flat bar, keep nothing open
      }
    })();

    return () => { cancelled = true; cancelAnimationFrame(raf); release(); };
  }, [deviceId]);

  return (
    <div
      className="relative h-3 w-full p-[2px] bg-[#141518] border border-[#9A9DA5] rounded-[3px] overflow-hidden"
      role="meter"
      aria-label="Input level"
      aria-valuenow={Math.round(level * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <SegmentMeter level={level} />
    </div>
  );
}

function LevelMeter({ getAnalysis }: { getAnalysis: () => MixerAnalysis | null }) {
  const [level, setLevel] = useState(0);
  const peakRef = useRef(0);
  const getRef = useRef(getAnalysis);
  getRef.current = getAnalysis;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const analysis = getRef.current();
      if (analysis) {
        const data = analysis.getTimeDomainData();
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
        const rms = Math.sqrt(sum / data.length);
        const scaled = Math.min(1, rms * 2.5);
        if (scaled > peakRef.current) {
          peakRef.current = scaled;
        } else {
          peakRef.current = Math.max(0, peakRef.current - 0.008);
        }
        setLevel(scaled);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      className="relative h-3 w-full p-[2px] bg-[#141518] border border-[#9A9DA5] rounded-[3px] overflow-hidden"
      role="meter"
      aria-label="Output level"
      aria-valuenow={Math.round(level * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <SegmentMeter level={level} peakAt={peakRef.current} />
    </div>
  );
}

function LiveInputMeter({ getLevel }: { getLevel: () => number }) {
  const [level, setLevel] = useState(0);
  const getLevelRef = useRef(getLevel);
  getLevelRef.current = getLevel;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setLevel(getLevelRef.current());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      className="relative h-3 w-full p-[2px] bg-[#141518] border border-[#9A9DA5] rounded-[3px] overflow-hidden"
      role="meter"
      aria-label="Input level"
      aria-valuenow={Math.round(level * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      data-testid="live-input-meter"
    >
      <SegmentMeter level={level} />
    </div>
  );
}

function PhoneCountLine({ n, what, total, up, onClick }: { n: number; what: string; total: number; up?: boolean; onClick: () => void }) {
  const Chev = up ? ChevronUp : ChevronDown;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${n} ${what}. Show all ${total} tracks`}
      aria-expanded={false}
      className="my-1.5 w-full min-h-[44px] flex items-center gap-2 px-2.5 text-left font-mono text-[11px] tracking-[0.06em] text-[#C2BDB1] bg-white/[0.04] border border-[#8E8574]/50 rounded-[5px]"
    >
      <span><span className="text-[#F4E2B8]">{n}</span> {what} · show all {total}</span>
      <Chev className="ml-auto w-3.5 h-3.5 shrink-0 text-[#E8DFC8]" aria-hidden="true" />
    </button>
  );
}

function TransportBtn({
  onClick,
  label,
  active = false,
  disabled = false,
  children,
}: {
  onClick: () => void;
  label: string;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      className={`${BTN} !min-w-[34px] !min-h-[32px] !px-2 [@media(pointer:coarse)]:!min-w-[44px] [@media(pointer:coarse)]:!min-h-[44px] active:scale-95`}
    >
      {children}
    </button>
  );
}
