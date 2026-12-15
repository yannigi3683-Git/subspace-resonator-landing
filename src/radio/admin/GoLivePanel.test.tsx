import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRef } from 'react';
import GoLivePanel, { type GoLiveHandle } from './GoLivePanel';
import { probeDuration } from '../rtc/trackDuration';
import { HostMixer } from '../rtc/hostMixer';
import { useStation } from '../hooks/useStation';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PublisherCallbacks } from '../rtc/publisher';

// useStation reads/subscribes to the DB station row. GoLivePanel uses it only to detect an
// orphaned "still live from a previous session" state; default to null (no station) so the
// existing tests are unaffected.
vi.mock('../hooks/useStation', () => ({ useStation: vi.fn(() => null) }));

// --- Module mocks ---
// GoLivePanel tests verify coordination logic (ordering, error handling, UI state).
// RTC internals (WebRTC, AudioContext, getUserMedia) are tested in their own suites.

// Captures the most recently constructed mixer so tests can assert resume() on tab return.
const mixerInstanceRef: { current: { resume: ReturnType<typeof vi.fn> } | null } = { current: null };

vi.mock('../rtc/hostMixer', () => ({
  // Must use a regular function (not arrow) — arrow functions can't be constructors.
  HostMixer: vi.fn().mockImplementation(function () {
    let fileCounter = 0;
    const instance = {
      start: vi.fn().mockResolvedValue({
        getTracks: () => [],
        getAudioTracks: () => [],
      } as unknown as MediaStream),
      addAudioDevice: vi.fn().mockResolvedValue('src-1'),
      addFileElement: vi.fn(() => `file-${++fileCounter}`),
      setGain: vi.fn(),
      rampGain: vi.fn(),
      resume: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn(),
      removeSource: vi.fn(),
      sourceLevel: vi.fn(() => 0),
      get analysis() { return null; },
      get entries() { return [] as const; },
    };
    mixerInstanceRef.current = instance;
    return instance;
  }),
}));

// Capture the callbacks GoLivePanel passes to Publisher so tests can trigger
// onSessionReady at the right moment.
const publisherCallbacksRef: { current: PublisherCallbacks | null } = { current: null };
const mockPublisherConnect = vi.fn();
const mockSetQualityCeiling = vi.fn();

vi.mock('../rtc/publisher', () => ({
  // Must use a regular function (not arrow) — arrow functions can't be constructors.
  Publisher: vi.fn().mockImplementation(function (callbacks: PublisherCallbacks) {
    publisherCallbacksRef.current = callbacks;
    return { connect: mockPublisherConnect, disconnect: vi.fn(), setQualityCeiling: mockSetQualityCeiling };
  }),
}));

// The deck probes each queued file's length with a detached <audio>. jsdom never loads
// media, so the probe is mocked: durationByName maps an object URL to the length it reports.
// deferredProbes is opt-in (probeMode), so a test can resolve probes one at a time and see
// whether the effect restarts the ones still pending.
const durationByName: Record<string, number> = {};
const probeMode = { deferred: false };
const deferredProbes: { url: string; settle: () => void }[] = [];
vi.mock('../rtc/trackDuration', () => ({
  probeDuration: vi.fn((url: string) => {
    const secs = durationByName[url] ?? 0;
    if (!probeMode.deferred) return Promise.resolve(secs);
    return new Promise<number>((resolve) => {
      deferredProbes.push({ url, settle: () => resolve(secs) });
    });
  }),
}));

// Cover art + tags come from one music-metadata parse; jsdom cannot parse audio, so the panel's
// view of it is mocked: "tagged.mp3" carries tags, every other file has none.
vi.mock('../artwork', () => ({
  extractTrackMeta: vi.fn(async (f: File) =>
    f.name === 'tagged.mp3'
      ? { art: null, tags: { artist: 'Subspace Resonator', album: 'The Continuum', year: 2026 } }
      : { art: null, tags: {} }),
}));

// --- Supabase mock ---

function makeSupabase(updateResult: { error: null | { message: string } } = { error: null }) {
  const update = vi.fn().mockReturnValue({
    eq: vi.fn().mockResolvedValue(updateResult),
  });
  return {
    from: vi.fn().mockReturnValue({ update }),
    channel: vi.fn().mockReturnValue({
      subscribe: vi.fn((cb?: (s: string) => void) => { cb?.('SUBSCRIBED'); return {}; }),
      send: vi.fn(),
    }),
    removeChannel: vi.fn(),
    _update: update,
  } as unknown as SupabaseClient & { _update: ReturnType<typeof vi.fn> };
}

// --- Per-test setup ---

const mockEnumerateDevices = vi.fn();

// Records every <audio> the panel creates, and supports the transport surface
// (currentTime/duration/onended) so the file-deck tests can drive playback.
const audioInstances: FakeAudioEl[] = [];
class FakeAudioEl {
  play = vi.fn(() => Promise.resolve());
  pause = vi.fn();
  src = '';
  currentTime = 0;
  duration = 100;
  onended: (() => void) | null = null;
  ontimeupdate: (() => void) | null = null;
  constructor() {
    audioInstances.push(this);
  }
}

beforeEach(() => {
  vi.restoreAllMocks();

  // Default: no live station (restoreAllMocks may have cleared the factory default).
  vi.mocked(useStation).mockReturnValue(null);

  publisherCallbacksRef.current = null;
  mockSetQualityCeiling.mockClear();
  // Default: connect resolves without triggering onSessionReady.
  mockPublisherConnect.mockResolvedValue(undefined);

  mockEnumerateDevices.mockResolvedValue([
    { kind: 'audioinput', deviceId: 'dev-1', label: 'Virtual Cable In', groupId: '' },
  ]);

  Object.defineProperty(navigator, 'mediaDevices', {
    value: { enumerateDevices: mockEnumerateDevices, getUserMedia: vi.fn() },
    configurable: true,
    writable: true,
  });

  for (const k of Object.keys(durationByName)) delete durationByName[k];
  vi.mocked(probeDuration).mockClear();
  probeMode.deferred = false;
  deferredProbes.length = 0;
  audioInstances.length = 0;
  vi.stubGlobal('Audio', FakeAudioEl);
  // handleEnd posts to the server end-broadcast phase.
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })));
});

// --- Tests ---

