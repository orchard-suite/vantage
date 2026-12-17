/**
 * A Confluence page's body, in its document format (ADF), as Markdown, with
 * what a template page holds read out as fields (VAN-3202). Links to a page
 * of the space become `wiki:<id>`, pictures and files of the page
 * `attachment:<id>`, so the hub can point each at its own address; a link
 * to a tracker's ticket keeps its URL, and its key is listed.
 */
import type { TicketValue } from '../../trackers/ticket.ts';

export interface AdfNode {
  readonly type: string;
  readonly text?: string;
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly content?: readonly AdfNode[];
  readonly marks?: readonly { readonly type: string; readonly attrs?: Readonly<Record<string, unknown>> }[];
}

/** What the reader knows of the space while it reads a page. */
export interface AdfLinks {
  /** The page of the space a URL opens, if it opens one. */
  page(url: string): string | undefined;
  /** A page of the space's title, by its id. */
  title(id: string): string | undefined;
  /** The page's own file a media node names by its file id. */
  file(fileId: string): { readonly id: string; readonly name: string } | undefined;
}

export interface AdfRead {
  readonly body: string;
  readonly fields: Record<string, TicketValue>;
  readonly keys: string[];
}

/** A tracker key as people write one: SHOP-7. */
const KEY = /\b[A-Z][A-Z0-9]{1,9}-\d{1,9}\b/g;
/** A tracker's ticket page: …/browse/SHOP-7. */
const BROWSE = /\/browse\/([A-Z][A-Z0-9]{1,9}-\d{1,9})\b/;

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** A day from a date node's timestamp, in milliseconds as text. */
function dayOf(ts: unknown): string {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? new Date(n).toISOString().slice(0, 10) : '';
}

class Reader {
  readonly keys = new Set<string>();
  constructor(private readonly links: AdfLinks) {}

  href(url: string): string {
    const page = this.links.page(url);
    if (page) return `wiki:${page}`;
    const key = BROWSE.exec(url)?.[1];
    if (key) this.keys.add(key);
    return url;
  }

  text(n: AdfNode, cell: boolean): string {
    let t = (n.text ?? '').replace(/\n/g, cell ? '<br>' : '\n');
    for (const k of t.matchAll(KEY)) this.keys.add(k[0]);
    if (cell) t = t.replace(/\|/g, '\\|');
    const marks = n.marks ?? [];
    if (marks.some((m) => m.type === 'code')) t = `\`${t}\``;
    if (marks.some((m) => m.type === 'strong')) t = `**${t}**`;
    if (marks.some((m) => m.type === 'em')) t = `_${t}_`;
    if (marks.some((m) => m.type === 'strike')) t = `~~${t}~~`;
    const link = marks.find((m) => m.type === 'link');
    if (link) t = `[${t}](${this.href(str(link.attrs?.['href']))})`;
    return t;
  }

  media(n: AdfNode): string {
    const a = n.attrs ?? {};
    // A picture's words end at a bracket and its address at a space, so neither is left to break it.
    const alt = str(a['alt']).replace(/\s+/g, ' ').replace(/\[/g, '(').replace(/\]/g, ')');
    if (a['type'] === 'external') return `![${alt}](${str(a['url']).replace(/ /g, '%20')})`;
    const f = this.links.file(str(a['id']));
    return f ? `![${alt || f.name.replace(/\[/g, '(').replace(/\]/g, ')')}](attachment:${f.id})` : alt;
  }

  macro(n: AdfNode, cell: boolean): string {
    const a = n.attrs ?? {};
    const key = str(a['extensionKey']);
    const params = (a['parameters'] as { macroParams?: Record<string, { value?: unknown }> } | undefined)?.macroParams ?? {};
    if (key === 'jira') {
      const issue = str(params['key']?.value);
      if (issue) {
        this.keys.add(issue);
        return issue;
      }
    }
    if (n.content?.length) return this.blocks(n.content, cell);
    // The tree carries a page's children and its order; a macro that only draws them adds nothing.
    if (['children', 'toc', 'pagetree'].includes(key)) return '';
    return `_A Confluence ${key || 'macro'} is not carried here._`;
  }

  inline(nodes: readonly AdfNode[] | undefined, cell = false): string {
    return (nodes ?? []).map((n) => this.node(n, 0, cell)).join('');
  }

  list(n: AdfNode, depth: number, cell: boolean): string {
    const lines = (n.content ?? []).map((li, i) => {
      const lead = n.type === 'orderedList' ? `${i + 1}.` : n.type === 'taskList' ? `- [${li.attrs?.['state'] === 'DONE' ? 'x' : ' '}]` : '-';
      const inner = li.type === 'taskItem' || li.type === 'decisionItem' ? this.inline(li.content, cell) : (li.content ?? []).map((c) => (c.type.endsWith('List') ? `\n${this.list(c, depth + 1, cell)}` : this.block(c, cell))).join('').trim();
      return `${'  '.repeat(depth)}${lead} ${inner}`;
    });
    return lines.join('\n');
  }

