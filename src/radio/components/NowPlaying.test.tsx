import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { NowPlaying } from './NowPlaying';
import type { Station } from '../types';

const liveStation: Station = {
  mode: 'live',
  live_title: 'Subspace Theory B2B GaiaX',
  live_session: { cfSessionId: 'abc' },
  slow_mode_s: 3,
  locked: false,
};

describe('NowPlaying', () => {
  it('neon: says LIVE DJ instead of repeating the default station title, keeps a custom one', () => {
    const { unmount } = render(<NowPlaying station={{ ...liveStation, live_title: 'Subspace Radio Live' }} neon />);
    expect(screen.getByText('LIVE DJ')).toBeInTheDocument();
    expect(screen.queryByText('Subspace Radio Live')).not.toBeInTheDocument();
    unmount();
    render(<NowPlaying station={liveStation} neon />);
    expect(screen.getByText('Subspace Theory B2B GaiaX')).toBeInTheDocument();
  });

  it('shows dash/placeholder when station is null', () => {
    render(<NowPlaying station={null} />);
    expect(screen.getByText('-')).toBeInTheDocument();
  });

  it('shows dash when station has no live_title', () => {
    render(<NowPlaying station={{ ...liveStation, live_title: null }} />);
    expect(screen.getByText('-')).toBeInTheDocument();
  });

  it('renders live_title when set', () => {
    render(<NowPlaying station={liveStation} />);
    expect(screen.getByText('Subspace Theory B2B GaiaX')).toBeInTheDocument();
    expect(screen.getByText('NOW PLAYING')).toBeInTheDocument();
  });

  it('swaps to the track name while it is in its peek window', () => {
    render(<NowPlaying station={liveStation} nowPlaying={{ name: 'Galaxy 604', visible: true }} />);
    expect(screen.getByText('Galaxy 604')).toBeInTheDocument();
    expect(screen.queryByText('Subspace Theory B2B GaiaX')).not.toBeInTheDocument();
  });

  it('shows the station title (not the track) when the peek window is closed', () => {
    render(<NowPlaying station={liveStation} nowPlaying={{ name: 'Galaxy 604', visible: false }} />);
    expect(screen.getByText('Subspace Theory B2B GaiaX')).toBeInTheDocument();
    expect(screen.queryByText('Galaxy 604')).not.toBeInTheDocument();
  });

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
      // 300px of overflow plus 10px of edge padding on each side.
      expect(text.style.getPropertyValue('--np-marquee')).toBe('320px');
    });

    it('the marquee never takes longer than 28s, so it fits the 30s window', () => {
      setWidths(5000, 100);
      render(<NowPlaying station={liveStation} neon />);
      expect(screen.getByText('Subspace Theory B2B GaiaX').style.getPropertyValue('--np-marquee-dur')).toBe('28s');
    });

    it('re-measures when the box resizes, so a widened box does not over-scroll', () => {
      let fire: () => void = () => {};
      const RO = vi.fn(function (this: unknown, cb: () => void) { fire = cb; return { observe() {}, disconnect() {} }; });
      vi.stubGlobal('ResizeObserver', RO);
      try {
        setWidths(457, 124);
        render(<NowPlaying station={liveStation} neon />);
        const text = screen.getByText('Subspace Theory B2B GaiaX');
        expect(text.style.getPropertyValue('--np-marquee')).toBe('353px');
        // Now padded 10px each side, so the browser reports 457 + 20.
        setWidths(477, 334);
        act(() => fire());
        expect(text.style.getPropertyValue('--np-marquee')).toBe('143px');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('fades the box edges only while the title scrolls, so no letter is cut in half', () => {
      setWidths(500, 200);
      const { unmount } = render(<NowPlaying station={liveStation} neon />);
      expect(screen.getByText('Subspace Theory B2B GaiaX').parentElement!.className).toContain('radio-np-edge-fade');
      unmount();
      setWidths(100, 200);
      render(<NowPlaying station={liveStation} neon />);
      expect(screen.getByText('Subspace Theory B2B GaiaX').parentElement!.className).not.toContain('radio-np-edge-fade');
    });
  });
});
