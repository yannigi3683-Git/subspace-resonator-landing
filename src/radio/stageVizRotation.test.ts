import { describe, it, expect } from 'vitest';
import { rotationAt, msUntilNextScene, CYCLE_MS, SEGMENT_MS, FADE_MS } from './stageVizRotation';

const S = 1000;

describe('rotationAt', () => {
  it('runs PsyViz 60s, Cosmic eye 60s, PsyViz 60s, Endless zoom 60s', () => {
    expect(CYCLE_MS).toBe(240 * S);
    expect(SEGMENT_MS).toBe(60 * S);
    expect(FADE_MS).toBe(4 * S);
    expect(rotationAt(30 * S)).toEqual({ scene: null, psyOpacity: 1, sceneOpacity: 0 });
    expect(rotationAt(90 * S)).toEqual({ scene: 'eye', psyOpacity: 0, sceneOpacity: 1 });
    expect(rotationAt(150 * S)).toEqual({ scene: null, psyOpacity: 1, sceneOpacity: 0 });
    expect(rotationAt(210 * S)).toEqual({ scene: 'zoom', psyOpacity: 0, sceneOpacity: 1 });
    expect(rotationAt(270 * S)).toEqual({ scene: null, psyOpacity: 1, sceneOpacity: 0 });
  });

  it('shows no scene at mount, so the stage opens on PsyViz', () => {
    expect(rotationAt(0)).toEqual({ scene: null, psyOpacity: 1, sceneOpacity: 0 });
    expect(rotationAt(2 * S)).toEqual({ scene: null, psyOpacity: 1, sceneOpacity: 0 });
  });

  it('crossfades into a scene over 4s', () => {
    const r = rotationAt(62 * S);
    expect(r.scene).toBe('eye');
    expect(r.sceneOpacity).toBeCloseTo(0.5);
    expect(r.psyOpacity).toBeCloseTo(0.5);
    expect(rotationAt(64 * S).sceneOpacity).toBe(1);
  });

  it('crossfades out of a scene over 4s, still drawing it until the fade ends', () => {
    const r = rotationAt(121 * S);
    expect(r.scene).toBe('eye');
    expect(r.sceneOpacity).toBeCloseTo(0.75);
    expect(r.psyOpacity).toBeCloseTo(0.25);
    expect(rotationAt(243 * S).scene).toBe('zoom');
    expect(rotationAt(244 * S).scene).toBeNull();
  });

  it('opacities always sum to 1', () => {
    for (let ms = 0; ms < 2 * CYCLE_MS; ms += 777) {
      const r = rotationAt(ms);
      expect(r.psyOpacity + r.sceneOpacity).toBeCloseTo(1);
    }
  });

  it('never throws: bad input reads as mount time', () => {
    for (const bad of [-5, NaN, Infinity]) {
      expect(rotationAt(bad)).toEqual({ scene: null, psyOpacity: 1, sceneOpacity: 0 });
    }
  });
});

describe('msUntilNextScene', () => {
  it('counts to the next scene start while PsyViz alone is showing', () => {
    expect(msUntilNextScene(0)).toBe(60 * S);
    expect(msUntilNextScene(150 * S)).toBe(30 * S);
    expect(msUntilNextScene(250 * S)).toBe(50 * S);
  });

  it('is 0 while a scene is on screen or fading', () => {
    expect(msUntilNextScene(90 * S)).toBe(0);
    expect(msUntilNextScene(122 * S)).toBe(0);
  });
});
