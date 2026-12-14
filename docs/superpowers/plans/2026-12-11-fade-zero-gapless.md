# Fade 0 gapless Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** FADE can be set to 0, which hands one premixed file to the next with no audible gap.

**Architecture:** Pure helpers in `src/radio/rtc/crossfade.ts` decide the window and the start delay. In
`GoLivePanel.tsx`, `startCrossfade` gets a gapless branch that preloads the next track on the second deck and
schedules `handoffGapless`, then reuses `finalizeCrossfade`. Fades above 0 are not touched.

**Tech Stack:** React 19, TypeScript strict, Vitest + jsdom, Web Audio (existing `HostMixer`).

**Spec:** `docs/superpowers/specs/2026-12-11-fade-zero-gapless-design.md`

## Global Constraints
- Do not touch `publisher.ts`, `subscriber.ts`, `useListenerAudio.ts`, `iceServers.ts` (frozen).
- No em dashes in visible text. 44 px / 10 px text floors unchanged. No comments unless the WHY is non-obvious.
- Every new check must be shown to fail by breaking what it covers, then restored.
- Docs updated in the same task: CLAUDE.md (deck section + test count), CHANGELOG.md, ROADMAP.md, spec, QA record.

## Review Focus
- Next track not decoded in time: falls back to a hard cut, no dead air (Task 3 test).
- Host skips, pauses or seeks during the 2 s window: nothing plays late (Task 3 test).
- Fade above 0 behaves exactly as before (Task 3 test).
- Fader moved to 0 and back: saved pref and label correct (Tasks 1, 2 tests).
- REPEAT / one-track queue: next is the same track; preload must not throw (Task 3: covered by existing deck behaviour, checked in QA).

### Task 1: Pure helpers
**Files:** Modify `src/radio/rtc/crossfade.ts`, `src/radio/rtc/crossfade.test.ts`, `src/radio/hostPrefs.ts` (comment), `src/radio/hostPrefs.test.ts`.
**Interfaces:** Produces `GAPLESS_PRELOAD_SEC = 2`, `GAPLESS_LEAD_MS = 15`, `GAPLESS_SETTLE_MS = 50`,
`gaplessStartDelayMs(remainingSec: number): number`; `shouldStartCrossfade` fires at `remaining <= (crossfadeSec === 0 ? GAPLESS_PRELOAD_SEC : crossfadeSec)`;
`clampCrossfadeSec` range 0-30 (NaN still 1).
- [ ] Failing tests: `clampCrossfadeSec(0)` is 0 and `(-3)` is 0 (replace the old "(0) is 1" expectation); `shouldStartCrossfade({crossfadeSec: 0, duration 100, currentTime 98})` true, at 96.9 (3.1 left) false, at 100 false; `gaplessStartDelayMs(1.5)` 1485 and `(0.01)` 0; hostPrefs round-trips `crossfadeSec: 0`.
- [ ] Run `npx vitest run src/radio/rtc/crossfade.test.ts src/radio/hostPrefs.test.ts`: Expected FAIL.
- [ ] Implement the three constants, `gaplessStartDelayMs` (`Math.max(0, remainingSec * 1000 - GAPLESS_LEAD_MS)`), the window rule, the clamp min 0, the doc comment.
- [ ] Run the same command: Expected PASS. Commit `feat(fade): helpers for a 0 s gapless fade`.

### Task 2: Fader and labels
**Files:** Modify `src/radio/admin/GoLivePanel.tsx` (FADE_SCALE line 109; FADE Fader `min={1}` to `min={0}`; set line `fades`; tuning note at ~1955), `src/radio/admin/GoLivePanel.test.tsx`.
- [ ] Failing tests: the `Crossfade seconds` input has `min` 0; changing it to 0 makes the set line (two 100 s tracks, deck not live) end `GAPLESS` and not contain `0s FADES`; with 12 it still contains `WITH 12s FADES` (existing test stays).
- [ ] Run `npx vitest run src/radio/admin/GoLivePanel.test.tsx -t "fade|FADE|set-line|crossfade"`: Expected FAIL.
- [ ] Implement: scale `[{t:'30s'},{t:'15s'},{t:'0s'}]`; `fades = autoMix && queue.length > 1 ? (crossfadeSec === 0 ? ' GAPLESS' : ` WITH ${crossfadeSec}s FADES`) : ''`; tuning note `${savedPrefs.crossfadeSec === 0 ? 'gapless' : `${savedPrefs.crossfadeSec}s fade`}`.
- [ ] Run again: PASS. Commit `feat(fade): FADE fader goes down to 0, set line says GAPLESS`.

