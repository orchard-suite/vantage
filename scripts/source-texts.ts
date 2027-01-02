/**
 * The text of many repository files, for the gates that read every source.
 * The files open together, and one process reads each only once, so a gate
 * with many rules costs one read of the tree however slow the disk is.
 */
import { join } from 'node:path';

const held = new Map<string, Promise<string>>();

/** Each file with its text, in the order asked. */
export function sourceTexts(root: string, files: readonly string[]): Promise<(readonly [file: string, text: string])[]> {
  return Promise.all(
    files.map(async (f) => {
      const at = join(root, f);
      let text = held.get(at);
      if (!text) held.set(at, (text = Bun.file(at).text()));
      return [f, await text] as const;
    }),
  );
}
