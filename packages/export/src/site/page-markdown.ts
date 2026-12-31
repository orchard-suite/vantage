/**
 * A page as the site shows it, written back as Markdown (VAN-3089 point 2).
 * It is read from the page's own HTML, never from the file its author
 * wrote, so the text can say nothing the page does not: a section withheld
 * is withheld, and a comment or a link definition the page never showed is
 * not there. `to` answers where a link goes in the text, or nothing, and
 * then the link is its words.
 */
import { anchorSlug } from '@vantage/render';
import { pageTree, type El } from '../../../office/src/page-tree.ts';

export interface PageMarkdown {
  readonly to: (href: string) => string | undefined;
  /** The name of a box the page names with no words of its own. */
  readonly nameOf: (box: string) => string | undefined;
  /** The title of a picture of this document the page shows with no caption. */
  readonly titleOf: (view: string) => string | undefined;
  /** The title the text already has: a page that opens with it says it once. */
  readonly title?: string | undefined;
  /** How far under the text's own heading the page's headings sit. */
  readonly under?: number;
}

type Kid = El | string;

const BLOCKS = new Set(['p', 'ul', 'ol', 'li', 'table', 'pre', 'blockquote', 'div', 'figure', 'figcaption', 'section', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
/** What a person presses or watches, and an agent cannot. */
const SKIP = new Set(['button', 'svg', 'video']);

const has = (e: El, cls: string): boolean => (e.at['class'] ?? '').split(' ').includes(cls);
const plain = (kids: readonly Kid[]): string => kids.map((k) => (typeof k === 'string' ? k : SKIP.has(k.tag) ? '' : plain(k.kids))).join('');
const find = (e: El, ok: (e: El) => boolean): El | undefined => {
  for (const k of e.kids) {
    if (typeof k === 'string') continue;
    const hit = ok(k) ? k : find(k, ok);
    if (hit) return hit;
  }
  return undefined;
};

/** Words with every mark Markdown would read as its own escaped, and nothing else. */
export function escaped(text: string): string {
  return text
    .replace(/\\(?=[!-/:-@[-`{-~])/g, '\\\\')
    .replace(/[`*]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/~~/g, '\\~~')
    .replace(/\[(?=\[)|\](?=\()/g, '\\$&')
    .replace(/<(?=[a-z/!?])/gi, '\\<')
    .replace(/&(?=#?\w+;)/g, '\\&');
}

/** A line of a paragraph that would open a block of its own, kept as words. */
const lineStart = (text: string): string => text.replace(/^(\s*)([#>]|[-+](?=\s|$)|-{3,}|={2,})/gm, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s|$)/gm, '$1\\$2');

/** Code marks longer than any run of them inside. */
const ticks = (text: string, least: number): string => '`'.repeat(Math.max(least, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));

export function code(text: string, language: string): string {
  const marks = ticks(text, 3);
  return `${marks}${language}\n${text.replace(/\n$/, '')}\n${marks}`;
}

/** A link, or its words where it goes nowhere. */
export function link(words: string, to: string | undefined): string {
  if (!to || !words.trim()) return words;
  return `[${words}](${to.replace(/[()\s<>]/g, (c) => encodeURIComponent(c).replace('(', '%28').replace(')', '%29'))})`;
}

/** Marks around words, outside the spaces at their ends, where Markdown reads them. */
function marked(words: string, mark: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(words)!;
  return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : words;
}

const indent = (text: string, by: string): string => text.replace(/\n(?=[^\n])/g, `\n${by}`);

/** A page's words alone, on one line: a box named with no words of its own reads as its name. */
export function pageWords(html: string, nameOf: PageMarkdown['nameOf']): string {
  const say = (kids: readonly Kid[]): string =>
    kids.map((k) => (typeof k === 'string' ? k : SKIP.has(k.tag) ? '' : BLOCKS.has(k.tag) || k.tag === 'br' ? ` ${say(k.kids)} ` : say(k.kids) || (has(k, 'v-ref') ? (nameOf(k.at['data-node'] ?? '') ?? k.at['data-node'] ?? '') : ''))).join('');
  return say(pageTree(html).kids).replace(/\s+/g, ' ').trim();
}

export function pageMarkdown(html: string, o: PageMarkdown): string {
  const inline = (kids: readonly Kid[]): string => kids.map(one).join('');
  const one = (k: Kid): string => {
    if (typeof k === 'string') return escaped(k);
    if (SKIP.has(k.tag)) return '';
    if (k.tag === 'br') return '\\\n';
    if (k.tag === 'img') {
      const src = k.at['src'] ?? '';
      // A picture attached to the page is inside the page's file, so the text says what it shows.
      return /^https?:/i.test(src) ? `!${link(escaped(k.at['alt'] || 'Picture'), src)}` : `Picture: ${escaped(k.at['alt'] || 'no words')}`;
    }
    if (k.tag === 'code') {
      const text = plain(k.kids);
      const marks = ticks(text, 1);
      const pad = /^`|`$|^ .* $/.test(text) ? ' ' : '';
      return `${marks}${pad}${text}${pad}${marks}`;
    }
    if (has(k, 'v-fig')) return figure(k.at['data-caption'] || o.titleOf(k.at['data-view'] ?? '') || '', `#${encodeURIComponent(k.at['data-view'] ?? '')}`);
    if (k.tag === 'strong' || k.tag === 'b') return marked(inline(k.kids), '**');
    if (k.tag === 'em' || k.tag === 'i') return marked(inline(k.kids), '*');
    if (k.tag === 's' || k.tag === 'del') return marked(inline(k.kids), '~~');
    if (k.tag !== 'a') return inline(k.kids);
    const words = inline(k.kids) || (has(k, 'v-ref') ? escaped(o.nameOf(k.at['data-node'] ?? '') ?? k.at['data-node'] ?? '') : '');
    const href = k.at['href'];
    const to = href === undefined ? undefined : o.to(href);
    return to !== undefined && to === plain(k.kids) ? `<${to}>` : link(words, to);
  };
  const figure = (caption: string, href: string): string => `Picture: ${link(escaped(caption || 'a view'), o.to(href))}`;

  const heading = (e: El): string => {
    const words = inline(e.kids).trim();
    const anchor = e.at['data-anchor'];
    const own = anchor !== undefined && anchor !== anchorSlug(plain(e.kids).trim()) ? ` {#${anchor}}` : '';
    return `${'#'.repeat(Math.min(6, Number(e.tag.slice(1)) + (o.under ?? 0)))} ${words}${own}`;
  };
  const cell = (e: El): string => inline(e.kids).trim().replace(/\\?\n/g, ' ').replace(/\|/g, '\\|');
  const table = (e: El): string => {
    const rows: El[] = [];
    const walk = (x: El): void => x.kids.forEach((k) => typeof k !== 'string' && (k.tag === 'tr' ? void rows.push(k) : walk(k)));
    walk(e);
    const cells = rows.map((r) => r.kids.filter((k): k is El => typeof k !== 'string'));
    const line = (c: readonly string[]): string => `| ${c.join(' | ')} |`;
    const sides = (cells[0] ?? []).map((c) => /text-align:\s*(\w+)/.exec(c.at['style'] ?? '')?.[1]);
    return [line((cells[0] ?? []).map(cell)), line(sides.map((s) => (s === 'right' ? '---:' : s === 'center' ? ':---:' : '---'))), ...cells.slice(1).map((r) => line(r.map(cell)))].join('\n');
  };
  const list = (e: El): string => {
    const items = e.kids.filter((k): k is El => typeof k !== 'string' && k.tag === 'li');
    const loose = items.some((i) => i.kids.some((k) => typeof k !== 'string' && k.tag === 'p'));
    const first = Number(e.at['start'] ?? 1);
    return items
      .map((i, n) => {
        const mark = e.tag === 'ol' ? `${first + n}. ` : '- ';
        return `${mark}${indent(flow(i.kids, loose ? '\n\n' : '\n'), ' '.repeat(mark.length))}`;
      })
      .join(loose ? '\n\n' : '\n');
  };
  const block = (e: El): string => {
    if (/^h[1-6]$/.test(e.tag)) return heading(e);
    if (e.tag === 'hr') return '---';
    if (e.tag === 'table') return table(e);
    if (e.tag === 'ul' || e.tag === 'ol') return list(e);
    if (e.tag === 'pre') return code(plain(e.kids), /language-(\S+)/.exec(find(e, (k) => k.tag === 'code')?.at['class'] ?? '')?.[1] ?? '');
    if (e.tag === 'blockquote') return flow(e.kids).replace(/^(?=.)/gm, '> ').replace(/^$/gm, '>');
    if (e.tag === 'figure') return figure(plain(find(e, (k) => k.tag === 'figcaption')?.kids ?? []).trim(), find(e, (k) => k.tag === 'a')?.at['href'] ?? '');
    if (has(e, 'v-prompt')) {
      // The words a reader would send; a blank is its name in brackets.
      const say = (k: Kid): string => (typeof k === 'string' ? k : has(k, 'v-blank') ? `[${plain(k.kids)}]` : k.kids.map(say).join(''));
      const name = find(e, (k) => has(k, 'v-prompt-t'));
      return code(find(e, (k) => has(k, 'v-prompt-w'))?.kids.map(say).join('') ?? '', `prompt${name && !has(name, 'plain') ? ` ${plain(name.kids).trim()}` : ''}`);
    }
    return flow(e.kids);
  };
  /** Blocks and the loose words between them, each a paragraph. */
  const flow = (kids: readonly Kid[], gap = '\n\n'): string => {
    const out: string[] = [];
    let loose: Kid[] = [];
    const settle = (): void => {
      const words = lineStart(inline(loose).trim());
      if (words) out.push(words);
      loose = [];
    };
    for (const k of kids) {
      if (typeof k === 'string' || !BLOCKS.has(k.tag)) {
        loose.push(k);
        continue;
      }
      settle();
      const text = block(k);
      if (text) out.push(text);
    }
    settle();
    return out.join(gap);
  };

  const kids = pageTree(html).kids.filter((k) => typeof k !== 'string' || k.trim());
  const lead = kids[0];
  const same = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();
  const repeats = o.title !== undefined && lead !== undefined && typeof lead !== 'string' && lead.tag === 'h1' && same(plain(lead.kids), o.title);
  return flow(repeats ? kids.slice(1) : kids);
}
