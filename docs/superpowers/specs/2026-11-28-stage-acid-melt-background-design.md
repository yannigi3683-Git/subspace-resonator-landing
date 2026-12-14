# Stage: Acid Melt background, motes, livelier crowd, scrolling neon sign

Date: 2026-11-28. Status: design approved by the owner, not implemented.
Branch to create: `feat/stage-acid-melt` off `master` (master auto-deploys to production).
Mockups: design canvas "Subspace Radio — מסך מאזינים", page "Stage backgrounds", artboard
**D · Acid Melt shader** (chosen; A-C and mixes M1-M5 were rejected).

Owner rule for this work: **the most minimum necessary.** Anything not listed here is out.

## What changes (5 items)

### 1. Acid Melt background (new `src/radio/components/AcidMeltBackground.tsx`)
- One WebGL canvas, `absolute inset-0`, inside `HybridDanceFloor`, placed right after the
  `radio-nebula` and `radio-stars` layers and before `radio-aurora` (so the nebula and stars
  show through wherever nothing is drawn).
- Shader: the "Acid melt" scene from the owner's own Subspace Audio project
  (`subspace-audio/app/shaders.js`, `SCENES[4]`), ported to WebGL1 / GLSL ES 1.0, single pass:
  no trail feedback (`uPrev`), no audio uniforms. Palette = Subspace Audio "Blacklight"
  (`pa .45,.15,.6  pb .45,.3,.4  pc 1,1,.5  pd .8,.2,.5`). Bass/wild/high are constants.
  The working port is in the appendix below (taken from the mockup artboard `BG_D.dc.html`).
- **Time only.** Driven by its own clock (`performance.now()`), exactly like `PsyViz`.
  No beat pulse, no link to the music, **no AudioContext, nothing reads the stream**
  (owner decision 2026-11-28, keep as is; the June 2026 jitter that removed MilkDrop, `3e67c56`).
  So the mockup's 145 BPM `uKick`/`uBeat` pulse is dropped: set `uKick = 0` and drive the
  acid-line phase from time only.
- Drawn at a quarter of the canvas's CSS size (backing store = clientWidth/4 x clientHeight/4,
  CSS scales it up), capped at 24 fps, `opacity: 0.5`, `filter: blur(1.5px) saturate(1.2)`,
  plus one dark vignette div over it (radial + top/bottom linear, as in the mockup) so names
  and the neon box stay readable.
- Guards, and only these:
  - `prefers-reduced-motion: reduce` → do not start (render nothing). Project rule.
  - No WebGL context, or shader fails to link → return silently; today's nebula/stars show.
  - Cancel the rAF on unmount.
  - Nothing else. No speed tuner, no on/off button, no hidden-tab code (the browser already
    pauses rAF in a hidden tab). Owner decision 2026-11-28: add these only if a real phone
    test shows heat or audio cuts.
- `PsyViz` (the centre visualizer) is untouched. Owner rule: do not shrink or restyle it.

### 2. Rising motes (stars that move)
- The old `DanceFloor` had 14 rising `radio-mote` particles; `HybridDanceFloor` dropped them,
  which is why the stage reads as static. Restore them: export `MOTES` from `DanceFloor.tsx`
  (or move it to a shared spot) and render the same `<span className="radio-mote">` block in
  `HybridDanceFloor`, `z-[3]`, `pointer-events-none`. CSS already exists, including the
  reduced-motion entry.

### 3. Livelier crowd
- Only `speed: 26` → `speed: 40` in `HybridDanceFloor`'s `CrowdEnv`. Nothing else in the sim.
  `DanceFloor.tsx` keeps 26 (not used on the Stage any more).

### 4. Neon sign scrolls instead of wrapping
- `NowPlaying.tsx`, `neon` branch: one line (`whitespace-nowrap`), no `line-clamp-2`.
  When the text is wider than the box, reuse the existing measured marquee
  (`radio-np-marquee`, `--np-marquee`, `--np-marquee-dur`, the same `useLayoutEffect`
  overflow measure the non-neon branch uses). Minimum change: the existing back-and-forth
  slide, not the mockup's continuous ticker.
