import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useScheduleRunner } from './useScheduleRunner';
import { createShowFiles, memoryFileStore, memoryMetaStore } from '../showFiles';
import type { GoLiveHandle } from '../admin/GoLivePanel';
import type { Show } from '../scheduleRules';

const MIN = 60_000;
const T = Date.UTC(2026, 11, 5, 20, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
const token = (aal: string) => `${b64({ alg: 'x' })}.${b64({ aal })}.s`;

let now = T - 60 * MIN;
let station: { mode: string; live_session: { startedAt: string } | null } = { mode: 'off', live_session: null };
let runnerRow: Record<string, unknown> | null = null;
let rpcReply: Record<string, { data: unknown; error: { message: string } | null }> = {};
let tickFn: () => void = () => {};

function makeSupabase() {
  const rpc = vi.fn(async (fn: string) => rpcReply[fn] ?? { data: true, error: null });
  const from = vi.fn((table: string) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({ data: table === 'station' ? station : runnerRow, error: null }),
      }),
    }),
  }));
  return { supabase: { rpc, from } as unknown as SupabaseClient, rpc };
}

function makeHandle() {
  const status = { connection: 'idle' as string, playing: false, broadcast: 'idle' as string, error: '' };
  const h = {
    status: vi.fn(() => ({ ...status })),
    goLiveAuto: vi.fn(async () => { status.broadcast = 'starting'; }),
    loadAndPlay: vi.fn(() => { status.playing = true; }),
    setRepeat: vi.fn(),
    setExpect: vi.fn(),
    reconnect: vi.fn(() => true),
    endAuto: vi.fn(async () => ({ ok: true, busy: false })),
    refreshToken: vi.fn(async () => {}),
  };
  return { h: h as unknown as GoLiveHandle & typeof h, status };
}

async function makeLib(files: string[] = ['a_60.mp3', 'b_60.mp3']) {
  const lib = createShowFiles({ files: memoryFileStore(), meta: memoryMetaStore(), probe: async () => 60, storage: null });
  if (files.length) await lib.add('s1', files.map((n) => new File([new Uint8Array(10)], n, { type: 'audio/mpeg' })));
  return lib;
}

const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };
async function at(ms: number) {
  now = ms;
  await act(async () => { tickFn(); await flush(); });
}

async function setup(over: { aal?: string; shows?: Show[]; files?: string[]; withHandle?: boolean; endTimeoutMs?: number } = {}) {
  const { supabase, rpc } = makeSupabase();
  const { h, status } = makeHandle();
  const lib = await makeLib(over.files);
  const shows = over.shows ?? [{ id: 's1', title: 'Psy Night Vol. 7', starts_at: iso(T), aired_at: null }];
  const handle = { current: over.withHandle === false ? null : h };
  const { result } = renderHook(() => useScheduleRunner({
    supabase, handle, shows, lib, getNow: () => now, authToken: async () => token(over.aal ?? 'aal2'),
    ticker: (fn) => { tickFn = fn; return () => {}; }, label: 'Windows PC', endTimeoutMs: over.endTimeoutMs,
  }));
  await act(async () => { await flush(); });
  return { result, rpc, h, status, lib };
}

