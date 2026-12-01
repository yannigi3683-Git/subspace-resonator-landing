import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { StageViz } from './StageViz';

const realMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
});

const psyCanvas = (c: HTMLElement) => c.querySelector('[data-testid="stage-psy"] canvas');

describe('StageViz', () => {
  it('always renders PsyViz', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { container } = render(<StageViz />);
    expect(psyCanvas(container)).not.toBeNull();
  });

  it('draws the scene in the PsyViz footprint (72% of the circle, so its masked edge lands on the PsyViz drawing), masked soft at the edge', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { getByTestId } = render(<StageViz />);
    const c = getByTestId('stage-scene');
    expect(c.style.left).toBe('14%');
    expect(c.style.top).toBe('14%');
    expect(c.style.width).toBe('72%');
    expect(c.style.height).toBe('72%');
    expect(c.style.opacity).toBe('0');
    expect(c.getAttribute('aria-hidden')).toBe('true');
  });

  it('under prefers-reduced-motion: PsyViz only, no scene canvas, no WebGL, no timers', () => {
    window.matchMedia = ((q: string) => ({
      ...realMatchMedia(q),
      matches: q === '(prefers-reduced-motion: reduce)',
    })) as typeof window.matchMedia;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    const timeout = vi.spyOn(window, 'setTimeout');
    const { container, queryByTestId } = render(<StageViz />);
    expect(queryByTestId('stage-scene')).toBeNull();
    expect(psyCanvas(container)).not.toBeNull();
    expect(getContext).not.toHaveBeenCalledWith('webgl', expect.anything());
    expect(timeout).not.toHaveBeenCalled();
  });

  it('without WebGL: no rotation timer, PsyViz stays at full opacity', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const timeout = vi.spyOn(window, 'setTimeout');
    const { getByTestId } = render(<StageViz />);
    expect(timeout).not.toHaveBeenCalled();
    expect(getByTestId('stage-psy').style.opacity).toBe('');
  });
});