### Task 3: The gapless hand-over
**Files:** Modify `src/radio/admin/GoLivePanel.tsx` (`startCrossfade` ~963, new `handoffGapless`), `src/radio/admin/GoLivePanel.test.tsx` (new `describe('FADE 0 is gapless')` next to the crossfade tests; helper sets FADE to 0 through the fader input).
**Interfaces:** Consumes Task 1 constants/helpers. `startCrossfade`: after the existing deck/alt setup, `if (crossfadeRef.current === 0)` take the gapless branch: latch (`crossfadingRef`, `setFading(true)`, `fadingInIdRef`), `loadInto(inEl, nextTrack)`, `inEl.currentTime = 0`, no `play`, no `rampGain`; `crossfadeTimerRef.current = setTimeout(handoffGapless, gaplessStartDelayMs(outEl.duration - outEl.currentTime))`. `handoffGapless`: if the alt no longer holds `fadingInIdRef` or `readyState < 3` then `abortCrossfade()` and return; else `mixer.setGain(altIdRef.current, fileGainRef.current)`, `inEl.play().catch(() => {})`, `crossfadeTimerRef.current = setTimeout(finalizeCrossfade, GAPLESS_SETTLE_MS)`.
- [ ] Failing tests (fake timers, 2 tracks, FADE set to 0, `activeEl.duration = 100`, `currentTime = 98`, then `ontimeupdate`):
  1. alt deck created and its `src` set, `play` not called, `rampGain` not called, `fade-lock` shown;
  2. with `inEl.readyState = 4`, after `advanceTimersByTime(1985)` `inEl.play` called once and `mixer.setGain` called with the alt id and the FILE gain; after another 50 ms row 2 has `aria-current` and `activeEl.pause` called;
  3. `readyState = 0`: after 1985 ms `inEl.play` not called, `fade-lock` gone, then `activeEl.onended?.()` advances to row 2 through the normal path (`activeEl.play` or the swapped element plays);
  4. click NEXT TRACK (or PAUSE) inside the window, advance 5 s: `inEl.play` never called, no extra advance;
  5. FADE 12 at `currentTime = 96`: old behaviour (`rampGain` twice, `inEl.play` called at once).
- [ ] Run `npx vitest run src/radio/admin/GoLivePanel.test.tsx -t "gapless"`: Expected FAIL (1-4), 5 passes.
- [ ] Implement as above. Run the gapless tests, then the whole file: PASS.
- [ ] Mutation checks, each restored from backup: delete the `readyState` guard (test 3 red); change the delay to `0` (test 2 timing red); remove the `abortCrossfade` timer clear path by skipping the timer clear (test 4 red); make the branch apply to every fade (test 5 red).
- [ ] Commit `feat(fade): FADE 0 preloads the next track and starts it at the end of the current one`.

### Task 4: Real-Chrome check, docs, preview
**Files:** Create `docs/superpowers/qa/2026-12-11-fade-zero-gapless-qa.md` and `...-probe.cjs`; modify spec (results), CLAUDE.md, CHANGELOG.md, ROADMAP.md.
- [ ] Probe: phase-continuous 440 Hz sine split into file A / file B (60 s stereo WAVs), the algorithm of Task 3 (preload at 2 s left, timer from the latest `timeupdate`, lead 15 ms, ready check), recorded through a ScriptProcessor at 128-sample blocks; report gap and overlap in ms over 5 runs, against the swap-on-`ended` path. Expected: new path at most one block of gap, old path ~25 ms.
- [ ] Run `npx vitest run`, `npx tsc -b`, `npm run build`: all clean. Record counts.
- [ ] Docs: CLAUDE.md deck section (one bullet, constants, fallback) and test-count line; CHANGELOG entry; ROADMAP (preview retest, the first-crossfade-gain finding); QA record with numbers and failability.
- [ ] Commit, push `feat/fade-zero-gapless`, wait for the Vercel preview, run `npm run check:api -- <preview>/api/rtc-session`, hand the owner the link. No merge without the word "merge".
