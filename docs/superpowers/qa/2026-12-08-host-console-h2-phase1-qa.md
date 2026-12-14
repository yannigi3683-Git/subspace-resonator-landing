# Host console H2 Phase 1 — QA record

Branch `feat/host-console-h2`, 2026-12-08. Spec: `specs/2026-12-08-host-console-h2-design.md`.

## Automated
- `npx vitest run`: 77 files, 772 tests pass (master was 75 / 744). New: `setTimes.test.ts` (9),
  `dropFiles.test.ts` (4), `localDeck` cueNext / clearPlayed (5), `artwork` pickTags (3),
  `GoLivePanel` H2 deck features (7). Three existing mid-fade tests were rewritten for decision
  D1 (a fade locks edits instead of letting them cancel it); the owed-advance path is still
  covered, now through a seek.
- `npm run build`: clean.

## Visual
- Rendered the real `GoLivePanel` in Chromium at 1366 and 412 px wide with 9 generated MP3s
  (tags, one very long title). No horizontal overflow; long titles truncate and keep every row
  control on screen.
- `design-critic` pass: FIX FIRST with 6 items. Applied: title `min-w-0` (a long title pushed a
  row's controls off a phone screen), SET line names the fade overlap, SET line restyled so it no
  longer reads as an input, drop strip hidden on touch widths, dimmed NEXT placeholders.
  Deferred to Phase 2: the wide gap between short titles and the time column at desktop width.

## Not yet verified (before merge)
- Live states in a real browser: the console needs a signed-in host and a real broadcast, so the
  crossfade lock, NEXT mid-show and CLEAR PLAYED were checked by tests only.
- A full set on the real host rig (Voicemeeter), including a crossfade with REPEAT on, and a
  folder dropped from Windows Explorer.