describe('GoLivePanel', () => {
  it('renders the GO LIVE button initially', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => {
      expect(screen.getByTestId('go-live-btn')).toBeInTheDocument();
    });
  });

  it('shows the device selector populated from enumerateDevices', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => {
      expect(screen.getByText('Virtual Cable In')).toBeInTheDocument();
    });
  });

  it('shows ENABLE AUDIO ACCESS when device labels are blank (no mic permission yet)', async () => {
    mockEnumerateDevices.mockReset();
    mockEnumerateDevices.mockResolvedValue([
      { kind: 'audioinput', deviceId: 'dev-1', label: '', groupId: '' },
    ]);
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => {
      expect(screen.getByTestId('enable-audio-btn')).toBeInTheDocument();
    });
  });

  it('populates the device dropdown after enabling audio access', async () => {
    mockEnumerateDevices.mockReset();
    mockEnumerateDevices
      .mockResolvedValueOnce([{ kind: 'audioinput', deviceId: 'dev-1', label: '', groupId: '' }])
      .mockResolvedValue([
        { kind: 'audioinput', deviceId: 'dev-1', label: 'Built-in Microphone', groupId: '' },
      ]);
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] });
    (navigator.mediaDevices as unknown as { getUserMedia: typeof getUserMedia }).getUserMedia =
      getUserMedia;

    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('enable-audio-btn'));
    fireEvent.click(screen.getByTestId('enable-audio-btn'));

    await waitFor(() => {
      expect(screen.getByText('Built-in Microphone')).toBeInTheDocument();
    });
    expect(getUserMedia).toHaveBeenCalled();
  });

  it('goes live (END BROADCAST) once onSessionReady fires; station write is server-side', async () => {
    // The server flips the station live during publish-offer, so onSessionReady just
    // reflects the live state. The client must NOT write the station itself.
    const sb = makeSupabase();
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-test-123');
    });

    render(<GoLivePanel supabase={sb} authToken={async () => 'bearer-token'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    fireEvent.click(screen.getByTestId('go-live-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('end-btn')).toBeInTheDocument();
    }, { timeout: 3000 });
    expect(sb._update).not.toHaveBeenCalled();
  });

  it('ends the broadcast via the server end-broadcast phase', async () => {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-test-end');
    });

    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));

    fireEvent.click(screen.getByTestId('end-btn'));
    fireEvent.click(screen.getByTestId('end-confirm-btn'));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        '/api/rtc-session',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('end-broadcast'),
        }),
      );
    });
  });

  it('END BROADCAST asks first, and KEEP BROADCASTING leaves the show on air', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })));
    mockPublisherConnect.mockImplementation(async () => {
      publisherCallbacksRef.current?.onSessionReady('cf-test-keep');
    });
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
    vi.mocked(fetch).mockClear();

    fireEvent.click(screen.getByTestId('end-btn'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('End the broadcast for all listeners?');
    fireEvent.click(screen.getByText('KEEP BROADCASTING'));
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('end-btn')).toHaveTextContent('END BROADCAST');
    expect(fetch).not.toHaveBeenCalledWith('/api/rtc-session', expect.objectContaining({ body: expect.stringContaining('end-broadcast') }));
  });

  it('auto-downloads the chat transcript returned by end-broadcast', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ transcript: 'Subspace Radio - Set\n[..] a: hi', filename: 'chat-log.txt' }),
    })));
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-dl');
    });

    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
    fireEvent.click(screen.getByTestId('end-btn'));
    fireEvent.click(screen.getByTestId('end-confirm-btn'));

    await waitFor(() => {
      expect(createObjectURL).toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalled();
    });
  });

  it('shows error and resets to GO LIVE when Publisher calls onFatal', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    fireEvent.click(screen.getByTestId('go-live-btn'));

    act(() => {
      publisherCallbacksRef.current?.onFatal?.('Permission denied. Verify admin role.');
    });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Permission denied');
      expect(screen.getByTestId('go-live-btn')).toHaveTextContent('GO LIVE');
    });
  });

  it('uses a fresh audio element and tears down the mixer when retrying after onFatal', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    // Queue a file so the file-deck branch runs — that branch is what crashes on retry
    // (createMediaElementSource cannot reuse an element across sessions).
    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    const file = new File([''], 'track.mp3', { type: 'audio/mpeg' });
    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
    fireEvent.change(fileInput);

    // mock.results accumulates across tests in this file — clear so indices are local.
    const mixerMock = vi.mocked(HostMixer);
    mixerMock.mockClear();

    // Ensure the file actually landed in the deck before going live
    await waitFor(() => expect(within(screen.getByLabelText('Playlist')).getByText('track')).toBeInTheDocument());

    // First GO LIVE
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => {
      expect(mixerMock.mock.results[0].value.addFileElement).toHaveBeenCalled();
    });
    const firstMixer = mixerMock.mock.results[0].value;
    const firstEl = firstMixer.addFileElement.mock.calls[0][0];

    // Fatal failure (e.g. 403) — should reset to GO LIVE and tear the mixer down
    act(() => {
      publisherCallbacksRef.current?.onFatal?.('Admin role missing.');
    });
    await waitFor(() => {
      expect(screen.getByTestId('go-live-btn')).toHaveTextContent('GO LIVE');
    });
    expect(firstMixer.stop).toHaveBeenCalled();

    // Retry: a brand-new mixer with a brand-new audio element (never the reused one)
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => {
      expect(mixerMock.mock.results[1].value.addFileElement).toHaveBeenCalled();
    });
    const secondEl = mixerMock.mock.results[1].value.addFileElement.mock.calls[0][0];

    expect(secondEl).not.toBe(firstEl);
  });

  it('reports status changes to onStatusChange (idle, then live)', async () => {
    const onStatusChange = vi.fn();
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-status');
    });

    render(
      <GoLivePanel
        supabase={makeSupabase()}
        authToken={async () => 'token'}
        onStatusChange={onStatusChange}
      />,
    );
    await waitFor(() => screen.getByTestId('go-live-btn'));
    expect(onStatusChange).toHaveBeenCalledWith('idle');

    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => expect(onStatusChange).toHaveBeenCalledWith('live'));
  });

  it('surfaces an error instead of spinning forever when reconnects are exhausted', async () => {
    vi.useFakeTimers();
    try {
      render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
      await act(async () => { await Promise.resolve(); });

      await act(async () => {
        fireEvent.click(screen.getByTestId('go-live-btn'));
        await Promise.resolve();
      });

      // Each ERROR in 'connecting' schedules a retry; advancing the clock fires it and
      // returns to 'connecting'. After MAX_RETRIES the FSM reaches 'lost'.
      for (let i = 0; i < 7; i++) {
        await act(async () => {
          publisherCallbacksRef.current?.onDispatch({ type: 'ERROR' });
          await vi.advanceTimersByTimeAsync(31_000);
        });
      }

      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByTestId('go-live-btn')).toHaveTextContent('GO LIVE');
    } finally {
      vi.useRealTimers();
    }
  });

  it('best-effort ends the broadcast on pagehide (reload/close) while live', async () => {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-unload');
    });

    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'tok'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));

    vi.mocked(fetch).mockClear();
    act(() => { window.dispatchEvent(new Event('pagehide')); });

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        '/api/rtc-session',
        expect.objectContaining({
          body: expect.stringContaining('end-broadcast'),
          keepalive: true,
        }),
      );
    });
  });

  it('does NOT fire an end beacon on pagehide when idle (no broadcast running)', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'tok'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));

    vi.mocked(fetch).mockClear();
    act(() => { window.dispatchEvent(new Event('pagehide')); });

    expect(fetch).not.toHaveBeenCalled();
  });

  it('holds a screen wake lock while live and re-wakes the audio graph on tab return', async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ release });
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-wl');
    });

    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'tok'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));

    // Acquired on going live.
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));

    // Returning to the foreground re-wakes the AudioContext and re-acquires the lock.
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await Promise.resolve(); });

    expect(mixerInstanceRef.current?.resume).toHaveBeenCalled();
    expect(request.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('shows a recovery banner and can clear a station left live by a previous session', async () => {
    vi.mocked(useStation).mockReturnValue({
      mode: 'live',
      live_title: 'Old Session',
      live_session: null,
      slow_mode_s: 0,
      locked: false,
    } as ReturnType<typeof useStation>);

    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'tok'} />);
    await waitFor(() => screen.getByTestId('force-end-btn'));

    fireEvent.click(screen.getByTestId('force-end-btn'));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        '/api/rtc-session',
        expect.objectContaining({ body: expect.stringContaining('end-broadcast') }),
      );
    });
  });

  it('adds files to the deck queue and displays them', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]');
    expect(fileInput).toBeTruthy();

    const file = new File([''], 'my-track.mp3', { type: 'audio/mpeg' });
    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
    fireEvent.change(fileInput!);

    await waitFor(() => {
      expect(within(screen.getByLabelText('Playlist')).getByText('my track')).toBeInTheDocument();
    });
  });

  it('shows a repeat-all toggle before going live', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    // No queue yet: nothing to repeat.
    expect(screen.queryByLabelText(/^Repeat all/)).not.toBeInTheDocument();

    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    Object.defineProperty(fileInput, 'files', {
      value: [new File([''], 'alpha.mp3', { type: 'audio/mpeg' })],
      configurable: true,
    });
    fireEvent.change(fileInput);

    // Still off air (no END BROADCAST button), but the toggle is reachable.
    await waitFor(() => screen.getByLabelText('Repeat all: off'));
    expect(screen.queryByTestId('end-btn')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Repeat all: off'));
    expect(screen.getByLabelText('Repeat all: on')).toBeInTheDocument();
  });

  it('shows each queued track length and the total loaded time', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    const files = [
      new File([''], 'alpha.mp3', { type: 'audio/mpeg' }),
      new File([''], 'beta.mp3', { type: 'audio/mpeg' }),
    ];
    // Map each object URL back to its file name so the probe mock can answer per track.
    vi.spyOn(URL, 'createObjectURL').mockImplementation((f) => (f as File).name);
    durationByName['alpha.mp3'] = 185;
    durationByName['beta.mp3'] = 3500;
    Object.defineProperty(fileInput, 'files', { value: files, configurable: true });
    fireEvent.change(fileInput);

    await waitFor(() => {
      expect(within(screen.getByLabelText('Playlist')).getByText('3:05')).toBeInTheDocument();
    });
    expect(within(screen.getByLabelText('Playlist')).getByText('58:20')).toBeInTheDocument();
    expect(screen.getByText(/TOTAL 1:01:25/)).toBeInTheDocument();
  });

  it('probes each queued file exactly once', async () => {
    probeMode.deferred = true;
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((f) => (f as File).name);
    const names = ['a', 'b', 'c', 'd'];
    names.forEach((n, i) => { durationByName[`${n}.mp3`] = 60 * (i + 1); });
    Object.defineProperty(fileInput, 'files', {
      value: names.map((n) => new File([''], `${n}.mp3`, { type: 'audio/mpeg' })),
      configurable: true,
    });
    fireEvent.change(fileInput);

    await waitFor(() => expect(deferredProbes.length).toBe(names.length));

    // Settling one probe re-renders the panel. The effect must not restart the three still
    // in flight: keyed on the durations map it would, and a folder-sized queue then costs
    // O(n^2) metadata loads on the broadcasting host.
    for (const probe of [...deferredProbes]) {
      await act(async () => { probe.settle(); await Promise.resolve(); });
    }

    await waitFor(() => expect(screen.getByText(/TOTAL 10:00/)).toBeInTheDocument());
    expect(vi.mocked(probeDuration)).toHaveBeenCalledTimes(names.length);
  });

  it('keeps probe results when the queue changes while probes are still in flight', async () => {
    // The probe effect is keyed on `queue`, and every deck mutation hands it a NEW array
    // (10 setQueue call sites, all spreads), so adding a second batch, SHUFFLE, remove,
    // jump-to-track or an auto-advance all re-run it mid-probe. Started ids live in a ref, so
    // a dropped result is never retried: those rows would read --:-- and the header ~ for the
    // rest of the session. Probes can take up to PROBE_TIMEOUT_MS, so this is an ordinary
    // set-up sequence, not a race only a test can hit.
    probeMode.deferred = true;
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((f) => (f as File).name);
    durationByName['first.mp3'] = 120;
    durationByName['second.mp3'] = 60;

    Object.defineProperty(fileInput, 'files', {
      value: [new File([''], 'first.mp3', { type: 'audio/mpeg' })],
      configurable: true,
    });
    fireEvent.change(fileInput);
    await waitFor(() => expect(deferredProbes.length).toBe(1));

    // Second batch arrives before the first probe settles.
    Object.defineProperty(fileInput, 'files', {
      value: [new File([''], 'second.mp3', { type: 'audio/mpeg' })],
      configurable: true,
    });
    fireEvent.change(fileInput);
    await waitFor(() => expect(deferredProbes.length).toBe(2));

    for (const probe of [...deferredProbes]) {
      await act(async () => { probe.settle(); await Promise.resolve(); });
    }

    // Both lengths must land, and the total must be exact rather than the '~' partial marker.
    await waitFor(() => {
      expect(within(screen.getByLabelText('Playlist')).getByText('2:00')).toBeInTheDocument();
    });
    expect(within(screen.getByLabelText('Playlist')).getByText('1:00')).toBeInTheDocument();
    expect(screen.getByText(/TOTAL 3:00/)).toBeInTheDocument();
    expect(screen.queryByText(/TOTAL ~/)).not.toBeInTheDocument();
  });

  it('keeps probe results when SHUFFLE reorders the queue mid-probe', async () => {
    // The likeliest real trigger: load a folder, hit SHUFFLE straight away. Same ids, only a new
    // array identity, which is enough to re-run the probe effect. Covered separately from the
    // add-a-second-batch case so the fix is shown to be about the effect's lifetime rather than
    // about one particular deck action.
    probeMode.deferred = true;
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((f) => (f as File).name);
    durationByName['one.mp3'] = 90;
    durationByName['two.mp3'] = 30;
    Object.defineProperty(fileInput, 'files', {
      value: [
        new File([''], 'one.mp3', { type: 'audio/mpeg' }),
        new File([''], 'two.mp3', { type: 'audio/mpeg' }),
      ],
      configurable: true,
    });
    fireEvent.change(fileInput);
    await waitFor(() => expect(deferredProbes.length).toBe(2));

    fireEvent.click(screen.getByText('SHUFFLE'));

    for (const probe of [...deferredProbes]) {
      await act(async () => { probe.settle(); await Promise.resolve(); });
    }

    const playlist = () => within(screen.getByLabelText('Playlist'));
    await waitFor(() => expect(playlist().getByText('1:30')).toBeInTheDocument());
    expect(playlist().getByText('0:30')).toBeInTheDocument();
    expect(screen.getByText(/TOTAL 2:00/)).toBeInTheDocument();
  });

  it('falls back to --:-- for a track whose length cannot be read', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    Object.defineProperty(fileInput, 'files', {
      value: [new File([''], 'broken.mp3', { type: 'audio/mpeg' })],
      configurable: true,
    });
    fireEvent.change(fileInput);

    await waitFor(() => within(screen.getByLabelText('Playlist')).getByText('broken'));
    expect(within(screen.getByLabelText('Playlist')).getByText('--:--')).toBeInTheDocument();
  });
});

