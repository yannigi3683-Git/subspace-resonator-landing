# Stage MilkDrop rotation: plan

Spec: `docs/superpowers/specs/2026-11-29-stage-milkdrop-viz-design.md` (approved 2026-11-29).

1. **`src/radio/stageVizRotation.ts` + test (red first).** `rotationAt(ms)` and `msUntilNextScene(ms)`,
   240s cycle `[psyviz, eye, psyviz, zoom]`, 4s linear fade at the start of each segment, no scene
   in the first 60s. Total: negative or non-finite input reads as 0.
2. **`src/radio/components/StageViz.tsx` + test (red first).** Renders `PsyViz` in an opacity
   wrapper plus the scene canvas (60% of the box, centred, radial mask 62%->96%). One WebGL1
   context; programs for eye, zoom and blit compiled once; RGBA8 ping-pong framebuffers; rAF only
   while `sceneOpacity > 0`, `setTimeout` to the next scene otherwise; buffers cleared on a scene
   change; opacities written straight to the DOM (no React render per frame). Reduced motion: no
   canvas. No WebGL or a failed compile: no loop, no timer, PsyViz at full opacity.
3. **`HybridDanceFloor.tsx`:** `<PsyViz />` -> `<StageViz />` inside the unchanged `psyviz` wrapper.
4. `npx vitest run`, `npm run build`; CLAUDE.md (component map, Hybrid notes, test count, spec list).
5. Screenshots (`?crowdtest=16`, `40`; phone, sideways, tablet, desktop) with the scene forced on,
   `design-critic`, owner review. Push the branch for a Vercel preview. No merge without the owner.
