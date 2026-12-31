/**
 * A site as text for agents (VAN-3089 point 2): each document's page at its
 * own address with `.md`, and `llms.txt`, which lists every page, picture,
 * and deck with its title and summary. Both are built from what the page
 * shows, so the text and the page can never say different things, and
 * nothing in them changes until the page does.
 */
import { stringify } from 'yaml';
import { renderDoc, type SiteWords } from '@vantage/render';
import type { SlideColumn, SlideContent } from '@vantage/layout';
import { code, escaped, link, pageMarkdown, pageWords, type PageMarkdown } from './page-markdown.ts';

/** How a picture's fence opens: its words are the site's own, so the outside check reads the links in it, as it reads none in a page's example. */
const PICTURE = 'yaml picture';

/** What the text needs of a view. */
export interface TextView {
  readonly id: string;
  readonly title: string;
  readonly kind?: string;
  readonly question?: string;
  readonly hidden?: boolean;
  readonly beside?: string;
  /** Set on a page of another document carried beside this one's picture: its text is at that document's own address. */
  readonly asDocument?: string;
  readonly doc?: { readonly html: string };
  readonly boxes?: readonly { readonly id?: string; readonly name: string }[];
}

export interface TextDocument {
  readonly title: string;
  readonly description?: string | undefined;
  readonly bundle: {
    readonly descriptionHtml?: string;
    readonly views: readonly TextView[];
    readonly words?: SiteWords;
    readonly kit?: { readonly nodes: readonly { readonly id: string; readonly name: string }[] };
    readonly lent?: readonly { readonly views: readonly TextView[] }[];
  };
}

/** The views a document's own text holds. */
export const ownViews = (d: TextDocument): readonly TextView[] => d.bundle.views.filter((v) => v.asDocument === undefined);

/** Where a link into a document's text lands: its file, and a part of it when the file holds more than that. */
export function textAddress(file: string, d: TextDocument, hash: string): string {
  const [id = '', part] = hash.replace(/^#/, '').split('/').map(decodeURIComponent);
  const view = ownViews(d).find((v) => v.id === id);
  // A page's part is a heading, which the text keeps; a picture's part is a box, which its picture says.
  if (view?.doc && part) return `${file}#${encodeURIComponent(part)}`;
  return view && ownViews(d).length > 1 ? `${file}#${encodeURIComponent(id)}` : file;
}

/** The names of the boxes a document's pages name. */
function namesIn(d: TextDocument): (id: string) => string | undefined {
  const boxes = new Map([...(d.bundle.kit?.nodes ?? []), ...d.bundle.views.flatMap((v) => v.boxes ?? [])].flatMap((b) => (b.id === undefined ? [] : [[b.id, b.name] as const])));
  return (id) => boxes.get(id);
}

/**
 * One document's text. `to` answers where an address its page links goes,
 * as text; nothing for what the site does not carry. `drawn` is what the
 * site makes of words drawn now, as it made of the page's.
 */
export function documentText(d: TextDocument, to: (href: string) => string | undefined, drawn: (html: string) => string): string {
  const views = ownViews(d);
  const titles = new Map([...views, ...(d.bundle.lent ?? []).flatMap((l) => l.views)].map((v) => [v.id, v.title]));
  const page: PageMarkdown = { to, nameOf: namesIn(d), titleOf: (id) => titles.get(id) };
  const words = (markdown: string): string => pageMarkdown(drawn(renderDoc('', markdown).html), page);
  const several = views.length !== 1;
  const parts: string[] = several ? [`# ${escaped(d.title)}`, ...(d.bundle.descriptionHtml ? [pageMarkdown(d.bundle.descriptionHtml, page)] : [])] : [];
  for (const v of views) {
    parts.push(several ? `## ${escaped(v.title)} {#${v.id}}` : `# ${escaped(v.title)}`);
    if (v.question) parts.push(words(v.question));
    const said = d.bundle.words?.[v.id];
    if (v.doc) {
      if (v.beside !== undefined) parts.push(`Read beside: ${link(escaped(titles.get(v.beside) ?? v.beside), to(besideHref(v.beside)))}`);
      parts.push(pageMarkdown(v.doc.html, { ...page, title: v.title, under: several ? 1 : 0 }));
    } else if (said && 'slides' in said) parts.push(...said.slides.map((s) => slideText(s, page, words, several ? '###' : '##')));
    else if (said) {
      // Its title and its question stand above it already.
      const picture = leave(said.picture, ['id', 'title', 'kind', 'question']);
      parts.push(Object.keys(picture).length ? code(stringify(spoken(picture, words, to), { lineWidth: 0 }), PICTURE) : 'This picture shows nothing yet.');
    }
  }
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}

const besideHref = (beside: string): string => {
  const at = beside.indexOf('>');
  return at < 0 ? `#${encodeURIComponent(beside)}` : `${beside.slice(0, at).split('/').map(encodeURIComponent).join('/')}#${encodeURIComponent(beside.slice(at + 1))}`;
};

const leave = (m: Readonly<Record<string, unknown>>, keys: readonly string[]): Record<string, unknown> => Object.fromEntries(Object.entries(m).filter(([k]) => !keys.includes(k)));

/** The fields of a picture that hold Markdown, whose links go where the text's own links go. */
const MARKDOWN = new Set(['description', 'notes', 'note', 'text']);

function spoken(value: unknown, words: (markdown: string) => string, to: (href: string) => string | undefined, key?: string): unknown {
  if (typeof value === 'string') {
    if (key === 'url') return to(value);
    return MARKDOWN.has(key ?? '') && /\]\(|\]\]|\bhttps?:/.test(value) ? words(value) : value;
  }
  if (Array.isArray(value)) return value.map((v) => spoken(v, words, to, key));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, spoken(v, words, to, k)] as const).filter(([, v]) => v !== undefined));
}

