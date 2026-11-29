# Radio SCHEDULE RUNNER: Implementation Plan (Release 2)

> **For agentic workers:** REQUIRED SUB-SKILL: `superpowers:test-driven-development` (failing test first, every task), then `superpowers:executing-plans`. Checkbox steps. **Starts only after Release 1 (`plans/2026-11-25-radio-schedule.md`) is merged and has run one real show, and the owner has signed off the SCHEDULE RUNNER journeys.**

**Goal:** A console left open and armed on the owner's PC goes live at each scheduled show's time, plays the files assigned to it, and ends when they finish.

**Spec:** `docs/superpowers/specs/2026-11-25-radio-schedule-runner-design.md` (decisions A0-E6, failure matrix, red-team cycles).

**Architecture:** A pure state machine (`scheduleRunner.ts`) decides what to do each tick from the server clock, the show list, the station row, preflight results and deck events. `useScheduleRunner` (in `AdminConsole`) runs it and drives `GoLivePanel` through a small imperative handle that only calls the panel's existing GO LIVE, deck and END handlers. Show files live in the PC's browser storage (`showFiles.ts`, OPFS + IndexedDB). A singleton `runner_status` row carries the lease and heartbeat, read by the owner's phone.

**Branch:** `feat/radio-schedule-runner` off `master` after Release 1 merges.

**Broadcast id (spec cycle A9.1):** everywhere below, "broadcast id" means `live_session.startedAt`, not `cfSessionId`, because a host reconnect mints a new `cfSessionId` mid-show. That covers `expect`, the `runner_status` column (`broadcast_started_at`) and the watchdog.

**Never touched:** `src/radio/rtc/*` (publisher, subscriber, mixer internals, ICE, jitter buffer), `restreamer/*`, listener audio hooks. `GoLivePanel.tsx` changes are fenced by the Task 5 diff gate. **`api/rtc-session.ts` gets one additive, optional condition (Task 1b) and nothing else.**

---

## Task 1: schema

- [x] **1.1** `scheduled_shows.neon_mode` (`tracks` | `title`, default `tracks`).
- [x] **1.2** `runner_status` singleton: device id and label, armed, heartbeat_at, state, next_show_id, message. RLS: select/insert/update only when `is_admin_aal2()`; nothing for anon or listeners. Grants to authenticated (guarded by `grants.test.ts`).
- [x] **1.3** RPCs `runner_claim(_lease_id, _label)` and `runner_beat(_lease_id, _state, _next, _cf_session_id, _message)`: security invoker, `set search_path = public`, server clock for the 3-minute lease; `_lease_id` is a random per-tab id held in memory. Execute granted to authenticated.
- [x] **1.3b** Watchdog job (pg_cron, every minute): if `runner_status.state = 'on_air'`, the heartbeat is over 5 min old and `station.live_session->>'cfSessionId'` equals `runner_status.cf_session_id`, set the station off air exactly as END does. Phase 0 confirms `pg_cron` is enabled. SQL test cases written as probe steps: manual show untouched; fresh heartbeat untouched; stale SCHEDULE RUNNER show ended.
- [x] **1.4** Probes (on the Release 1 probe harness): anon and an anonymous listener cannot read `runner_status`, cannot claim, cannot beat; self-test proves each probe can fail.
- [x] **1.5** Delta file for the owner: `plans/2026-11-27-radio-schedule-runner-delta.sql` (written 2026-11-27; **not yet applied**, the owner pastes it off air and runs the probe).

**As built (2026-11-27), where it differs from the lines above:** the lease functions are **security definer with an explicit gate** (`runner_caller_ok()`: `is_admin_aal2()` or the service role), not security invoker, so `runner_status` has **no write grant at all** and the lease can only change through the server-clock functions. `runner_release(_lease_id)` added for DISARM. The column is `broadcast_started_at` (text, `live_session.startedAt`), not `cf_session_id` (A9.1), and `runner_beat` takes `_broadcast`. Every new function is revoked from `public`/`anon` first (Postgres grants execute to PUBLIC by default); `runner_watchdog()` is executable only by the service role and pg_cron. The service role passes the gate so `rls-probe.mjs --selftest` can prove each new probe fails on a call that went through. Verified on a scratch Postgres 16 with a stubbed `auth` schema: anon and a listener refused on read, claim, beat, release, direct update and watchdog; host without 2FA refused; a second tab cannot arm, takes over only after 3 min of silence, and the old tab's beat then returns false; the watchdog leaves a fresh-beating show and a manual show alone and ends only the stale runner show; the delta applies twice on the master schema without error. New probe check `rpcRefused` in `rlsProbeChecks.mjs`, 5 tests.

