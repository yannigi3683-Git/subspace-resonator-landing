import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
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
    await waitFor(() => expect(screen.getByText('track')).toBeInTheDocument());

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
      expect(screen.getByText('my track')).toBeInTheDocument();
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
    expect(screen.queryByText(/~/)).not.toBeInTheDocument();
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

    await waitFor(() => screen.getByText('broken'));
    expect(within(screen.getByLabelText('Playlist')).getByText('--:--')).toBeInTheDocument();
  });
});

describe('GoLivePanel file deck transport (Phase B)', () => {
  async function goLiveWithFiles(names: string[]) {
    mockPublisherConnect.mockImplementation(async () => {
      await Promise.resolve();
      publisherCallbacksRef.current?.onSessionReady('cf-deck');
    });

    render(<GoLivePanel supabase={makeSupabase()} authToken={async () => 't'} />);
    await waitFor(() => screen.getByTestId('go-live-panel'));

    const fileInput = screen.getByTestId('go-live-panel').querySelector('input[type=file]')!;
    const files = names.map((n) => new File([''], `${n}.mp3`, { type: 'audio/mpeg' }));
    Object.defineProperty(fileInput, 'files', { value: files, configurable: true });
    fireEvent.change(fileInput);
    await waitFor(() => screen.getByText(names[0]));

    fireEvent.click(screen.getByTestId('go-live-btn'));
    await waitFor(() => screen.getByTestId('end-btn'));
  }

  function playlistJumpRows() {
    return within(screen.getByLabelText('Playlist'))
      .getAllByRole('button')
      .filter((b) => !b.getAttribute('aria-label')?.startsWith('Remove'));
  }

  const lastAudio = () => audioInstances[audioInstances.length - 1];

  it('marks the first track current when the broadcast starts', async () => {
    await goLiveWithFiles(['alpha', 'beta']);
    const rows = playlistJumpRows();
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(rows[1]).not.toHaveAttribute('aria-current', 'true');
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
      await waitFor(() => screen.getByText('bravo'));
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

    it('REMOVE ALL during a crossfade pauses BOTH decks', async () => {
      await goLiveWithFiles(['alpha', 'beta']);
      const { outEl, inEl } = startFade();
      expect(inEl).not.toBe(outEl);
      outEl.pause.mockClear();

      fireEvent.click(screen.getByText('REMOVE ALL'));

      expect(outEl.pause).toHaveBeenCalled();
      expect(inEl.pause).toHaveBeenCalled();
    });

    it('removing the incoming track mid-fade aborts the fade and keeps the outgoing track playing', async () => {
      await goLiveWithFiles(['alpha', 'beta']);
      const mixer = liveMixer();
      const { outEl, inEl } = startFade();
      mixer.setGain.mockClear();

      vi.useFakeTimers();
      try {
        fireEvent.click(screen.getByLabelText('Remove beta'));

        expect(inEl.pause).toHaveBeenCalled();
        expect(mixer.setGain).toHaveBeenCalledWith('file-2', 0); // incoming muted
        expect(mixer.setGain).toHaveBeenCalledWith('file-1', 1); // outgoing restored

        const srcBefore = outEl.src;
        act(() => { vi.advanceTimersByTime(12_000); }); // the cancelled fade must not finalize
        expect(outEl.src).toBe(srcBefore);
        expect(playlistJumpRows()[0]).toHaveAttribute('aria-current', 'true');
      } finally {
        vi.useRealTimers();
      }
    });

    it('an outgoing track that ended mid-fade still advances when the fade is cancelled', async () => {
      await goLiveWithFiles(['alpha', 'beta', 'gamma']);
      const { outEl, inEl } = startFade();

      act(() => { outEl.onended?.(); }); // alpha finished while the fade owned the transition
      fireEvent.click(screen.getByLabelText('Remove beta')); // ...and then beta left the queue

      expect(inEl.pause).toHaveBeenCalled();
      // The deck must move on to gamma rather than sit on a track that has stopped.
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
      await waitFor(() => screen.getByText('late'));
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
    await waitFor(() => screen.getByTestId('go-live-btn'));
    rerender(panel(GOA));
    await waitFor(() => expect(field().value).toBe('Goa Classics 1998'));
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
