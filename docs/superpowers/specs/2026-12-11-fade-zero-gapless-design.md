# Fade 0: gapless hand-over between premixed tracks

Date: 2026-12-11. Branch `feat/fade-zero-gapless`, cut from master a7932f5. Owner request: for premixed
compilations (files already mixed into each other) the 1 s minimum fade makes the switch sound unmixed.
Owner chose **gapless** over a plain hard cut (2026-12-11).

## Effect on broadcast and crowd (stated first)
- **Broadcast quality and stability:** nothing changes unless FADE is set to 0. The 12 s default, every
  1-30 s fade, AUTO-MIX off and the frozen audio path (publisher, subscriber, jitter buffer) are untouched.
- **Crowd size on the free plan:** none. Host-side only; no Supabase client, channel or sign-in.

## Measured before designing (real Chrome 158, local WAV, 5.8 ms blocks)
| Method | Silent gap between tracks |
|---|---|
| Swap `src` on `ended` (what AUTO-MIX off does today) | 29, 29, 23 ms |
| Second deck preloaded, started on `ended` | 23, 23, 29 ms |
| Second deck preloaded, started by a timer aimed 15 ms before the end | 0, 0, 0 ms |
So the existing hard cut leaves ~25 ms of silence; a preloaded, pre-timed start closes it.

## Behaviour
- FADE fader range becomes **0-30 s** (was 1-30). Scale labels 30s / 15s / 0s. Saved prefs keep 0.
- At 0 with AUTO-MIX on and a next track: when 2 s (`GAPLESS_PRELOAD_SEC`) remain, the next track is
  loaded on the second deck, paused. A timer then starts it `GAPLESS_LEAD_MS = 15` ms before the end of the
  current one, at the FILE gain, and `finalizeCrossfade` swaps the decks 50 ms later (`GAPLESS_SETTLE_MS`).
- The preload window reuses the crossfade latch, so D1's edit lock, `abortCrossfade` (skip, pause, seek, jump,
  remove) and the track-name / info-card updates behave exactly as in a normal fade. The lock shows for ~2 s
  per transition.
- **Fallback, never dead air:** if the second deck is not ready (`readyState < 3`) when the timer fires, the
  crossfade is aborted and the track's own `ended` event does today's hard cut.
- Set line shows `GAPLESS` instead of `WITH 0s FADES`; the tuning note says `gapless` for a saved 0.
- `computeSetTimes` already gives zero overlap for `fadeSec = 0`; no change.

## Accepted limits
- The 15 ms lead and 50 ms settle are measured constants on this PC; other machines' `play()` start-up time
  may differ by a few ms. They are named constants for easy tuning after a listen on the host machine.
- `timeupdate` fires about every 250 ms, so the timer is aimed from the latest `currentTime` and re-read is not
  attempted. Measured 0 ms gap with that method.
- Not changed, found while reading and reported separately: the very first crossfade of a session starts the
  incoming deck at gain 1 (`mountSource`) instead of 0, so it is not faded in. Gapless sets the gain itself.

## Tests
Pure: window, clamp, delay. Panel (fake timers): preload without play, play at the delay with the FILE gain,
swap after the settle, not-ready fallback, abort in the window, fades above 0 unchanged. Each shown to fail by
breaking the code it covers. Real-Chrome gap/overlap probe of the algorithm, old vs new.
