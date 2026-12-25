# Roadmap

What is next, in recommended order, with the reasoning. What already shipped is in
[CHANGELOG.md](CHANGELOG.md). Last updated 2026-12-25.

## 0. Title edit while live: watch it on the next show

Released 2026-12-25 on the owner's "merge". The station log shows no test broadcast before it, so the next show is its
first use on air: change the title once, check a guest phone, and try the editor with the phone keyboard open. Follow-ups:

- `feat/radio-schedule-runner` changes the same panel (`GoLivePanel.tsx`): merge master into it after this ships.
- Host guide PDF: add the EDIT step. Deferred because the runner branch already rewrites that guide; do it there.

## 1. Watch the first real show on the new console

The host console work (H2, live input meter, info card follows the air, the crossfade silence fix) went to
production on 2026-12-11 (PRs #67, #68). Owner tested it on the preview first. Still never seen on a full
public show, so on the next one watch for:

- Sound staying on after pressing play mid-crossfade (spec D13), and the next crossfade fading in.
- The INPUT LEVEL bar on air, and the track name clearing when the file is paused.
- The faders bay at about 1280x610 in real Chrome (possible scrollbar clip; owner may skip).
- FADE 0 (released 2026-12-12) on a full premixed set: any transition that clicks or doubles. Known and
  accepted: a rare 100-250 ms overlap in the measurement (3 in 86 runs, cause unknown).
- Found while reading, NOT measured: the very first normal crossfade of a session ramps the incoming deck from
  gain 1 (no fade-in), because `HostMixer.mountSource` starts every deck at 1. Measure before fixing.

Skipped by owner decision, 2026-12-11: the 31-track phone window on a real phone (a narrow desktop window
looked right). Done and working: input blip check (none seen), D12 info card.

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

- **A missing file is cached for a year. Deferred by owner decision, 2026-12-25** (rare, never seen for a real
  visitor). `vercel.json` puts `immutable` on everything under `/assets/`, including 404s. Seen while verifying PR #71:
  for a few seconds during a deploy the new page asked for a bundle that answered 404, and a browser that catches that
  could keep the broken page until its cache is cleared. Until fixed: merge only while off air.

- Galaxy 604 Spotify album URL; debut album structured data once released.
- Restreamer remote start (needs a Task Scheduler setup) and a single-instance guard.
- R2 lifecycle rule (blocked on a Cloudflare token with wider scope).
- No `README.md` exists at the repo root yet. Create one that points at this file, the changelog and
  `CLAUDE.md`.