## Task 1b: server condition (`api/rtc-session.ts`)

- [x] **1b.1 Failing tests** in the existing `api/` test style: `publish-offer` **without** `expect` performs the same station write as today (regression lock); with `expect: 'off'` the write is conditional on `mode = 'off'` and a miss returns 409 `station_busy` (Cloudflare session closed, not leaked); with `expect: <id>` it is conditional on that `cfSessionId`; `end-broadcast` with `expect` ends only on a match and returns 409 otherwise; without it, unchanged.
- [x] **1b.2** Implement. Every relative import keeps its `.js` (guarded by `api/importExtensions.test.ts`).
- [ ] **1b.3** Preview: `npm run check:api -- <preview>/api/rtc-session` prints `API ALIVE`; one manual GO LIVE / END on the preview behaves as before.
- [x] **1b.4** Commit: `feat(radio): optional expect condition on publish and end`.

**As built (2026-11-27):** `parseExpect`, `expectHolds` and `writeStation` exported from `api/rtc-session.ts` (no new import), 12 tests. `expect: <id>` compares `live_session.startedAt` (A9.1), filtered in the update as `live_session->>startedAt`. Both phases read first (fast 409 before a Cloudflare session is created) and then make the write itself conditional, so a race still cannot double-broadcast; a conditional write that comes back with zero rows is 409 `station_busy`. A 409 after the Cloudflare session exists relies on the publisher closing its connection (Task 5 must do that). `end-broadcast` rejects `expect: 'off'` (400) and now also selects `mode` (read only). The regression lock asserts the no-`expect` write is exactly `from('station').update(patch).eq('id', true)`. **1b.3 still open:** the PostgREST JSON filter is proven only against a fake builder until the preview check.

## Task 2: `scheduleRunner.ts` state machine (pure)

- [x] **2.1 Failing tests** with an injected clock (`src/radio/scheduleRunner.test.ts`, 35 tests, 2026-11-27):
  - States `off → armed → preflight (T-10) → starting (T-45 s, empty deck) → on_air (deck loaded and playing at T) → ending (30 s after queue finished, or hard END at start + total + 2 min) → armed`, and at least 15 s before the next start.
  - A failed attempt that left the station live with SCHEDULE RUNNER's own id: the retry resumes it; MISSED ends it with `expect`.
  - A file error during SCHEDULE RUNNER skips to the next file.
  - Preflight failure retries every 30 s; still failing at T: start attempts every 30 s until T+30 min, then `missed`.
  - Station already live at T-45 s: no GO LIVE; `failed: already live`; re-checked every 30 s until T+30 min.
  - Show without files on this PC: skipped, reported from T-24 h.
  - Overrun: next show waits for `ending` of the previous, then starts at once.
  - `lost` while on air: sends the reconnect event (as the `online` handler does) every 30 s until connected; never a fresh GO LIVE, never a deck reload.
  - Host presses END during a show: show done, no retry; DISARM: no future starts.
  - Clock jumps (sleep/resume): a start time already more than 30 min past is `missed`, never started late.
  - Totality: bad dates, empty lists, unknown states never throw.
- [x] **2.2** Implement (`src/radio/scheduleRunner.ts`). **2.3** Commit.

## Task 3: `showFiles.ts` (local playlists)

- [x] **3.1 Failing tests** (`src/radio/showFiles.test.ts`, 17 tests, 2026-11-27) against an in-memory storage adapter (jsdom has no OPFS): add copies with progress; a failed copy leaves nothing behind; list order; reorder; display names; remove; verify (missing file or size mismatch reported by name); orphan detection; `persist()` result surfaced; `estimate()` surfaced.
- [x] **3.2** Implement with an OPFS adapter + IndexedDB for metadata; adapter chosen at runtime (`src/radio/showFiles.ts`; `makeName` exported from `rtc/localDeck.ts` so the neon line names files exactly as the deck does). A file the browser cannot play is rejected before it is copied. The OPFS and IndexedDB adapters cannot run in jsdom; V-A5 checks them on the owner's PC. **3.3** Commit.

## Task 4: playlist editor in `SchedulePanel`

