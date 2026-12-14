import { describe, it, expect } from 'vitest';
import { pickTags, pictureToBlob } from './artwork';

describe('pictureToBlob', () => {
  it('wraps Uint8Array picture data with its declared format', () => {
    const blob = pictureToBlob({ data: new Uint8Array([1, 2, 3, 4]), format: 'image/png' });
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBe(4);
  });

  it('accepts plain number[] data and defaults the type to jpeg', () => {
    const blob = pictureToBlob({ data: [1, 2, 3] });
    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBe(3);
  });
});

describe('pickTags', () => {
  it('keeps artist, album and year', () => {
    expect(pickTags({ artist: 'Subspace Resonator', album: 'The Continuum', year: 2026 })).toEqual({
      artist: 'Subspace Resonator', album: 'The Continuum', year: 2026,
    });
  });

  it('drops blank or missing tags instead of inventing placeholders', () => {
    expect(pickTags({ artist: '  ', album: undefined, year: 0 })).toEqual({});
    expect(pickTags({})).toEqual({});
  });

  it('trims whitespace', () => {
    expect(pickTags({ artist: ' X ' })).toEqual({ artist: 'X' });
  });
});
