import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Station } from '../types';

interface NowPlayingProps {
  station: Station | null;
  /** Current track name + whether it's in its peek window (30s/min). Optional: absent = title only. */
  nowPlaying?: { name: string; visible: boolean };
  /** Stage style: no NOW PLAYING label, pink neon pixel text in the DJ's slot. */
  neon?: boolean;
}

const DEFAULT_TITLE = 'Subspace Radio Live';

export function NowPlaying({ station, nowPlaying, neon = false }: NowPlayingProps) {
  const stationTitle = station?.live_title ?? null;
  const track = nowPlaying?.name?.trim() ? nowPlaying.name : null;
  // Banner subtitle: normally the station title; peeks the current track name for 30s/min.
  const shown = nowPlaying?.visible && track ? track : stationTitle;
  // The stage already has the station name in its title row, so the neon box says LIVE DJ instead
  // of repeating the default title. A custom show title (or a track) still shows.
  const text = neon && (!shown || shown.trim().toLowerCase() === DEFAULT_TITLE.toLowerCase()) ? 'LIVE DJ' : shown;
  // Lock-screen metadata prefers the live track name when known, else the station title.
  const mediaTitle = track ?? stationTitle;

  const clipRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !mediaTitle) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: mediaTitle,
      artist: 'Subspace Resonator',
      album: 'Subspace Radio Live',
    });
  }, [mediaTitle]);

  // Marquee only when the text is wider than its box; otherwise it sits still (truncated).
  // Re-measured on resize too: the stage box starts phone-narrow and widens once the floor is
  // measured, and a one-shot reading made the desktop sign slide ~210px past the end of the name.
  // The text's own padding (the stage sign's edge inset) is not overflow.
  useLayoutEffect(() => {
    const clip = clipRef.current;
    const el = textRef.current;
    if (!clip || !el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const overflow = el.scrollWidth - pad - clip.clientWidth;
      setOverflowPx(overflow > 8 ? overflow : 0);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(clip);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);

  if (!text) {
    return <p className="font-mono text-[#555] text-xs tracking-wide">-</p>;
  }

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
    // Short labels (LIVE DJ, OFF AIR) keep the pixel font. Long titles switch to the narrower display
    // face, because the pixel font is about 1em per character.
    const long = text.length > 12;
    // While it scrolls, the box edges fade over EDGE px and the text carries EDGE px of padding on
    // each side (and travels 2*EDGE further), so at both pauses every letter sits clear of the fade
    // instead of being cut in half by the box edge.
    const EDGE = 10;
    const neonStyle = marquee
      ? ({ '--np-marquee': `${overflowPx + 2 * EDGE}px`, '--np-marquee-dur': `${durationSec}s`, paddingLeft: `${EDGE}px`, paddingRight: `${EDGE}px` } as CSSProperties)
      : undefined;
    return (
      <div
        className={`${long ? 'font-display font-bold text-[13px] md:text-[16px] leading-tight tracking-[0.02em] py-1.5' : 'pixel text-[12px] md:text-[14px] leading-[1.5] py-1.5'} text-[#FF5CCB] radio-neon text-center max-w-full px-3 rounded-md bg-black/80 border border-[#FF00AA]/40`}
        title={text}
      >
        <span ref={clipRef} className={`block overflow-hidden${marquee ? ' radio-np-edge-fade' : ''}`}>
          <span
            ref={textRef}
            className={`inline-block whitespace-nowrap${marquee ? ' radio-np-marquee' : ''}`}
            style={neonStyle}
          >
            {text}
          </span>
        </span>
      </div>
    );
  }

  return (
    <div
      className="font-mono text-white text-sm tracking-wide flex items-center min-w-0"
      title={text}
    >
      <span className="text-[#7B2FBE] text-xs mr-2 shrink-0">NOW PLAYING</span>
      <span ref={clipRef} className="flex-1 min-w-0 overflow-hidden">
        <span
          ref={textRef}
          className={marquee ? 'inline-block whitespace-nowrap radio-np-marquee' : 'block truncate'}
          style={marqueeStyle}
        >
          {text}
        </span>
      </span>
    </div>
  );
}