describe('GoLivePanel file deck transport (Phase B)', () => {
  async function goLiveWithFiles(names: string[]) {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-deck');
    });

    const sb = makeSupabase();
    render(<GoLivePanel supabase={sb} authToken={async () => 't'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    const files = names.map((n) => new File([''], `${n}.mp3`, { type: 'audio/mpeg' }));
    Object.defineProperty(fileInput, 'files', { value: files, configurable: true });
    fireEvent.change(fileInput);
    await waitFor(() => within(screen.getByLabelText('Playlist')).getByText(names[0]));

    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
    return sb;
  }

  function playlistJumpRows() {
    return within(screen.getByLabelText('Playlist'))
      .getAllByRole('button')
      .filter((b) => b.hasAttribute('data-track-row'));
  }

  const lastAudio = () => audioInstances[audioInstances.length - 1];

  it('marks the first track current when the broadcast starts', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    const rows = playlistJumpRows();
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(rows[1]).not.toHaveAttribute('aria-current', 'true');
  });

  // The supabase mock hands every channel the same object, so filter sends by event.
  function lastNp(sb: SupabaseClient) {
    const send = vi.mocked(sb.channel).mock.results[0].value.send as ReturnType<typeof vi.fn>;
    const calls = send.mock.calls.filter(([m]) => m.event === 'np');
    return calls[calls.length - 1][0].payload as { name: string; art: string | null };
  }

  it('a playing file sends its name to listeners', async () => {
    const sb = await goLiveWithFiles(['alpha', 'beta']);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'ALWAYS' }));
    expect(lastNp(sb).name).toBe('alpha');
  });

  it('a paused file sends no track name to listeners', async () => {
    const sb = await goLiveWithFiles(['alpha', 'beta']);
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
    await screen.findByRole('button', { name: 'Play' });
    fireEvent.click(screen.getByRole('button', { name: 'ALWAYS' }));
    expect(lastNp(sb)).toMatchObject({ name: '', art: null });
  });

  it('NEXT advances track by swapping src, not adding a second mixer source', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    const mixerResults = vi.mocked(HostMixer).mock.results;
    const mixer = mixerResults[mixerResults.length - 1].value;
    expect(mixer.addFileElement).toHaveBeenCalledTimes(1);

    const fileEl = lastAudio();
    const firstSrc = fileEl.src;

    fireEvent.click(screen.getByLabelText('Next track'));

    expect(mixer.addFileElement).toHaveBeenCalledTimes(1);
    expect(fileEl.src).not.toBe(firstSrc);
    await waitFor(() => {
      expect(playlistJumpRows()[1]).toHaveAttribute('aria-current', 'true');
    });
  });

  it('seeks +/-30 seconds and clamps at zero', async () => {
    await goLiveWithFiles(['alpha']);
    const fileEl = lastAudio();
    fileEl.currentTime = 30;
    fileEl.duration = 100;

    fireEvent.click(screen.getByLabelText('Forward 30 seconds'));
    expect(fileEl.currentTime).toBe(60);

    fireEvent.click(screen.getByLabelText('Back 30 seconds'));
    expect(fileEl.currentTime).toBe(30);

    fileEl.currentTime = 5;
    fireEvent.click(screen.getByLabelText('Back 30 seconds'));
    expect(fileEl.currentTime).toBe(0);
  });

  it('scrubs to an absolute position, committing the seek on release', async () => {
    await goLiveWithFiles(['alpha']);
    const fileEl = lastAudio();
    fileEl.duration = 600;
    fileEl.currentTime = 10;
    act(() => { fileEl.ontimeupdate?.(); }); // publishes duration, which renders the bar

    const bar = screen.getByLabelText('Seek within track');
    fireEvent.change(bar, { target: { value: '300' } });
    // Still playing the old position: a drag must not write currentTime on every event,
    // or every intermediate position goes out to listeners.
    expect(fileEl.currentTime).toBe(10);
    expect(bar).toHaveValue('300');

    fireEvent.pointerUp(bar);
    expect(fileEl.currentTime).toBe(300);
  });

  it('clamps a scrub past the end of the track', async () => {
    await goLiveWithFiles(['alpha']);
    const fileEl = lastAudio();
    fileEl.duration = 600;
    fileEl.currentTime = 10;
    act(() => { fileEl.ontimeupdate?.(); });

    const bar = screen.getByLabelText('Seek within track');
    fireEvent.change(bar, { target: { value: '9999' } });
    fireEvent.pointerUp(bar);

    expect(fileEl.currentTime).toBe(600);
  });

  it('renders no scrub bar on a live-input-only broadcast', async () => {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-no-deck');
    });

    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));

    expect(screen.queryByLabelText('Seek within track')).toBeNull();
  });

  it('auto-advances when a track ends and stops at the end of the queue', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    const fileEl = lastAudio();

    act(() => { fileEl.onended?.(); });
    await waitFor(() => {
      expect(playlistJumpRows()[1]).toHaveAttribute('aria-current', 'true');
    });

    act(() => { fileEl.onended?.(); });
    await waitFor(() => {
      expect(screen.getByLabelText('Play')).toBeInTheDocument();
    });
  });

  it('reveals manual quality controls and changes the ceiling when auto-pilot is off', async () => {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-q');
    });
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));

    // Manual quality buttons are visible but dimmed (pointer-events-none) while AUTO-PILOT is on.
    expect(screen.getByRole('button', { name: /balanced/i })).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/AUTO-PILOT/i)); // turn auto-pilot off
    fireEvent.click(screen.getByRole('button', { name: /balanced/i })); // pick 96k

    expect(mockSetQualityCeiling).toHaveBeenCalledWith(96);
  });

  it('shows the crossfade slider by default (AUTO-MIX on) and hides it when toggled off', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    expect(screen.getByLabelText('Crossfade seconds')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/AUTO-MIX/i));

    expect(screen.queryByLabelText('Crossfade seconds')).toBeNull();
  });

  it('crossfades into the next track near the end when AUTO-MIX is on', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    // AUTO-MIX is on by default now.

    const mixerResults = vi.mocked(HostMixer).mock.results;
    const mixer = mixerResults[mixerResults.length - 1].value;

    const activeEl = lastAudio();
    activeEl.duration = 100;
    activeEl.currentTime = 96; // 4s left, default fade 12s

    act(() => { activeEl.ontimeupdate?.(); });

    // A second deck was created and started; both gains ramped (out + in).
    expect(mixer.addFileElement).toHaveBeenCalledTimes(2);
    expect(mixer.rampGain).toHaveBeenCalledTimes(2);
    const inEl = lastAudio();
    expect(inEl).not.toBe(activeEl);
    expect(inEl.play).toHaveBeenCalled();
  });

  it('finalizes the crossfade after the fade window and makes the next track current', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    // AUTO-MIX is on by default now.
    const activeEl = lastAudio();
    activeEl.duration = 100;
    activeEl.currentTime = 96;

    vi.useFakeTimers();
    try {
      act(() => { activeEl.ontimeupdate?.(); });
      act(() => { vi.advanceTimersByTime(12000); }); // default fade window
      expect(playlistJumpRows()[1]).toHaveAttribute('aria-current', 'true');
    } finally {
      vi.useRealTimers();
    }
  });

  // ── FADE 0: gapless hand-over (spec 2026-12-11-fade-zero-gapless-design.md) ─────────────
  // At 0 the next track is loaded on the second deck 2s before the end, silent, and started 15ms
  // before the current one ends. Premixed compilations must not overlap or drop out.
  describe('FADE 0 is gapless', () => {
    const liveMixer = () => {
      const results = vi.mocked(HostMixer).mock.results;
      return results[results.length - 1].value;
    };

    // Sets FADE to 0, then drives the active deck into its 2s preload window under fake timers.
    async function armGapless() {
      await goLiveWithFiles(['alpha', 'beta']);
      fireEvent.change(screen.getByLabelText('Crossfade seconds'), { target: { value: '0' } });
      const outEl = lastAudio();
      outEl.duration = 100;
      outEl.currentTime = 98; // 2s left
      vi.useFakeTimers();
      act(() => { outEl.ontimeupdate?.(); });
      return { outEl, inEl: lastAudio() };
    }

    afterEach(() => { vi.useRealTimers(); });

    it('preloads the next track silently: loaded, not playing, no ramp, edits locked', async () => {
      const { outEl, inEl } = await armGapless();
      expect(inEl).not.toBe(outEl);
      expect(inEl.src).toBeTruthy();
      expect(inEl.play).not.toHaveBeenCalled();
      expect(liveMixer().rampGain).not.toHaveBeenCalled();
      expect(screen.getByTestId('fade-lock')).toBeInTheDocument();
    });

    it('starts the next track 15ms before the end at the FILE gain, then swaps the decks', async () => {
      const { outEl, inEl } = await armGapless();
      (inEl as unknown as { readyState: number }).readyState = 4;
      act(() => { vi.advanceTimersByTime(1984); });
      expect(inEl.play).not.toHaveBeenCalled();
      act(() => { vi.advanceTimersByTime(1); }); // 2000 - 15 = 1985ms
      expect(inEl.play).toHaveBeenCalledTimes(1);
      expect(liveMixer().setGain).toHaveBeenCalledWith('file-2', 1);
      act(() => { vi.advanceTimersByTime(50); }); // settle
      expect(playlistJumpRows()[1]).toHaveAttribute('aria-current', 'true');
      expect(outEl.pause).toHaveBeenCalled();
      expect(screen.queryByTestId('fade-lock')).toBeNull();
    });

    it('if the next track is not ready it falls back to a plain hard cut, never dead air', async () => {
      const { outEl, inEl } = await armGapless(); // readyState is never set: not ready
      act(() => { vi.advanceTimersByTime(1985); });
      expect(inEl.play).not.toHaveBeenCalled();
      expect(screen.queryByTestId('fade-lock')).toBeNull();
      outEl.play.mockClear();
      act(() => { outEl.onended?.(); }); // the track ends on its own: today's hard cut
      expect(playlistJumpRows()[1]).toHaveAttribute('aria-current', 'true');
      expect(outEl.play).toHaveBeenCalled();
    });

    it('does not re-arm every tick after a failed preload', async () => {
      const { outEl, inEl } = await armGapless();
      act(() => { vi.advanceTimersByTime(1985); }); // gives up, not ready
      const loads = audioInstances.length;
      const src = inEl.src;
      outEl.currentTime = 99;
      act(() => { outEl.ontimeupdate?.(); });
      expect(audioInstances.length).toBe(loads);
      expect(inEl.src).toBe(src);
      expect(screen.queryByTestId('fade-lock')).toBeNull();
    });

    it('the old track ending inside the settle window advances the queue exactly once', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma']);
      fireEvent.change(screen.getByLabelText('Crossfade seconds'), { target: { value: '0' } });
      const outEl = lastAudio();
      outEl.duration = 100;
      outEl.currentTime = 98;
      vi.useFakeTimers();
      act(() => { outEl.ontimeupdate?.(); });
      const inEl = lastAudio();
      (inEl as unknown as { readyState: number }).readyState = 4;
      act(() => { vi.advanceTimersByTime(1985); });
      outEl.play.mockClear();
      act(() => { outEl.onended?.(); }); // the old file hits its end ~15ms after the new one started
      act(() => { vi.advanceTimersByTime(50); });
      const rows = playlistJumpRows();
      expect(rows[1]).toHaveAttribute('aria-current', 'true');
      expect(rows[2]).not.toHaveAttribute('aria-current', 'true');
      expect(outEl.play).not.toHaveBeenCalled(); // the old deck is not reloaded and restarted by its own end
    });

    it('a skip inside the window cancels the hand-over: the preloaded track never starts late', async () => {
      const { inEl } = await armGapless();
      (inEl as unknown as { readyState: number }).readyState = 4;
      fireEvent.click(screen.getByLabelText('Next track'));
      act(() => { vi.advanceTimersByTime(5000); });
      expect(inEl.play).not.toHaveBeenCalled();
      expect(screen.queryByTestId('fade-lock')).toBeNull();
    });

    it('pausing inside the window cancels it too', async () => {
      const { inEl } = await armGapless();
      (inEl as unknown as { readyState: number }).readyState = 4;
      fireEvent.click(screen.getByLabelText('Pause'));
      act(() => { vi.advanceTimersByTime(5000); });
      expect(inEl.play).not.toHaveBeenCalled();
    });

    it('a 1s fade is untouched: the next track starts at once on a ramp', async () => {
      await goLiveWithFiles(['alpha', 'beta']);
      fireEvent.change(screen.getByLabelText('Crossfade seconds'), { target: { value: '1' } });
      const outEl = lastAudio();
      outEl.duration = 100;
      outEl.currentTime = 99.5;
      act(() => { outEl.ontimeupdate?.(); });
      const inEl = lastAudio();
      expect(inEl.play).toHaveBeenCalled();
      expect(liveMixer().rampGain).toHaveBeenCalledTimes(2);
    });
  });

  // ── Deck / element desync (the 2026-10-10 incident) ───────────────────────
  // The audio element's loaded resource is a source of truth the queue model cannot see:
  // revoking a blob URL does not unload it, so a removed track stayed audible and PLAY
  // resumed it. Each case below reproduces one step of that broadcast.
  describe('removed tracks must not stay audible', () => {
    function addFiles(names: string[]) {
      const input = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
      Object.defineProperty(input, 'files', {
        value: names.map((n) => new File([''], `${n}.mp3`, { type: 'audio/mpeg' })),
        configurable: true,
      });
      fireEvent.change(input);
    }

    const liveMixer = () => {
      const results = vi.mocked(HostMixer).mock.results;
      return results[results.length - 1].value;
    };

    // Drives the active deck into its crossfade window and returns both elements.
    function startFade() {
      const outEl = lastAudio();
      outEl.duration = 100;
      outEl.currentTime = 96; // 4s left, default fade 12s
      act(() => { outEl.ontimeupdate?.(); });
      return { outEl, inEl: lastAudio() };
    }

    beforeEach(() => {
      vi.stubGlobal('confirm', vi.fn(() => true)); // jsdom's confirm() is not implemented
    });

    it('PLAY after REMOVE ALL and re-add loads the new file, never resumes the removed one', async () => {
      await goLiveWithFiles(['alpha']);
      const el = lastAudio();
      const removedSrc = el.src;
      expect(removedSrc).toBeTruthy();

      fireEvent.click(screen.getByText('REMOVE ALL'));
      expect(el.pause).toHaveBeenCalled();

      addFiles(['bravo']);
      await waitFor(() => within(screen.getByLabelText('Playlist')).getByText('bravo'));
      el.play.mockClear();
      fireEvent.click(screen.getByLabelText('Play'));

      expect(el.src).not.toBe(removedSrc);
      expect(el.play).toHaveBeenCalled();
    });

    it('REMOVE of the playing track stops it instead of leaving it audible', async () => {
      await goLiveWithFiles(['alpha', 'beta']);
      const el = lastAudio();
      el.pause.mockClear();

      fireEvent.click(screen.getByLabelText('Remove alpha'));

      expect(el.pause).toHaveBeenCalled();
      await waitFor(() => expect(screen.getByLabelText('Play')).toBeInTheDocument());
    });

    it('mid-fade, SHUFFLE / CLEAR PLAYED / REMOVE ALL give way to the crossfade lock; REMOVE ALL after it pauses both decks', async () => {
      await goLiveWithFiles(['alpha', 'beta']);
      const { outEl, inEl } = startFade();
      expect(inEl).not.toBe(outEl);

      expect(screen.getByTestId('fade-lock')).toHaveTextContent('CROSSFADING · EDITS LOCKED');
      expect(screen.queryByText('REMOVE ALL')).not.toBeInTheDocument();
      expect(screen.queryByText('SHUFFLE')).not.toBeInTheDocument();
      expect(screen.queryByText(/CLEAR PLAYED/)).not.toBeInTheDocument();

      fireEvent.click(screen.getByLabelText('Next track')); // a deliberate transition ends the fade
      await waitFor(() => expect(screen.queryByTestId('fade-lock')).not.toBeInTheDocument());
      expect(inEl.pause).toHaveBeenCalled(); // the cancelled incoming deck is silenced

      outEl.pause.mockClear();
      fireEvent.click(screen.getByText('REMOVE ALL'));
      expect(outEl.pause).toHaveBeenCalled(); // and REMOVE ALL silences the deck left playing
    });

    it('row REMOVE, drag and NEXT are locked mid-fade, and the fade still completes', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma']);
      vi.useFakeTimers();
      try {
        startFade();
        expect(screen.getByLabelText('Remove beta')).toBeDisabled();
        expect(screen.getByLabelText('Remove gamma')).toBeDisabled();
        expect(screen.queryByLabelText('Play gamma next')).not.toBeInTheDocument();
        const rows = within(screen.getByLabelText('Playlist')).getAllByRole('listitem');
        rows.forEach((li) => expect(li).toHaveAttribute('draggable', 'false'));

        act(() => { vi.advanceTimersByTime(12_000); }); // nothing cancelled it, so it finalizes
        expect(playlistJumpRows()[1]).toHaveAttribute('aria-current', 'true');
        expect(screen.queryByTestId('fade-lock')).not.toBeInTheDocument();
        expect(screen.getByLabelText('Remove gamma')).not.toBeDisabled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('an outgoing track that ended mid-fade still advances when the fade is cancelled', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma']);
      const { outEl, inEl } = startFade();

      act(() => { outEl.onended?.(); }); // alpha finished while the fade owned the transition
      fireEvent.click(screen.getByLabelText('Forward 30 seconds')); // ...and then the host seeks

      expect(inEl.pause).toHaveBeenCalled();
      // The deck must move on rather than sit on a track that has stopped.
      await waitFor(() => {
        expect(playlistJumpRows()[1]).toHaveAttribute('aria-current', 'true');
      });
    });

    it('NEXT during a fade performs exactly one track change instead of nothing', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma']);
      const { outEl, inEl } = startFade();
      const srcBefore = outEl.src;

      fireEvent.click(screen.getByLabelText('Next track'));

      expect(inEl.pause).toHaveBeenCalled();
      expect(outEl.src).not.toBe(srcBefore);
      await waitFor(() => {
        expect(playlistJumpRows()[1]).toHaveAttribute('aria-current', 'true');
      });
    });

    it('jumping to a row mid-fade plays on the audible deck', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma']);
      const { outEl, inEl } = startFade();
      outEl.play.mockClear();

      fireEvent.click(playlistJumpRows()[2]); // gamma

      expect(inEl.pause).toHaveBeenCalled();
      expect(outEl.play).toHaveBeenCalled();
      await waitFor(() => {
        expect(playlistJumpRows()[2]).toHaveAttribute('aria-current', 'true');
      });
    });

    it('the FILE fader reaches both decks, so a crossfade cannot step the level', async () => {
      await goLiveWithFiles(['alpha', 'beta']);
      const mixer = liveMixer();
      startFade();
      mixer.setGain.mockClear();
      mixer.rampGain.mockClear();

      // Mid-fade: the outgoing deck must stay on its ramp to zero (setting it would un-mute it),
      // and the incoming deck is re-targeted so the new level survives the swap.
      fireEvent.change(screen.getByLabelText('FILE GAIN'), { target: { value: '0.5' } });
      expect(mixer.rampGain).toHaveBeenCalledWith('file-2', 0.5, expect.any(Number));
      expect(mixer.setGain).not.toHaveBeenCalledWith('file-1', 0.5);

      // Fade cancelled: now both decks take the level directly, so the idle deck cannot come back
      // in on a stale gain at the next crossfade.
      fireEvent.click(screen.getByLabelText('Next track'));
      mixer.setGain.mockClear();
      fireEvent.change(screen.getByLabelText('FILE GAIN'), { target: { value: '0.75' } });
      expect(mixer.setGain).toHaveBeenCalledWith('file-1', 0.75);
      expect(mixer.setGain).toHaveBeenCalledWith('file-2', 0.75);
    });

    it('the phone File volume buttons step the deck 10% through the fader path, also mid-fade', async () => {
      await goLiveWithFiles(['alpha', 'beta']);
      const mixer = liveMixer();
      startFade();
      mixer.setGain.mockClear();
      mixer.rampGain.mockClear();

      fireEvent.click(screen.getByLabelText('File volume down'));
      expect(mixer.rampGain).toHaveBeenCalledWith('file-2', 0.9, expect.any(Number));
      expect(mixer.setGain).not.toHaveBeenCalledWith('file-1', 0.9);

      fireEvent.click(screen.getByLabelText('Next track'));
      mixer.setGain.mockClear();
      fireEvent.click(screen.getByLabelText('File volume down'));
      expect(mixer.setGain).toHaveBeenCalledWith('file-1', 0.8);
      expect(mixer.setGain).toHaveBeenCalledWith('file-2', 0.8);
      expect(screen.getByTestId('bar-file-gain')).toHaveTextContent('80%');
    });

    it('files added after going live with an empty deck still reach the mixer', async () => {
      mockPublisherConnect.mockImplementation(async () => {
        await Promise.resolve();
        publisherCallbacksRef.current?.onSessionReady('cf-empty');
      });
      render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
      await waitFor(() => screen.getByTestId('go-live-panel'));
      fireEvent.click(screen.getByTestId('go-live-btn'));
      await waitFor(() => screen.getByTestId('end-btn'));

      const mixer = liveMixer();
      expect(mixer.addFileElement).not.toHaveBeenCalled();

      addFiles(['late']);
      await waitFor(() => within(screen.getByLabelText('Playlist')).getByText('late'));
      fireEvent.click(playlistJumpRows()[0]);

      expect(mixer.addFileElement).toHaveBeenCalledTimes(1);
      expect(mixer.setGain).toHaveBeenCalledWith('file-1', 1);
      expect(lastAudio().play).toHaveBeenCalled();
    });

    it('keeps the playback controls on screen while live with an empty queue', async () => {
      await goLiveWithFiles(['alpha']);
      fireEvent.click(screen.getByText('REMOVE ALL'));
      expect(screen.getByRole('group', { name: 'Playback controls' })).toBeInTheDocument();
    });

    it('a second GO LIVE stops the previous mixer before building a new one', async () => {
      // HostMixer's recorded results accumulate across the whole file, so index from here.
      const builtBefore = vi.mocked(HostMixer).mock.results.length;
      vi.useFakeTimers();
      try {
        render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
        await act(async () => { await Promise.resolve(); });
        await act(async () => {
          fireEvent.click(screen.getByTestId('go-live-btn'));
          await Promise.resolve();
        });

        const firstMixer = vi.mocked(HostMixer).mock.results[builtBefore].value;

        // Burn the retry budget so the FSM parks in `lost` (status 'error'). That path does NOT
        // tear down, so the old mixer and its source ids survive into the next GO LIVE — and
        // HostMixer's id counter restarts at 1, so a stale alt id would collide with a live source.
        for (let i = 0; i < 7; i++) {
          await act(async () => {
            publisherCallbacksRef.current?.onDispatch({ type: 'ERROR' });
            await vi.advanceTimersByTimeAsync(31_000);
          });
        }
        expect(firstMixer.stop).not.toHaveBeenCalled();

        await act(async () => {
          fireEvent.click(screen.getByTestId('go-live-btn'));
          await Promise.resolve();
        });

        expect(firstMixer.stop).toHaveBeenCalled();
        expect(vi.mocked(HostMixer).mock.results.length).toBe(builtBefore + 2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // The automatic save on END BROADCAST depends on that request succeeding and on the server
  // being able to read the chat. This path depends on neither: the host's own admin session
  // reads the rows, so the log stays recoverable after the fact.
  describe('chat log download', () => {
    function withChatRows(result: { data: unknown; error: null | { message: string } }) {
      const supabase = makeSupabase();
      const order = vi.fn().mockResolvedValue(result);
      (supabase.from as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        select: vi.fn().mockReturnValue({ order }),
      });
      return supabase;
    }

    beforeEach(() => {
      Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:x'), writable: true });
      Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true });
    });

    it('saves a file read directly through the admin session', async () => {
      const supabase = withChatRows({
        data: [{ display_name: 'Zed', body: 'hi', is_host: false, created_at: '2026-07-26T11:34:00.000Z' }],
        error: null,
      });
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      render(<GoLivePanel supabase={supabase} authToken={async () => 'token'} />);

      fireEvent.click(await screen.findByTestId('download-chat-btn'));

      await waitFor(() => expect(screen.getByText('SAVED 1 MESSAGE')).toBeInTheDocument());
      expect(click).toHaveBeenCalled();
      click.mockRestore();
    });

    it('reports the reason instead of silently saving nothing when the read fails', async () => {
      const supabase = withChatRows({ data: null, error: { message: 'permission denied' } });
      render(<GoLivePanel supabase={supabase} authToken={async () => 'token'} />);

      fireEvent.click(await screen.findByTestId('download-chat-btn'));

      await waitFor(() =>
        expect(screen.getByText('Could not read chat: permission denied')).toBeInTheDocument(),
      );
    });
  });

  // The restreamer runs on a different machine, so its console window is invisible when the host
  // broadcasts from elsewhere. These assert the wiring only; the state machine itself is covered
  // by deepBufferProbe.test.ts.
  describe('deep-buffer status badge', () => {
    async function goLive() {
      mockPublisherConnect.mockImplementation(async () => {
        await Promise.resolve();
        publisherCallbacksRef.current?.onSessionReady('cf-deep-buffer');
      });
      render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} />);
      await waitFor(() => screen.getByTestId('go-live-btn'));
      fireEvent.click(screen.getByTestId('go-live-btn'));
      await waitFor(() => screen.getByTestId('end-btn'), { timeout: 3000 });
    }

    function liveStationWith(streamUrl?: string) {
      vi.mocked(useStation).mockReturnValue({
        mode: 'live',
        live_title: 'Test',
        live_session: { cfSessionId: 'cf-deep-buffer', ...(streamUrl ? { streamUrl } : {}) },
        slow_mode_s: 0,
        locked: false,
      } as ReturnType<typeof useStation>);
    }

    it('shows OFF and never fetches when the station advertises no stream', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      liveStationWith();

      await goLive();

      expect(screen.getByTestId('deep-buffer-status')).toHaveTextContent('DEEP BUFFER: OFF');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('probes the advertised playlist and reports STARTING on the first read', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response('#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:7\n', { status: 200 }));
      liveStationWith('https://cdn.example/abc/stream.m3u8');

      await goLive();

      await waitFor(() =>
        expect(screen.getByTestId('deep-buffer-status')).toHaveTextContent('DEEP BUFFER: STARTING'),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://cdn.example/abc/stream.m3u8',
        expect.objectContaining({ cache: 'no-store' }),
      );
    });
  });
});

