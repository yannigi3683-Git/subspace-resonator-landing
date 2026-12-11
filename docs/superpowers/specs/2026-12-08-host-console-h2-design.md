# Host console H2 — design spec (Phase 1: deck features)

Date: 2026-12-08. Branch: `feat/host-console-h2`. Source design: the "H2 · 1A Desk × Vintage Wood"
artboard in the canvas *Subspace Radio Host Console — 5 Concepts*, approved by a five-seat review
committee in two rounds (round 1: reject, 4 blockers; round 2: approve with fixes, all applied).

## Effect on broadcast and crowd (stated first, per the radio rule)

- **Broadcast quality and stability:** nothing touches the frozen audio path
  (`publisher.ts`, `subscriber.ts`, `useListenerAudio.ts`, `iceServers.ts`, jitter buffer). The
  file deck keeps its one invariant (`loadInto` / `holdsTrack`), and every new queue edit goes
  through the same crossfade rules as the existing ones. Track tags come from the same
  `music-metadata` parse the cover art already does, so there is no second parse per track.
- **Crowd size on the free plan:** none. Everything here is host-side UI. No new Supabase
  client, channel, table, presence event or anonymous sign-in.

## Scope

Phase 1 adds the deck features H2 introduced to the existing single-column `GoLivePanel`.
Phase 2 ports the H2 look and layout: walnut desk, three columns, vertical fader bay, centred
ON AIR / DEEP BUFFER. **Changed by owner decision, 2026-12-08:** Phase 2 was built on the SAME
branch (`feat/host-console-h2`) instead of a separate one, after the owner opened the Phase 1
preview and found the console "isn't at all as planned"; both phases are tested together on one
preview and merged together. `design-critic` still reviews every device size.

Phase 2 decisions:
- **END BROADCAST now asks first.** The bar turns into "End the broadcast for all listeners?" with
  YES, END BROADCAST and KEEP BROADCASTING, as in the mock. Nothing ends until YES. END PREVIOUS
  BROADCAST (the orphaned-row cleanup) does not ask.
- **Control size:** 28-32 px on a mouse, 44 px on touch (`@media (pointer:coarse)`), as the mock
  does. The 44 px rule is for fingers; a desktop console at 44 px everywhere does not fit.
- **The deep-buffer status and DOWNLOAD CHAT LOG render into the console header** through
  `headerSlots` portals, so they show on every tab; without slots (tests) they render in the panel.
- **The track info card hides between 1024 and 1279 px wide** (three columns leave the list too
  narrow, measured 8 px for a title at 1024), and comes back in deck focus.
- **Phones:** deck first, then input, faders, tuning; the status lamp is hidden below 768 px
  (the header badge says the same) so the sticky GO LIVE bar stays short. Superseded in part by
  D10 (2026-12-09): while live, play / skip / file volume ride in the bar and the fader bay is
  hidden on phones.

Out of scope (owner, 2026-12-08): the dBFS RMS/PEAK readouts and OVER 0 warning drawn in the
mock. Production keeps its current level bars; dBFS metering is a later feature that needs a
phone CPU test.

## Decisions

**D1. A fade locks edits that would cancel it; it does not hold them.** Production has no
deferred-edit queue, and a cancelled fade snaps the outgoing track back to full level with no
ramp (`abortCrossfade` uses `setGain`; **amended 2026-12-11:** that call did not actually cancel the
fade, see D13). While a crossfade runs, these are disabled: SHUFFLE,
REMOVE ALL, CLEAR PLAYED, each row's REMOVE, drag-reorder and NEXT (cue). An amber
`CROSSFADING · EDITS LOCKED` status takes the place of SHUFFLE / CLEAR PLAYED / REMOVE ALL, so
the row does not shift. Deliberate transport actions keep their current tested behaviour
(PREV, NEXT track, seek, jump-to-row, PLAY/PAUSE): the host asked for that transition.
ADD stays available during a fade, because appending never changes `deck.next`, **except** with
REPEAT on, where the queue wraps and an append can change `deck.next` mid-fade: then ADD and
the drop zone lock too.

**D2. NEXT (cue) moves a track to right after the current one.** New `LocalDeck.cueNext(id)`
(a `move` to `currentIndex + 1`). Shown on rows after the one already next. Pressed on two
tracks, the latest pick plays first (it is inserted ahead of the earlier one). Hidden during a
fade (D1). Focus follows the moved row.

**D3. CLEAR PLAYED removes every track above the current one.** New `LocalDeck.clearPlayed()`:
revokes their URLs, sets `currentIndex` to 0, returns the count. Disabled when nothing is above
the current track or during a fade. No confirm (owner). "Played" means "above the current
track": a track the host jumped past counts too, which is what the host sees in the list.
`dropOrphanedPlayback()` runs after it, as after every removal.

