import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitUntilPlayable, hasExited } from './playable.mjs';

const proc = (exitCode = null, signalCode = null) => ({ exitCode, signalCode });
const liveSink = () => ({ live: Promise.resolve() });
const fastClock = () => {
  let t = 0;
  return { _now: () => t, _sleep: async (ms) => { t += ms; await Promise.resolve(); } };
};

test('hasExited covers a normal exit and a kill by signal', () => {
  assert.equal(hasExited(proc()), false);
  assert.equal(hasExited(proc(0)), true);
  assert.equal(hasExited(proc(1)), true);
  assert.equal(hasExited(proc(null, 'SIGTERM')), true);
});

test('resolves once the playlist is live and audio has arrived', async () => {
  assert.equal(await waitUntilPlayable({
    sink: liveSink(), dir: '/x', ff: proc(), rtpCount: () => 296, timeoutMs: 5000, ...fastClock(),
  }), true);
});

// 2026-11-30: zero RTP, ffmpeg timed out, its empty playlist reached R2 and streamUrl was published.
test('a live playlist with zero RTP packets is never treated as playable', async () => {
  await assert.rejects(
    waitUntilPlayable({ sink: liveSink(), dir: '/x', ff: proc(), rtpCount: () => 0, timeoutMs: 5000, ...fastClock() }),
    /no playable HLS playlist within timeout \(rtp packets 0\)/,
  );
});

test('throws as soon as ffmpeg exits, even if its leftover playlist reached R2', async () => {
  const ff = proc();
  const clock = fastClock();
  let calls = 0;
  const p = waitUntilPlayable({
    sink: liveSink(), dir: '/x', ff, rtpCount: () => 0, timeoutMs: 60000,
    _now: clock._now,
    _sleep: async (ms) => { if (++calls === 2) ff.exitCode = 1; await clock._sleep(ms); },
  });
  await assert.rejects(p, /ffmpeg exited before the stream came up/);
  assert.ok(calls <= 3, `should stop within a poll of the exit, polled ${calls} times`);
});

test('an exit wins even when audio had been flowing', async () => {
  await assert.rejects(
    waitUntilPlayable({ sink: liveSink(), dir: '/x', ff: proc(1), rtpCount: () => 500, timeoutMs: 5000, ...fastClock() }),
    /ffmpeg exited/,
  );
});

test('local sink: needs stream.m3u8 on disk and audio', async () => {
  const sink = {};
  assert.equal(await waitUntilPlayable({
    sink, dir: '/x', ff: proc(), rtpCount: () => 10, timeoutMs: 5000,
    _readdir: async () => ['stream0.ts', 'stream.m3u8'], ...fastClock(),
  }), true);
  await assert.rejects(waitUntilPlayable({
    sink, dir: '/x', ff: proc(), rtpCount: () => 10, timeoutMs: 1000,
    _readdir: async () => ['stream0.ts'], ...fastClock(),
  }), /within timeout/);
});
