// Cover-art extraction for the file deck. music-metadata is heavy and only needed on the
// host console, so it is dynamic-imported (kept out of the main/landing bundle).

export interface TrackArtwork {
  /** Full-resolution object URL for the host's own display. */
  objectUrl: string;
  /** Small JPEG data URL safe to broadcast to listeners over the realtime channel. */
  thumbDataUrl: string;
}

interface Picture {
  data: Uint8Array | number[];
  format?: string;
}

/** Wrap an embedded picture's bytes in a Blob (pure, testable without a DOM image). */
export function pictureToBlob(pic: Picture): Blob {
  const bytes = pic.data instanceof Uint8Array ? pic.data : Uint8Array.from(pic.data);
  // Copy into a fresh ArrayBuffer-backed view so the type is a plain BlobPart (not a possibly
  // SharedArrayBuffer-backed view, which TS rejects under strict lib settings).
  const part = new Uint8Array(bytes.length);
  part.set(bytes);
  return new Blob([part.buffer], { type: pic.format || 'image/jpeg' });
}

/** Tag fields shown on the host console. Missing tags stay undefined, never a placeholder. */
export interface TrackTags {
  artist?: string;
  album?: string;
  year?: number;
}

interface CommonTags {
  artist?: string;
  album?: string;
  year?: number;
  picture?: Picture[];
}

/** Pick the displayed tags out of music-metadata's `common` block (pure, testable). */
export function pickTags(common: CommonTags): TrackTags {
  const clean = (v?: string) => (v && v.trim() ? v.trim() : undefined);
  const tags: TrackTags = {};
  const artist = clean(common.artist);
  const album = clean(common.album);
  if (artist) tags.artist = artist;
  if (album) tags.album = album;
  if (typeof common.year === 'number' && common.year > 0) tags.year = common.year;
  return tags;
}

async function readMeta(file: File): Promise<{ picture: Picture | null; tags: TrackTags }> {
  try {
    const mm = await import('music-metadata');
    const meta = await mm.parseBlob(file);
    const common = meta.common as CommonTags;
    return { picture: common.picture?.[0] ?? null, tags: pickTags(common) };
  } catch {
    return { picture: null, tags: {} };
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

/** Downscale an image Blob to a small JPEG data URL so it fits the realtime payload budget. */
export async function downscaleToDataUrl(blob: Blob, maxPx = 256, quality = 0.72): Promise<string> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, maxPx / Math.max(img.width || maxPx, img.height || maxPx));
    const w = Math.max(1, Math.round((img.width || maxPx) * scale));
    const h = Math.max(1, Math.round((img.height || maxPx) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return await blobToDataUrl(blob);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    // Canvas unavailable / decode failed — fall back to the raw bytes.
    return await blobToDataUrl(blob);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Extract embedded cover art from a track file, or null if it has none. */
export async function extractArtwork(file: File): Promise<TrackArtwork | null> {
  return (await extractTrackMeta(file)).art;
}

/** Cover art and tags from ONE parse of the file (the deck parses each track once). */
export async function extractTrackMeta(file: File): Promise<{ art: TrackArtwork | null; tags: TrackTags }> {
  const { picture, tags } = await readMeta(file);
  if (!picture) return { art: null, tags };
  const blob = pictureToBlob(picture);
  const objectUrl = URL.createObjectURL(blob);
  const thumbDataUrl = await downscaleToDataUrl(blob);
  return { art: { objectUrl, thumbDataUrl }, tags };
}
