# Live input meter + track name follows the file player

Date: 2026-12-09. Branch `feat/live-input-meter`, cut from `feat/host-console-h2` (a29738d) because
both touch `GoLivePanel.tsx`; merges after H2, only on the owner's "merge".

## Problem

Owner, on the H2 preview: switching from the file deck to the Voicemeeter input works (the sound is
right), but on air nothing on screen shows the input has signal. And listeners keep seeing the file
deck's track name while the file is paused and the input is playing.

Measured in code:
- The CH 1 INPUT LEVEL meter renders only while not live (`audioReady && !isLive`), the same as
  master. On air the input is invisible.
- `publishNowPlaying` sends `currentNameRef.current` on every 4 s heartbeat whether or not the file
  plays, so a paused track's name stays on the guest stage.
- Found while reading: `PreviewMeter` leaks. Its cleanup is returned from inside the async IIFE,
  where nothing calls it, so every device change, GO LIVE and END leaves a `getUserMedia` stream and
  an `AudioContext` open. Chrome caps AudioContexts, and "host goes silent after repeated go-live /
  device-switch cycles" is a known open report; this leak is one plausible contributor (not proven).

## Decisions (owner, 2026-12-09)

**D1. Live input meter, only while the input is connected.** While live and `deviceConnected`, CH 1
shows INPUT LEVEL (the same `SegmentMeter` look) under DISCONNECT INPUT, at every width. It reads the
input after its channel gain, so it shows what goes to air; DISCONNECT removes it. Rejected: a meter
that also runs while disconnected (needs a second capture of the device held open off air).

**D2. Track name only while the file plays.** `publishNowPlaying` sends `name: ''` and `art: null`
unless `filePlayingRef.current`. Pausing, or the queue running out, clears the name on the next
heartbeat (up to 4 s; owner: "4 sec is ok"). No extra publish on pause. Pressing play again sends
the name; in PEEK the listener treats `'' -> name` as a track change and shows it for 30 s. With an
empty name the stage shows the show title / LIVE DJ (existing `resolveVisible`). The host console
still shows NOW with the paused track. A file playing under a connected input keeps its name
(rejected: hiding the name whenever input is connected).

**D3. Fix the PreviewMeter leak.** The effect's own cleanup stops the stream's tracks and closes the
context, including when the async open finishes after unmount.

## Design

- `HostMixer.sourceLevel(id: string): number` in `src/radio/rtc/hostMixer.ts`: RMS of the source's
  post-gain signal, 0..1 scaled like `PreviewMeter` (`* 2.5`, capped at 1); 0 for an unknown id or
  torn-down mixer. On first call it creates an `AnalyserNode` fed from that source's gain node and
  connected to nothing else (a read-only tap: it cannot change the mix or the published stream).
  `removeSource` and teardown disconnect it.
- `LiveInputMeter` in `GoLivePanel.tsx`: rAF loop reading
  `mixerRef.current?.sourceLevel(deviceSourceIdRef.current)`, same pattern as `LevelMeter`,
  `role="meter"`, `aria-label="Input level"`.
- No change to `publisher.ts`, `subscriber.ts`, the jitter buffer, the crossfade or the fader path.
- Capacity: unchanged. Same one now-playing message per 4 s; the meter is host-only and local.

## Tests (each shown failing on the starting code first)

- hostMixer: `sourceLevel` returns 0 for an unknown id and after `removeSource`; the tap is not
  connected to the master bus.
- GoLivePanel: live + connected shows the "Input level" meter; DISCONNECT INPUT removes it.
- GoLivePanel: with a track loaded and the file paused, the heartbeat payload has `name: ''`;
  playing, it carries the track name.
- PreviewMeter: unmounting stops the stream's tracks and closes the context, including an unmount
  before `getUserMedia` resolves.
- design-critic on all sizes for the new meter row. Owner check on the preview: a TEST broadcast,
  meter moves with Voicemeeter, guest phone shows the title once the file is paused.

## Result (2026-12-10)

Suite 77 files, 799 tests (791 before Task 2, 786 on H2). Failability shown on the starting code:
the five `sourceLevel` tests failed with "sourceLevel is not a function"; "paused file sends no
track name" failed with `name: 'alpha'`; both live-meter tests failed (no meter, `src-2` never read);
"stops its capture and closes its context on GO LIVE" and "stopped when the audio engine fails"
failed (stop never called). Two tests passed before their fix because the old code already behaved
that way and stay as guards: "a playing file sends its name" and "a capture that resolves after the
meter closed is stopped".

design-critic (5 sizes): the meter's spacing and contrast pass. It found that at 1280x610 the left
column already spilled about 38px under the ON AIR footer (since H2), and the meter made it 78px,
hiding the lower fader travel. Fixed here: the CH 1 device hint ("Microphone, or a virtual
device...") is not rendered on air (test "on air the CH 1 device hint is gone", RED first), and the
left column scrolls on laptops (`lg:overflow-y-auto`, as the right column already did). Re-measured:
column 498px of content in 442px, scrolled to the end its last panel ends at 513, footer at 534.

**D2 confirmed (owner, 2026-12-10):** asked about mixing the end of a file into the input, the owner
chose "track pause or stop" as the trigger. Rejected: hiding the name at FILE fader 0, below a low
fader point, or when the input is louder than the file. With more tracks queued and AUTO-MIX on, a
track that ends rolls into the next one, whose name then goes out; pause the deck after the
hand-over to the input.