- [x] **4.1 Failing tests** (2026-11-27: `ShowFilesRow.test.tsx` 18, `SchedulePanel` +5, `AdminConsole` +2, `useSchedule` +3, `overrun` +4): FILES row states (none / n files and length / assign on the broadcasting PC); editor add, reorder (drag and up/down buttons), remove, display name, NEON toggle saved to the show; total length; overrun warning text; storage line (protected / may be cleared); 44 px targets; no em dash.
- [x] **4.2** Implement to the journeys. **4.3** Commit.
  - As built: `ShowFilesRow.tsx` (own file, so the editor is not re-created each render); `SchedulePanel` takes an optional `files` prop and is the Release 1 panel exactly without it. `AdminConsole` opens the storage once; a touch-first device (`(pointer: coarse)`) can add files too (spec A0d, owner 2026-11-28: the phone is the backup broadcaster) and shows a warning to keep Chrome in front; a charger is best practice, not required. `openShowFiles` also requires `createWritable`, so a phone browser that can open the storage folder but not write to it reads "this browser cannot keep files" instead of failing on ADD FILES. A browser without OPFS gets "this browser cannot keep files" instead of a memory store pretending to be safe. Deleting a show removes its copies only after the delete succeeds. Copies of shows that are deleted or older than the five past shows the host sees are offered as REMOVE THEM; a show on air is aired, hence past, hence still in that list, so its files are never offered while they play. `useSchedule` reads `neon_mode` and falls back to the Release 1 columns if the database change is not applied yet, so merging before the delta cannot blank the schedule. Removing a single track is one tap, as in the approved journey.
  - **Open for Task 6:** the panel footer still says "The schedule never starts a broadcast: GO LIVE is still yours." It must change when ARM ships.

## Task 5: `GoLivePanel` handle