  table(n: AdfNode): string {
    const rows = (n.content ?? []).map((r) => (r.content ?? []).map((c) => this.blocks(c.content ?? [], true).replace(/\n+/g, '<br>').trim()));
    if (!rows.length) return '';
    const width = Math.max(...rows.map((r) => r.length));
    const pad = (r: string[]): string => `| ${[...r, ...Array(width - r.length).fill('')].join(' | ')} |`;
    return [pad(rows[0]!), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(pad)].join('\n');
  }

  node(n: AdfNode, depth: number, cell: boolean): string {
    switch (n.type) {
      case 'text':
        return this.text(n, cell);
      case 'hardBreak':
        return cell ? '<br>' : '  \n';
      case 'mention':
        return str(n.attrs?.['text']) || '@someone';
      case 'emoji':
        return str(n.attrs?.['text']) || str(n.attrs?.['shortName']);
      case 'date':
        return dayOf(n.attrs?.['timestamp']);
      case 'status':
        return str(n.attrs?.['text']);
      case 'inlineCard':
      case 'blockCard':
      case 'embedCard': {
        const url = str(n.attrs?.['url']);
        if (!url) return '';
        const to = this.href(url);
        const page = to.startsWith('wiki:') ? this.links.title(to.slice(5)) : undefined;
        return `[${page ?? BROWSE.exec(url)?.[1] ?? url}](${to})`;
      }
      case 'media':
        return this.media(n);
      case 'mediaInline': {
        const f = this.links.file(str(n.attrs?.['id']));
        return f ? `[${f.name.replace(/\[/g, '(').replace(/\]/g, ')')}](attachment:${f.id})` : '';
      }
      case 'extension':
      case 'inlineExtension':
      case 'bodiedExtension':
        return this.macro(n, cell);
      case 'placeholder':
        return '';
      default:
        return n.content ? this.blocks(n.content, cell) : '';
    }
  }

  block(n: AdfNode, cell: boolean): string {
    switch (n.type) {
      case 'paragraph':
        return this.inline(n.content, cell);
      case 'heading':
        return `${'#'.repeat(Math.min(6, Math.max(1, Number(n.attrs?.['level'] ?? 1))))} ${this.inline(n.content)}`;
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
      case 'decisionList':
        return this.list(n, 0, cell);
      case 'codeBlock': {
        const code = (n.content ?? []).map((c) => c.text ?? '').join('');
        // The fence is longer than any run of backticks the code holds, so no line of it closes the block early and swallows the page after it.
        const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)));
        return `${fence}${str(n.attrs?.['language'])}\n${code}\n${fence}`;
      }
      case 'blockquote':
      case 'panel':
        return this.blocks(n.content ?? [], cell)
          .split('\n')
          .map((l) => `> ${l}`.trimEnd())
          .join('\n');
      case 'rule':
        return '---';
      case 'table':
        return this.table(n);
      case 'expand':
      case 'nestedExpand': {
        const title = str(n.attrs?.['title']);
        return `${title ? `**${title}**\n\n` : ''}${this.blocks(n.content ?? [], cell)}`;
      }
      case 'mediaSingle':
      case 'mediaGroup':
        return (n.content ?? []).filter((c) => c.type === 'media').map((c) => this.media(c)).join('\n\n');
      default:
        return this.node(n, 0, cell);
    }
  }

  blocks(nodes: readonly AdfNode[], cell = false): string {
    return nodes
      .map((b) => this.block(b, cell))
      .filter((s) => s.trim().length)
      .join(cell ? '\n' : '\n\n');
  }
}

/** What a node says as plain words: no heading marks, no bold, no link, one line. */
function plain(n: AdfNode): string {
  switch (n.type) {
    case 'text':
      return n.text ?? '';
    case 'hardBreak':
      return ' ';
    case 'mention':
    case 'emoji':
    case 'status':
      return str(n.attrs?.['text']);
    case 'date':
      return dayOf(n.attrs?.['timestamp']);
    default:
      return (n.content ?? []).map(plain).join(n.content?.some((c) => c.type === 'text') ? '' : ' ');
  }
}

/** A heading's or a cell's plain words as a field's name: one line, without a closing colon. */
const nameOf = (nodes: readonly AdfNode[] | undefined): string =>
  (nodes ?? [])
    .map(plain)
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/:\s*$/, '')
    .trim();

