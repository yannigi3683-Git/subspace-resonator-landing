# Live input meter + track name follows the file player Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On air, CH 1 shows the input's level while connected; listeners get the file track name only while the file plays; the pre-show meter stops leaking captures and AudioContexts.

**Architecture:** A read-only `AnalyserNode` tap per mixer source (`HostMixer.sourceLevel`), read by a small rAF meter in `GoLivePanel`. `publishNowPlaying` gates the name on `filePlayingRef`. `PreviewMeter`'s effect cleanup owns the stream and context it opened.

**Tech Stack:** React 19, TypeScript strict, Tailwind 3.4, Vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-12-09-live-input-meter-design.md`

## Global Constraints

- Worktree `C:\Users\yanni\Documents\sr-live-input-meter`, branch `feat/live-input-meter` (cut from `feat/host-console-h2`). Never merge; push is fine.
- Do not touch `publisher.ts`, `subscriber.ts`, the jitter buffer, crossfade, or `handleTrackGainChange`.
- The tap analyser connects to nothing: it must never reach `masterGain` or the destination.
- No custom Tailwind `screens`; no em dashes in visible text; text floor 10px.
- Meter copy: label `INPUT LEVEL`, `role="meter"`, `aria-label="Input level"`, `data-testid="live-input-meter"`.
- Level scale matches `PreviewMeter`: `min(1, rms * 2.5)`.
- No extra now-playing publish on pause: the 4 s heartbeat carries the change.
- Every new test is shown RED on the starting code before the fix (failability).
- `npx vitest run` and `npm run build` clean before each push.

## Review Focus

- Input disconnected then reconnected mid-show: the meter must read the NEW source id, not a stale one (`deviceSourceIdRef` changes). Pinned in Task 2.
- GO LIVE from `lost` rebuilds the mixer (teardown first): the meter must not read the torn-down mixer. `sourceLevel` returns 0 when the mixer is stopped (Task 1).
- Pre-show meter when the device changes before `getUserMedia` resolves: the late stream must still be stopped. Pinned in Task 3.
- Pre-show meter when `new AudioContext()` throws: the stream must still be stopped (today the catch swallows it with the stream open). Pinned in Task 3.
- Paused file with ALWAYS mode: listeners must fall back to the title, not keep the stale name. Pinned in Task 2.

---

### Task 1: `HostMixer.sourceLevel`

**Files:**
- Modify: `src/radio/rtc/hostMixer.ts` (source entry type, `removeSource`, new method)
- Test: `src/radio/rtc/hostMixer.test.ts`

**Interfaces:**
- Produces: `HostMixer.sourceLevel(id: string): number` returning 0..1.

- [ ] **Step 1: Write the failing tests** in the `HostMixer` describe. Use `ctxMock.createAnalyser.mockReturnValueOnce(...)` so the master analyser and the tap are distinct objects (call order: master in `start()`, tap on first `sourceLevel`). Device source via the file's existing `addAudioDevice` pattern (stub `navigator.mediaDevices.getUserMedia`).
  - `sourceLevel returns 0 for an unknown id` → `expect(mixer.sourceLevel('nope')).toBe(0)` after `start()`.
  - `sourceLevel reads the source's post-gain signal through a tap that goes nowhere`: tap's `getFloatTimeDomainData` fills the buffer with `0.2`; expect `toBeCloseTo(0.5)`; expect the source gain node's `connect` toHaveBeenCalledWith(tap); expect `tap.connect` not called.
  - `sourceLevel creates the tap once`: two calls → `createAnalyser` called twice in total (master + one tap).
  - `removeSource disconnects the tap and the level drops to 0`: `tap.disconnect` called; `sourceLevel(id)` is 0.
  - `sourceLevel returns 0 after stop()`.

- [ ] **Step 2: Run, expect FAIL** — `npx vitest run src/radio/rtc/hostMixer.test.ts` → "sourceLevel is not a function".

- [ ] **Step 3: Implement.** Add optional `tap?: AnalyserNode` and `tapBuf?: Float32Array` to the source entry; lazily `ctx.createAnalyser()`, `entry.gain.connect(tap)`, RMS over `getFloatTimeDomainData`; `removeSource` calls `entry.tap?.disconnect()`.

- [ ] **Step 4: Run, expect PASS** — same command, then `npx vitest run` whole suite green.

- [ ] **Step 5: Commit** `feat(mixer): read-only per-source level tap`.

### Task 2: Live input meter + name gated on playback

**Files:**
- Modify: `src/radio/admin/GoLivePanel.tsx` (CH 1 rack near DISCONNECT INPUT ~1333; `publishNowPlaying` ~767; new `LiveInputMeter` beside `LevelMeter` ~2286)
- Test: `src/radio/admin/GoLivePanel.test.tsx` (add `sourceLevel: vi.fn(() => 0)` to the `HostMixer` mock)

