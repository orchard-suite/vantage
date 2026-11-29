/**
 * Text shaped like a hub key (VAN-0005): an item key (`VAN-12`) or a
 * record's citation (`SHOP-2001`). The shape is only a guess: `UTF-8` has
 * it too. A hub says which keys name a thing, from the kinds and
 * registries it holds, and every surface links only those.
 */

/** A key in running text: not inside a word, a path, an address, or a longer dashed run. */
const SHAPE = /(?<![\w./#:@-])([A-Z][A-Z0-9]{1,11}-\d{1,9})(?![\w]|-\w|\.\d)/g;

/** The most keys one text is read for: a page that names more links the first of them. */
export const KEYS_MAX = 200;

/** A piece of text: words as written, or a key. */
export type KeyPiece = { readonly text: string } | { readonly key: string };

/** Cuts text at each key, in order; text with none is one piece. */
export function splitKeys(text: string): KeyPiece[] {
  const out: KeyPiece[] = [];
  let at = 0;
  for (const m of text.matchAll(SHAPE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ key: m[1]! });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** The keys a text holds, each once, in order of first mention. */
export function keysIn(...texts: readonly string[]): string[] {
  const out = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(SHAPE)) if (out.size < KEYS_MAX) out.add(m[1]!);
  return [...out];
}

/** The prefix a key is filed under: `VAN` of `VAN-12`. */
export function keyPrefix(key: string): string {
  return key.slice(0, key.lastIndexOf('-'));
}

/** Where a key a reader may see opens, and what it is called. */
export interface KeyLink {
  readonly url: string;
  readonly title?: string;
}

/** What a surface links keys through; a key it does not answer stays plain text. */
export interface KeyLinks {
  get(key: string): KeyLink | undefined;
}
