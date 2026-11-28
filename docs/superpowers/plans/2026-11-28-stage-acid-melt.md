# Stage Acid Melt Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship exactly the 5 items of `docs/superpowers/specs/2026-11-28-stage-acid-melt-background-design.md`: Acid Melt WebGL background, rising motes, crowd speed 40, a one-line scrolling neon sign, and a 30s/min now-playing peek.

**Architecture:** One new self-contained component (`AcidMeltBackground.tsx`) with its own rAF clock, mounted in `HybridDanceFloor` between the stars and aurora layers. The motes reuse `MOTES` exported from `DanceFloor.tsx`. The neon branch of `NowPlaying.tsx` reuses the existing overflow measure and `radio-np-marquee`. Item 5 is a one-constant change.

**Tech Stack:** React 19, TypeScript, WebGL1 / GLSL ES 1.0, Vitest + Testing Library (jsdom: `getContext` returns null, `matchMedia` mocked in `src/test-setup.ts`).

**Branch:** `feat/stage-acid-melt` (already exists: master + the spec commit). Baseline: 72 files, 720 tests.

**Out of scope (do not touch):** PsyViz, PA stacks, chat, the FROZEN audio files, `DanceFloor.tsx`'s own `speed: 26`, any AudioContext, any on/off or tuner.

---

## File map

| File | Change |
|---|---|
| `src/radio/components/AcidMeltBackground.tsx` | Create: canvas + vignette, shader, 24fps rAF, 1/4 resolution, guards |
| `src/radio/components/AcidMeltBackground.test.tsx` | Create: 3 tests |
| `src/radio/components/DanceFloor.tsx` | `const MOTES` -> `export const MOTES` |
| `src/radio/components/HybridDanceFloor.tsx` | Mount `<AcidMeltBackground />`, motes block, `speed: 40` |
| `src/radio/components/HybridDanceFloor.test.tsx` | +2 tests (14 motes, acid layer) |
| `src/radio/components/NowPlaying.tsx` | Neon branch: nowrap + measured marquee, duration cap 28s; comments |
| `src/radio/components/NowPlaying.test.tsx` | +3 tests |
| `src/radio/nowPlaying.ts` | `PEEK_SHOW_MS = 30_000`, doc comment |
| `src/radio/nowPlaying.test.ts` | 15s expectations -> 30s |
| `src/radio/hooks/useNowPlaying.ts`, `src/radio/admin/GoLivePanel.tsx:1452` | "15s" text -> "30s" (a doc line and a host-visible hint that would otherwise be false) |
| `CLAUDE.md` | Hybrid notes, Now-playing line, test count |

---

### Task 1: Now-playing peeks 30s per minute (item 5)

**Files:** Modify `src/radio/nowPlaying.ts`, `src/radio/nowPlaying.test.ts`, `src/radio/hooks/useNowPlaying.ts:12`, `src/radio/components/NowPlaying.tsx:6,17`, `src/radio/admin/GoLivePanel.tsx:1452`

- [ ] **Step 1: Change the tests first** (`nowPlaying.test.ts`):

```ts
  it('shows for the first 30s after a track change', () => {
    expect(peekVisibleAt(40_000, 0)).toBe(true);
    expect(peekVisibleAt(40_000, 29_999)).toBe(true);
    expect(peekVisibleAt(40_000, 30_001)).toBe(false); // change window passed, mid-cycle
  });

  it('shows for the first 30s of each 60s cycle, hidden otherwise', () => {
    expect(peekVisibleAt(0, -1)).toBe(true);
    expect(peekVisibleAt(29_000, -1)).toBe(true);
    expect(peekVisibleAt(31_000, -1)).toBe(false);
    expect(peekVisibleAt(61_000, -1)).toBe(true); // next cycle
  });
```
and in `nowPlayingVisible`/`resolveVisible` the "hidden" probes move from `30_000` to `45_000` (30_000 is now exactly the edge, hidden, but 45_000 is unambiguous); the visible probes at `5_000` stay.

- [ ] **Step 2:** `npx vitest run src/radio/nowPlaying.test.ts` — expect FAIL (29_999 after change, 29_000 in cycle).
- [ ] **Step 3:** `nowPlaying.ts`: `export const PEEK_SHOW_MS = 30_000;` and the comment "show for 30s right after a track change, and for the first 30s of every 60s cycle". Text edits: `useNowPlaying.ts:12` "(30s every 60s + on track change)", `NowPlaying.tsx` lines 6 and 17 "30s/min", `GoLivePanel.tsx:1452` "Pops in 30s each minute + on track change."
- [ ] **Step 4:** re-run, expect PASS.
- [ ] **Step 5:** commit `feat(radio): now-playing peeks 30s per minute`.

