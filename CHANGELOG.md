# Changelog

What shipped, in plain language. The future lives in [ROADMAP.md](ROADMAP.md). Technical detail
lives in `CLAUDE.md`, the specs under `docs/superpowers/specs/` and the git history.

This file was created on 2026-12-11. Releases before it are summarised from `CLAUDE.md`, one line
each; the exact commits are in git.

## Not released yet (`feat/live-title-edit`, waiting for the owner's preview test)

### Change the show title while on air
- **EDIT** next to TITLE in the bottom bar (on a phone, under OFF / ALWAYS / PEEK). Listeners see the new title
  without a restart: same sound, same chat. USE SCHEDULED fills in the scheduled show's name; SAVE sends it.
- The new title survives a lost connection, and the bar always shows the title listeners get.
- With no file playing the console says so and shows what listeners see instead of a track name.
- Taking a scheduled show's title marks it as aired, so guests do not see it announced again after END.
- Why: on 2026-12-24 a new show was scheduled mid-broadcast and listeners kept seeing the old name.
- Tests: 77 files, 839 passing.

## Released 2026-12-12 (`feat/fade-zero-gapless`, live on subspaceresonator.com)

### FADE can be 0 for premixed compilations
- The FADE fader now goes down to **0s** (it stopped at 1s). At 0 the end of one file runs straight into the next
  with no fade and no overlap, so tracks that are already mixed into each other stay mixed. The set line reads
  `GAPLESS`.
- If the next file is not loaded in time, it falls back to a plain cut, never silence. Skipping, pausing or seeking
  in the last 2 seconds cancels the hand-over cleanly.
- Measured: today's plain cut leaves 6-29 ms of silence; gapless leaves none, with a few ms of overlap
  (rarely 100-250 ms). Other fades (1-30 s) are unchanged.
- Owner tested it on the preview: the switch is barely felt.
- Tests: 77 files, 829 passing.

## Released 2026-12-11 (PRs #67 and #68, live on subspaceresonator.com)

H2 merged first, then the live input meter branch. Owner tested both on the preview before saying merge.
Tests: 77 files, 814 passing. Nothing here touches the audio
transport; it is all host-side screen work.

### Host console, new look and fits every screen (H2)
- New walnut-desk look: three columns on a laptop, a vertical fader bay, ON AIR and DEEP BUFFER
  centred in the header.
- **END BROADCAST now asks first.** Nothing ends until you press YES.
- The console fits a phone held upright, a phone on its side, a short laptop and a wide screen
  without hunting for buttons. On an upright phone, play, skip, file volume and END stay pinned in
  the bottom bar.
- Track rows fit phones. On a touch screen, tapping a track name opens PLAY NOW, PLAY NEXT and
  REMOVE.
- The track number plays the track; the name only selects it and shows its details.
- Phone deck list: shows the playing track plus the next six, with tappable "N earlier" and
  "N more" lines. EXPAND shows the whole list.
- New file-deck tools: NEXT (cue a track to play right after the current one), CLEAR PLAYED,
  REMOVE ALL, and track details (title, artist, length, cover) in an info card.
- While a crossfade runs, edits that would cancel it are locked, with a clear "CROSSFADING · EDITS
  LOCKED" notice.
- Fix: SHUFFLE in the middle of a set now only mixes the tracks after the one on air.

### Live input level, and a more honest track name (live input meter)
- **While you are on air with an input connected (Voicemeeter), the console shows a live INPUT
  LEVEL bar**, so you can see the input has signal.
- **Listeners see a track name only while the file player is actually playing.** Pause the file
  and the name clears on the stage within about 4 seconds, and the show title shows instead.
- Fix: the pre-show input meter left a microphone capture and an audio engine open after every
  device change, GO LIVE and END. It now lets go. This may have contributed to the old "host goes
  silent after many go-live cycles" report; that is not proven.
- Fix: on short laptop screens the fader bay stays reachable with the new meter.

### The info card follows the air (D12)
- The track info card used to stay on the track you had picked after the music moved on. Now,
  when the track on air changes (NEXT, PREV, jump, play, a song ending, the end of a crossfade),
  your pick is dropped and the card returns to ON AIR for the new track.
- Your pick stays if the track on air does not change. REMOVE ALL, END BROADCAST and REPEAT on one
  track do not drop it.
- Known and accepted: a pick made during a crossfade is dropped when the fade ends.

### Fix: sound stopped after pressing play during a crossfade (D13)
- **Bug:** press play (or NEXT, PREV, seek) while one track was fading into the next and the new track
  played, then went silent when the old fade would have ended. Progress kept moving and the FILE fader
  still read 100%. Only moving the FILE fader brought the sound back. It dates from the 2026-10-11 deck fix
  and is also on master.
- **Fix:** cancelling a fade now really cancels it, and the paused deck no longer drifts back to full volume,
  which would have made the next crossfade start that track at full volume.
- Tests: 812 (4 new). Checked in real Chrome against the real mixer, old code silent from the point the old
  fade would have ended, new code steady. Owner to repeat the original steps on the preview.

## Earlier releases (from CLAUDE.md; dates as recorded there)

- **2026-12-01** Restreamer retries a failed start instead of publishing a dead stream (59 restreamer tests).
- **2026-11-29** Stage circle rotates PsyViz with two MilkDrop-style scenes (Cosmic eye, Endless zoom).
- **2026-11-28** Acid Melt shader background on the Stage.
- **2026-11-26** Restreamer publishes the deep-buffer address only once the playlist is really there.
- **2026-11-25** Radio schedule: SCHEDULE tab for the host, countdown screen for guests before the gate.
- **2026-11-24** Hybrid stage look and new chat styling (PR #56).
- **2026-11-15** A restreamer restart in the middle of a show no longer replays old audio.
- **2026-11-12/13** Fix for the 5-second audio bumps caused by Chrome 157 (PR #54).
- Everything older: see `git log` and the dated sections of `CLAUDE.md`.
