# Host Console H2: Fit Every Screen Implementation Plan (rev 2, after red team)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the H2 host console usable on every screen the owner broadcasts from: big screens and PCs, small laptops (1366/1280 wide after Chrome's bars), a laptop window snapped to half a screen (mouse, 683-960 wide), and an upright Android phone (360-412 wide) as the backup device.

**Architecture:** Layout changes in `GoLivePanel.tsx` and `AdminConsole.tsx` using Tailwind arbitrary variants written out literally. On phones, the always-needed live controls (play/pause, next track, file volume) move into the sticky bottom bar, and a tapped row opens an action line (PLAY NOW / PLAY NEXT / REMOVE + tags). No audio, mixer, deck or server code changes.

**Tech Stack:** React 19, TypeScript strict, Tailwind 3.4.19 (no custom `screens`), Vitest + Testing Library (jsdom, no `matchMedia`), playwright-core measurement script.

**Spec:** `docs/superpowers/specs/2026-12-08-host-console-h2-design.md` (Phase 2, D8, D9) plus the owner-approved findings of 2026-12-09. **Owner decisions still open are marked [OWNER].**

## Measured starting point (`feat/host-console-h2` @ 42b07a1, on-air forced in a throwaway worktree)

| Screen (viewport) | Finding |
|---|---|
| 768 wide, on air | MODERATION tab overflows the right edge (header grid from 760px) |
| 1366x657, on air | list 459x190, about 6 rows; info card collapses to its header only |
| 1280x610, on air | list 374x152, about 5 rows |
| 1024x768 touch, on air | list about 3 rows; dial transport scrolled out of its column |
| EXPAND 1366, 20 tracks | 4 columns of 5, names about 10 chars |
| Phone 360x690 | name box 68px (about 7 chars); 412x800: 120px |
| Phone on air | bottom bar 135-157px; list is a scroll box inside the page; FILE fader about 2 screens down; OFF 33px / PEEK 39px wide; transport group 272px inside a 242px dial (pre-existing overflow) |
| Phone | NEXT on touch only in EXPAND; ✕ on the playing row silences the deck with one tap (`dropOrphanedPlayback`) |

## Global Constraints

- Text floor 10px. No em dashes in visible text.
- Touch targets 44px under `pointer:coarse`; 8px minimum between adjacent destructive and non-destructive touch targets.
- Tailwind: no `screens` entry. **Every arbitrary-variant class is written out literally at each site; never built from a JS constant or template fragment** (Tailwind only compiles classes it sees in full).
- A comma media list inside one arbitrary variant compiles to nothing; arbitrary media variants are emitted after `xl:`, so never pair an unbounded arbitrary variant with `xl:` on the same property.
- Audio path frozen: no change to `publisher.ts`, `subscriber.ts`, `hostMixer.ts`, `localDeck.ts`, crossfade, `loadInto`/`holdsTrack`, `abortCrossfade`. New gain controls call `handleTrackGainChange` (GoLivePanel.tsx:1164) and nothing else.
- Touch-only behaviour is chosen by CSS (`[@media(pointer:coarse)]:` / `[@media(pointer:fine)]:`), never by `isTouch` (`maxTouchPoints > 0`, true on touch laptops) or `matchMedia` (absent in jsdom). `canCue` stays the only render condition for NEXT.
- GoLivePanel stays mounted across tabs.
- Commit + push + `git branch --contains HEAD` at the end of every task; stage by explicit path, never `git add -A`; `git diff --cached --stat` must list only planned files.
- Harness files (`h2-harness.html`, `src/h2harness.tsx`) live in `.git/info/exclude` and are never staged. On-air forcing and the baseline run happen only in a throwaway worktree (`git worktree add ../sr-h2-measure <sha>`), never in this one.
- Never merge without the owner's explicit "merge".

## Review Focus

1. **Stray taps while scrolling a long phone page** (one scroll, no inner box): no single tap on a row may silence or cut the song on air. Owned by Task 4 (action line, no REMOVE on the playing row while live) and Task 5 (volume as −/+ steps, not a slider a tap can jump).
2. **50-track list on a 360 phone, scrolled to row 40**: pause, next track, file volume down and END are on screen without scrolling back. Owned by Task 5.
3. **Off air on a phone**: FILE and INPUT gain are still settable before GO LIVE. Owned by Task 5.
4. **Half-screen mouse window (683x657)**: rows grow to fit the second line, hover NEXT does not cover the name. Owned by Task 4.
5. **Tall laptops 821-950px with a tagged file**: the info card's art shrinks; the Program column never scrolls the dial away. Owned by Task 2.

