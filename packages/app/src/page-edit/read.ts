/**
 * A page's Markdown as the blocks the page editor shows (VAN-3046). Each
 * block keeps its own lines beside its shape, so a save writes back every
 * block a person left alone exactly as it was. A block the editor has no
 * shape for (a table, a picture, a prompt, a restricted block, a link's
 * definition) is kept as its Markdown.
 */
import { docTokens } from '../../../render/src/doc.ts';

type Token = ReturnType<typeof docTokens>[number];

export interface Mark {
  readonly type: string;
  readonly attrs?: Readonly<Record<string, unknown>> | undefined;
}

/** One node of the editor's document, as its JSON. */
export interface Shape {
  readonly type: string;
  readonly attrs?: Readonly<Record<string, unknown>> | undefined;
  readonly content?: readonly Shape[] | undefined;
  readonly marks?: readonly Mark[] | undefined;
  readonly text?: string | undefined;
}

export interface Block {
  readonly shape: Shape;
  /** The block's own lines. */
  readonly source: string;
  /** What stands between it and the block before it. */
  readonly before: string;
}

export interface Page {
  readonly blocks: readonly Block[];
  /** What follows the last block. */
  readonly tail: string;
}

/** A heading's own anchor, written after its words. */
export const ANCHOR = /\s*\{#([A-Za-z0-9][A-Za-z0-9_.:-]*)\}\s*$/;
/** A code block another part of the page is read from: its words are not a page's prose. */
const OWN_FENCE = /^(quiz|prompt)\b/;

/** A thing the editor has no shape for. */
class NoShape extends Error {}

export const kept = (source: string): Shape => ({ type: 'kept', attrs: { source } });

/** Reads a page into its blocks. */
export function readPage(markdown: string): Page {
  const tokens = docTokens(markdown);
  const lines = markdown.split('\n');
  const at = (from: number, to: number): string => lines.slice(from, to).join('\n');
  const blocks: Block[] = [];
  let done = 0;
  let before = '';
  const blank = (n: number): boolean => (lines[n] ?? '').trim() === '';
  const push = (from: number, to: number, shape: (source: string) => Shape): void => {
    const source = at(from, to);
    blocks.push({ shape: shape(source), source, before });
    before = '';
    done = to;
  };
  /** The lines between two blocks: blank ones are a gap, and words no block was made of are kept as they are. */
  const gap = (until: number): void => {
    const start = done;
    let from = start;
    while (from < until && blank(from)) from++;
    if (from < until) {
      let to = until;
      while (blank(to - 1)) to--;
      before = joint(lines, start, from, blocks.length > 0);
      push(from, to, kept);
      return gap(until);
    }
    before = joint(lines, start, until, blocks.length > 0);
  };
  for (let i = 0; i < tokens.length; ) {
    const open = tokens[i]!;
    const end = closeOf(tokens, i);
    const [from, last] = open.map ?? [done, done];
    let to = last;
    while (to > from + 1 && blank(to - 1)) to--;
    // A restricted block's own closing line belongs to it.
    if (open.type === 'restricted_open' && /^\s*:::\s*$/.test(lines[last] ?? '')) to = last + 1;
    gap(from);
    const run = tokens.slice(i, end + 1);
    push(from, to, (source) => shapeOf(run, lines) ?? kept(source));
    i = end + 1;
  }
  gap(lines.length);
  return { blocks, tail: before };
}

/** The break before a block: the end of the line above it, and the blank lines between. */
function joint(lines: readonly string[], from: number, to: number, after: boolean): string {
  const blanks = lines.slice(from, to);
  return after ? `\n${blanks.map((l) => `${l}\n`).join('')}`.slice(0, to === lines.length ? -1 : undefined) : blanks.map((l) => `${l}\n`).join('');
}

/** The index of the token that closes the one at `i`. */
function closeOf(tokens: readonly Token[], i: number): number {
  if (tokens[i]!.nesting !== 1) return i;
  const level = tokens[i]!.level;
  for (let j = i + 1; j < tokens.length; j++) if (tokens[j]!.nesting === -1 && tokens[j]!.level === level) return j;
  return tokens.length - 1;
}

/** One whole block's shape, or none when some part of it has none. */
function shapeOf(run: readonly Token[], lines: readonly string[]): Shape | undefined {
  // A picture alone on its line is drawn as a figure.
  if (run[0]!.type === 'paragraph_open' && run[1]?.children?.length === 1 && run[1].children[0]!.type === 'image') return undefined;
  try {
    return blockShapes(run, lines)[0];
  } catch (err) {
    if (err instanceof NoShape) return undefined;
    throw err;
  }
}

function blockShapes(tokens: readonly Token[], lines: readonly string[]): Shape[] {
  const out: Shape[] = [];
  for (let i = 0; i < tokens.length; ) {
    const end = closeOf(tokens, i);
    out.push(blockShape(tokens[i]!, tokens.slice(i + 1, end), lines));
    i = end + 1;
  }
  return out;
}

const EMPTY: Shape = { type: 'paragraph' };

/** Whether a blank line stands before any of these but the first: they are written apart. */
const apart = (open: Token, inside: readonly Token[], lines: readonly string[]): boolean => inside.filter((t) => t.level === open.level + 1 && t.map && t.nesting >= 0).some((t, n) => n > 0 && (lines[t.map![0] - 1] ?? '').trim() === '');

function blockShape(open: Token, inside: readonly Token[], lines: readonly string[]): Shape {
  switch (open.type) {
    case 'paragraph_open':
      return { type: 'paragraph', content: words(inside[0]) };
    case 'heading_open': {
      const anchor = ANCHOR.exec(inside[0]?.content ?? '')?.[1];
      return { type: 'heading', attrs: { level: Number(open.tag.slice(1)), anchor: anchor ?? null }, content: words(inside[0]) };
    }
    case 'bullet_list_open':
    case 'ordered_list_open': {
      const ordered = open.type === 'ordered_list_open';
      return { type: ordered ? 'orderedList' : 'bulletList', attrs: { marker: open.markup, apart: apart(open, inside, lines), ...(ordered ? { start: Number(open.attrGet('start') ?? 1) } : {}) }, content: blockShapes(inside, lines) };
    }
    case 'list_item_open': {
      const content = blockShapes(inside, lines);
      return { type: 'listItem', attrs: { apart: apart(open, inside, lines) }, content: content[0]?.type === 'paragraph' ? content : [EMPTY, ...content] };
    }
    case 'blockquote_open': {
      const content = blockShapes(inside, lines);
      return { type: 'blockquote', content: content.length ? content : [EMPTY] };
    }
    case 'hr':
      return { type: 'horizontalRule' };
    case 'fence':
    case 'code_block': {
      const language = open.info.trim();
      if (OWN_FENCE.test(language)) throw new NoShape(language);
      const text = open.content.replace(/\n$/, '');
      return { type: 'codeBlock', attrs: { language }, ...(text ? { content: [{ type: 'text', text }] } : {}) };
    }
    default:
      throw new NoShape(open.type);
  }
}

const MARKS: Readonly<Record<string, string>> = { strong: 'bold', em: 'italic', s: 'strike' };

/** A paragraph's words with their marks. */
function words(inline: Token | undefined): Shape[] {
  const out: Shape[] = [];
  const marks: Mark[] = [];
  const add = (s: Shape, extra?: Mark): void => {
    const all = extra ? [...marks, extra] : [...marks];
    const last = out[out.length - 1];
    if (s.text !== undefined && last?.text !== undefined && JSON.stringify(last.marks ?? []) === JSON.stringify(all)) out[out.length - 1] = { ...last, text: last.text + s.text };
    else if (s.text !== '') out.push({ ...s, ...(all.length ? { marks: all } : {}) });
  };
  /** A web address written bare is words; it becomes a link where it is read. */
  let bare: string | undefined;
  for (const t of inline?.children ?? []) {
    const m = /^(strong|em|s)_(open|close)$/.exec(t.type);
    if (m) {
      if (m[2] === 'open') marks.push({ type: MARKS[m[1]!]! });
      else marks.splice(marks.findLastIndex((x) => x.type === MARKS[m[1]!]!), 1);
    } else if (t.type === 'link_open' && t.markup === 'linkify') bare = t.attrGet('href') ?? '';
    else if (t.type === 'link_open') marks.push({ type: 'link', attrs: { href: t.attrGet('href') ?? '', title: t.attrGet('title') || null } });
    else if (t.type === 'link_close') {
      if (bare !== undefined) bare = undefined;
      else marks.splice(marks.findLastIndex((x) => x.type === 'link'), 1);
    } else if (t.type === 'text' || t.type === 'keyref') add({ type: 'text', text: bare !== undefined && bare !== `http://${t.content}` ? bare : t.content });
    else if (t.type === 'code_inline') add({ type: 'text', text: t.content }, { type: 'code' });
    else if (t.type === 'softbreak') add({ type: 'softBreak' });
    else if (t.type === 'hardbreak') add({ type: 'hardBreak' });
    else if (t.type === 'noderef') add({ type: 'mention', attrs: { node: (t.meta as { node: string }).node, text: (t.meta as { text: string }).text } });
    else if (t.type === 'image') add({ type: 'picture', attrs: { src: t.attrGet('src') ?? '', alt: t.content, title: t.attrGet('title') || null } });
    else throw new NoShape(t.type);
  }
  return out;
}