/** A slide in the Markdown a deck is written in: its words, its blocks as tables, and its notes. */
function slideText(s: SlideContent, page: PageMarkdown, words: (markdown: string) => string, mark: string): string {
  const cell = (x: unknown): string => escaped(String(x ?? '')).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
  const table = (head: readonly unknown[], rows: readonly (readonly unknown[])[]): string => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.map((c) => (c === '---' ? '---' : cell(c))).join(' | ')} |`).join('\n');
  const body = (b: Omit<SlideColumn, 'heading'>): string[] => [
    ...b.paragraphs.map(escaped),
    ...(b.bullets.length ? [b.bullets.map((x) => `${x.level ? '   ' : ''}${x.number === undefined ? '-' : `${x.number}.`} ${escaped(x.text)}`).join('\n')] : []),
  ];
  const f = s.figure;
  const [away, view] = f?.kind === 'view' && f.ref.includes('>') ? [true, f.ref] : [false, f?.ref ?? ''];
  return [
    `${mark} ${escaped(s.title)} {#${s.id}}`,
    ...body(s),
    ...s.columns.flatMap((c) => [`${mark}# ${escaped(c.heading)}`, ...body(c)]),
    ...(s.stats.length ? [s.stats.map((x) => `- **${escaped(x.value)}** ${escaped(x.label)}`).join('\n')] : []),
    ...(s.chart ? [...(s.chart.title ? [escaped(s.chart.title)] : []), table(['', ...s.chart.series.map((x) => `${x.name}${s.chart!.unit ? ` (${s.chart!.unit})` : ''}`)], s.chart.labels.map((l, i) => [l, ...s.chart!.series.map((x) => x.values[i])]))] : []),
    ...(s.table ? [table(s.table.header, s.table.rows)] : []),
    ...(f ? [`Picture: ${f.kind === 'view' ? link(escaped(f.alt || (away ? undefined : page.titleOf(view)) || 'a view'), page.to(besideHref(view))) : escaped(f.alt || 'no words')}`] : []),
    ...(s.quote ? [`> ${escaped(s.quote)}`] : []),
    ...(s.callout ? [`> ${escaped(s.callout)}`] : []),
    ...(s.source ? [`Source: ${escaped(s.source.said)}`] : []),
    ...(s.notes ? [`Notes: ${words(s.notes)}`] : []),
  ].join('\n\n');
}

const SUMMARY_MAX = 200;

/** Text as one plain line, cut at a word. */
function oneLine(text: string): string {
  const s = text.replace(/\s+/g, ' ').trim();
  if (s.length <= SUMMARY_MAX) return s;
  const cut = s.slice(0, SUMMARY_MAX);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), SUMMARY_MAX / 2)).replace(/[\s,;:.]+$/, '')}...`;
}

/** What a view is about, in a line: its question, else its first words, else what it shows. */
function summaryOf(d: TextDocument, v: TextView): string {
  if (v.question) return oneLine(pageWords(renderDoc('', v.question).html, namesIn(d)));
  if (v.doc) return oneLine(pageWords(/<p\b[^>]*>[\s\S]*?<\/p>/.exec(v.doc.html)?.[0] ?? v.doc.html, namesIn(d)));
  const said = d.bundle.words?.[v.id];
  if (said && 'slides' in said) return oneLine(`${said.slides.length} ${said.slides.length === 1 ? 'slide' : 'slides'}: ${said.slides.map((s) => s.title).join('; ')}`);
  const names = (v.boxes ?? []).map((b) => b.name);
  return names.length ? oneLine(`Shows ${names.join(', ')}`) : '';
}

const kindOf = (v: TextView): string => (v.doc ? 'page' : v.kind === 'deck' ? 'deck' : 'view');

/** A document's lines in `llms.txt`: one for a document of one view, else the document and each view under it. */
export function indexLines(d: TextDocument, address: string): string[] {
  const line = (title: string, kind: string, at: string, summary: string): string => `- ${link(escaped(title), at)}${kind ? ` (${kind})` : ''}${summary ? `: ${summary}` : ''}`;
  const about = oneLine(d.bundle.descriptionHtml ? pageWords(d.bundle.descriptionHtml, namesIn(d)) : (d.description ?? ''));
  const views = ownViews(d).filter((v) => !v.hidden);
  if (ownViews(d).length === 1 && views.length === 1) return [line(d.title, kindOf(views[0]!), address, about || summaryOf(d, views[0]!))];
  return [line(d.title, '', address, about), ...views.map((v) => `  ${line(v.title, kindOf(v), textAddress(address, d, `#${encodeURIComponent(v.id)}`), summaryOf(d, v))}`)];
}

/** The site's index for agents, in the form https://llmstxt.org names. */
export function siteIndexText(site: { readonly name: string; readonly description?: string | undefined }, groups: readonly { readonly name: string; readonly lines: readonly string[] }[]): string {
  return `${[`# ${oneLine(site.name)}`, ...(site.description ? [`> ${oneLine(pageWords(renderDoc('', site.description).html, () => undefined))}`] : []), ...groups.flatMap((g) => [`## ${oneLine(g.name)}`, g.lines.join('\n')])].join('\n\n')}\n`;
}
