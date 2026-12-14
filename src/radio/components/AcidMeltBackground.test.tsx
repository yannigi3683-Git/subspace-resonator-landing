import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { AcidMeltBackground, FRAG, backingSize } from './AcidMeltBackground';

const realMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
});

describe('AcidMeltBackground', () => {
  it('renders a canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { getByTestId } = render(<AcidMeltBackground />);
    expect(getByTestId('acid-melt').tagName).toBe('CANVAS');
  });

  it('is 0.5 on phones (upright and sideways) and 0.2 on tablets and desktops', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { getByTestId } = render(<AcidMeltBackground />);
    const c = getByTestId('acid-melt');
    expect(c.className).toContain('opacity-50');
    expect(c.className).toContain('[@media(min-width:768px)_and_(min-height:501px)]:opacity-20');
    expect(c.style.opacity).toBe('');
  });

  it('asks for full precision where the phone has it: in half precision the noise hash collapses to ~0 and the picture goes flat', () => {
    expect(FRAG).toMatch(/#ifdef GL_FRAGMENT_PRECISION_HIGH\s*precision highp float;\s*#else\s*precision mediump float;\s*#endif/);
  });

  it('draws phones at half size and larger screens at quarter size', () => {
    expect(backingSize(412, 700)).toEqual([206, 350]);
    expect(backingSize(1440, 900)).toEqual([360, 225]);
    expect(backingSize(0, 0)).toEqual([1, 1]);
  });

  it('starts nothing under prefers-reduced-motion', () => {
    window.matchMedia = ((q: string) => ({
      ...realMatchMedia(q),
      matches: q === '(prefers-reduced-motion: reduce)',
    })) as typeof window.matchMedia;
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