### Task 2: Neon sign scrolls on one line (item 4)

**Files:** Modify `src/radio/components/NowPlaying.tsx`, `src/radio/components/NowPlaying.test.tsx`

- [ ] **Step 1: Failing tests** (append to the describe):

```tsx
  it('neon: the text sits on one line, never clamped to two', () => {
    render(<NowPlaying station={liveStation} neon />);
    const text = screen.getByText('Subspace Theory B2B GaiaX');
    expect(text.className).toContain('whitespace-nowrap');
    expect(text.className).not.toContain('line-clamp-2');
  });

  describe('neon overflow', () => {
    const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const setWidths = (scroll: number, client: number) => {
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => scroll });
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => client });
    };
    afterEach(() => {
      if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw);
      if (cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cw);
    });

    it('a title wider than the box gets the marquee', () => {
      setWidths(500, 200);
      render(<NowPlaying station={liveStation} neon />);
      const text = screen.getByText('Subspace Theory B2B GaiaX');
      expect(text.className).toContain('radio-np-marquee');
      expect(text.style.getPropertyValue('--np-marquee')).toBe('300px');
    });

    it('the marquee never takes longer than 28s, so it fits the 30s window', () => {
      setWidths(5000, 100);
      render(<NowPlaying station={liveStation} neon />);
      expect(screen.getByText('Subspace Theory B2B GaiaX').style.getPropertyValue('--np-marquee-dur')).toBe('28s');
    });
  });
```
(import `afterEach` from vitest.)

- [ ] **Step 2:** run `npx vitest run src/radio/components/NowPlaying.test.tsx` — expect 3 FAIL.
- [ ] **Step 3: Implement.** Hoist the marquee math above the `neon` branch and replace the neon return:

```tsx
  const marquee = overflowPx > 0;
  // Constant-ish speed so long titles aren't dizzying; floor at 6s. The stage sign caps at 28s so
  // the whole name passes inside the 30s now-playing window.
  const baseSec = Math.max(6, Math.round(4 + overflowPx / 25));
  const durationSec = neon ? Math.min(28, baseSec) : baseSec;
  const marqueeStyle = marquee
    ? ({ '--np-marquee': `${overflowPx}px`, '--np-marquee-dur': `${durationSec}s` } as CSSProperties)
    : undefined;

  // Stage style: one line. The box sits between the speakers and keeps that width, so a title
  // wider than it slides back and forth (the same measured marquee as the banner) instead of
  // widening the box over them. The full name stays in the tooltip and on the lock screen.
  if (neon) {
    const long = text.length > 12;
    return (
      <div className={`${long ? '...unchanged...' : '...unchanged...'} text-[#FF5CCB] radio-neon text-center max-w-full px-3 rounded-md bg-black/80 border border-[#FF00AA]/40`} title={text}>
        <span ref={clipRef} className="block overflow-hidden">
          <span ref={textRef} className={`inline-block whitespace-nowrap${marquee ? ' radio-np-marquee' : ''}`} style={marqueeStyle}>{text}</span>
        </span>
      </div>
    );
  }
```
The existing `useLayoutEffect` already measures `textRef.scrollWidth - clipRef.clientWidth`; it now sees refs in the neon branch too. An overflowing inline box is start-aligned by the browser, so `translateX(0 -> -overflow)` reveals the tail.

- [ ] **Step 4:** re-run, expect PASS (all NowPlaying tests).
- [ ] **Step 5:** commit `feat(radio): stage neon sign scrolls on one line instead of wrapping`.

### Task 3: Motes back on the stage + crowd speed 40 (items 2, 3)

**Files:** Modify `DanceFloor.tsx:216`, `HybridDanceFloor.tsx`, `HybridDanceFloor.test.tsx`

- [ ] **Step 1: Failing test:**

```tsx
  it('has the 14 rising motes back on the floor', () => {
    const { container } = render(<HybridDanceFloor presenceList={[entry(1)]} station={liveStation} uid="u1" />);
    expect(container.querySelectorAll('.radio-mote')).toHaveLength(14);
  });
```
- [ ] **Step 2:** run, expect FAIL (0).
- [ ] **Step 3:** `export const MOTES` in `DanceFloor.tsx`; import `MOTES` in `HybridDanceFloor.tsx`; after the PsyViz wrapper insert:

```tsx
      <div className="absolute inset-0 z-[3] pointer-events-none" aria-hidden="true">
        {MOTES.map((m, i) => (
          <span key={i} className="radio-mote absolute" style={{
            left: `${m.left}%`, bottom: `${m.bottom}%`, width: m.size, height: m.size,
            backgroundColor: m.color, boxShadow: `0 0 6px ${m.color}`,
            animationDuration: `${m.duration}s`, animationDelay: `${m.delay}s`,
          }} />
        ))}
      </div>