---

### Task 0: Measurement script (kept, committed)

**Files:** Create `docs/superpowers/qa/2026-12-09-h2-fit-measure.cjs` (playwright-core, installed outside the repo; header comment says so).

- [ ] Script takes `<baseUrl> <outDir>`, runs every size in the Task 6 list, and for each prints: overflowing elements (`right > innerWidth`), descendants poking past their `section` Rack's content box, list rows fully visible below the column header (count `li` whose rect lies inside the list container), track-name box width (`[data-track-name]`, the space a name gets), sticky bar height, positions of PAUSE / NEXT TRACK / FILE − / END relative to the viewport at scroll 0 and at the 40th row, info-card height and whether it contains `TITLE`. Each touch context asserts `matchMedia('(pointer:coarse)').matches && navigator.maxTouchPoints > 0` or aborts.
- [ ] Run it against 42b07a1 in `../sr-h2-measure` (on-air forced there by editing that worktree's `useState<BroadcastStatus>('idle')` to `'live'`); save the numbers into the spec as the "before" column. Every threshold in Tasks 1-5 must FAIL on that baseline; that is the failability proof for the layout checks.

### Task 1: Header no longer overflows at 760-1023px

**Files:** `src/radio/admin/AdminConsole.tsx` (header block, ~lines 94-147).

- [ ] Replace every `min-[760px]:` in the header with `lg:`.
- [ ] Below `md`, hide the `// SUBSPACE RADIO LIVE` line (`max-md:hidden`).
- [ ] Verify (Task 0 script): no overflow at 683x657 mouse, 768x1024 touch, 960x1000 mouse, 1023x768, on and off air; MODERATION fully visible. Commit.

### Task 2: Short laptops keep the details and gain rows

**Files:** `src/radio/admin/GoLivePanel.tsx` (dial ruler + ticks divs ~1453-1463, `WHAT'S GOING OUT` label ~1417, `SHOW TO LISTENERS` label and play-mode hint ~1505-1513, NEXT readout span ~1514, info card ~1709, drop zone ~1745).

- [ ] Add the literal class `[@media(max-height:820px)]:hidden` to: both ruler/tick divs, the `WHAT'S GOING OUT` label, the `SHOW TO LISTENERS` label (the button group keeps its `aria-label`), the play-mode hint span, the info card's art box, the drop zone's Upload icon.
- [ ] Info card stays `shrink min-h-0`; its header row and `<dl>` get `shrink-0` so only the art shrinks. Drop zone `min-h-[88px]` (was 150).
- [ ] NEXT readout span: `grow basis-0 min-w-[6rem]` so the transport row stays on one line at 1366.
- [ ] Verify (rows = fully visible `li` below the column header), on air: 1366x657 >= 7 (was 6); 1280x610 >= 6 (was 5); info card >= 60px and contains `TITLE` at 1366x657, 1280x610, 1920x880 and 1920x940 with a tagged file; Program column `scrollTop` stays 0 and `scrollHeight === clientHeight` at 1920x880, 1920x940, 1440x860. Commit.

### Task 3: EXPAND columns (tablet fallback cut, pending [OWNER])

**Files:** `src/radio/admin/GoLivePanel.tsx` (playlist `ul` ~1609).

- [ ] `lg:[columns:4_270px]` becomes `lg:[columns:4_340px]`.
- [ ] Verify: EXPAND 1366x657 with 20 tracks gives 3 columns and name spans >= 180px. Commit.
- [ ] **[OWNER]** The 1024-1279 touch-tablet layout is NOT changed: the fix touches 13 `lg:` sites across two files for a device the owner did not name. 1024x768 touch stays an overflow-only check, and its row count is recorded in the spec. Built only if the owner asks.

### Task 4: Rows on narrow screens and touch

**Files:** `src/radio/admin/GoLivePanel.tsx` (column header ~1601, `li` ~1617, play button ~1635, name button ~1653, NEXT ~1671, AIRS AT / LENGTH / ✕ ~1685-1705); test `src/radio/admin/GoLivePanel.test.tsx`.

**Interfaces — Produces:** `data-testid="row-meta"` (inside the name button, `aria-hidden="true"`, one text node `` `${airs} · ${length}` ``), `data-testid="row-actions"` (rendered only for the selected row, a sibling after the name button, `basis-full`, not a live region).

Below `md` (any pointer):
- Column header `max-md:hidden`. AIRS AT, LENGTH cells `max-md:hidden`.
- `li` adds `max-md:h-auto max-md:min-h-[30px] max-md:flex-wrap`.
- Name button adds `max-md:flex-col max-md:items-stretch max-md:justify-center`; the name span drops to two lines (`max-md:whitespace-normal max-md:line-clamp-2`) instead of one truncated line; `row-meta` is a block line, `md:hidden`.
- Mouse hover NEXT adds `max-md:right-[34px]`.

On touch (`[@media(pointer:coarse)]:`), **[OWNER] recommended option A, the action line:**
- The `#` play button and ✕ are hidden on every row (`[@media(pointer:coarse)]:hidden`); hover NEXT stays `[@media(pointer:coarse)]:hidden`. Tapping the name only selects (D8 unchanged: the name never plays).
- The selected row renders `row-actions`, hidden for mouse (`[@media(pointer:fine)]:hidden`): `PLAY NOW` (`handleJumpTo`), `PLAY NEXT` (only when `canCue`, `handleCueNext`), `REMOVE` (`handleRemoveTrack`, `disabled={fading}`, **not rendered for the playing row while live**), each 44px tall, 8px apart, REMOVE last; then the tags (ARTIST / ALBUM / YEAR from `metaTags` when `metaTrack` is this row).
- Option B (minimal, if the owner declines A): keep `#` play and ✕ on rows; no ✕ on the playing row while live on touch; 12px gap between `#` and name; NEXT static 44px on the selected cuable row only; tags line as above.

- [ ] **Step 1: Failing tests.** Seed `durationByName` (alpha=185, beta=60) and mock `createObjectURL` by name, as the duration tests at ~540 do. Add `const rowFor = (n: string) => within(screen.getByLabelText('Playlist')).getByText(n).closest('li')!`.
  - `'the narrow-screen second line carries the air time and length'`: `within(rowFor('beta')).getByTestId('row-meta')` text equals `` `${airsAtText} · 1:00` `` where `airsAtText` is that row's `getByTestId('airs-at')` text; `getAllByTestId('airs-at')` length 2.
  - `'tapping a name opens its action line with tags; tapping again closes it'`: go live with `['alpha','tagged']`; click name `tagged`; `within(rowFor('tagged')).getByTestId('row-actions')` contains `PLAY NOW`, `REMOVE` and `Subspace Resonator`, and no `PLAY NEXT` (tagged already plays next, so `canCue` is false); `rowFor('alpha')` has no `row-actions`; click again, gone.
  - `'the action line never offers REMOVE on the track on air'`: select `alpha` (playing) while live: `row-actions` present, no `REMOVE` button.
  - `'PLAY NEXT in the action line cues without touching audio'`: 4 tracks, select `delta`, click `PLAY NEXT`: same assertions as the existing NEXT test (~1322) on order and on `el.src` unchanged.
  - Update `rowNames` to read `b.querySelector('[title]')?.textContent`.
- [ ] **Step 2:** run, expect FAIL (testids missing).
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run the admin folder, expect PASS. Failability: render REMOVE for the playing row and see the third test go red; drop `canCue` from PLAY NEXT and see the second go red; restore.
- [ ] **Step 5: Verify** (Task 0 script): touch 360x690 / 412x800: unselected name span >= 230px / >= 280px (was 68 / 120); action buttons 44px tall, >= 8px apart; 683x657 mouse: rows grow to fit, hover NEXT clear of the name text; no Rack overflow. Commit.

### Task 5: Phone page: one scroll, live controls in the bottom bar, gain off air

**Files:** `src/radio/admin/GoLivePanel.tsx` (list scroll box ~1600, Program Rack className ~1403, transport group ~1485, sticky bar ~1884-1990, fader bay ~1359, CH1 rack ~1299, touch warning ~1269, `segBtn` line 88); test file.

**Interfaces — Consumes:** `handleTrackGainChange(source: 'device' | 'file' | 'mic', value: number)`, `fileGain`, `deviceGain`, `handleDeckPlayPause`, `handleDeckNext`. **Produces:** buttons `aria-label="File volume down"`, `"File volume up"`, `"Input volume down"`, `"Input volume up"`, and two phone bar buttons `aria-label="Play or pause the deck"` and `aria-label="Skip to next track"` (distinct from the dial's `Play`/`Pause`/`Next track`, so existing `getByLabelText` calls stay unique).

- [ ] **Step 1: Failing tests**
  - `'File volume down steps the deck 10% through the fader path, also mid-fade'` (in the SAME `describe` as `'the FILE fader reaches both decks…'`, ~1008, for `liveMixer()` / `startFade()`): mid-fade click `File volume down` from 1.0: `rampGain('file-2', 0.9, …)` and not `setGain('file-1', 0.9)`; after NEXT, `setGain` on both decks with 0.8.
  - `'Input volume steps reach the device source'`: grant audio via `enable-audio-btn` (~189-195), go live, click `Input volume up`: `mixer.setGain(<device id>, 1.1)`; without audio access, `queryByLabelText('Input volume up')` is null.
  - `'the bar play and skip buttons drive the deck'`: live with 2 tracks, click `Skip to next track`: second row becomes current; click `Play or pause the deck`: element paused.
  - `'gain is settable before GO LIVE on a phone'`: off air with files queued, `getByLabelText('FILE GAIN')` present (bay faders are hidden on phones only while live).
- [ ] **Step 2:** run, expect FAIL.
- [ ] **Step 3: Implement**
  - List box adds `max-md:max-h-none max-md:overflow-visible`. Program Rack gets `max-md:overflow-x-clip` (clip, not hidden, so no scroll container is created).
  - Sticky bar, live, below `md` only (`md:hidden` row): `[Play or pause the deck] [Skip to next track] [FILE − {n}% +]` then END (label `END` below md, same confirm). −/+ step 0.1, clamp 0-2, readout `Math.round(fileGain*100)%`. Meter and `LISTENERS` share one line; `OUTPUT LEVEL` label and `TITLE` `max-md:hidden`. Bar height <= 120px calm and <= 136px with `(adapting)` and a loss % showing.
  - INPUT −/+ (step 0.1) in the CH1 rack, `md:hidden`, live and `audioReady` only.
  - Fader bay: below `md` and live, hidden entirely (`max-md:hidden` applied only when `isLive`); off air it stays, so gains and FADE are set before GO LIVE.
  - Transport group: `max-md:flex-wrap` so the ±30 jumps wrap instead of overflowing.
  - Touch warning: render always, shown by CSS `hidden [@media(pointer:coarse)]:block` (not `isTouch`), copy one line: `Phone: keep this tab open and the screen on.`
  - `segBtn`: add `[@media(pointer:coarse)]:min-w-[44px]`.
- [ ] **Step 4:** run the admin folder, expect PASS. Failability: make `File volume down` call `mixerRef.current?.setGain` directly and see the mid-fade assertion go red; restore.
- [ ] **Step 5: Verify** (Task 0 script, touch 360x690, 393x760, 412x800, on air, 50 tracks): at scroll 0 and scrolled to row 40, PAUSE, NEXT TRACK, FILE −, END all inside the viewport; list container `scrollHeight === clientHeight`; OFF / PEEK >= 44px wide; no Rack overflow. Off air: FILE GAIN fader visible. Commit.

### Task 6: Sweep, design review, docs, real phone, push

**Files:** spec (new D10 with before/after table; amend D7 and the Phase 2 "Phones" line), `CLAUDE.md` (H2 section: header grid from 1024, phone bar controls, action line, one-scroll page, short-screen rules; test-count line).

- [ ] Sweep with the Task 0 script, off air and on air (throwaway worktree for on air): 2560x1440, 1920x940, 1920x880, 1536x730, 1440x860, 1366x657, 1280x610, 960x1000 mouse, 683x657 mouse, 1024x768 touch (overflow only), 768x1024 touch, 412x800, 393x760, 360x690 touch, 915x412 touch (overflow only); EXPAND where shown.
- [ ] `design-critic` on all shots; apply MUST/SHOULD; re-run the sweep.
- [ ] `npx vitest run` all pass (776 + new), `npm run build` clean. Push; Vercel preview; `npm run check:api -- <preview>/api/rtc-session` prints `API ALIVE`.
- [ ] **Owner's real Android phone, upright, on the preview, a private broadcast titled `TEST` far from announced shows** (previews use the real station): skip a track, cue a track next, file volume down, check listeners, find a track among 50, a stray tap on the scrub bar and on a row while scrolling, end the show. Pass/fail list goes into the QA doc. Merge only after this and the owner's "merge".

## Known risks recorded, not fixed here

- The 44px scrub bar seeks on finger release, so a stray tap while scrolling back up seeks the song on air (pre-existing; the longer phone page puts it in the scroll path more often). Watch in the real-phone test.
- After PLAY NEXT on a phone, focus moves to the cued row (now right after the current one), so the page scrolls up to it. Intended: the cued track is then in view next to the controls.
- With TITLE hidden in the phone bar, ON AIR is shown by the header badge and the red END only.