**D4. Times are estimates and say so.** A pure module `src/radio/setTimes.ts` computes, from the
queue, the known lengths, the current index, the position, AUTO-MIX, the fade length and REPEAT:
each row's estimated start, the time to go, the number left and the end time.
- Each transition overlaps by `min(fade, outgoing length)`, and only with AUTO-MIX on; this
  matches `shouldStartCrossfade`, which fires at `remaining <= fade`.
- An unknown length (`--:--`, probe failed) makes every later start unknown and the end time
  unknown; the row shows `--:--`.
- REPEAT on: no end time ("THE SET LOOPS").
- Rows above the current one show `PLAYED`, never a back-calculated time.
- Past midnight a row shows `+1` and the SET line `(+1 DAY)`. Times show with `~`.
- Before going live the SET line says `IF YOU GO LIVE NOW`; live with no deck track playing, it
  says `IF THE DECK STARTS NOW`.
- The SET line names the overlap (`WITH 12s FADES`), because it is shorter than the header's
  `TOTAL`, which stays the plain sum of file lengths.

**D5. A drop zone takes files and folders.** Dragging audio files or a folder onto the deck
appends them (same audio filter as ADD FOLDER). It must ignore the playlist's own row drag
(that drag carries no `Files` type). The whole deck (list plus strip) is the drop target; the
dashed strip only shows from `md` up, because touch screens cannot drag files. The privacy line
moves into it ("Plays from your device. Nothing is uploaded."), and stays as a plain line on
phones. In Phase 1 ADD FILES / ADD FOLDER stay in the toolbar; Phase 2 moves them into the zone
as in the H2 mock.

**D7. NEXT column.** Rows that cannot be cued (the current one, the one already next, played
rows, and every row during a fade) show a dimmed `NEXT` placeholder, so the column reads as one.
Amended by D10 (2026-12-09): on touch screens there is no row NEXT at all; PLAY NEXT lives in the
action line a tapped name opens.

**D6. Track info shows the embedded tags.** The existing art parse also returns artist, album
and year (`music-metadata` `common`). Missing tags render nothing; there are no placeholders.

**D8. The row number plays; the name only selects (owner, preview test 2026-12-09).** Clicking a
name used to jump to that track, which cut the song on air when the host only wanted to read a
row's details. Now the `#` cell is the play button (number, turning into a play triangle on mouse
hover; on touch, see D10: no row play button, PLAY NOW is in the action line) and the name toggles a selection: a light-blue ring, and
the info card shows that track under `SELECTED` with its own tags and art (one metadata parse per
selection, on the host only, nothing sent to listeners). Clicking the name again returns the card
to the track on air, and so does any change of the track on air (D12).

**D9. SHUFFLE mid-set mixes only what comes after the track on air (owner, preview test
2026-12-09).** The old shuffle mixed the whole list and could park the playing track last, so
the set would end after that one song. Now the playing track and the played ones stay where they
are and only the upcoming tracks are mixed (`LocalDeck.shuffle(started)`). Before anything has
played, SHUFFLE still mixes the whole list and the set starts from the top.

**D10. Fit every screen (owner "yes to all", 2026-12-09).** Plan
`plans/2026-12-09-host-console-h2-fit-all-screens.md`, red-teamed from three angles before any
code. Checked by `qa/2026-12-09-h2-fit-measure.cjs` (playwright-core, run outside the repo), whose
every threshold failed on the starting commit 42b07a1 (24 failures on air, 10 off air) and passes
on f22e167.
- Header grid from 1024 px (was 760): at 768 on air MODERATION ran off the edge.
- Under 820 px tall the dial ruler and ticks, WHAT'S GOING OUT, SHOW TO LISTENERS, the peek hint,
  the tagline, OUTPUT LEVEL, the cover art and the drop-zone icon fold away; the info card's header
  and details never shrink, only the art.
- EXPAND columns are at least 340 px.
- Below 768 px a row is the name on up to two lines plus `~air time · length`; the column header,
  AIRS AT and LENGTH cells are hidden. A mouse window that narrow keeps the row buttons.
- **On touch, rows have no play, NEXT or remove buttons** (a thumb scrolling the list must never cut
  or silence the show). Tapping a name opens an action line: PLAY NOW, PLAY NEXT (only when it can
  be cued), REMOVE, plus the track's tags. The track on air offers neither PLAY NOW (a hard cut)
  nor REMOVE (instant silence).
