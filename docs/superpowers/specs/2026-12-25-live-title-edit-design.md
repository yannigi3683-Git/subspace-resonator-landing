# Edit the show title while live

Branch `feat/live-title-edit`, 2026-12-25. Host console only.

## Problem (measured on the 2026-12-24 broadcast)

- The station row read `live_title: "Disco Noizz"`, written at GO LIVE. The host had since deleted that show and
  scheduled "Subspace Resonator DJ SET LIVE". The title is copied once at GO LIVE and the field is not rendered on
  air, so nothing short of END + GO LIVE could change it.
- SHOW TO LISTENERS was on ALWAYS and working. A listen on `room:nowplaying` got 6 of 6 messages with
  `mode: "always"` and `name: ""`: a name is sent only while the file deck plays (deliberate, 2026-12-10), so
  guests correctly fell back to the title. The console never said so.
- After the row was corrected by hand, the console bar still showed the old title (it prints its own field), and a
  reconnect would have re-sent the old one (`titleRef`).
- The new show stayed `aired_at: null`, so guests could still have seen it announced after END.

## Requirements

1. While live, the host can edit the title without touching the connection, chat or audio.
2. A button fills in the title of the scheduled show when it differs. Only SAVE puts it on air (design review: one tap
   beside CANCEL, with the name cut off, could re-title a live show by accident).
3. The new title survives a host reconnect. A failed or refused save (RLS: 200 with zero rows) says so and changes nothing.
4. The bar shows the title listeners get, including a change made elsewhere.
5. With ALWAYS or PEEK and no file playing, the console says so and names what listeners see, at every screen height.
6. Taking a scheduled show's title marks that show aired, inside the same window GO LIVE uses.

## Design

- The browser updates `station.live_title` only, `where mode = 'live'`, and asks for the changed row back. The live
  database already allows it (policy `station_write`, `is_admin_aal2()`; UPDATE grant present, checked 2026-12-25).
  `radio-schema.sql` lacked that grant for a new project, so it is added there. **No live database change.**
- `live_session` is never written, so listeners, chat and the restreamer (all keyed on it) see no new broadcast.
- `titleRef` changes only after the save succeeds; a reconnect re-sends it.
- A change of `station.live_title` while live is copied into the console. Only a CHANGE counts: at GO LIVE the row can
  still hold the previous show's title for a moment, and that must not win.
- One editor, in the pinned bottom bar. Desktop opens it beside TITLE; phones, upright or sideways, from the row under
  OFF / ALWAYS / PEEK, which also names the title on air because the phone bar has no room for it.

## Effect on the broadcast and capacity

None on audio: no file under `rtc/` or `hls/` changes. No new Realtime channel or client, so the 200-client ceiling is
untouched. One database write per edit.

## Out of scope

Track names from outside DJ software: the browser cannot read them. The host can type one as the title.

## How it was verified (2026-12-25)

- 10 new tests, written first and seen red. Each guard was then broken on purpose and went red: zero-row check, live-only
  filter, change-only follow, title re-sent on reconnect (the first version of that test could NOT fail, because it pressed
  GO LIVE instead of using the automatic retry; rewritten). The grants test went red without the new grant line.
- Fit script, on air, 15 sizes, before and after: all pass, 7 rows at 1366x657 and 6 at 1280x610 both times. The first version of the
  note cost one row on both; reworked. The script's phone check needed EXPAND first (stale since the phone deck window).
- `design-critic`: 3 MUST, 4 SHOULD, 1 COULD, all applied. Editor bar: 64 px laptops, 114 px at 768 and sideways, 172 px phones.
- NOT verified: a real broadcast, a real phone with its keyboard open.
