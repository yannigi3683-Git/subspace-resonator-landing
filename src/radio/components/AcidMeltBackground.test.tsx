import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { AcidMeltBackground } from './AcidMeltBackground';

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
