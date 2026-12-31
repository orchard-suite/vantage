/**
 * The page editor's document as Markdown (VAN-3046), the same text an agent
 * patches. A block nobody changed is written back as the lines it was read
 * from. A changed one is written as a person would write it: a character is
 * escaped only when the page would read differently without it, which is
 * found by reading the words back.
 */
import { ANCHOR, readPage, type Mark, type Page, type Shape } from './read.ts';

/** The editor's document as Markdown, and whether reading it back gives the same page. */
export interface Written {
  readonly markdown: string;
  readonly exact: boolean;
}

/** Writes the page. `blocks` are the editor's top blocks; each names the block it was read as in its `at`. */
export function writePage(blocks: readonly Shape[], read: Page): Written {
  const was = read.blocks.map((b) => key(b.shape));
  let out = '';
  let prior: { at: number | undefined; same: boolean; shape: Shape; source: string } | undefined;
  for (const shape of blocks) {
    const now = tidy([shape]);
    if (!now.length) continue;
    const at = typeof shape.attrs?.['at'] === 'number' ? shape.attrs['at'] : undefined;
    const old = at === undefined ? undefined : read.blocks[at];
    const same = old !== undefined && JSON.stringify(now) === was[at!];
    const source: string = same ? old.source : blockText(now[0]!, now.length > 1 || now[0]!.type === 'kept' ? shape : undefined, prior);
    // Two blocks that stood next to each other keep what stood between them, unless a changed one could now run into its neighbor.
    const asWas = old !== undefined && prior?.at === at! - 1 && ((same && prior.same) || old.before.split('\n').length > 2 || prior.shape.type === 'heading');
    out += prior ? (asWas ? old.before : '\n\n') : at === 0 ? old!.before : '';
    out += source;
    prior = { at, same, shape: now[now.length - 1]!, source };
  }
  const markdown = out + (prior && prior.at === read.blocks.length - 1 ? read.tail || '\n' : out ? '\n' : '');
  const back = tidy(readPage(markdown).blocks.map((b) => b.shape));
  return { markdown, exact: JSON.stringify(back) === JSON.stringify(tidy(blocks)) };
}

const key = (shape: Shape): string => JSON.stringify(tidy([shape]));

/* ---- What two shapes must share to be the same page ---- */

/** Blocks with only what Markdown can say: no empty paragraph, no mark on a space at its edge, no attribute of the editor's own. */
export function tidy(blocks: readonly Shape[]): Shape[] {
  return blocks.flatMap((b): Shape[] => {
    if (b.type === 'kept') {
      const source = String(b.attrs?.['source'] ?? '').trim();
      const inside = readPage(source).blocks;
      return inside.length === 1 && inside[0]!.shape.type === 'kept' ? [{ type: 'kept', attrs: { source } }] : tidy(inside.map((x) => x.shape));
    }
    if (b.type === 'horizontalRule') return [{ type: b.type }];
    if (b.type === 'codeBlock') return [{ type: b.type, attrs: { language: String(b.attrs?.['language'] ?? '').trim() }, content: textOf(b) ? [{ type: 'text', text: textOf(b) }] : [] }];
    if (b.type === 'paragraph' || b.type === 'heading') {
      const heading = b.type === 'heading';
      let content = tidyWords(b.content ?? [], heading);
      let anchor = b.attrs?.['anchor'] ?? null;
      const last = content[content.length - 1];
      const typed = heading && !anchor && last?.text !== undefined && !last.marks ? ANCHOR.exec(last.text) : null;
      if (typed) {
        anchor = typed[1]!;
        content = tidyWords([...content.slice(0, -1), { type: 'text', text: last!.text!.slice(0, typed.index) }], true);
      }
      return content.length ? [{ type: b.type, ...(heading ? { attrs: { level: b.attrs?.['level'], anchor } } : {}), content }] : [];
    }
    const content = tidy(b.content ?? []);
    if (!content.length) return [];
    if (b.type === 'orderedList') return [{ type: b.type, attrs: { start: Number(b.attrs?.['start'] ?? 1) }, content }];
    return [{ type: b.type, content }];
  });
}

const textOf = (b: Shape): string => (b.content ?? []).map((c) => c.text ?? (c.type === 'text' ? '' : '\n')).join('');

interface Unit {
  /** One character, or an atom. */
  readonly it: string | Shape;
  marks: Mark[];
}

