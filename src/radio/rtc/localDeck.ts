export interface DeckTrack {
  readonly id: string;
  readonly file: File;
  readonly url: string;
  readonly name: string;
}

export interface DeckState {
  readonly queue: readonly DeckTrack[];
  readonly currentIndex: number;
}

export function makeName(file: File): string {
  return file.name
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ');
}

export class LocalDeck {
  private queue: DeckTrack[] = [];
  private currentIndex = 0;
  private idCounter = 0;
  private repeat = false;

  constructor(
    private readonly createUrl: (file: File) => string = (f) => URL.createObjectURL(f),
  ) {}

  add(files: FileList | File[]): void {
    const arr = Array.from(files);
    for (const file of arr) {
      const id = String(++this.idCounter);
      this.queue.push({ id, file, url: this.createUrl(file), name: makeName(file) });
    }
  }

  remove(id: string): void {
    const idx = this.queue.findIndex((t) => t.id === id);
    if (idx === -1) return;
    URL.revokeObjectURL(this.queue[idx].url);
    this.queue.splice(idx, 1);
    if (idx < this.currentIndex) {
      this.currentIndex--;
    } else if (this.currentIndex >= this.queue.length && this.queue.length > 0) {
      this.currentIndex = this.queue.length - 1;
    }
  }

  move(fromIdx: number, toIdx: number): void {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 ||
        fromIdx >= this.queue.length || toIdx >= this.queue.length) return;
    const [track] = this.queue.splice(fromIdx, 1);
    this.queue.splice(toIdx, 0, track);
    if (this.currentIndex === fromIdx) {
      this.currentIndex = toIdx;
    } else if (fromIdx < this.currentIndex && toIdx >= this.currentIndex) {
      this.currentIndex--;
    } else if (fromIdx > this.currentIndex && toIdx <= this.currentIndex) {
      this.currentIndex++;
    }
  }

  setRepeat(v: boolean): void {
    this.repeat = v;
  }

  /** Mid-set, only the tracks after the current one move: the playing track and the ones
   *  already played stay put, so a shuffle can never park the current track last and end
   *  the set after one song. Before anything has played (`started` false), the whole list mixes. */
  shuffle(started = true): void {
    const from = started ? this.currentIndex + 1 : 0;
    for (let i = this.queue.length - 1; i > from; i--) {
      const j = from + Math.floor(Math.random() * (i - from + 1));
      [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    }
    if (!started) this.currentIndex = 0;
  }

  advance(): boolean {
    if (this.currentIndex >= this.queue.length - 1) {
      if (this.repeat && this.queue.length > 0) {
        this.currentIndex = 0;
        return true;
      }
      return false;
    }
    this.currentIndex++;
    return true;
  }

  previous(): boolean {
    if (this.currentIndex <= 0) return false;
    this.currentIndex--;
    return true;
  }

  jumpTo(id: string): boolean {
    const idx = this.queue.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    this.currentIndex = idx;
    return true;
  }

  /** Move a track to play right after the current one. Returns false when it is already there. */
  cueNext(id: string): boolean {
    const from = this.queue.findIndex((t) => t.id === id);
    const to = this.currentIndex + 1;
    if (from <= this.currentIndex || from === to || to >= this.queue.length) return false;
    this.move(from, to);
    return true;
  }

  /** Remove every track above the current one. Returns how many were removed. */
  clearPlayed(): number {
    const n = this.currentIndex;
    if (n <= 0) return 0;
    for (const t of this.queue.slice(0, n)) URL.revokeObjectURL(t.url);
    this.queue.splice(0, n);
    this.currentIndex = 0;
    return n;
  }

  get playedCount(): number {
    return this.queue.length ? this.currentIndex : 0;
  }

  clear(): void {
    for (const t of this.queue) URL.revokeObjectURL(t.url);
    this.queue = [];
    this.currentIndex = 0;
  }

  get current(): DeckTrack | null {
    return this.queue[this.currentIndex] ?? null;
  }

  get next(): DeckTrack | null {
    const nextTrack = this.queue[this.currentIndex + 1];
    if (nextTrack) return nextTrack;
    // At the last track: repeat wraps to the first, but never crossfade a lone track into itself.
    if (this.repeat && this.queue.length > 1) return this.queue[0];
    return null;
  }

  get state(): DeckState {
    return { queue: [...this.queue], currentIndex: this.currentIndex };
  }

  get length(): number {
    return this.queue.length;
  }

  get isEmpty(): boolean {
    return this.queue.length === 0;
  }
}
