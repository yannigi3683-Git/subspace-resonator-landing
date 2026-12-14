# QA record: setGain left a stale ramp (spec D13)

Date 2026-12-11. Branch `feat/live-input-meter`. Spec: `specs/2026-12-08-host-console-h2-design.md` D13.

## What was verified, with numbers
1. **Mechanism, real Chrome 158** (OfflineAudioContext, 4 s fade, press at t=1): `.value = 1` -> level
   0.84 / 0.50 / 0.17 / 0 at t=1.5 / 2.5 / 3.5 / 4.5 (ramp resumes, ends at 0). Cancel first -> 1.0 throughout.
   The paused incoming deck's gain climbed 0.16 -> 1 without the cancel, held 0 with it.
2. **Real `HostMixer` in real Chrome** (`2026-12-11-setgain-stale-ramp-probe.cjs`, 12 s fade, press at t=4,
   only the active deck sounding): old code 1 / 0.75 / 0.13 / 0 / 0 at t=2 / 6 / 11 / 13 / 16; new code
   0.83 / 1 / 1 / 1 / 1. The probe has machine-specific paths at its top: edit them, then
   `node <probe> <path to hostMixer.ts> <label>`.
3. **Unit tests** (`src/radio/rtc/hostMixer.test.ts`, 4 new, a fake param that models Chrome's timeline).
4. **Full suite** 77 files / 812 tests; `npx tsc -b` and `npm run build` clean.

## Failability (the new checks can fail)
- Cancel removed: 3 of the 4 new tests red (the 4th, "param without cancelScheduledValues", is a guard that
  must stay green).
- Cancel moved to a far-future time (a no-op): the same 3 red.
- Restored from backup after each; `git diff --stat` showed only the intended change.
- The old code also fails the real-Chrome probe (item 2), so that check can fail too.

## Not verified
- The console wiring on a real show (the panel tests use a fake mixer). Owner repeats the original steps on
  the preview: crossfade, press play on another track mid-fade, keep listening past ~12 s.
- Firefox and Safari (spec-correct, host runs Chrome).
- Three independent red-team reviews found no regression; their one hard ask was the `ctx` null guard
  (`this.ctx?.currentTime ?? 0`), done.
