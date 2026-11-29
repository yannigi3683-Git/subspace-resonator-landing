# Stage MilkDrop rotation: design

Date: 2026-11-29. Branch: `feat/stage-milkdrop-viz`. Status: approved by owner 2026-11-29.

## What
The centre circle of the Stage (`HybridDanceFloor`, `data-testid="psyviz"`) alternates between the
existing `PsyViz` and two MilkDrop-style feedback scenes ported from the owner's Subspace Audio
player (`app/shaders.js`): **Cosmic eye** and **Endless zoom**, Blacklight palette.

Cycle (owner, 2026-11-29): PsyViz 60s, Cosmic eye 60s, PsyViz 60s, Endless zoom 60s, repeat.
4s crossfade at each change. Fractal temple was mocked up and dropped (magenta noise at this size,
heaviest GPU cost). Mockups: `docs/superpowers/mockups/2026-11-29-milkdrop-viz/`.

## Effect on broadcast and crowd
- **Broadcast quality/stability: none.** Time only, like `PsyViz` and `AcidMeltBackground`: no
  AudioContext, no analyser, nothing reads the stream, no beat link. `src/radio/rtc/*`,
  `useListenerAudio.ts` and the jitter buffer are not touched. `butterchurn` stays unused.
- **Crowd size: none.** No Supabase client, channel or presence event; no network at all.
- **Cost on the listener's phone:** one more WebGL context, drawing only while a scene is on
  screen or fading (about half the time). Phones then run two shaders at once (Acid Melt + scene).
  Unknown until the owner's real-phone test (heat, `/radio?debug` audio cuts).

## Design
- **`stageVizRotation.ts` (pure, total):** `rotationAt(elapsedMs)` returns
  `{ scene: 'eye' | 'zoom' | null, psyOpacity, sceneOpacity }`. 240s cycle; each 4s fade starts at
  a segment boundary. Clock: `performance.now()` since mount, per listener (listeners are not in
  sync; that is fine, there is no shared beat to sync to).
- **`StageScene.tsx`:** WebGL1 (GLSL ES 1.0), same guards as `AcidMeltBackground`. Two RGBA8
  textures + framebuffers (ping-pong) for the feedback trail, then a blit to the canvas. One
  context for the component's life (no create/destroy per cycle: browsers cap live contexts).
  The rAF loop runs only while `sceneOpacity > 0`; switching scene clears the feedback buffers.
  24fps cap, 0.75 x min(devicePixelRatio, 2) resolution.
- **Footprint (amended 2026-11-29 after the owner's phone test: at 0.6 both scenes, the eye most, read smaller than PsyViz):** the canvas is 0.72 x the circle box, Cosmic eye drawn at 1.33x (`EYE_SCALE .75`); was 0.6 x the circle box (the PsyViz drawing's footprint), centred,
  masked `radial-gradient(closest-side, #000 62%, transparent 96%)` (design-critic: the visible edge then matches the PsyViz flower), so the centre never swells
  or shrinks at a change and stays clear of the crowd. Opacity 0.9 on phones, 0.85 from 768px wide
  and 501px tall. The circle's geometry (`hybridViz`) and the crowd's obstacle are unchanged.
- **PsyViz unchanged:** same component, size and position. Its wrapper's opacity follows
  `psyOpacity`; it keeps drawing underneath so it returns with its trails.
- **Audio uniforms replaced:** kick 0, wild 0, bass .35, mid .35, high .3, sym 3, twist .5.
  `uBeat` becomes a slow continuous drift (`uT * .3`) for the zoom's travelling rings. The Cosmic
  eye's kick-burst sparks fire per ray on staggered phases, never together (a unison burst would
  be the fake beat pulse ruled out). **Amended 2026-11-29 after the owner's phone test:** the
  eye read as motionless, so it got time-driven motion: iris and galaxy spin, pupil breathes,
  trail zoom .06 / spin .03 so the feedback flows outward.
  Cosmic eye's outer ring shifts toward violet and +25% so it separates from Acid Melt (design-critic).
- **Fallbacks:** reduced motion: no rotation, PsyViz only, no WebGL context. No WebGL or failed
  link: rotation off, PsyViz stays at full opacity (never a blank circle). Hidden tab: rAF stops.

## Tests
`rotationAt` at every boundary and mid-fade; component: reduced motion and `getContext` null both
leave PsyViz visible with no scene canvas loop; `HybridDanceFloor` still renders `psyviz`.

## Not in scope
Audio reactivity of any kind; Fractal temple; other scenes; a host on/off switch (added only if
the real-phone test shows heat or cuts).