/** A cell's blocks, less the empty paragraphs an editor leaves. */
const filled = (cell: AdfNode): AdfNode[] => (cell.content ?? []).filter((b) => !(b.type === 'paragraph' && !plain(b).trim()));

/** A cell that names rather than holds: a header cell, or one whose only words are a heading or bold. */
function naming(cell: AdfNode | undefined): boolean {
  if (!cell) return false;
  if (cell.type === 'tableHeader') return true;
  const blocks = filled(cell);
  if (blocks.length !== 1) return false;
  if (blocks[0]!.type === 'heading') return true;
  const words = (blocks[0]!.type === 'paragraph' ? (blocks[0]!.content ?? []) : []).filter((n) => !(n.type === 'text' && !n.text?.trim()));
  return words.length > 0 && words.every((n) => n.type === 'text' && n.marks?.some((m) => m.type === 'strong'));
}

/** The blocks of a page in reading order, with layouts, expands, and macros that hold content opened up. */
function flat(nodes: readonly AdfNode[]): AdfNode[] {
  return nodes.flatMap((n) => (['layoutSection', 'layoutColumn', 'bodiedExtension', 'expand', 'nestedExpand'].includes(n.type) ? flat(n.content ?? []) : [n]));
}

/** What one cell holds, typed: a date, a status, the people it mentions, or its text. */
function cellValue(r: Reader, cell: AdfNode): TicketValue | undefined {
  const inline = (cell.content ?? []).flatMap((p) => (p.type === 'paragraph' ? (p.content ?? []) : [p])).filter((n) => !(n.type === 'text' && !n.text?.trim()));
  if (inline.length === 1 && inline[0]!.type === 'date') {
    const date = dayOf(inline[0]!.attrs?.['timestamp']);
    if (date) return { type: 'date', date };
  }
  if (inline.length === 1 && inline[0]!.type === 'status') return { type: 'choice', values: [str(inline[0]!.attrs?.['text'])] };
  if (inline.length && inline.every((n) => n.type === 'mention')) return { type: 'people', people: inline.map((m) => ({ login: str(m.attrs?.['id']), name: str(m.attrs?.['text']).replace(/^@/, '') })) };
  // A value set as a heading is its words, as a name is.
  const blocks = filled(cell);
  const value = (blocks.length === 1 && blocks[0]!.type === 'heading' ? nameOf(blocks[0]!.content) : r.blocks(cell.content ?? [])).trim();
  return value ? { type: 'text', value } : undefined;
}

/**
 * The fields a table holds: each row of two cells, or each column of a table with one row under its heading row. A
 * two-column table's first row of header cells is its heading row (Field, Details), never a field of its own.
 */
function tableFields(r: Reader, table: AdfNode, out: Record<string, TicketValue>): void {
  const rows = (table.content ?? []).map((row) => row.content ?? []);
  const heading = rows.length > 1 && rows[0]!.every((c) => c.type === 'tableHeader');
  // A heading row over rows that start with no name is a list of things, one per row: it holds no field but one row's.
  const headed = heading && !naming(rows[1]![0]);
  if (headed && rows.length > 2) return;
  const put = (name: string, v: TicketValue | undefined): void => {
    if (name && v && !(name in out)) out[name] = v;
  };
  if (!headed && rows.length && rows.every((row) => row.length === 2)) {
    for (const [k, v] of rows.slice(heading ? 1 : 0)) put(nameOf(k!.content), cellValue(r, v!));
  } else if (rows.length === 2 && rows[0]!.length === rows[1]!.length) {
    rows[0]!.forEach((k, i) => put(nameOf(k.content), cellValue(r, rows[1]![i]!)));
  }
}

/** Reads a page's body: its Markdown, its fields, and every tracker key it names. */
export function readAdf(doc: unknown, links: AdfLinks): AdfRead {
  const root = doc && typeof doc === 'object' ? (doc as AdfNode) : { type: 'doc', content: [] };
  const r = new Reader(links);
  const body = r.blocks(root.content ?? []);
  const fields: Record<string, TicketValue> = {};
  const seq = flat(root.content ?? []);
  seq.forEach((b, i) => {
    if (b.type === 'table') tableFields(r, b, fields);
    if (b.type !== 'heading') return;
    const level = Number(b.attrs?.['level'] ?? 1);
    const end = seq.findIndex((x, j) => j > i && x.type === 'heading' && Number(x.attrs?.['level'] ?? 1) <= level);
    const value = r.blocks(seq.slice(i + 1, end < 0 ? undefined : end)).trim();
    const name = nameOf(b.content);
    if (name && value && !(name in fields)) fields[name] = { type: 'text', value };
  });
  return { body, fields, keys: [...r.keys].sort() };
}