**Interfaces:**
- Consumes: `HostMixer.sourceLevel(id: string): number` (Task 1).
- Produces: `function LiveInputMeter({ getLevel }: { getLevel: () => number })`, rendered when `isLive && deviceConnected`.

- [ ] **Step 1: Write the failing tests** (reuse the "phone Input volume buttons" setup for a live connected device; `goLiveWithFiles` for the deck):
  - `on air with the input connected, CH 1 shows the live input meter, and DISCONNECT removes it` → `getByTestId('live-input-meter')` present; click `toggle-input-btn`; `queryByTestId('live-input-meter')` null.
  - `the live meter reads the reconnected source` → disconnect, set `addAudioDevice` to resolve `'src-2'`, reconnect; `await waitFor(() => expect(mixer.sourceLevel).toHaveBeenCalledWith('src-2'))`.
  - `a paused file sends no track name to listeners`: go live with `['alpha']`, pause with "Play or pause the deck" (make the FakeAudioEl report paused as the existing deck tests do), click the `ALWAYS` segment (publishes immediately), take the last `send` call with `event: 'np'` from `supabase.channel(...)` results → `payload.name === ''` and `payload.art === null`.
  - `a playing file sends its name` → same, playing, click `ALWAYS` → `payload.name === 'alpha'`.

- [ ] **Step 2: Run, expect FAIL** — `npx vitest run src/radio/admin/GoLivePanel.test.tsx -t "live input meter|track name|reconnected source"`.

- [ ] **Step 3: Implement.** `LiveInputMeter`: same frame and `SegmentMeter` as `PreviewMeter`, rAF loop like `LevelMeter`, with the Global Constraints label/role/testid; render it in CH 1 under the DISCONNECT INPUT button when `isLive && deviceConnected`, `getLevel={() => mixerRef.current?.sourceLevel(deviceSourceIdRef.current ?? '') ?? 0}`. In `publishNowPlaying`: `const playing = filePlayingRef.current;` send `name: playing ? currentNameRef.current : ''`, `art: playing ? artThumbRef.current : null`.

- [ ] **Step 4: Run, expect PASS**, then whole suite.

- [ ] **Step 5: Commit** `feat(console): live input level on air; track name only while the file plays`.

### Task 3: PreviewMeter releases what it opened

**Files:**
- Modify: `src/radio/admin/GoLivePanel.tsx` (`PreviewMeter` ~2235)
- Test: `src/radio/admin/GoLivePanel.test.tsx`

- [ ] **Step 1: Write the failing tests.** `vi.stubGlobal('AudioContext', ...)` with `createMediaStreamSource`/`createAnalyser` stubs and a `close` spy; identify the meter's `getUserMedia` calls by `echoCancellation: false` in the constraints, each returning a stream whose track `stop` is a spy.
  - `the pre-show meter stops its capture and closes its context on GO LIVE` → after `end-btn` appears, every meter stream's `stop` called and `close` called.
  - `a capture that resolves after the meter closed is stopped` → meter `getUserMedia` returns a deferred promise; unmount (or GO LIVE) first, then resolve; its `stop` called.
  - `a capture is stopped when the audio engine fails to start` → `AudioContext` constructor throws; `stop` still called.

- [ ] **Step 2: Run, expect FAIL** (today the cleanup is discarded inside the async IIFE).

- [ ] **Step 3: Implement.** Hoist `stream` and `ctx` to effect scope; the effect cleanup sets `cancelled`, cancels rAF, stops tracks, closes ctx; a late resolve after `cancelled` stops its own tracks; the `catch` stops any opened stream.

- [ ] **Step 4: Run, expect PASS**, whole suite, `npm run build`.

- [ ] **Step 5: Commit** `fix(console): pre-show input meter releases its capture and audio engine`.

### Task 4: Docs, visual check, push

**Files:**
- Modify: `CLAUDE.md` (test-count line; one paragraph after the H2 "Fit every screen" note; one line in the Now-playing section: name sent only while the file plays)
- Modify: spec `docs/superpowers/specs/2026-12-09-live-input-meter-design.md` (record test counts and failability)

- [ ] **Step 1:** Run `npx vitest run`; record files/tests in the CLAUDE.md count line as `2026-12-09: <files> files, <tests> — live input meter, track name follows the file player, PreviewMeter leak, on \`feat/live-input-meter\``.
- [ ] **Step 2:** design-critic agent on the CH 1 rack, live with input connected, at 1920x1080, 1280x610, 768x1024, 412x915, 360x740 (local harness with fake Supabase env, as for H2). Fix ranked findings; re-run the suite.
- [ ] **Step 3:** Commit docs, push `feat/live-input-meter`, get the preview URL from the GitHub deployments API, `npm run check:api -- <url>/api/rtc-session` → `API ALIVE`.
