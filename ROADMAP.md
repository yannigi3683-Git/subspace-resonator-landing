# Roadmap

What is next, in recommended order, with the reasoning. What already shipped is in
[CHANGELOG.md](CHANGELOG.md). Last updated 2026-12-11 (the file was created that day).

## 1. Get the host console work live (owner, then merge)

Two branches wait for the owner's word "merge": `feat/host-console-h2`, then
`feat/live-input-meter` (it contains H2, so the order matters). Nothing merges without that word.

Before saying it, the owner does these on a real device. They are the checks automatic tests
cannot make:

0. **Retest the crossfade silence fix (D13) on the preview.** Start a crossfade, press play on another
   track while it fades, and confirm the sound keeps playing past the point the old fade would have ended
   (about 12 s). Also play on after a normal finished crossfade and check the next crossfade fades in.
1. **Preview test broadcast.** GO LIVE on the preview is a real broadcast on the real database.
   Title `TEST`, far from any announced show, END straight after.
2. **Faders bay at about 1280x610 in real Chrome.** A scrollbar may clip it.
3. ~~**Input blip in the first second after GO LIVE.** Look at the INPUT LEVEL bar.~~ Done
   2026-12-11: owner did not notice any blip. No action.
4. **Phone window on the 31-track folder.** Collapsed list shows the playing track plus six.
   Not tested on a real phone, by decision 2026-12-11 (not critical): it behaved well in a narrow
   desktop Chrome window, which uses the same layout.
5. ~~**Info card follows the air (D12).** Select a song, let the track change, confirm the card
   returns to ON AIR.~~ Confirmed working by the owner, 2026-12-11.

Why first: everything below builds on this console, and several days of work sit on two unmerged branches, visible to nobody else.

## 2. Host input (Voicemeeter) going silent mid-show (watch item, not closed)

**Deferred by decision, 2026-12-09.** The owner remembers the Voicemeeter input switching off after
the file deck had played for some minutes. The code check found nothing that removes the input on a
timer. Unproven candidate: Windows or Voicemeeter drops the capture device, Chrome ends the track,
nothing listens, and the button still says DISCONNECT INPUT over silence. The new on-air input meter
(step 1) now makes this visible, so test the current behaviour first and decide from what is seen.
**Owner tested 2026-12-11: "seems ok"**, with the on-air INPUT LEVEL bar visible. That is one
test, not proof: the original report came after the file deck had played for some minutes, and the
cause was never reproduced. No code change. If the input ever goes silent again, the INPUT LEVEL bar
will show it; note whether the button still said DISCONNECT INPUT, then build the INPUT LOST alarm.
Candidate fixes: an INPUT LOST alarm with reconnect, switching input mid-show. Detail:
`CLAUDE.md`, Known Future Tasks.

## 3. Small console polish (owner reviewed 2026-12-11: all optional, nothing urgent)

- Phone count lines: no COLLAPSE line at the bottom of an expanded list; the playing row is not
  centred at 360 px. **Deferred by owner decision, 2026-12-11**; EXPAND/COLLAPSE already works.
- Narrow window (under 768 px) on air: the fader bay is hidden by design (D10), so the FADE
  (crossfade length) cannot be changed on air there; FILE and INPUT have -/+ steps. **Left as designed
  by owner decision, 2026-12-11; a future task only if needed**: FADE is set before GO LIVE and remembered. If a host ever needs it
  mid-show on a phone, add a FADE -/+ pair beside the file volume buttons (about ten lines).
- D12 accepted gaps: a pick made during a crossfade is dropped when it ends; focus is not restored
  when the phone action line closes (same as after PLAY NOW). Not bugs; revisit only if reported.
  (Owner asked what this means, 2026-12-11; explained in chat, no action.)
- Host guide PDF: mention the INPUT LEVEL bar (`restreamer/guide/build_guide.py`, then rebuild).
  No decision yet; do it next time the guide is rebuilt anyway.
- Two empty folders `sr-h2-measure` and `sr-lim-measure` may remain beside the repo. Harmless;
  owner: only if necessary. Not deleted.

## 4. Open radio items from earlier work

- **AudioContext exhaustion** (host goes silent after repeated GO LIVE or device switches). The
  pre-show meter leak is fixed in the unmerged work and may be part of it; not proven. Do not touch
  the frozen audio path without a real device test.
- **MilkDrop scenes + Acid Melt on a real phone.** Check heat and cuts with `/radio?debug`.
- **Deep buffer arrival at show start.** Check `/radio?debug` shows `HLS (deep buffer)` without a refresh.
- **Schedule Release 2 (automatic start/end).** Specced, not built:
  `docs/superpowers/specs/2026-11-25-radio-schedule-runner-design.md`.
- **dBFS RMS/PEAK readouts and OVER 0 warning** drawn in the H2 mock. Out of scope by owner decision
  2026-12-08; needs a phone CPU test first.
- **Restreamer key rotation.** Keys were pasted in chat on 2026-12-01; rotation was offered and
  deferred ("later"). Rotate the R2 and Supabase secrets on both PCs and in Vercel.

## 5. Site and tooling (not urgent)

- Galaxy 604 Spotify album URL; debut album structured data once released.
- Restreamer remote start (needs a Task Scheduler setup) and a single-instance guard.
- R2 lifecycle rule (blocked on a Cloudflare token with wider scope).
- No `README.md` exists at the repo root yet. Create one that points at this file, the changelog and
  `CLAUDE.md`.