describe('GoLivePanel title pre-fill from the schedule', () => {
  const OFF = { mode: 'off', live_title: null, live_session: null, slow_mode_s: 0, locked: false } as unknown as ReturnType<typeof useStation>;
  const LIVE = { ...OFF, mode: 'live' } as unknown as ReturnType<typeof useStation>;
  const PSY = { title: 'Psy Night Vol. 7', when: '22:00 Israel' };
  const GOA = { title: 'Goa Classics 1998', when: '21:00 Israel' };
  const field = () => screen.getByPlaceholderText('Subspace Radio Live') as HTMLInputElement;
  const panel = (s: typeof PSY | null) => <GoLivePanel supabase={makeSupabase()} authToken={async () => 'token'} suggestedTitle={s} />;

  it('fills an empty title from the schedule and says where it came from', async () => {
    vi.mocked(useStation).mockReturnValue(OFF);
    render(panel(PSY));
    await waitFor(() => expect(field().value).toBe('Psy Night Vol. 7'));
    expect(screen.getByText('From schedule: Psy Night Vol. 7 · 22:00 Israel')).toBeInTheDocument();
  });

  it('does nothing while the station row is still loading', async () => {
    render(panel(PSY));
    await waitFor(() => screen.getByTestId('go-live-btn'));
    expect(field().value).toBe('');
  });

  it('does nothing while the station is live (a second console opened mid-show)', async () => {
    vi.mocked(useStation).mockReturnValue(LIVE);
    render(panel(PSY));
    await act(async () => {});
    expect(field().value).toBe('');
  });

  it('leaves a title the host typed alone, and drops the hint', async () => {
    vi.mocked(useStation).mockReturnValue(OFF);
    const { rerender } = render(panel(null));
    fireEvent.change(field(), { target: { value: 'My own title' } });
    rerender(panel(PSY));
    await act(async () => {});
    expect(field().value).toBe('My own title');
    expect(screen.queryByText(/From schedule:/)).toBeNull();
  });

  it('leaves a cleared title empty, so the host can show LIVE DJ', async () => {
    vi.mocked(useStation).mockReturnValue(OFF);
    const { rerender } = render(panel(PSY));
    await waitFor(() => expect(field().value).toBe('Psy Night Vol. 7'));
    fireEvent.change(field(), { target: { value: '' } });
    rerender(panel({ ...PSY }));
    await act(async () => {});
    expect(field().value).toBe('');
  });

  it('follows the schedule while the field still holds the earlier pre-fill', async () => {
    vi.mocked(useStation).mockReturnValue(OFF);
    const { rerender } = render(panel(PSY));
    await waitFor(() => expect(field().value).toBe('Psy Night Vol. 7'));
    rerender(panel(GOA));
    await waitFor(() => expect(field().value).toBe('Goa Classics 1998'));
  });

  it('never re-titles after a lost connection, and GO LIVE sends the original title', async () => {
    vi.mocked(useStation).mockReturnValue(OFF);
    const { rerender } = render(panel(PSY));
    await waitFor(() => expect(field().value).toBe('Psy Night Vol. 7'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => expect(mockPublisherConnect).toHaveBeenCalled());
    expect(mockPublisherConnect.mock.calls[mockPublisherConnect.mock.calls.length - 1]?.[1]).toBe('Psy Night Vol. 7');
    act(() => { publisherCallbacksRef.current?.onFatal?.('Connection lost.'); });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Connection lost'));
    rerender(panel(GOA));
    await act(async () => {});
    expect(field().value).toBe('Psy Night Vol. 7');
    mockPublisherConnect.mockClear();
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => expect(mockPublisherConnect).toHaveBeenCalled());
    expect(mockPublisherConnect.mock.calls[mockPublisherConnect.mock.calls.length - 1]?.[1]).toBe('Psy Night Vol. 7');
  });

  it('after END BROADCAST, an empty field takes the next show again', async () => {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-prefill');
    });
    vi.mocked(useStation).mockReturnValue(OFF);
    const { rerender } = render(panel(PSY));
    await waitFor(() => expect(field().value).toBe('Psy Night Vol. 7'));
    fireEvent.change(field(), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
    fireEvent.click(screen.getByTestId('end-btn'));
    fireEvent.click(screen.getByTestId('end-confirm-btn'));
    await waitFor(() => screen.getByTestId('go-live-btn'));
    rerender(panel(GOA));
    await waitFor(() => expect(field().value).toBe('Goa Classics 1998'));
  });
});

