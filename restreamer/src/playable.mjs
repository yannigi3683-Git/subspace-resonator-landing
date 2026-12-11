import { readdir as fsReaddir } from 'node:fs/promises';

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function hasExited(proc) {
  return proc.exitCode !== null || proc.signalCode !== null;
}

// Resolves once listeners can really load the stream: for R2, the first playlist upload that lists a
// segment from this run (see sink/r2.mjs); for the local dev sink, a playlist on disk. Throws as soon
// as ffmpeg has exited, and never counts a playlist as ready while zero RTP packets have arrived.
// Both guards come from 2026-11-30: the Cloudflare pull stuck on `connecting`, ffmpeg timed out on
// its silent input and on the way out wrote an empty stream0.ts plus a playlist listing it, that
// playlist passed the R2 check, and streamUrl went out pointing at nothing. The exit had happened
// before index.mjs attached its restart handler, so the restreamer then sat dead for the show.
export async function waitUntilPlayable({
  sink, dir, ff, rtpCount, timeoutMs,
  _readdir = fsReaddir, _sleep = defaultSleep, _now = Date.now,
}) {
  const start = _now();
  let ready = false;
  sink.live?.then(() => { ready = true; });
  while (_now() - start < timeoutMs) {
    if (hasExited(ff)) throw new Error(`ffmpeg exited before the stream came up (rtp packets ${rtpCount()})`);
    const playlist = sink.live ? ready : (await _readdir(dir).catch(() => [])).includes('stream.m3u8');
    if (playlist && rtpCount() > 0) return true;
    await _sleep(250);
  }
  throw new Error(`no playable HLS playlist within timeout (rtp packets ${rtpCount()})`);
}