const markKey = (m: Mark): string => (m.type === 'link' ? `link ${String(m.attrs?.['href'])} ${String(m.attrs?.['title'] ?? '')}` : m.type);
const has = (u: Unit | undefined, k: string): boolean => !!u && u.marks.some((m) => markKey(m) === k);
/** An address with its odd characters as percent signs, however it was typed. */
function address(to: string): string {
  try {
    return encodeURI(decodeURI(to));
  } catch {
    return to;
  }
}
const isBreak = (u: Unit): boolean => typeof u.it !== 'string' && (u.it.type === 'softBreak' || u.it.type === 'hardBreak');
const kindOf = (u: Unit | undefined): string | undefined => (u && isBreak(u) ? (u.it as Shape).type : undefined);
const isSpace = (u: Unit | undefined): boolean => !!u && (typeof u.it === 'string' ? /[ \t\n]/.test(u.it) : isBreak(u)) && !has(u, 'code');
const ORDER = ['link', 'bold', 'italic', 'strike', 'code'];

function tidyWords(content: readonly Shape[], oneLine: boolean): Shape[] {
  let units: Unit[] = content.flatMap((c): Unit[] => {
    const marks = (c.marks ?? []).filter((m) => ORDER.includes(m.type)).map((m): Mark => (m.type === 'link' ? { type: 'link', attrs: { href: address(String(m.attrs?.['href'] ?? '')), title: m.attrs?.['title'] ?? null } } : { type: m.type }));
    if (c.text !== undefined) return [...c.text].map((it) => ({ it, marks: [...marks] }));
    if (oneLine && c.type !== 'mention' && c.type !== 'picture') return [{ it: ' ', marks }];
    return [{ it: { type: c.type, ...(c.type === 'mention' || c.type === 'picture' ? { attrs: attrsOf(c) } : {}) }, marks: [...marks] }];
  });
  // The page trims a line's edges, and a mark never starts or ends on a space.
  const nextToBreak = (i: number, step: 1 | -1): boolean => {
    let n = i;
    while (isSpace(units[n]) && !kindOf(units[n])) n += step;
    return kindOf(units[n]) !== undefined;
  };
  units = units.filter((u, i) => !(isSpace(u) && !isBreak(u) && (nextToBreak(i, 1) || nextToBreak(i, -1))));
  // One line's end is one break: a line with nothing on it would end the paragraph.
  units = units.filter((u, i) => !(kindOf(u) === 'softBreak' && (kindOf(units[i + 1]) === 'hardBreak' || kindOf(units[i - 1]) !== undefined)));
  while (isSpace(units[0])) units.shift();
  while (isSpace(units[units.length - 1])) units.pop();
  for (const type of ['link', 'bold', 'italic', 'strike'])
    for (let i = 0; i < units.length; i++) {
      const m = units[i]!.marks.find((x) => x.type === type);
      if (!m) continue;
      const k = markKey(m);
      let end = i;
      while (has(units[end + 1], k)) end++;
      const strip = (u: Unit): void => void (u.marks = u.marks.filter((x) => markKey(x) !== k));
      for (let a = i; a <= end && isSpace(units[a]); a++) strip(units[a]!);
      for (let z = end; z >= i && isSpace(units[z]); z--) strip(units[z]!);
      i = end;
    }
  const out: Shape[] = [];
  for (const u of units) {
    const marks = u.marks.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
    const last = out[out.length - 1];
    if (typeof u.it !== 'string') out.push({ ...u.it, ...(marks.length ? { marks } : {}) });
    else if (last?.text !== undefined && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) out[out.length - 1] = { ...last, text: last.text + u.it };
    else out.push({ type: 'text', text: u.it, ...(marks.length ? { marks } : {}) });
  }
  return out;
}

const attrsOf = (c: Shape): Record<string, unknown> => (c.type === 'mention' ? { node: c.attrs?.['node'], text: c.attrs?.['text'] ?? '' } : { src: c.attrs?.['src'], alt: c.attrs?.['alt'] ?? '', title: c.attrs?.['title'] ?? null });

/* ---- Writing one block ---- */

