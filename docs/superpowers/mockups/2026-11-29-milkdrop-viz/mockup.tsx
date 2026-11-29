// Throwaway mockup harness: the real HybridDanceFloor with a fake live station, and a
// time-only MilkDrop-style scene (Subspace Audio shaders, Blacklight palette) drawn over the
// visualizer circle. ?scene=psyviz|temple|eye|zoom   ?crowdtest=N
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import '../../../../src/index.css';
import '../../../../src/radio/radio.css';
import { HybridDanceFloor } from '../../../../src/radio/components/HybridDanceFloor';
import type { Station } from '../../../../src/radio/types';
import { SCENES, startScene } from './scenes';

const station: Station = { mode: 'live', live_title: null, live_session: { cfSessionId: 'x' }, slow_mode_s: 0, locked: false };
const scene = new URLSearchParams(location.search).get('scene') ?? 'eye';

function Overlay() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const id = setInterval(() => {
      const el = document.querySelector<HTMLElement>('[data-testid="psyviz"]');
      if (el && el.offsetWidth > 0) { setHost(el); clearInterval(id); }
    }, 100);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!host || !(scene in SCENES)) return;
    (host.firstElementChild as HTMLElement | null)?.style.setProperty('visibility', 'hidden');
    const c = document.createElement('canvas');
    Object.assign(c.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%', borderRadius: '50%',
      opacity: innerWidth < 768 ? '0.9' : '0.85',
    });
    // Same footprint as the PsyViz drawing (~30% of the box), not the whole box.
    const R = host.offsetWidth * 0.3;
    const m = `radial-gradient(circle at 50% 50%, #000 ${0.8 * R}px, transparent ${R}px)`;
    c.style.setProperty('-webkit-mask-image', m);
    c.style.setProperty('mask-image', m);
    host.appendChild(c);
    const stop = startScene(c, scene as keyof typeof SCENES, 1 / (0.75 * Math.min(devicePixelRatio, 2)));
    return () => { stop(); c.remove(); };
  }, [host]);
  return null;
}

createRoot(document.getElementById('root')!).render(
  <div style={{ width: '100%', height: '100%' }}>
    <HybridDanceFloor presenceList={[]} station={station} uid="me" nowPlaying={{ name: 'Subspace Resonator - Galaxy 604', visible: true }} />
    <Overlay />
  </div>,
);