describe('GoLivePanel host console H2 deck features', () => {
  function setFiles(names: string[]) {
    const input = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    Object.defineProperty(input, 'files', {
      value: names.map((n) => new File([''], `${n}.mp3`, { type: 'audio/mpeg' })),
      configurable: true,
    });
    fireEvent.change(input);
  }

  async function goLiveWithFiles(names: string[]) {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-h2');
    });
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));
    setFiles(names);
    await waitFor(() => within(screen.getByLabelText('Playlist')).getByText(names[0]));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
  }

  const rowNames = () =>
    within(screen.getByLabelText('Playlist')).getAllByRole('button')
      .filter((b) => b.hasAttribute('data-track-name'))
      .map((b) => b.querySelector('[title]')?.textContent);

  const rowFor = (n: string) => within(screen.getByLabelText('Playlist')).getByText(n).closest('li')!;

  const lastAudio = () => audioInstances[audioInstances.length - 1];

  it('NEXT on a row moves it to play right after the current track, without touching audio', async () => {
    await goLiveWithFiles(['alpha', 'beta', 'gamma', 'delta']);
    const el = lastAudio();
    const src = el.src;
    el.pause.mockClear();

    expect(screen.queryByLabelText('Play beta next')).not.toBeInTheDocument(); // already next
    fireEvent.click(screen.getByLabelText('Play delta next'));

    await waitFor(() => expect(rowNames()).toEqual(['alpha', 'delta', 'beta', 'gamma']));
    expect(el.src).toBe(src);
    expect(el.pause).not.toHaveBeenCalled();
  });

  it('CLEAR PLAYED removes the tracks above the current one and shows how many', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    await goLiveWithFiles(['alpha', 'beta', 'gamma']);
    expect(screen.getByText('CLEAR PLAYED')).toBeDisabled();

    fireEvent.click(screen.getByLabelText('Next track'));
    fireEvent.click(screen.getByLabelText('Next track')); // now on gamma
    await waitFor(() => expect(screen.getByText('CLEAR PLAYED (2)')).not.toBeDisabled());

    fireEvent.click(screen.getByText('CLEAR PLAYED (2)'));
    await waitFor(() => expect(rowNames()).toEqual(['gamma']));
    expect(screen.getByText('CLEAR PLAYED')).toBeDisabled();
  });

  describe('the info card follows the air', () => {
    const list = () => within(screen.getByLabelText('Playlist'));
    const pick = (n: string) => fireEvent.click(list().getByText(n));
    const nameBtn = (n: string) => within(rowFor(n)).getByText(n).closest('button')!;
    const card = () => within(screen.getByLabelText('Track info'));

    it('a track change clears the pick: the card returns to ON AIR and the action line closes', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma', 'delta']);
      pick('gamma');
      await waitFor(() => expect(card().getByText('SELECTED')).toBeInTheDocument());
      expect(within(rowFor('gamma')).getByTestId('row-actions')).toBeInTheDocument();

      fireEvent.click(screen.getByLabelText('Next track'));
      await waitFor(() => expect(card().getByText('ON AIR')).toBeInTheDocument());
      expect(card().getByTitle('beta')).toBeInTheDocument();
      expect(screen.queryByTestId('row-actions')).not.toBeInTheDocument();
      expect(nameBtn('gamma')).toHaveAttribute('aria-pressed', 'false');
    });

    it('with no track change the pick stays', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma']);
      pick('gamma');
      await waitFor(() => expect(card().getByText('SELECTED')).toBeInTheDocument());
      expect(nameBtn('gamma')).toHaveAttribute('aria-pressed', 'true');
      expect(within(rowFor('gamma')).getByTestId('row-actions')).toBeInTheDocument();
    });

    it('playing the picked row from its number clears the pick too', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma']);
      pick('beta');
      await waitFor(() => screen.getByTestId('row-actions'));
      fireEvent.click(list().getByLabelText('Play beta'));
      await waitFor(() => expect(list().getByLabelText('Play beta')).toHaveAttribute('aria-current', 'true'));
      expect(nameBtn('beta')).toHaveAttribute('aria-pressed', 'false');
      expect(screen.queryByTestId('row-actions')).not.toBeInTheDocument();
    });

    it('a track ending on its own returns the card to ON AIR (the reported case)', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma']);
      pick('gamma');
      await waitFor(() => expect(card().getByText('SELECTED')).toBeInTheDocument());

      act(() => { lastAudio().onended?.(); });
      await waitFor(() => expect(card().getByText('ON AIR')).toBeInTheDocument());
      expect(card().getByTitle('beta')).toBeInTheDocument();
      expect(nameBtn('gamma')).toHaveAttribute('aria-pressed', 'false');
    });

    it('a row picked before GO LIVE is cleared when the first track starts', async () => {
      mockPublisherConnect.mockImplementation(async () => {
        await Promise.resolve();
        publisherCallbacksRef.current?.onSessionReady('cf-h2');
      });
      render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
      await waitFor(() => screen.getByTestId('go-live-panel'));
      setFiles(['alpha', 'beta', 'gamma']);
      await waitFor(() => list().getByText('alpha'));
      pick('gamma');
      await waitFor(() => expect(nameBtn('gamma')).toHaveAttribute('aria-pressed', 'true'));

      fireEvent.click(screen.getByTestId('go-live-btn'));
      await waitFor(() => screen.getByTestId('end-btn'));
      await waitFor(() => expect(card().getByText('ON AIR')).toBeInTheDocument());
      expect(card().getByTitle('alpha')).toBeInTheDocument();
      expect(nameBtn('gamma')).toHaveAttribute('aria-pressed', 'false');
    });
  });

  describe('phone window on a long deck', () => {
    const names = Array.from({ length: 12 }, (_, i) => `t${String(i).padStart(2, '0')}`);
    const phoneHidden = (n: string) => rowFor(n).className.includes('max-md:hidden');

    it('collapsed, a phone shows the playing track and the next six, and counts the rest', async () => {
      await goLiveWithFiles(names);
      for (let k = 0; k < 3; k++) fireEvent.click(screen.getByLabelText('Next track'));
      await waitFor(() => expect(screen.getByRole('button', { name: /3 played above/ })).toBeInTheDocument());

      expect(names.filter(phoneHidden)).toEqual(['t00', 't01', 't02', 't10', 't11']);
      expect(screen.getByRole('button', { name: /2 more below/ })).toBeInTheDocument();
    });

    it('EXPAND shows every row on a phone and the count lines go away', async () => {
      await goLiveWithFiles(names);
      for (let k = 0; k < 3; k++) fireEvent.click(screen.getByLabelText('Next track'));
      await waitFor(() => screen.getByRole('button', { name: /3 played above/ }));

      fireEvent.click(screen.getByRole('button', { name: 'EXPAND' }));
      expect(names.filter(phoneHidden)).toEqual([]);
      expect(screen.queryByRole('button', { name: /played above/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /more below/ })).not.toBeInTheDocument();
    });

    it('tapping a count line expands the deck', async () => {
      await goLiveWithFiles(names);
      fireEvent.click(screen.getByRole('button', { name: /5 more below/ }));
      expect(screen.getByRole('button', { name: 'COLLAPSE' })).toBeInTheDocument();
      expect(names.filter(phoneHidden)).toEqual([]);
    });

    it('a short deck shows no count lines', async () => {
      await goLiveWithFiles(names.slice(0, 5));
      expect(screen.queryByRole('button', { name: /played above|more below/ })).not.toBeInTheDocument();
    });
  });

  it('rows above the current one read PLAYED; later rows get an estimated start', async () => {
    await goLiveWithFiles(['alpha', 'beta', 'gamma']);
    fireEvent.click(screen.getByLabelText('Next track'));
    await waitFor(() => {
      const airs = screen.getAllByTestId('airs-at').map((e) => e.textContent);
      expect(airs[0]).toBe('PLAYED');
      expect(airs[1]).not.toBe('PLAYED');
    });
  });

  it('before going live the SET line estimates from now', async () => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation((f) => (f as File).name);
    durationByName['one.mp3'] = 600;
    durationByName['two.mp3'] = 300;
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));
    setFiles(['one', 'two']);
    // 600 + 300 - one 12s crossfade (AUTO-MIX is on by default)
    await waitFor(() => expect(screen.getByTestId('set-line')).toHaveTextContent('2 TRACKS · 14:48 WITH 12s FADES · ENDS ~'));
    expect(screen.getByTestId('set-line')).toHaveTextContent('IF YOU GO LIVE NOW');
  });

  it('FADE goes down to 0 (gapless) and the set line says so', async () => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation((f) => (f as File).name);
    durationByName['one.mp3'] = 600;
    durationByName['two.mp3'] = 300;
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));
    setFiles(['one', 'two']);
    const fade = await screen.findByLabelText('Crossfade seconds');
    expect(fade).toHaveAttribute('min', '0');
    fireEvent.change(fade, { target: { value: '0' } });
    // no overlap at 0: 600 + 300 s
    await waitFor(() => expect(screen.getByTestId('set-line')).toHaveTextContent('2 TRACKS · 15:00 GAPLESS · ENDS ~'));
    expect(screen.getByTestId('set-line')).not.toHaveTextContent('0s FADES');
  });

  it('files dropped from the desktop join the deck; a playlist row drag adds nothing', async () => {
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));
    const zone = screen.getByTestId('deck-drop');

    fireEvent.drop(zone, { dataTransfer: { types: [], items: [], files: [] } });
    expect(screen.queryByLabelText('Playlist')).not.toBeInTheDocument();

    const dropped = new File([''], 'dropped.mp3', { type: 'audio/mpeg' });
    const notAudio = new File([''], 'cover.jpg', { type: 'image/jpeg' });
    fireEvent.drop(zone, { dataTransfer: { types: ['Files'], items: [], files: [dropped, notAudio] } });
    await waitFor(() => expect(within(screen.getByLabelText('Playlist')).getByText('dropped')).toBeInTheDocument());
    expect(screen.queryByText('cover')).not.toBeInTheDocument();
  });

  it('shows the embedded artist, album and year under the track on air', async () => {
    await goLiveWithFiles(['tagged']);
    await waitFor(() =>
      expect(screen.getByTestId('now-tags')).toHaveTextContent('ARTISTSubspace Resonator'));
    expect(screen.getByTestId('now-tags')).toHaveTextContent('ALBUMThe Continuum');
    expect(screen.getByTestId('now-tags')).toHaveTextContent('YEAR2026');
  });

  it('clicking a track name shows its details without playing it; the number plays it', async () => {
    await goLiveWithFiles(['alpha', 'tagged']);
    const el = lastAudio();
    const src = el.src;
    const list = within(screen.getByLabelText('Playlist'));
    fireEvent.click(list.getByText('tagged'));
    await waitFor(() =>
      expect(screen.getByTestId('now-tags')).toHaveTextContent('ARTISTSubspace Resonator'));
    expect(screen.getByText('SELECTED')).toBeInTheDocument();
    expect(el.src).toBe(src);
    expect(list.getByLabelText('Play alpha')).toHaveAttribute('aria-current', 'true');

    fireEvent.click(list.getByLabelText('Play tagged'));
    await waitFor(() => expect(list.getByLabelText('Play tagged')).toHaveAttribute('aria-current', 'true'));
  });

  it('with REPEAT on, adding files waits for the fade too', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    fireEvent.click(screen.getByLabelText('Repeat all: off'));
    const el = lastAudio();
    el.duration = 100;
    el.currentTime = 96;
    act(() => { el.ontimeupdate?.(); });
    const inputs = screen.getByTestId('go-live-panel').querySelectorAll('input[type=file]');
    inputs.forEach((i) => expect(i).toBeDisabled());
  });

  it('the narrow-screen second line carries the air time and length', async () => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation((f) => (f as File).name);
    durationByName['alpha.mp3'] = 185;
    durationByName['beta.mp3'] = 60;
    await goLiveWithFiles(['alpha', 'beta']);
    await waitFor(() => expect(within(rowFor('beta')).getByTestId('row-meta')).toHaveTextContent('1:00'));
    const airs = within(rowFor('beta')).getByTestId('airs-at').textContent;
    expect(within(rowFor('beta')).getByTestId('row-meta').textContent).toBe(`${airs} · 1:00`);
    expect(screen.getAllByTestId('airs-at')).toHaveLength(2);
  });

  it('tapping a name opens its action line with tags; tapping again closes it', async () => {
    await goLiveWithFiles(['alpha', 'tagged']);
    fireEvent.click(within(screen.getByLabelText('Playlist')).getByText('tagged'));
    const line = await waitFor(() => within(rowFor('tagged')).getByTestId('row-actions'));
    await waitFor(() => expect(line).toHaveTextContent('Subspace Resonator'));
    expect(within(line).getByRole('button', { name: 'Play tagged now' })).toBeInTheDocument();
    expect(within(line).getByRole('button', { name: 'Remove tagged from the set' })).toBeInTheDocument();
    expect(within(line).queryByRole('button', { name: 'Cue tagged to play next' })).not.toBeInTheDocument(); // already next
    expect(within(rowFor('alpha')).queryByTestId('row-actions')).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByLabelText('Playlist')).getByText('tagged'));
    await waitFor(() => expect(within(rowFor('tagged')).queryByTestId('row-actions')).not.toBeInTheDocument());
  });

  it('the action line never offers REMOVE or PLAY NOW on the track on air', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    fireEvent.click(within(screen.getByLabelText('Playlist')).getByText('alpha'));
    const line = await waitFor(() => within(rowFor('alpha')).getByTestId('row-actions'));
    expect(within(line).queryByRole('button', { name: 'Remove alpha from the set' })).not.toBeInTheDocument();
    expect(within(line).queryByRole('button', { name: 'Play alpha now' })).not.toBeInTheDocument();
  });

  async function goLiveWithInput() {
    mockEnumerateDevices.mockReset();
    mockEnumerateDevices
      .mockResolvedValueOnce([{ kind: 'audioinput', deviceId: 'dev-1', label: '', groupId: '' }])
      .mockResolvedValue([{ kind: 'audioinput', deviceId: 'dev-1', label: 'Built-in Microphone', groupId: '' }]);
    (navigator.mediaDevices as unknown as { getUserMedia: unknown }).getUserMedia =
      vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] });
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-input');
    });
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    fireEvent.click(await screen.findByTestId('enable-audio-btn'));
    await waitFor(() => screen.getByText('Built-in Microphone'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
    const mixer = vi.mocked(HostMixer).mock.results[vi.mocked(HostMixer).mock.results.length - 1].value;
    await waitFor(() => expect(mixer.addAudioDevice).toHaveBeenCalled());
    return mixer;
  }

  // The pre-show INPUT LEVEL meter opens its own capture (echoCancellation: false) and AudioContext.
  function installMeterCapture(opts: { deferred?: boolean; ctxThrows?: boolean } = {}) {
    const stop = vi.fn();
    const close = vi.fn().mockResolvedValue(undefined);
    let resolveMeter: () => void = () => {};
    const meterCalls: unknown[] = [];
    (navigator.mediaDevices as unknown as { getUserMedia: unknown }).getUserMedia = vi.fn(
      (c: { audio: unknown }) => {
        const stream = { getTracks: () => [{ stop }] };
        if (c.audio === true) return Promise.resolve({ getTracks: () => [{ stop: vi.fn() }] });
        meterCalls.push(c);
        if (!opts.deferred) return Promise.resolve(stream);
        return new Promise((r) => { resolveMeter = () => r(stream); });
      },
    );
    vi.stubGlobal('AudioContext', vi.fn(function () {
      if (opts.ctxThrows) throw new Error('no audio engine');
      return {
        createMediaStreamSource: () => ({ connect: vi.fn() }),
        createAnalyser: () => ({ fftSize: 2048, getFloatTimeDomainData: vi.fn() }),
        close,
      };
    }));
    return { stop, close, meterCalls, resolveMeter: () => resolveMeter() };
  }

  async function enableAudioThenGoLive(onEnabled?: () => Promise<void>) {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-meter');
    });
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    fireEvent.click(await screen.findByTestId('enable-audio-btn'));
    await waitFor(() => screen.getByText('Virtual Cable In'));
    await onEnabled?.();
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
  }

  it('the pre-show meter stops its capture and closes its context on GO LIVE', async () => {
    const cap = installMeterCapture();
    try {
      await enableAudioThenGoLive(async () => {
        await waitFor(() => expect(cap.meterCalls.length).toBeGreaterThan(0));
        await act(async () => { await Promise.resolve(); });
      });
      await waitFor(() => expect(cap.stop).toHaveBeenCalled());
      expect(cap.close).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a capture that resolves after the meter closed is stopped', async () => {
    const cap = installMeterCapture({ deferred: true });
    try {
      await enableAudioThenGoLive(async () => {
        await waitFor(() => expect(cap.meterCalls.length).toBeGreaterThan(0));
      });
      await act(async () => { cap.resolveMeter(); await Promise.resolve(); await Promise.resolve(); });
      expect(cap.stop).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a capture is stopped when the audio engine fails to start', async () => {
    const cap = installMeterCapture({ ctxThrows: true });
    try {
      render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
      fireEvent.click(await screen.findByTestId('enable-audio-btn'));
      await waitFor(() => expect(cap.meterCalls.length).toBeGreaterThan(0));
      await waitFor(() => expect(cap.stop).toHaveBeenCalled());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('on air with the input connected, CH 1 shows the live input meter, and DISCONNECT removes it', async () => {
    await goLiveWithInput();
    expect(await screen.findByTestId('live-input-meter')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('toggle-input-btn'));
    await waitFor(() => expect(screen.queryByTestId('live-input-meter')).not.toBeInTheDocument());
  });

  it('on air the CH 1 device hint is gone (the device is already chosen; short laptops need the room)', async () => {
    await goLiveWithInput();
    expect(screen.queryByText(/Microphone, or a virtual device/)).not.toBeInTheDocument();
  });

  it('the live meter reads the reconnected source', async () => {
    const mixer = await goLiveWithInput();
    fireEvent.click(await screen.findByText('DISCONNECT INPUT'));
    mixer.addAudioDevice.mockResolvedValueOnce('src-2');
    fireEvent.click(await screen.findByText('CONNECT INPUT'));
    await waitFor(() => expect(mixer.sourceLevel).toHaveBeenCalledWith('src-2'));
  });

  it('the phone Input volume buttons reach the device source', async () => {
    mockEnumerateDevices.mockReset();
    mockEnumerateDevices
      .mockResolvedValueOnce([{ kind: 'audioinput', deviceId: 'dev-1', label: '', groupId: '' }])
      .mockResolvedValue([{ kind: 'audioinput', deviceId: 'dev-1', label: 'Built-in Microphone', groupId: '' }]);
    (navigator.mediaDevices as unknown as { getUserMedia: unknown }).getUserMedia =
      vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] });
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-input');
    });
    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    await waitFor(() => screen.getByTestId('enable-audio-btn'));
    expect(screen.queryByLabelText('Input volume up')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('enable-audio-btn'));
    await waitFor(() => screen.getByText('Built-in Microphone'));
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
    const mixer = vi.mocked(HostMixer).mock.results[vi.mocked(HostMixer).mock.results.length - 1].value;
    await waitFor(() => expect(mixer.addAudioDevice).toHaveBeenCalled());
    mixer.setGain.mockClear();
    fireEvent.click(screen.getByLabelText('Input volume up'));
    expect(mixer.setGain).toHaveBeenCalledWith('src-1', 1.1);
  });

  it('the bar play and skip buttons drive the deck', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    fireEvent.click(screen.getByLabelText('Skip to next track'));
    await waitFor(() => expect(within(screen.getByLabelText('Playlist')).getByLabelText('Play beta')).toHaveAttribute('aria-current', 'true'));
    const el = lastAudio();
    el.pause.mockClear();
    fireEvent.click(screen.getByLabelText('Play or pause the deck'));
    expect(el.pause).toHaveBeenCalled();
  });

  it('the on-air row keeps its guard after the connection is lost (the deck plays on)', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    mockPublisherConnect.mockImplementation(async () => {}); // reconnect attempts never succeed
    vi.useFakeTimers();
    try {
      for (let i = 0; i < 8; i++) {
        await act(async () => {
          publisherCallbacksRef.current?.onDispatch({ type: 'ERROR' });
          await vi.advanceTimersByTimeAsync(31_000);
        });
      }
    } finally {
      vi.useRealTimers();
    }
    expect(screen.getByTestId('go-live-btn')).toBeInTheDocument(); // status 'error', the lost state
    fireEvent.click(within(screen.getByLabelText('Playlist')).getByText('alpha'));
    const line = await waitFor(() => within(rowFor('alpha')).getByTestId('row-actions'));
    expect(within(line).queryByRole('button', { name: 'Remove alpha from the set' })).not.toBeInTheDocument();
    expect(within(line).queryByRole('button', { name: 'Play alpha now' })).not.toBeInTheDocument();
  });

  it('PLAY NEXT closes the action line and leaves focus on the cued name', async () => {
    await goLiveWithFiles(['alpha', 'beta', 'gamma', 'delta']);
    fireEvent.click(within(screen.getByLabelText('Playlist')).getByText('delta'));
    fireEvent.click(await waitFor(() => screen.getByRole('button', { name: 'Cue delta to play next' })));
    await waitFor(() => expect(screen.queryByTestId('row-actions')).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement?.getAttribute('data-track-name')).toBeTruthy());
    expect(document.activeElement?.querySelector('[title]')?.textContent).toBe('delta');
  });

  it('SHUFFLE closes an open action line', async () => {
    await goLiveWithFiles(['alpha', 'beta', 'gamma', 'delta']);
    fireEvent.click(within(screen.getByLabelText('Playlist')).getByText('delta'));
    await waitFor(() => screen.getByTestId('row-actions'));
    fireEvent.click(screen.getByText('SHUFFLE'));
    await waitFor(() => expect(screen.queryByTestId('row-actions')).not.toBeInTheDocument());
  });

  it('PLAY NEXT in the action line cues without touching audio', async () => {
    await goLiveWithFiles(['alpha', 'beta', 'gamma', 'delta']);
    const el = lastAudio();
    const src = el.src;
    el.pause.mockClear();
    fireEvent.click(within(screen.getByLabelText('Playlist')).getByText('delta'));
    fireEvent.click(await waitFor(() => screen.getByRole('button', { name: 'Cue delta to play next' })));
    await waitFor(() => expect(rowNames()).toEqual(['alpha', 'delta', 'beta', 'gamma']));
    expect(el.src).toBe(src);
    expect(el.pause).not.toHaveBeenCalled();
  });
});