/** How much of the words to escape, from none on. */
const ESCAPES: readonly Way['escape'][] = [
  (s) => s,
  (s, first) => (first ? s.replace(/^(\d+)([.)])/, '$1\\$2').replace(/^([#>+\-=|:~`*_])/, '\\$1') : s),
  (s, first) => ESCAPES[1]!(s.replace(/([\\`*_[\]<~|])/g, '\\$1').replace(/&(?=[#\w]+;)/g, '\\&'), first && !/^[\\`*_[\]<~|]/.test(s)),
  (s) => s.replace(/([!-/:-@[-`{-~])/g, '\\$1'),
];

/** The ways to write a line, plainest first. A mark that would not close where it stands is guarded, and italics take the other sign. */
const WAYS: readonly Way[] = [
  ...ESCAPES.map((escape) => ({ escape, guard: false, italic: '*' })),
  ...['*', '_'].flatMap((italic) => ESCAPES.slice(1).map((escape) => ({ escape, guard: true, italic }))),
];

interface Way {
  readonly escape: (line: string, first: boolean) => string;
  /** Markdown will not close a mark between a sign and a letter: the letter is written by its number. */
  readonly guard: boolean;
  readonly italic: string;
}

/** A block's Markdown. A list beside another of its kind takes the other marker, or the two would read as one. */
function blockText(b: Shape, raw: Shape | undefined, prior?: { readonly shape: Shape; readonly source: string }): string {
  if (raw?.type === 'kept') return String(raw.attrs?.['source'] ?? '').trim();
  switch (b.type) {
    case 'horizontalRule':
      return '---';
    case 'codeBlock': {
      const text = textOf(b);
      const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
      return `${fence}${String(b.attrs?.['language'] ?? '')}\n${text ? `${text}\n` : ''}${fence}`;
    }
    case 'paragraph':
    case 'heading':
      return leaf(b);
    case 'blockquote':
      return blocksText(b.content ?? [], '\n\n').split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
    default:
      return listText(b, prior && prior.shape.type === b.type ? prior.source : undefined);
  }
}

function blocksText(blocks: readonly Shape[], between: string): string {
  let prior: { shape: Shape; source: string } | undefined;
  return blocks.map((b, i) => {
    // Inside another block a rule takes the sign no list and no heading is written with.
    const source = b.type === 'horizontalRule' ? '___' : blockText(b, b, prior);
    // Two paragraphs side by side always stand apart, and so do two lists.
    const apart = prior && (prior.shape.type === b.type || (b.type === 'orderedList' && b.attrs?.['start'] !== 1)) ? '\n\n' : between;
    prior = { shape: b, source };
    return `${i ? apart : ''}${source}`;
  }).join('');
}

function listText(b: Shape, beside: string | undefined): string {
  const ordered = b.type === 'orderedList';
  const own = String(b.attrs?.['marker'] ?? '') || (ordered ? '.' : '-');
  const taken = beside === undefined ? undefined : ordered ? /^\s*\d+([.)])/.exec(beside)?.[1] : beside.trimStart()[0];
  const marker = own !== taken ? own : ordered ? (own === '.' ? ')' : '.') : own === '-' ? '*' : '-';
  const items = b.content ?? [];
  const start = Number(b.attrs?.['start'] ?? 1);
  return items.map((item, i) => {
    const head = ordered ? `${start + i}${marker} ` : `${marker} `;
    return blocksText(item.content ?? [], item.attrs?.['apart'] ? '\n\n' : '\n').split('\n').map((l, n) => (n === 0 ? head + l : l ? ' '.repeat(head.length) + l : '')).join('\n');
  }).join(b.attrs?.['apart'] ? '\n\n' : '\n');
}

/** A paragraph or a heading, escaped as little as reads back the same. */
function leaf(b: Shape): string {
  const want = JSON.stringify(tidy([b]));
  let text = '';
  for (const way of WAYS) {
    const line = wordsText(b.content ?? [], way, b.type === 'paragraph');
    const anchor = b.attrs?.['anchor'];
    text = b.type === 'heading' ? `${'#'.repeat(Number(b.attrs?.['level'] ?? 2))} ${line}${anchor ? ` {#${String(anchor)}}` : ''}` : line;
    if (JSON.stringify(tidy(readPage(text).blocks.map((x) => x.shape))) === want) return text;
  }
  return text;
}

const PUNCTUATION = /[\p{P}\p{S}]/u;
const numbered = (ch: string): string => `&#${ch.codePointAt(0)!};`;

function wordsText(content: readonly Shape[], way: Way, lineStart: boolean): string {
  const SIGN: Readonly<Record<string, string>> = { bold: '**', italic: way.italic, strike: '~~' };
  const signs = (c: Shape | undefined): string => (c?.marks ?? []).filter((m) => m.type in SIGN).map((m) => m.type).join(' ');
  /** The words, with the letter that touches a mark's sign written by its number. */
  const plain = (c: Shape, i: number): string => {
    const all = [...(c.text ?? '')];
    const escaped = (): string => way.escape(all.join(''), first && !(c.marks ?? []).length);
    if (!way.guard) return escaped();
    const beside = (n: Shape | undefined): boolean => n !== undefined && n.type !== 'softBreak' && n.type !== 'hardBreak' && signs(n) !== signs(c);
    const loose = (ch: string | undefined): boolean => ch !== undefined && !/\s/.test(ch) && !PUNCTUATION.test(ch);
    const head = beside(content[i - 1]) && loose(all[0]) ? numbered(all.shift()!) : '';
    const tail = beside(content[i + 1]) && loose(all[all.length - 1]) ? numbered(all.pop()!) : '';
    if (head) first = false;
    return head + escaped() + tail;
  };
  let out = '';
  let first = lineStart;
  const open: Mark[] = [];
  const close = (m: Mark): string => (m.type === 'link' ? `](${destination(m)})` : SIGN[m.type]!);
  const lasts = (from: number, m: Mark): number => {
    let n = from;
    while (n < content.length && (content[n]!.marks ?? []).some((x) => markKey(x) === markKey(m))) n++;
    return n;
  };
  content.forEach((c, i) => {
    const marks = (c.marks ?? []).filter((m) => m.type !== 'code');
    const stays = open.findIndex((m) => !marks.some((x) => markKey(x) === markKey(m)));
    if (stays >= 0) while (open.length > stays) out += close(open.pop()!);
    // What lasts longest opens first, so a mark that ends sooner sits inside it.
    const fresh = marks.filter((m) => !open.some((x) => markKey(x) === markKey(m))).sort((a, z) => lasts(i, z) - lasts(i, a));
    for (const m of fresh) {
      out += m.type === 'link' ? '[' : SIGN[m.type]!;
      open.push(m);
    }
    if (c.type === 'softBreak' || c.type === 'hardBreak') {
      out += c.type === 'softBreak' ? '\n' : '\\\n';
      first = true;
      return;
    }
    if (c.type === 'mention') out += `[[${String(c.attrs?.['node'])}${c.attrs?.['text'] ? `|${String(c.attrs['text'])}` : ''}]]`;
    else if (c.type === 'picture') out += `![${String(c.attrs?.['alt'] ?? '')}](${destination(c)})`;
    else if ((c.marks ?? []).some((m) => m.type === 'code')) out += codeText(c.text ?? '');
    else out += plain(c, i);
    first = false;
  });
  while (open.length) out += close(open.pop()!);
  return out;
}

/** Inline code, in enough backticks to hold the ones in it. */
function codeText(text: string): string {
  const ticks = '`'.repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  const pad = /^`|`$|^ .* $/.test(text) ? ' ' : '';
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

/** Where a link or a picture points, as it is written: Vantage's own names in the words an author types, not percent signs. */
function destination(m: Mark | Shape): string {
  const to = String(m.attrs?.[m.type === 'picture' ? 'src' : 'href'] ?? '');
  let plain = to;
  try {
    if (/^(node|view|decision|item|term):/i.test(to)) plain = decodeURIComponent(to);
  } catch {
    // Not percent signs of ours: written as it is.
  }
  if (/[\s()<]/.test(plain)) plain = `<${to.replace(/\s/g, '%20').replace(/</g, '%3C').replace(/>/g, '%3E')}>`;
  const title = m.attrs?.['title'];
  return `${plain}${title ? ` "${String(title).replace(/(["\\])/g, '\\$1')}"` : ''}`;
}

/** The first top block whose words cannot be written so they read back the same: bold and italic that cross with no space between. */
export function stuckBlock(blocks: readonly Shape[]): number | undefined {
  const i = blocks.findIndex((b) => !writePage([b], { blocks: [], tail: '' }).exact);
  return i < 0 ? undefined : i;
}