```
and `speed: 26` -> `speed: 40` in `HybridDanceFloor`'s `crowdEnv` only.
- [ ] **Step 4:** re-run, expect PASS.
- [ ] **Step 5:** commit `feat(radio): rising motes back on the stage, livelier crowd (speed 40)`.

### Task 4: Acid Melt background (item 1)

**Files:** Create `AcidMeltBackground.tsx` + test; modify `HybridDanceFloor.tsx`, `HybridDanceFloor.test.tsx`

- [ ] **Step 1: Failing tests** (`AcidMeltBackground.test.tsx`):

```tsx
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { AcidMeltBackground } from './AcidMeltBackground';

const realMatchMedia = window.matchMedia;
afterEach(() => { window.matchMedia = realMatchMedia; vi.restoreAllMocks(); });

describe('AcidMeltBackground', () => {
  it('renders a canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { getByTestId } = render(<AcidMeltBackground />);
    expect(getByTestId('acid-melt').tagName).toBe('CANVAS');
  });

  it('starts nothing under prefers-reduced-motion', () => {
    window.matchMedia = ((q: string) => ({ ...realMatchMedia(q), matches: q === '(prefers-reduced-motion: reduce)' })) as typeof window.matchMedia;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    const { container } = render(<AcidMeltBackground />);
    expect(container.querySelector('canvas')).toBeNull();
    expect(getContext).not.toHaveBeenCalled();
    expect(raf).not.toHaveBeenCalled();
  });

  it('does not throw and schedules no frames when WebGL is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    expect(() => render(<AcidMeltBackground />)).not.toThrow();
    expect(raf).not.toHaveBeenCalled();
  });
});
```
plus in `HybridDanceFloor.test.tsx`:
```tsx
  it('paints the Acid Melt layer behind the stage', () => {
    render(<HybridDanceFloor presenceList={[entry(1)]} station={liveStation} uid="u1" />);
    expect(screen.getByTestId('acid-melt')).toBeInTheDocument();
  });
```
- [ ] **Step 2:** run both, expect FAIL (module missing).
- [ ] **Step 3: Implement** `AcidMeltBackground.tsx`: shader from the spec appendix verbatim; `reduced` read once via `useState(() => matchMedia(...).matches)`, return `null` when reduced; effect: `getContext('webgl')` -> null return; compile + link -> on failure return; full-screen strip buffer; `uKick` set to 0 once; rAF loop throttled to `1000/24` ms, backing store `round(clientWidth/4) x round(clientHeight/4)` (min 1) resized only when it changes; per frame `uRes`, `uT = (now - t0)/1000`, `uBeat = uT * 2.4`; cleanup `cancelAnimationFrame`. Render a fragment: the canvas (`absolute inset-0 w-full h-full pointer-events-none`, `opacity: 0.5`, `filter: blur(1.5px) saturate(1.2)`, `aria-hidden`, `data-testid="acid-melt"`) and one vignette div (radial + top/bottom linear to `#05060f`). Mount `<AcidMeltBackground />` in `HybridDanceFloor` right after `radio-stars`, before `radio-aurora`.
- [ ] **Step 4:** re-run, expect PASS.
- [ ] **Step 5:** commit `feat(radio): Acid Melt shader background on the stage`.

### Task 5: Prove the new tests can fail

For each new test: break the code (revert the constant / drop the class / remove the mount / remove the reduced-motion guard / remove the null-context guard), run the file, see red, restore. No commit.

### Task 6: Full run, build, docs

- [ ] `npx vitest run` (expect 73 files, 720 + 9 = 729 tests) and `npm run build`, both clean.
- [ ] `CLAUDE.md`: Hybrid stage entry (Acid Melt layer, motes back, speed 40), the Now-playing line (30s/min, neon one-line marquee capped 28s), the component map row, test count line.
- [ ] Commit `docs: Acid Melt stage notes, 30s now-playing, test count`.

### Task 7: Visual verification

- [ ] `npm run dev`; Playwright screenshots of `/radio?crowdtest=16` and `?crowdtest=40` at phone (360x640, 390x844, 412x915), sideways phone (844x390), tablet (768x1024) and desktop (1440x900). Note: off air without a live station the room shows the entry/standby path, so the dance floor must be reached the way the hybrid-stage work did (check its spec/plan for the harness) or via a test harness page that renders `HybridDanceFloor` with a fake live station.
- [ ] `design-critic` agent on those screenshots + measured metrics. Fix only findings inside the 5 items.
- [ ] Do not merge, do not push to master.
