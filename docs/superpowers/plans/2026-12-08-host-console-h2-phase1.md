# Host console H2 — Phase 1 plan

Spec: `docs/superpowers/specs/2026-12-08-host-console-h2-design.md`. Branch: `feat/host-console-h2`.

1. `LocalDeck`: add `cueNext(id)` and `clearPlayed()`, with unit tests.
2. `src/radio/setTimes.ts`: pure time maths (D4), with unit tests.
3. `artwork.ts`: one parse returns picture + artist/album/year (`extractTrackMeta`);
   `extractArtwork` keeps its signature.
4. `GoLivePanel`:
   a. `fading` state mirrored from `crossfadingRef` (set in `startCrossfade`, cleared in
      `abortCrossfade` / `finalizeCrossfade`).
   b. Fade lock (D1) on SHUFFLE, REMOVE ALL, CLEAR PLAYED, row REMOVE, drag, NEXT; ADD locked
      only with REPEAT on.
   c. CLEAR PLAYED button (D3).
   d. Per-row AIRS AT and NEXT (D2, D4); focus follows the moved row.
   e. SET line under the playlist (D4); a 30s clock tick while the deck has tracks.
   f. Drop zone with FILES / FOLDER and the privacy line (D5).
   g. Tags under the now-playing name (D6).
5. Panel tests for every item above.
6. `npm run build` and `npx vitest run` clean; update the CLAUDE.md test-count line and add a
   Host console H2 note to the Subspace Radio section.
7. Push the branch, open a PR into `master`. No merge without the owner's go; real-device run
   with a full set first.

Phase 2 (separate branch): H2 visual layout, then `design-critic` at all device sizes.
