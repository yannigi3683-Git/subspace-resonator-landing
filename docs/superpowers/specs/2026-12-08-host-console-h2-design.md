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
  (the header badge says the same) so the sticky GO LIVE bar stays short.

Out of scope (owner, 2026-12-08): the dBFS RMS/PEAK readouts and OVER 0 warning drawn in the
mock. Production keeps its current level bars; dBFS metering is a later feature that needs a
phone CPU test.

## Decisions

**D1. A fade locks edits that would cancel it; it does not hold them.** Production has no
deferred-edit queue, and a cancelled fade snaps the outgoing track back to full level with no
ramp (`abortCrossfade` uses `setGain`). While a crossfade runs, these are disabled: SHUFFLE,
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

**D6. Track info shows the embedded tags.** The existing art parse also returns artist, album
and year (`music-metadata` `common`). Missing tags render nothing; there are no placeholders.

**D8. The row number plays; the name only selects (owner, preview test 2026-12-09).** Clicking a
name used to jump to that track, which cut the song on air when the host only wanted to read a
row's details. Now the `#` cell is the play button (number, turning into a play triangle on mouse
hover; always a 44px triangle on touch) and the name toggles a selection: a light-blue ring, and
the info card shows that track under `SELECTED` with its own tags and art (one metadata parse per
selection, on the host only, nothing sent to listeners). Clicking the name again returns the card
to the track on air.

**D9. SHUFFLE mid-set mixes only what comes after the track on air (owner, preview test
2026-12-09).** The old shuffle mixed the whole list and could park the playing track last, so
the set would end after that one song. Now the playing track and the played ones stay where they
are and only the upcoming tracks are mixed (`LocalDeck.shuffle(started)`). Before anything has
played, SHUFFLE still mixes the whole list and the set starts from the top.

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
