// Files dragged onto the host's file deck from the desktop: plain files and whole folders.
// The playlist's own row drag carries no "Files" type, so it never reaches the add path.

const AUDIO_EXT = /\.(mp3|wav|flac|m4a|aac|ogg|aiff?)$/i;

export function isAudioFile(f: File): boolean {
  return f.type.startsWith('audio/') || AUDIO_EXT.test(f.name);
}

/** True for a drag that carries files from outside the page (not a playlist row being moved). */
export function carriesFiles(types: readonly string[] | DOMStringList | undefined): boolean {
  if (!types) return false;
  return Array.from(types as ArrayLike<string>).includes('Files');
}

interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  file?: (ok: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (e: Entry[]) => void, err?: (e: unknown) => void) => void };
}

function readAll(dir: Entry): Promise<Entry[]> {
  const reader = dir.createReader?.();
  if (!reader) return Promise.resolve([]);
  const out: Entry[] = [];
  // readEntries returns batches (about 100 at a time in Chrome) until an empty batch.
  return new Promise((resolve) => {
    const next = () => reader.readEntries((batch) => {
      if (!batch.length) { resolve(out); return; }
      out.push(...batch);
      next();
    }, () => resolve(out));
    next();
  });
}

async function walk(entry: Entry, acc: File[]): Promise<void> {
  if (entry.isFile && entry.file) {
    const f = await new Promise<File | null>((res) => entry.file!(res, () => res(null)));
    if (f) acc.push(f);
  } else if (entry.isDirectory) {
    for (const child of await readAll(entry)) await walk(child, acc);
  }
}

/** Every audio file in a drop, folders walked recursively. */
export async function collectDroppedAudio(dt: DataTransfer): Promise<File[]> {
  const items = Array.from(dt.items ?? []);
  const entries: Entry[] = [];
  for (const it of items) {
    const getEntry = (it as unknown as { webkitGetAsEntry?: () => unknown }).webkitGetAsEntry;
    const e = getEntry ? (getEntry.call(it) as Entry | null) : null;
    if (e) entries.push(e);
  }
  let files: File[] = [];
  if (entries.length) {
    for (const e of entries) await walk(e, files);
  } else {
    files = Array.from(dt.files ?? []);
  }
  return files.filter(isAudioFile);
}