- Phones are one page scroll. While live the bottom bar carries play/pause, skip and FILE volume
  -/+ (10 % steps through the same fader path, so a fade is still re-targeted) beside END; INPUT
  -/+ sits in the input channel. Steps, not a slider: on Android a tap on a slider's track jumps the
  value. The fader bay is hidden on phones only while live, so levels are set before GO LIVE.
  **Play/pause and next appear twice on a phone at the top of the page** (dial and bottom bar).
  Kept on purpose (owner, 2026-12-09, shown three mockups): both call the same handlers and read
  the same state. Rejected: hiding the dial copies on phones, and showing the bar copies only once
  scrolled (needs JS, buttons would move under the thumb). Do not "fix" the duplicate.
- The phone warning is chosen by CSS (`pointer:coarse`), not `maxTouchPoints`, which is also true
  on touch laptops.
- The 1024-1279 touch-tablet layout is unchanged (owner: tablets not a target).
- After the design-critic pass: input and file channels never shrink (ENABLE AUDIO ACCESS was cut
  off at 1280x610, as before this work); the AUTO-PILOT and buffer explanations fold under 700 px
  tall (SAVE AS MY DEFAULT was cut off); on phones the deck toolbar is an even 3x2 grid, the +/-30
  pair wraps together, DOWNLOAD CHAT LOG reads CHAT LOG, END is capped at 160 px with a divider
  before it, touch rows show their number, and the SET line wraps so the end time shows. The
  warning no longer says "Phone:" (tablets see it) and is hidden on sideways phones.
  Final review fixes: the phone toolbar's CROSSFADING chip spans the row and CLEAR PLAYED (N) wraps
  (both spilled into the next button mid-show; the script now checks text wider than its own
  button); the on-air guard also holds in the lost state, where the deck keeps playing; PLAY NOW,
  PLAY NEXT and SHUFFLE close the action line, and PLAY NEXT leaves focus on the cued name.
  Not done, for the owner to judge on the preview: narrow track names at 1280 next to the info
  card and drop box (the approved three-column look), CHANNELS greyed out under AUTO-PILOT
  (behaviour, not layout), the two-row header at 1024.

| Measured (on air unless noted) | Before (42b07a1) | After (f22e167) |
|---|---|---|
| 768x1024 touch, header | MODERATION off screen | fits |
| 1366x657, rows fully visible | 5 | 7 |
| 1280x610, rows fully visible | 4 | 6 |
| 1366x657 / 1280x610, info card | 30 / 22 px, no TITLE | 155 / 113 px, TITLE + tags |
| EXPAND 1366, columns and name box | 4 x 97 px | 3 x 204 px |
| 683x657 mouse, hover NEXT | covers the name | clear |
| Phone 360 / 412, name box | 68 / 120 px | 288 / 340 px |
| Phone, PAUSE / skip / FILE - / END at scroll 0 and at track 40 of 50 | only END | all four |
| Phone bottom bar | 135-157 px | 94 px |
| OFF / ALWAYS / PEEK on touch | 32 / 51 / 37 px wide | 47 / 47 / 46 px |

Not measured by the harness (no track plays there): the scrub bar, which shows on a real show and
costs about one row on short laptops, and the bar height with `(adapting)` and a loss % showing.
Both go into the owner's real-phone test before merge, along with a stray tap on the scrub bar
while scrolling (it seeks on release; pre-existing).

**D11. Phone deck window (owner report with a 31-track folder, then "1", 2026-12-10).** On a phone
(below 768 px, any Android phone upright, or a narrow desktop window) the list is part of the one
page scroll, so collapsed it drew every track and EXPAND changed nothing in the list (it only folds
away the input, faders and tuning). The owner's screenshot also showed 14 finished tracks above the
one on air. Now, collapsed, the list shows the playing track and the next six
(`PHONE_DECK_ROWS = 7`; off air it starts at the first track) and counts the rest in two 44 px
bordered buttons with a chevron, `N played above · show all 31` and `N more below · show all 31` (design-critic:
plain text read as a caption, not a control). A tap on either, or EXPAND, shows everything.
The window follows the playing track by itself, and a row the host has selected stays visible.
Done with `max-md:hidden` per row, so tablets and desktops (768 and up) are untouched and no scroll
box was added inside the page (rejected: a fixed-height list with its own scroll, where a thumb can
get stuck). Cost: to jump to a track far down the host taps EXPAND first. Audio, mixer and deck code
untouched. Measured with 31 tracks at 412x800 touch: list 1447 px expanded, 416 px collapsed, 31
rows against 7 plus the two count lines; same shape at 360x690 and at a 683x657 mouse window; 768x1024
unchanged at 31 rows.

D11 not done (design-critic NICE items): a COLLAPSE line at the bottom of the expanded list (COLLAPSE stays in the deck header), and centring the playing row on first view at 360 px, where the list begins below the first screen.

