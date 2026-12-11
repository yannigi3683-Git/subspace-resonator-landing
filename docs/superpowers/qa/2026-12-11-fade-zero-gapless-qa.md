# QA record: FADE 0 gapless (2026-12-11, `feat/fade-zero-gapless`)

Spec: `docs/superpowers/specs/2026-12-11-fade-zero-gapless-design.md`.

## Automated
- `npx vitest run`: 77 files, 829 passing (814 before).
- `npx tsc -b` clean.

## Failability (each check broken on purpose, seen red, restored)
| Break | Red |
|---|---|
| window rule ignores fade 0 | crossfade.test: preload window |
| clamp minimum back to 1 | crossfade.test x2, hostPrefs.test |
| set line ignores 0 / fader min back to 1 | panel: FADE goes down to 0 |
| no `readyState` guard | panel: not-ready fallback, no re-arm |
| start delay 0 (no 15 ms lead) | panel: starts 15 ms before the end |
| gapless branch for every fade | panel: a 1 s fade is untouched |
| no re-arm latch | panel: no re-arm after failed preload |
| old track ending inside the settle window, fade latch ignored | panel: ended inside the settle window |
| abort no longer clears the timer AND the holds-track guard removed | panel: skip, pause |
Note: removing only the timer clear stayed green because `handoffGapless`'s own holds-track guard also stops a
late start; both layers are intentional, and the pair is covered.

## Real Chrome 158 (probe: `2026-12-11-fade-zero-gapless-probe.cjs`)
Hard cut 6-29 ms gap. Gapless 0 ms gap (two 5.8 ms in a first batch), typical overlap 6-17 ms, 3 outliers of
104-244 ms in 86 runs, cause unknown. Details in the spec's Results.

## Owner test on the preview (owed)
1. Set FADE to 0 on a premixed compilation, GO LIVE (title TEST, far from announced shows), listen to 3-4
   transitions on a phone listener. 2. Press NEXT / PAUSE in the 2 s before an end. 3. END BROADCAST.