- [x] **5.1 Failing tests** (2026-11-28: 11 in `GoLivePanel.test.tsx`, 3 in `publisher.test.ts`): `goLiveAuto({ title, neonMode, expect })` goes live with an **empty deck** and **no input device**, sending the given title (not stale state) and `expect`; `loadAndPlay(files, names)` fills the deck, calls `setRepeat(false)` directly and plays; `reconnect()` dispatches the same event as the `online` handler; `endAuto(expectId)` ends with `expect`; `onQueueFinished` fires exactly once after the last track, including inside a crossfade; a file error calls the skip path only when SCHEDULE RUNNER owns the deck; display names reach the now-playing payload; `refreshToken()` updates the cached unload-beacon token.
- [x] **5.2** Implement with `forwardRef` + `useImperativeHandle` and one `onQueueFinished` callback in the existing end-of-queue branch.
  - As built: React 19 takes `ref` as a plain prop, so no `forwardRef`. Handle: `goLiveAuto({ title, neonMode })`, `loadAndPlay(tracks)`, `setExpect(id)`, `reconnect()`, `endAuto(id)`, `refreshToken()`. `handleGoLive` and `handleEnd` became thin wrappers over `startBroadcast(opts)` / `endBroadcast(expect?)`, so the manual paths are the same code with the old arguments. `expectRef` is `'off'` only for the runner's GO LIVE, is dropped at `onSessionReady` (a reconnect must not demand off-air), and carries the id the runner sets with `setExpect` for every later reconnect, FSM retries included. Neon: TRACK NAMES = now-playing mode `always`, SHOW TITLE = `off` (the neon then shows the live title); the host's own mode is restored at END. Display names live in a `WeakMap<File, string>` (`nameOf`), not in `LocalDeck`. **`publisher.ts` (frozen path) changed by 11 lines:** `connect(stream, title, expect?)` adds `expect` to the body only when given (a test locks the old body's exact keys), and a 409 closes the connection and calls `onFatal` instead of retrying; only a request with `expect` can get 409. No RTC, ICE, bitrate or jitter-buffer change. **Open, owner device test (V-A1, V-A9):** `goLiveAuto` builds the `AudioContext` from a timer, not a click. Chrome allows that after the ARM click (sticky activation); iOS Safari may not.
- [x] **5.3 Diff gate** (2026-11-28: every removed line is the import, the signature, the `expect` argument, the GO LIVE/END parameterization or the name lookup; all 56 pre-existing panel tests pass unchanged): `git diff master -- src/radio/admin/GoLivePanel.tsx` may touch only the handle, the queue-finished callback line, the file-error skip branch, the `expect` field passed to the publisher request, the token refresh and the display-name lookup. All existing `GoLivePanel` tests pass unchanged. **5.4** Commit.

## Task 5b: REPEAT per show (spec A0e, owner 2026-11-28) - done 2026-11-28

- [x] `scheduled_shows.repeat_until` (schema + delta; tested on scratch Postgres 16, twice, on the master schema). `useSchedule` reads it with the same missing-column fallback as `neon_mode`.
- [x] `scheduleRunner.ts`: `loadAndPlay` carries `repeat`; new `setRepeat` action when REPEAT changes mid-show; ends at `repeat_until` with no hard END; END AT re-read from the show list every tick on air; MISSED if END AT passes before the start; overrun counts the loop. 9 tests.
- [x] `GoLiveHandle.loadAndPlay(tracks, { repeat })` and `setRepeat(on)`. 1 test.
- [x] FILES editor: PLAYBACK (PLAY ONCE / REPEAT), END AT under REPEAT (device time, refused if not after the start), "Repeats until ... on air", an amber note when END AT cuts the set before one full pass. Design-critic fixes applied (320 px field, grouping, copy). 7 tests.
- [ ] Task 6 adds the same switch to the ARM bar for the next show.

## Task 6: `useScheduleRunner` + SCHEDULE RUNNER bar

- [x] **6.0** Ticker in a dedicated Worker built from a blob (no build config), falling back to a page timer where there is none (`runnerClient.startTicker`). Uses the console's server clock.
- [x] **6.1 Tests** (2026-11-28): `runnerClient.test.ts` 12, `useScheduleRunner.test.ts` 11 (arm/lease/beat, other console, a whole show end to end, REPEAT load, aal1 refusal, station-busy, lease taken over, DISARM release, audio-blocked notice, no handle), `ScheduleRunnerBar.test.tsx` 15, `GoLivePanel` +2 (`status()`, `goLiveAuto` resume), `AdminConsole` +1.
- [x] **6.2** Bar on every tab in its own boundary (`ScheduleRunnerBar.tsx`), with the next show's PLAYBACK via the shared `RepeatControl.tsx` (also used by FILES). Design-critic: two rounds, fixes applied (FAILED label, amber reminder turning red 15 min out, no reminder while another console is armed, shorter OFF bar, "DISARM keeps the show on air. You end it.", no orphaned "s ago", "started HH:MM" on air, Israel time beside a non-Israel END AT).
- [x] **6.3** Commit.
- **As built:**
  - Preflight checks: 2FA sign-in (`aal2` in the session token), network, every file present and the right size, the station read fresh (off, or the runner's own broadcast), and a test audio context that must run.
  - **Not checked:** the restreamer, since nothing reports its heartbeat. The DEEP BUFFER badge shows it after the start.
  - Station read every 5 s on air, 30 s otherwise. File totals every 30 s.
  - The lease is released on `pagehide` (best effort) and on DISARM. A heartbeat that returns false disarms the tab and names the other console.
  - Paused time is summed from `status().playing` each tick, for the hard END.
  - `goLiveResult` is read from `status()` plus the station row, and is then followed by `setExpect(startedAt)`.
  - **Pre-existing, not fixed:** the console's tab row (BROADCAST / SCHEDULE / MODERATION) is 26 px wider than a 320 px screen.

## Task 7: phone status line

- [x] **7.1 Tests** (2026-11-28): `runnerLine.test.ts` 14 (green/amber/red/grey, missed for 24 h, watchdog, title clip, beat message), `RunnerStatusLine.test.tsx` 5 (listener renders and reads nothing, host line, amber, 60 s re-read with no channel, unreadable row), `StandbyScreen` +1 (padlock), `useScheduleRunner` +1 (failure reaches the heartbeat message).
- [x] **7.2** Implement: `RunnerStatusLine` gates itself on `useHostAal` (extracted from `useModeration`, which now uses it), reads `runner_status` plus the next show's title once a minute and on return, never opens a channel. At the top of `LiveRoom` (the room is wrapped in a column, so listeners keep the full height) and of `StandbyScreen`, which also gets the host padlock (`HostLoginSheet`), since off air there is no chat header. The armed console's heartbeat now writes `START FAILED: ...` or, for 24 h, `MISSED: <title> <HH:MM>` into `runner_status.message` (`beatMessage`). Uses the server clock. Design-critic fixes applied (line breaks only between segments, titles capped at 24 chars, standby content moved down under the line). **Not shot:** the live room with the line (needs a live broadcast); the owner checks it on the phone in V-A7. **7.3** Commit.

## Task 8: standby DELAYED

- [x] **8.1 Failing tests** (2026-11-27, 3 in `scheduleRules.test.ts`, 1 in `StandbyScreen.test.tsx`; the old 30-min STARTING SOON test now stops at 9:59): STARTING SOON from T to T+10 min, DELAYED from T+10 to T+30 min, then the next show; copy "The signal is late." (the screen's own "Keep this page open" line stays below)
- [x] **8.2** Implement in `scheduleRules.standbyState` (`SOON_MS`, kind `delayed`); the card turns amber `#FFB52E`, same size as STARTING SOON. **8.3** Commit.

## Task 9: verification, design, docs

- [x] **9.1** `npm run build`, `npx vitest run`: clean, 80 files / 921 tests (Release 1 was 72 / 720).
- [x] **9.2** `design-critic` on the bar, playlist editor and phone line at 320/390/768/1280 and sideways (run per component as each was built; every round's fixes applied). Not shot: the live room with the phone line (needs a live broadcast, owner checks in V-A7).
- [x] **9.3** Docs: CLAUDE.md (SCHEDULE RUNNER notes per task), the owner manual artifact (`mockups/2026-11-27-schedule-runner-manual/`), and the host guide: `build_guide.py` + PDF now 8 pages, page 6 corrected (an armed console does start shows; STARTING SOON 10 min then DELAYED), page 7 SCHEDULE RUNNER use, page 8 problems + PC and phone checklists. `restreamer/guide/README.md` updated.

## Task 10: rollout and validation (owner + agent, real PC)

All tests use `TEST` shows at hours with no real show within 6 h. **The preview runs on the production database and station row.**

- [ ] **V-A1** ARM, start accuracy over 3 shows each with the window visible, minimised, **screen locked** and **display off** (target: on air within 5 s of T-45 s, deck at T ±2 s). Record all four; the guide's wording follows the result.
- [ ] **V-A2** Overnight: three shows, two separate, one continuous with 5 files. Each starts, plays every file, ends; transcripts saved; restreamer picked each up; neon shows track names.
- [ ] **V-A3** 48 h armed soak: heartbeat continuous, memory stable, sign-in still valid, a show at hour 47 starts.
- [ ] **V-A4** Failure injection: network off at T-1 min (retries, starts when back); console closed mid-show (watchdog ends the station within 5 min; phone amber); console closed before a show (guests DELAYED then next); sleep the PC; expired session (START FAILED: sign-in); a manual show live at T (SCHEDULE RUNNER does not start, the manual show is untouched); an unreadable file in the middle of a set (skipped); Memory Saver on, site not excepted (record what happens).
- [ ] **V-A5** Chrome restart: files still present (persistent storage), console asks for sign-in, bar shows OFF.
- [ ] **V-A6** Mid-show network cut of 40 s: reconnects to the same broadcast, track not restarted, chat kept. Two shows 15 s apart: the restreamer logs an END and a new GO LIVE, not a restart.
- [ ] **V-A7** Phone line correct in all of the above.
- [ ] **V-A9** Phone as the runner (A0d; the owner's phone is **Android, Chrome**, so the iPhone audio-start doubt does not apply): one TEST show from the phone with Chrome in front, screen left alone (does the wake lock keep it on?); then repeat with the screen locked, with Chrome in the background, and with battery saver on. Record each; the phone warning's wording follows the result.
- [ ] **V-A8** Merge, `npm run check:api`, bundle hash changed.

## Effort

| Block | Hours |
|---|---|
| Tasks 1-3 (incl. server condition and watchdog) | 18 |
| Tasks 4-5 | 9 |
| Task 6 (incl. worker) | 10 |
| Tasks 7-8 | 3 |
| Task 9 | 5 |
| Task 10 (agent side) | 2 |
| **Total** | **about 47 h, 5-6 sessions**, plus owner time for V-A1 to V-A7 (two evenings and a weekend soak) |

## Self-review
- [x] Effect on audio and crowd size stated first in the spec.
- [x] Only existing handlers drive audio; `GoLivePanel` fenced by a diff gate; the one server change is optional and regression-locked.
- [x] No failure can leave the station live with nobody there for more than 5 minutes (watchdog), and SCHEDULE RUNNER can never take over or end a show it did not start.
- [x] Every failure in the matrix has a test or a validation step.
- [x] Lease and status readable only by the host with 2FA; probes proven able to fail.
- [x] Browser behaviours that cannot be unit-tested are validated on the owner's PC.
