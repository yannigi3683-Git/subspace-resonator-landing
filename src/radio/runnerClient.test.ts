import { describe, it, expect, vi, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  startTicker, deviceLabel, tokenAal, unlockAudio, claimLease, beatLease, releaseLease, readRunnerStatus,
} from './runnerClient';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = (payload: object) => `${b64({ alg: 'HS256' })}.${b64(payload)}.sig`;

function rpcClient(reply: { data: unknown; error: { message: string; code?: string } | null }) {
  const rpc = vi.fn(async () => reply);
  const single = vi.fn(async () => reply);
  const from = vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: single }) }) }));
  return { client: { rpc, from } as unknown as SupabaseClient, rpc, from };
}

describe('startTicker', () => {
  it('falls back to a page timer where there is no Worker, and stops cleanly', () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', undefined);
    const onTick = vi.fn();
    const stop = startTicker(onTick, 1000);
    vi.advanceTimersByTime(3000);
    expect(onTick).toHaveBeenCalledTimes(3);
    stop();
    vi.advanceTimersByTime(3000);
    expect(onTick).toHaveBeenCalledTimes(3);
  });

  it('uses a Worker when there is one, so a hidden page keeps time', () => {
    const posted: Array<(e: unknown) => void> = [];
    const terminate = vi.fn();
    vi.stubGlobal('Worker', vi.fn().mockImplementation(function (this: { onmessage: unknown; terminate: unknown }) {
      this.terminate = terminate;
      posted.push((e) => (this.onmessage as (e: unknown) => void)(e));
    }));
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() });
    const onTick = vi.fn();
    const stop = startTicker(onTick, 1000);
    posted[0]({ data: 0 });
    expect(onTick).toHaveBeenCalledTimes(1);
    stop();
    expect(terminate).toHaveBeenCalled();
  });
});

describe('deviceLabel', () => {
  it('names the device in plain words', () => {
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/131')).toBe('Android phone');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131')).toBe('Windows PC');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Mac');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe('iPhone');
    expect(deviceLabel('')).toBe('This device');
  });
});

describe('tokenAal', () => {
  it('reads the sign-in level from the session token', () => {
    expect(tokenAal(jwt({ aal: 'aal2' }))).toBe('aal2');
    expect(tokenAal(jwt({ aal: 'aal1' }))).toBe('aal1');
  });
  it('never throws on a bad token', () => {
    expect(tokenAal('nonsense')).toBe('aal1');
    expect(tokenAal('')).toBe('aal1');
  });
});

describe('unlockAudio', () => {
  it('is true when a test audio context runs, and closes it', async () => {
    const close = vi.fn(async () => {});
    vi.stubGlobal('AudioContext', vi.fn().mockImplementation(function (this: Record<string, unknown>) {
      this.state = 'suspended';
      this.resume = async () => { this.state = 'running'; };
      this.close = close;
    }));
    expect(await unlockAudio(3000)).toBe(true);
    expect(close).toHaveBeenCalled();
  });

  it('is false when the browser keeps it suspended, after the timeout at most', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('AudioContext', vi.fn().mockImplementation(function (this: Record<string, unknown>) {
      this.state = 'suspended';
      this.resume = () => new Promise(() => {});
      this.close = async () => {};
    }));
    const p = unlockAudio(3000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await p).toBe(false);
  });

  it('is false where there is no audio at all', async () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(await unlockAudio(3000)).toBe(false);
  });
});

describe('lease calls', () => {
  it('claim: true means armed here, false means another console holds it', async () => {
    const { client, rpc } = rpcClient({ data: true, error: null });
    expect(await claimLease(client, 'L1', 'Windows PC')).toEqual({ ok: true, error: null });
    expect(rpc).toHaveBeenCalledWith('runner_claim', { _lease_id: 'L1', _label: 'Windows PC' });
    const busy = rpcClient({ data: false, error: null });
    expect(await claimLease(busy.client, 'L1', 'x')).toEqual({ ok: false, error: null });
  });

  it('beat sends the runner state, and a refusal is reported, never thrown', async () => {
    const { client, rpc } = rpcClient({ data: true, error: null });
    await beatLease(client, 'L1', { state: 'on_air', next: 's1', broadcast: 'B1', message: 'ok' });
    expect(rpc).toHaveBeenCalledWith('runner_beat', { _lease_id: 'L1', _state: 'on_air', _next: 's1', _broadcast: 'B1', _message: 'ok' });
    const refused = rpcClient({ data: null, error: { message: 'not allowed', code: '42501' } });
    expect(await beatLease(refused.client, 'L1', { state: 'armed', next: null, broadcast: null, message: null }))
      .toEqual({ ok: false, error: 'not allowed' });
  });

  it('release and read never throw', async () => {
    const bad = { rpc: () => { throw new Error('boom'); }, from: () => { throw new Error('boom'); } } as unknown as SupabaseClient;
    expect(await releaseLease(bad, 'L1')).toEqual({ ok: false, error: 'boom' });
    expect(await readRunnerStatus(bad)).toBeNull();
  });

  it('reads the runner row', async () => {
    const row = { armed: true, device_label: 'Windows PC', heartbeat_at: '2026-11-28T20:00:00Z', state: 'armed', lease_id: 'L9' };
    const { client } = rpcClient({ data: row, error: null });
    expect(await readRunnerStatus(client)).toEqual(row);
  });
});
