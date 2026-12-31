/**
 * A file on an item as words name it: the name it is kept by, the caption
 * it carries, and the files a text embeds as `![words](name)`. A body and
 * a note both draw their pictures by this one lookup, and a note names the
 * files it embeds, so whoever reads the note reads them.
 */
import { renderDoc } from '@vantage/render';
import type { NoteFile } from './audience.ts';
import { shotSays, type Shot } from './showcase-shape.ts';

/** The name a file is kept by, from the one it was sent with. */
export const keptName = (name: string): string => name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);

/** What a file shows: the caption it was sent with, else what its picture says of itself. */
export const captionOf = (f: { readonly caption: string | null; readonly shot: Shot | null }): string | undefined => f.caption ?? (f.shot ? shotSays(f.shot) : undefined);

/** The file a text names on its item: by its id, or the newest of that name. `files` come oldest first. */
export function fileNamedIn<F extends NoteFile>(files: readonly F[], name: string): F | undefined {
  const kept = keptName(name);
  return files.find((f) => f.id === name) ?? files.findLast((f) => f.name === name || f.name === kept);
}

/** The files a text embeds, each once, in the order it names them. */
export function embeddedIn<F extends NoteFile>(text: string, files: readonly F[]): F[] {
  if (!text.includes('![')) return [];
  const out = new Map<string, F>();
  renderDoc('', text, undefined, undefined, undefined, (name) => {
    const f = fileNamedIn(files, name);
    if (f) out.set(f.id, f);
    return undefined;
  });
  return [...out.values()];
}