beforeEach(() => {
  now = T - 60 * MIN;
  station = { mode: 'off', live_session: null };
  runnerRow = null;
  rpcReply = {};
  vi.stubGlobal('AudioContext', vi.fn().mockImplementation(function (this: Record<string, unknown>) {
    this.state = 'suspended';
    this.resume = async () => { this.state = 'running'; };
    this.close = async () => {};
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe('useScheduleRunner', () => {
  it('shows the next show with files even while OFF, so its REPEAT can be set before arming', async () => {
    const { result } = await setup();
    expect(result.current.armed).toBe(false);
    expect(result.current.next?.id).toBe('s1');
    expect(result.current.nextFiles).toEqual({ count: 2, totalMs: 2 * MIN });
  });

  it('ARM claims the lease for this tab and device, then beats', async () => {
    const { result, rpc } = await setup();
    await act(async () => { await result.current.arm(); });
    expect(rpc).toHaveBeenCalledWith('runner_claim', { _lease_id: expect.any(String), _label: 'Windows PC' });
    expect(result.current.armed).toBe(true);
    expect(rpc).toHaveBeenCalledWith('runner_beat', expect.objectContaining({ _state: 'armed' }));
  });

  it('cannot arm while another console holds the lease, and names it', async () => {
    rpcReply.runner_claim = { data: false, error: null };
    runnerRow = { device_label: 'Android phone', heartbeat_at: iso(now - 40_000) };
    const { result } = await setup();
    await act(async () => { await result.current.arm(); });
    expect(result.current.armed).toBe(false);
    expect(result.current.otherConsole).toEqual({ label: 'Android phone', seenAt: iso(now - 40_000) });
  });

  it('runs a whole show: checks, GO LIVE early, files at T, END after the last file', async () => {
    const { result, h, status } = await setup();
    await act(async () => { await result.current.arm(); });

    await at(T - 10 * MIN);
    expect(result.current.phase).toBe('preflight');
    expect(result.current.lastCheckAt).toBe(T - 10 * MIN);

    await at(T - 45_000);
    expect(h.goLiveAuto).toHaveBeenCalledWith({ title: 'Psy Night Vol. 7', neonMode: 'tracks', expect: 'off' });

    status.broadcast = 'live';
    status.connection = 'live';
    station = { mode: 'live', live_session: { startedAt: 'B1' } };
    await at(T - 30_000);
    await at(T - 20_000);
    expect(h.setExpect).toHaveBeenCalledWith('B1');
    expect(result.current.phase).toBe('on_air');

    await at(T);
    expect(h.loadAndPlay).toHaveBeenCalledWith(
      [expect.objectContaining({ name: 'a 60' }), expect.objectContaining({ name: 'b 60' })],
      { repeat: false },
    );

    await act(async () => { result.current.queueFinished(); });
    await at(T + 2 * MIN + 30_000);
    expect(h.endAuto).toHaveBeenCalledWith('B1');

    station = { mode: 'off', live_session: null };
    await at(T + 2 * MIN + 36_000);
    await at(T + 2 * MIN + 42_000);
    expect(result.current.phase).toBe('armed');
    expect(result.current.last).toMatchObject({ title: 'Psy Night Vol. 7', outcome: 'ended' });
  });

  it('a repeating show loads with REPEAT on', async () => {
    const { result, h, status } = await setup({ shows: [{ id: 's1', title: 'Loop', starts_at: iso(T), aired_at: null, repeat_until: iso(T + 3 * 60 * MIN) }] });
    await act(async () => { await result.current.arm(); });
    await at(T - 10 * MIN);
    await at(T - 45_000);
    status.broadcast = 'live';
    station = { mode: 'live', live_session: { startedAt: 'B1' } };
    await at(T - 30_000);
    await at(T);
    expect(h.loadAndPlay).toHaveBeenCalledWith(expect.any(Array), { repeat: true });
  });

  it('a repeating show ends at END AT even when the deck never started playing (locked PC)', async () => {
    const until = T + 10 * MIN;
    const { result, h, status } = await setup({ shows: [{ id: 's1', title: 'Loop', starts_at: iso(T), aired_at: null, repeat_until: iso(until) }] });
    h.loadAndPlay.mockImplementation(() => { status.playing = false; });
    await act(async () => { await result.current.arm(); });
    await at(T - 10 * MIN);
    await at(T - 45_000);
    status.broadcast = 'live';
    status.connection = 'live';
    station = { mode: 'live', live_session: { startedAt: 'B1' } };
    await at(T - 30_000);
    await at(T);
    expect(result.current.onAir).toMatchObject({ repeating: true, endsAt: until, deckPlaying: false });
    await at(T + 5 * MIN);
    expect(h.endAuto).not.toHaveBeenCalled();
    await at(until + 1000);
    expect(h.endAuto).toHaveBeenCalledWith('B1');
  });

  it('retries a stuck end request and says so', async () => {
    const until = T + 10 * MIN;
    const { result, h, status } = await setup({ endTimeoutMs: 50, shows: [{ id: 's1', title: 'Loop', starts_at: iso(T), aired_at: null, repeat_until: iso(until) }] });
    h.endAuto.mockImplementation(() => new Promise(() => {}));
    await act(async () => { await result.current.arm(); });
    await at(T - 10 * MIN);
    await at(T - 45_000);
    status.broadcast = 'live';
    station = { mode: 'live', live_session: { startedAt: 'B1' } };
    await at(T - 30_000);
    await at(T);
    await at(until + 1000);
    expect(h.endAuto).toHaveBeenCalledTimes(1);
    await new Promise((r) => setTimeout(r, 120));
    await at(until + 40_000);
    expect(result.current.onAir?.endNote).toMatch(/no answer/i);
    expect(h.endAuto).toHaveBeenCalledTimes(2);
  });

  it('never goes live when the host sign-in is not 2FA, and says why', async () => {
    const { result, h } = await setup({ aal: 'aal1' });
    await act(async () => { await result.current.arm(); });
    await at(T - 10 * MIN);
    await at(T - 45_000);
    expect(h.goLiveAuto).not.toHaveBeenCalled();
    expect(result.current.failure).toMatch(/Sign-in expired/);
  });

  it('tells the phone about a failure through the heartbeat', async () => {
    const { result, rpc } = await setup({ aal: 'aal1' });
    await act(async () => { await result.current.arm(); });
    await at(T - 10 * MIN);
    await at(T - 10 * MIN + 61_000);
    expect(rpc).toHaveBeenCalledWith('runner_beat', expect.objectContaining({
      _state: 'failed', _message: 'START FAILED: Sign-in expired. Reload the console and sign in again.',
    }));
  });

  it('reports a refused GO LIVE as the station being already live', async () => {
    const { result, status } = await setup();
    await act(async () => { await result.current.arm(); });
    await at(T - 10 * MIN);
    await at(T - 45_000);
    status.broadcast = 'error';
    status.error = 'The station is already live from another console.';
    await at(T - 40_000);
    expect(result.current.failure).toBe('Station already live');
  });

  it('disarms itself when another console took the lease over', async () => {
    const { result } = await setup();
    await act(async () => { await result.current.arm(); });
    rpcReply.runner_beat = { data: false, error: null };
    runnerRow = { device_label: 'Mac', heartbeat_at: iso(now) };
    await at(now + 61_000);
    expect(result.current.armed).toBe(false);
    expect(result.current.notice).toMatch(/taken over/);
    expect(result.current.otherConsole?.label).toBe('Mac');
  });

  it('DISARM releases the lease', async () => {
    const { result, rpc } = await setup();
    await act(async () => { await result.current.arm(); });
    await act(async () => { await result.current.disarm(); });
    expect(rpc).toHaveBeenCalledWith('runner_release', { _lease_id: expect.any(String) });
    expect(result.current.armed).toBe(false);
  });

  it('warns when the device would not unlock audio at ARM', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const { result } = await setup();
    await act(async () => { await result.current.arm(); });
    expect(result.current.armed).toBe(true);
    expect(result.current.notice).toMatch(/Audio is blocked/);
  });

  it('never throws, even with no console to drive', async () => {
    const { result } = await setup({ withHandle: false });
    await act(async () => { await result.current.arm(); });
    await at(T - 10 * MIN);
    await at(T - 45_000);
    await at(T);
    expect(result.current.armed).toBe(true);
  });
});