// SCHEDULE RUNNER (Release 2, task 5): the runner drives the panel only through this handle,
// which calls the panel's existing GO LIVE, deck and END paths.
describe('GoLivePanel SCHEDULE RUNNER handle', () => {
  const lastOf = <T,>(xs: T[]): T | undefined => xs[xs.length - 1];
  const tracks = (names: string[]) =>
    names.map((n) => ({ file: new File([''], `${n.replace(/ /g, '_')}.mp3`, { type: 'audio/mpeg' }), name: n }));
  const npSends = (sb: ReturnType<typeof makeSupabase>) =>
    (sb.channel as unknown as ReturnType<typeof vi.fn>).mock.results
      .flatMap((r) => (r.value.send as ReturnType<typeof vi.fn>).mock.calls)
      .map((c) => c[0])
      .filter((m: { event: string }) => m.event === 'np');

  async function mount(over: { onQueueFinished?: () => void } = {}) {
    mockPublisherConnect.mockClear();
    const ref = createRef<GoLiveHandle>();
    const sb = makeSupabase();
    render(<GoLivePanel ref={ref} supabase={sb} authToken={async () => 'tok'} {...over} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    return { ref, sb };
  }
  async function autoLive(ref: React.RefObject<GoLiveHandle | null>, neonMode: 'tracks' | 'title' = 'tracks') {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-auto');
    });
    await act(async () => { await ref.current!.goLiveAuto({ title: 'Psy Night Vol. 7', neonMode }); });
    await waitFor(() => screen.getByTestId('end-btn'));
  }

  it('goes live with the given title, the off-air condition, no input device and nothing playing', async () => {
    const { ref } = await mount();
    await autoLive(ref);
    expect(mockPublisherConnect).toHaveBeenCalledWith(expect.anything(), 'Psy Night Vol. 7', 'off');
    expect(mixerInstanceRef.current && (mixerInstanceRef.current as unknown as { addAudioDevice: ReturnType<typeof vi.fn> }).addAudioDevice).not.toHaveBeenCalled();
    expect(audioInstances.every((a) => a.play.mock.calls.length === 0)).toBe(true);
  });

  it('manual GO LIVE never sends a condition', async () => {
    await mount();
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-manual');
    });
    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
    expect(mockPublisherConnect.mock.calls[0][2]).toBeUndefined();
  });

  it('drops "off" once live, and later reconnects carry the broadcast id the runner sets', async () => {
    const { ref } = await mount();
    vi.useFakeTimers();
    try {
      mockPublisherConnect.mockImplementation(async () => {
        await Promise.resolve();
        publisherCallbacksRef.current?.onSessionReady('cf-auto');
      });
      await act(async () => { await ref.current!.goLiveAuto({ title: 'T', neonMode: 'tracks' }); });
      act(() => ref.current!.setExpect('2026-11-28T20:00:00.000Z'));
      mockPublisherConnect.mockImplementation(async () => {});
      for (let i = 0; i < 8; i++) {
        await act(async () => {
          publisherCallbacksRef.current?.onDispatch({ type: i === 0 ? 'DISCONNECTED' : 'ERROR' });
          await vi.advanceTimersByTimeAsync(31_000);
        });
      }
      const calls = mockPublisherConnect.mock.calls;
      expect(calls.length).toBeGreaterThan(1);
      expect(calls[0][2]).toBe('off');
      expect(calls.slice(1).every((c) => c[2] === '2026-11-28T20:00:00.000Z')).toBe(true);
      let resumed = false;
      act(() => { resumed = ref.current!.reconnect(); });
      expect(resumed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reconnect() does nothing unless the connection is lost', async () => {
    const { ref } = await mount();
    await autoLive(ref);
    let resumed = true;
    act(() => { resumed = ref.current!.reconnect(); });
    expect(resumed).toBe(false);
  });

  it('loads the show with its neon names, REPEAT off, and plays', async () => {
    const { ref, sb } = await mount();
    await autoLive(ref);
    act(() => ref.current!.loadAndPlay(tracks(['Opening Ritual', 'Deep Space'])));
    await waitFor(() => expect(screen.getByLabelText('Playlist')).toHaveTextContent('Opening Ritual'));
    expect(audioInstances.some((a) => a.play.mock.calls.length > 0)).toBe(true);
    expect(lastOf(npSends(sb))?.payload).toMatchObject({ name: 'Opening Ritual', mode: 'always' });
    expect(screen.getByRole('button', { name: /repeat/i })).toHaveAttribute('aria-pressed', 'false');
  });

  it('loads with REPEAT on for a repeating show, and switches it mid-show', async () => {
    const { ref } = await mount();
    await autoLive(ref);
    act(() => ref.current!.loadAndPlay(tracks(['A', 'B']), { repeat: true }));
    const repeatBtn = () => screen.getByRole('button', { name: /repeat/i });
    await waitFor(() => expect(repeatBtn()).toHaveAttribute('aria-pressed', 'true'));
    act(() => ref.current!.setRepeat(false));
    await waitFor(() => expect(repeatBtn()).toHaveAttribute('aria-pressed', 'false'));
  });

  it('SHOW TITLE hides track names from listeners', async () => {
    const { ref, sb } = await mount();
    await autoLive(ref, 'title');
    act(() => ref.current!.loadAndPlay(tracks(['Opening Ritual'])));
    await waitFor(() => expect(lastOf(npSends(sb))?.payload).toMatchObject({ mode: 'off' }));
  });

  it('reports the end of the queue exactly once', async () => {
    const onQueueFinished = vi.fn();
    const { ref } = await mount({ onQueueFinished });
    await autoLive(ref);
    act(() => ref.current!.loadAndPlay(tracks(['A', 'B'])));
    const el = () => audioInstances.find((a) => a.onended)!;
    act(() => el().onended!());
    expect(onQueueFinished).not.toHaveBeenCalled();
    act(() => el().onended!());
    expect(onQueueFinished).toHaveBeenCalledTimes(1);
    act(() => el().onended!());
    expect(onQueueFinished).toHaveBeenCalledTimes(1);
  });

  it('skips a file that will not play when the runner owns the deck, without an error banner', async () => {
    const onQueueFinished = vi.fn();
    const { ref } = await mount({ onQueueFinished });
    await autoLive(ref);
    act(() => ref.current!.loadAndPlay(tracks(['Broken', 'Good'])));
    const el = audioInstances.find((a) => a.onended)! as unknown as { onerror: () => void };
    act(() => el.onerror());
    await waitFor(() => expect(screen.getByLabelText('Playlist')).toHaveTextContent('Good'));
    expect(screen.queryByText(/Could not play Broken/)).toBeNull();
    act(() => el.onerror());
    expect(onQueueFinished).toHaveBeenCalledTimes(1);
  });

  it('ends with the broadcast condition, and reports a refusal as busy', async () => {
    const { ref } = await mount();
    await autoLive(ref);
    vi.mocked(fetch).mockClear();
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 409, json: () => Promise.resolve({}) } as Response);
    let res: { ok: boolean; busy: boolean } | undefined;
    await act(async () => { res = await ref.current!.endAuto('2026-11-28T20:00:00.000Z'); });
    const body = JSON.parse((vi.mocked(fetch).mock.calls[0][1] as RequestInit).body as string);
    expect(body).toEqual({ phase: 'end-broadcast', expect: '2026-11-28T20:00:00.000Z' });
    expect(res).toEqual({ ok: false, busy: true });
    await waitFor(() => screen.getByTestId('go-live-btn'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('manual END never sends a condition', async () => {
    const { ref } = await mount();
    await autoLive(ref);
    vi.mocked(fetch).mockClear();
    fireEvent.click(screen.getByTestId('end-btn'));
    fireEvent.click(screen.getByTestId('end-confirm-btn'));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(JSON.parse((vi.mocked(fetch).mock.calls[0][1] as RequestInit).body as string)).toEqual({ phase: 'end-broadcast' });
  });

  it('refreshes the token the unload beacon uses', async () => {
    let token = 'old';
    const ref = createRef<GoLiveHandle>();
    render(<GoLivePanel ref={ref} supabase={makeSupabase()} authToken={async () => token} />);
    await waitFor(() => screen.getByTestId('go-live-btn'));
    await autoLive(ref);
    token = 'fresh';
    await act(async () => { await ref.current!.refreshToken(); });
    vi.mocked(fetch).mockClear();
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect((vi.mocked(fetch).mock.calls[0][1] as { headers: Record<string, string> }).headers.Authorization).toBe('Bearer fresh');
  });

  it('reports its state to the runner: connection, playing, status and the error text', async () => {
    const { ref } = await mount();
    expect(ref.current!.status()).toMatchObject({ connection: 'idle', playing: false, broadcast: 'idle', error: '' });
    await autoLive(ref);
    act(() => ref.current!.loadAndPlay(tracks(['A'])));
    await waitFor(() => expect(ref.current!.status()).toMatchObject({ connection: 'live', playing: true, broadcast: 'live' }));
    act(() => { publisherCallbacksRef.current?.onFatal?.('The station is already live from another console.'); });
    await waitFor(() => expect(ref.current!.status()).toMatchObject({ broadcast: 'error', error: 'The station is already live from another console.' }));
  });

  it('can resume its own half-started broadcast instead of demanding off air', async () => {
    const { ref } = await mount();
    mockPublisherConnect.mockImplementation(async () => {});
    await act(async () => { await ref.current!.goLiveAuto({ title: 'T', neonMode: 'tracks', expect: '2026-11-28T20:00:00.000Z' }); });
    expect(mockPublisherConnect).toHaveBeenCalledWith(expect.anything(), 'T', '2026-11-28T20:00:00.000Z');
  });
});
