/**
 * The HTML the page renderer writes, as a tree: what a copy of a page in
 * another form (a Word file, a public site's Markdown) is written from. It
 * reads only that HTML: tags that close, every attribute in quotes, and no
 * script.
 */
import { unescapeXml } from './ooxml.ts';

export interface El {
  readonly tag: string;
  readonly at: Readonly<Record<string, string>>;
  readonly kids: (El | string)[];
  /** The element as it was written: what a drawn picture is read from. */
  raw: string;
}

const VOID = new Set(['br', 'hr', 'img']);
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>/g;
const named = (s: string): string => unescapeXml(s.replace(/&nbsp;/g, ' '));

/** The page's HTML as a tree; a drawn picture stays whole. */
export function pageTree(html: string): El {
  const root: El = { tag: '', at: {}, kids: [], raw: '' };
  const open: { el: El; start: number }[] = [{ el: root, start: 0 }];
  let from = 0;
  const say = (to: number): void => void (to > from && open.at(-1)!.el.kids.push(named(html.slice(from, to))));
  TAG.lastIndex = 0;
  for (let m = TAG.exec(html); m; m = TAG.exec(html)) {
    say(m.index);
    from = TAG.lastIndex;
    const tag = m[2]!.toLowerCase();
    if (m[1]) {
      const at = open.findLastIndex((o) => o.el.tag === tag);
      if (at > 0) for (const o of open.splice(at)) o.el.raw = html.slice(o.start, from);
      continue;
    }
    const el: El = { tag, at: Object.fromEntries([...m[3]!.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)].map((a) => [a[1]!, named(a[2] ?? '')])), kids: [], raw: m[0] };
    open.at(-1)!.el.kids.push(el);
    if (tag === 'svg') {
      // A picture's own marks are not the page's.
      let depth = 1;
      const ends = /<(\/?)svg(?=[\s>])[^>]*?(\/?)>/g;
      ends.lastIndex = from;
      for (let e = ends.exec(html); e && depth > 0; e = depth > 0 ? ends.exec(html) : null) {
        if (!e[2]) depth += e[1] ? -1 : 1;
        if (depth === 0) from = TAG.lastIndex = ends.lastIndex;
      }
      el.raw = html.slice(m.index, from);
    } else if (!VOID.has(tag) && !m[4]) open.push({ el, start: m.index });
  }
  say(html.length);
  return root;
}
