import { describe, it, expect, vi, afterEach } from 'vitest';

afterEach(() => { vi.restoreAllMocks(); });
import { LocalDeck } from './localDeck';

function mockFile(name: string): File {
  return new File([''], name, { type: 'audio/mpeg' });
}

function makeFiles(...names: string[]): File[] {
  return names.map(mockFile);
}

describe('LocalDeck', () => {
  it('starts empty', () => {
    const deck = new LocalDeck();
    expect(deck.isEmpty).toBe(true);
    expect(deck.length).toBe(0);
    expect(deck.current).toBeNull();
    expect(deck.next).toBeNull();
  });

  it('add() calls createUrl for each file', () => {
    const createUrl = vi.fn().mockImplementation((f: File) => `blob:${f.name}`);
    const deck = new LocalDeck(createUrl);
    deck.add(makeFiles('a.mp3', 'b.mp3'));
    expect(createUrl).toHaveBeenCalledTimes(2);
    expect(deck.length).toBe(2);
  });

  it('normalises track name — strips extension and replaces dashes/underscores', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('my-cool_track.mp3'));
    expect(deck.current?.name).toBe('my cool track');
  });

  it('advance() moves to next track', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3'));
    expect(deck.current?.name).toBe('a');
    expect(deck.advance()).toBe(true);
    expect(deck.current?.name).toBe('b');
    expect(deck.advance()).toBe(true);
    expect(deck.current?.name).toBe('c');
  });

  it('advance() returns false at the end', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3'));
    expect(deck.advance()).toBe(false);
    expect(deck.current?.name).toBe('a');
  });

  it('previous() moves back', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3'));
    deck.advance();
    expect(deck.previous()).toBe(true);
    expect(deck.current?.name).toBe('a');
  });

  it('previous() returns false at start', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3'));
    expect(deck.previous()).toBe(false);
  });

  it('jumpTo() moves to the given id', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3'));
    const id = deck.state.queue[2].id;
    expect(deck.jumpTo(id)).toBe(true);
    expect(deck.current?.name).toBe('c');
  });

  it('jumpTo() returns false for unknown id', () => {
    const deck = new LocalDeck(() => 'blob:x');
    expect(deck.jumpTo('ghost')).toBe(false);
  });

  it('next getter returns the track after current', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3'));
    expect(deck.next?.name).toBe('b');
    deck.advance();
    expect(deck.next).toBeNull();
  });

  it('remove() calls URL.revokeObjectURL with the track url', () => {
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const deck = new LocalDeck((f) => `blob:${f.name}`);
    deck.add(makeFiles('x.mp3'));
    const id = deck.state.queue[0].id;
    deck.remove(id);
    expect(revokeUrl).toHaveBeenCalledWith('blob:x.mp3');
    expect(deck.isEmpty).toBe(true);
  });

  it('remove() adjusts currentIndex when removing before current', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3'));
    deck.advance();
    deck.advance();
    expect(deck.current?.name).toBe('c');
    const firstId = deck.state.queue[0].id;
    deck.remove(firstId);
    expect(deck.current?.name).toBe('c');
  });

  it('remove() clamps to last track when removing last-position item', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3'));
    deck.advance();
    expect(deck.current?.name).toBe('b');
    const secondId = deck.state.queue[1].id;
    deck.remove(secondId);
    expect(deck.current?.name).toBe('a');
  });

  it('remove() is a no-op for unknown id', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3'));
    expect(() => deck.remove('ghost')).not.toThrow();
    expect(deck.length).toBe(1);
  });

  it('clear() revokes all URLs and empties the queue', () => {
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const deck = new LocalDeck((f) => `blob:${f.name}`);
    deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3'));
    deck.clear();
    expect(revokeUrl).toHaveBeenCalledTimes(3);
    expect(deck.isEmpty).toBe(true);
    expect(deck.current).toBeNull();
  });

  it('advance() wraps to the first track when repeat is on', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3'));
    deck.setRepeat(true);
    deck.advance();
    expect(deck.current?.name).toBe('b');
    expect(deck.advance()).toBe(true);
    expect(deck.current?.name).toBe('a');
  });

  it('next getter wraps to the first track when repeat is on', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3'));
    deck.setRepeat(true);
    deck.advance();
    expect(deck.current?.name).toBe('b');
    expect(deck.next?.name).toBe('a');
  });

  it('next getter stays null for a single track even with repeat on (no self-crossfade)', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3'));
    deck.setRepeat(true);
    expect(deck.next).toBeNull();
    expect(deck.advance()).toBe(true);
    expect(deck.current?.name).toBe('a');
  });

  it('shuffle() preserves every track id and keeps the current track current', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3', 'd.mp3'));
    deck.advance();
    const currentId = deck.current!.id;
    const idsBefore = deck.state.queue.map((t) => t.id).sort();
    deck.shuffle();
    const idsAfter = deck.state.queue.map((t) => t.id).sort();
    expect(idsAfter).toEqual(idsBefore);
    expect(deck.current?.id).toBe(currentId);
  });

  it('shuffle() mid-set moves only the tracks after the current one', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3', 'd.mp3', 'e.mp3'));
    deck.advance(); // current = b, a already played
    for (const r of [0, 0.99, 0.5]) {
      vi.spyOn(Math, 'random').mockReturnValue(r);
      deck.shuffle();
      const names = deck.state.queue.map((t) => t.name);
      expect(names.slice(0, 2)).toEqual(['a', 'b']);
      expect(names.slice(2).sort()).toEqual(['c', 'd', 'e']);
      expect(deck.current?.name).toBe('b');
    }
  });

  it('shuffle(false) before the set starts mixes the whole list and starts from the top', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3'));
    deck.shuffle(false);
    expect(deck.state.queue.map((t) => t.name)).not.toEqual(['a', 'b', 'c']);
    expect(deck.state.currentIndex).toBe(0);
  });

  it('shuffle() is a no-op below two tracks', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3'));
    expect(() => deck.shuffle()).not.toThrow();
    expect(deck.length).toBe(1);
  });

  describe('cueNext()', () => {
    const names = (d: LocalDeck) => d.state.queue.map((t) => t.name);

    it('moves a later track to right after the current one', () => {
      const deck = new LocalDeck(() => 'blob:x');
      deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3', 'd.mp3'));
      deck.advance(); // current = b
      const d = deck.state.queue[3];
      expect(deck.cueNext(d.id)).toBe(true);
      expect(names(deck)).toEqual(['a', 'b', 'd', 'c']);
      expect(deck.current?.name).toBe('b');
      expect(deck.next?.name).toBe('d');
    });

    it('the latest pick plays first when used twice', () => {
      const deck = new LocalDeck(() => 'blob:x');
      deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3', 'd.mp3'));
      const [, , c, d] = deck.state.queue;
      deck.cueNext(c.id);
      deck.cueNext(d.id);
      expect(names(deck)).toEqual(['a', 'd', 'c', 'b']);
    });

    it('refuses the current track, earlier tracks and the one already next', () => {
      const deck = new LocalDeck(() => 'blob:x');
      deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3'));
      deck.advance(); // current = b
      const [a, b, c] = deck.state.queue;
      expect(deck.cueNext(a.id)).toBe(false);
      expect(deck.cueNext(b.id)).toBe(false);
      expect(deck.cueNext(c.id)).toBe(false);
      expect(deck.cueNext('nope')).toBe(false);
      expect(names(deck)).toEqual(['a', 'b', 'c']);
    });
  });

  describe('clearPlayed()', () => {
    it('removes every track above the current one and keeps the current track current', () => {
      const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      const deck = new LocalDeck((f) => `blob:${f.name}`);
      deck.add(makeFiles('a.mp3', 'b.mp3', 'c.mp3', 'd.mp3'));
      deck.advance();
      deck.advance(); // current = c
      expect(deck.playedCount).toBe(2);
      expect(deck.clearPlayed()).toBe(2);
      expect(deck.state.queue.map((t) => t.name)).toEqual(['c', 'd']);
      expect(deck.current?.name).toBe('c');
      expect(deck.next?.name).toBe('d');
      expect(revoke).toHaveBeenCalledWith('blob:a.mp3');
      expect(revoke).toHaveBeenCalledWith('blob:b.mp3');
      expect(deck.playedCount).toBe(0);
    });

    it('is a no-op on the first track and on an empty deck', () => {
      const deck = new LocalDeck(() => 'blob:x');
      expect(deck.clearPlayed()).toBe(0);
      deck.add(makeFiles('a.mp3', 'b.mp3'));
      expect(deck.clearPlayed()).toBe(0);
      expect(deck.length).toBe(2);
    });
  });

  it('state snapshot is immutable (modifying it does not change the deck)', () => {
    const deck = new LocalDeck(() => 'blob:x');
    deck.add(makeFiles('a.mp3'));
    const snap = deck.state;
    (snap.queue as DeckTrack[]).push({ id: '99', file: mockFile('z.mp3'), url: 'blob:z', name: 'z' });
    expect(deck.length).toBe(1);
  });
});

import type { DeckTrack } from './localDeck';
