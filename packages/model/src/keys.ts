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

/**
 * Whether a text cites a key: the key whole, bounded by what is not part
 * of a key, as every surface links it. `BR-CFG-001` names no `CFG-1`, and
 * `CFG-11` is not `CFG-1`. Every search for a key's citations reads text
 * through this, so it finds exactly the mentions a page draws as links.
 */
export function citesKey(text: string, key: string): boolean {
  return text.includes(key) && splitKeys(text).some((p) => 'key' in p && p.key === key);
}

/**
 * What a surface writes after a key it links: ` (discarded, see SW-9)`
 * when the link carries an aside, unless the words that follow the key
 * already say it, as the hub's own line about a discarded item does.
 */
export function asideOf(link: KeyLink | undefined, after = ''): string {
  const a = link?.aside;
  if (!a) return '';
  const first = a.split(/[\s,]/)[0]!;
  return new RegExp(`^\\s*\\(?(?:is\\s+)?${first}\\b`).test(after) ? '' : ` (${a})`;
}

/** The prefix a key is filed under: `VAN` of `VAN-12`. */
export function keyPrefix(key: string): string {
  return key.slice(0, key.lastIndexOf('-'));
}

/** Where a key a reader may see opens, and what it is called. */
export interface KeyLink {
  readonly url: string;
  readonly title?: string;
  /**
   * Words a reader sees after the key wherever its text can grow (a page,
   * an answer): a discarded item's pointer, `discarded, see SW-9`, whose
   * link opens the item that replaced it (VAN-3109). A picture, whose
   * letters are already placed, carries it only as the link.
   */
  readonly aside?: string;
}

/** What a surface links keys through; a key it does not answer stays plain text. */
export interface KeyLinks {
  get(key: string): KeyLink | undefined;
}
