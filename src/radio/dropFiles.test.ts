import { describe, it, expect } from 'vitest';
import { carriesFiles, collectDroppedAudio, isAudioFile } from './dropFiles';

const file = (name: string, type = '') => new File([''], name, { type });

function fileEntry(f: File) {
  return { isFile: true, isDirectory: false, file: (ok: (x: File) => void) => ok(f) };
}
function dirEntry(children: unknown[]) {
  let served = false;
  return {
    isFile: false,
    isDirectory: true,
    createReader: () => ({
      readEntries: (ok: (e: unknown[]) => void) => { const batch = served ? [] : children; served = true; ok(batch); },
    }),
  };
}
const dt = (entries: unknown[], files: File[] = []) =>
  ({ items: entries.map((e) => ({ webkitGetAsEntry: () => e })), files }) as unknown as DataTransfer;

describe('dropFiles', () => {
  it('recognises audio by type or extension', () => {
    expect(isAudioFile(file('a.bin', 'audio/mpeg'))).toBe(true);
    expect(isAudioFile(file('b.FLAC'))).toBe(true);
    expect(isAudioFile(file('cover.jpg', 'image/jpeg'))).toBe(false);
  });

  it('only a drag carrying Files counts, so a playlist row drag is ignored', () => {
    expect(carriesFiles(['Files'])).toBe(true);
    expect(carriesFiles([])).toBe(false);
    expect(carriesFiles(undefined)).toBe(false);
  });

  it('walks folders recursively and keeps only audio', async () => {
    const drop = dt([
      fileEntry(file('one.mp3')),
      dirEntry([fileEntry(file('two.wav')), fileEntry(file('notes.txt')), dirEntry([fileEntry(file('three.flac'))])]),
    ]);
    const names = (await collectDroppedAudio(drop)).map((f) => f.name);
    expect(names).toEqual(['one.mp3', 'two.wav', 'three.flac']);
  });

  it('falls back to dataTransfer.files without entry support', async () => {
    const drop = { items: [], files: [file('x.mp3'), file('y.png', 'image/png')] } as unknown as DataTransfer;
    expect((await collectDroppedAudio(drop)).map((f) => f.name)).toEqual(['x.mp3']);
  });
});