**D12. The info card follows the air (owner report, "Follow the air", red-teamed 2026-12-11).** A
pick used to outlive the track on air: select a song, let the show move on, and the card kept
showing SELECTED with its action line open until the host tapped the name again. Now a change of
the on-air track to a different, real track clears the pick, so the card returns to ON AIR for the
new track. Mechanism: a render-phase state adjustment in `GoLivePanel.tsx` (`seenTrackId` against
`currentTrackId`), not an effect, because an effect runs after paint and would show one stale
frame on every automatic change. It clears in any status (a row picked before GO LIVE is cleared
when the first track starts) and on every route that moves the air: NEXT, PREV, jump, PLAY NOW,
the row number, a track ending by itself, and the end of a crossfade (the card switches when the
row highlight and ON AIR do, 12 s after the fade starts). It does not clear when the on-air id goes
to empty (REMOVE ALL, END BROADCAST) or stays the same (REPEAT on a one-track deck, an aborted
fade), because the air did not move to anything.

Accepted, not built: a pick made during a crossfade is cleared when the fade ends (no grace
period; re-tapping costs one touch); focus is not restored when the phone action line closes (same
as after PLAY NOW or SHUFFLE today); removing the selected track leaves a dangling id, which is
harmless; the card briefly flickering on a track change (`refreshArtwork`) is older than this.
Nothing here touches audio. Checks: five tests under "the info card follows the air". Failability:
with the fix deleted four of them go red, and with a clear on every render the guard
"with no track change the pick stays" goes red.

**D13. `setGain` must supersede a pending ramp (found on a live preview, 2026-12-11).** Owner: press play on
another track during a crossfade and the sound stops "after a while"; skip and pause/play did not bring it
back, the progress bar kept moving, the FILE fader still read 100% and OUTPUT LEVEL read 0. Only moving the
FILE fader restored it. Cause, measured in real Chrome 158 (OfflineAudioContext): `AudioParam.value = v`
is `setValueAtTime(v, now)` and does NOT remove a `linearRampToValueAtTime` already scheduled by `rampGain`,
so the ramp resumes from `v` and still lands on its old target at its old end time. `abortCrossfade` used
`setGain` to put the outgoing deck back to full and the incoming deck back to 0, so the new track played and
then faded to silence when the original fade would have ended (12 s by default), and the paused incoming
deck's gain climbed back to full, so the NEXT crossfade would have started that track at full volume. It
dates from the 2026-10-11 deck fix (#52) and is on master. Measured before the fix: after a press at t=4 of a
12 s fade the active deck read 0.75 at t=6, 0.13 at t=11 and 0 from t=13; after: 1 throughout.
- **Fix:** `HostMixer.setGain` calls `cancelScheduledValues(ctx.currentTime)` (guarded by `typeof`, as
  `rampGain` is) before `.value =`. Cancel first: the order matters to a strict implementation.
- **Blast radius:** of the 10 `setGain` callers only `abortCrossfade` ever runs while a ramp is pending; the rest
  run at setup/teardown, on the device and mic channels (never ramped), after a ramp ended (`finalizeCrossfade`),
  or off-fade (the FILE fader, which now also clears a ramp tail left after a finish). Three independent
  reviewers (Web Audio semantics, call sites, scope/tests) found no regression.
- **Not changed, by D1:** the abort still snaps the outgoing deck back to full with no ramp (a click is
  accepted). Option rejected: a 50 ms ramp in `abortCrossfade` (B) would have fixed only that one caller and
  left `setGain`'s contract broken for the next one.
- **Tests:** `hostMixer.test.ts` models the timeline (a ramp survives `.value =` and dies only to
  `cancelScheduledValues`), because the plain recording mock and the panel's `vi.fn()` mixer cannot see this.
  Shown to fail: removing the cancel turns 3 of the 4 new tests red, and cancelling from a far-future time
  does too. QA record and a real-Chrome probe of the real `HostMixer`:
  `docs/superpowers/qa/2026-12-11-setgain-stale-ramp-qa.md`.

## Accessibility

Text >= 10px; touch targets >= 44px (the console already uses `min-h-[44px]`). The crossfade
status is `role="status"`. CLEAR PLAYED keeps its visible text as its accessible name. The SET
line is not a live region. NEXT has a unique name, `Play <track> next`.

## Tests

Test count only grows. New: `setTimes.test.ts` (overlap, short tracks, unknown lengths,
REPEAT, midnight, before/after live); `localDeck.test.ts` (`cueNext`, `clearPlayed` index
maths); `GoLivePanel.test.tsx` (fade lock: every listed control disabled mid-fade and enabled
after; NEXT reorders without touching audio; CLEAR PLAYED; drop of external files; row drag
still reorders; tags shown). Then a real-device run with a full set before merge.