- Duration must let the full name pass inside the 30 s show window: keep the existing formula
  `max(6, round(4 + overflow/25))` s but cap it at 28 s.
- The box keeps its current max width (the gap between the speakers).
- Update the comment that says the stage style "never scrolls".

### 5. Track name shows 30 s per minute
- `src/radio/nowPlaying.ts`: `PEEK_SHOW_MS = 15_000` → `30_000`. This also makes the window
  right after a track change 30 s (same constant). Cycle stays 60 s.
- Update `nowPlaying.test.ts` (15 s expectations → 30 s) and every doc line saying 15s/min.

## Out of scope (owner decisions 2026-11-28)
Beat/energy link to the music; on/off button; weak-phone speed tuner; any other background;
changes to PsyViz, PA stacks, chat, audio path (FROZEN files untouched).

## Tests
- `AcidMeltBackground.test.tsx`: renders a canvas; with reduced motion it starts nothing;
  with `getContext` returning null it does not throw.
- `HybridDanceFloor.test.tsx`: 14 motes rendered; Acid Melt layer present.
- `NowPlaying.test.tsx`: neon text is one line (no `line-clamp-2`); a long title gets the
  marquee class when it overflows (mock `scrollWidth`/`clientWidth`); duration never above 28 s.
- `nowPlaying.test.ts`: 30 s windows.
- Prove each new test can fail (break the thing, see red, restore).
- Full `npx vitest run` and `npm run build` on the Windows checkout; update the test count in
  CLAUDE.md.

## Verify before merge
- `design-critic` agent on all device sizes (CLAUDE.md rule for every visual change).
- `npm run dev`, `/radio?crowdtest=16` and `?crowdtest=40`, phone and desktop.
- Owner's oldest phone during a real show: no audio cuts, no heat. This is the measurement
  that decides whether any guard beyond the ones above is ever needed.

## Docs to update in the same branch
CLAUDE.md: Hybrid stage notes (Acid Melt layer, motes back, speed 40), Now-playing line
(30s/min, neon scrolls), test count. This spec stays as the record.

## Appendix: the shader port from the mockup (WebGL1)

Vertex: `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}` with a 4-vertex strip
`[-1,-1, 1,-1, -1,1, 1,1]`.

Fragment (for production set `uKick` to 0 and feed `uBeat` from time, e.g. `uT * 2.4`):

```glsl
precision mediump float;
uniform vec2 uRes; uniform float uT, uKick, uBeat;
vec3 pal(float t){return vec3(.45,.15,.6)+vec3(.45,.3,.4)*cos(6.2831853*(vec3(1.,1.,.5)*t+vec3(.8,.2,.5)));}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*noise(p);p=rot(.5)*p*2.03+7.;a*=.5;}return s;}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*uRes)/uRes.y; uv.x=abs(uv.x);
  vec2 p=uv*1.6; float t=uT*.6;
  vec2 q=vec2(fbm(p+t*.1),fbm(p+vec2(5.2,1.3)-t*.12));
  vec2 r=vec2(fbm(p+4.*q+vec2(1.7,9.2)+.15*t),fbm(p+4.*q+vec2(8.3,2.8)+.126*t));
  float f=fbm(p+4.*r);
  vec3 col=pal(f*2.+length(q)+uT*.04)*(.25+1.3*f*f+.6*length(r));
  col*=.55+.45*sin(f*34.+uBeat*3.14159);
  col+=pal(f+.5)*pow(f,5.)*6.*uKick;
  col=1.-exp(-max(col,0.));
  gl_FragColor=vec4(col,1.);
}
```

Uniforms each frame: `uRes = (canvas.width, canvas.height)`, `uT = seconds since start`.
