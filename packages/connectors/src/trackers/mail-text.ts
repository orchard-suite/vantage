/**
 * A help desk ticket that came in by mail keeps the mail's own HTML as its
 * text. This writes it as Markdown: the words, links, lists, tables, and
 * pictures stay, and the mail program's styling goes. A picture is named by
 * the file that holds it, as the caller finds it. One that only a web
 * address holds becomes a link and is never drawn, so reading a mail, a
 * phishing one too, never tells its sender. Quoted earlier mail is a quote.
 * Text that is no mail is left as it stands.
 */
import type { Element, ElementContent, Parents, Root, RootContent, Text } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { toMdast } from 'hast-util-to-mdast';
import type { Nodes } from 'mdast';
import { gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough';
import { gfmTableToMarkdown } from 'mdast-util-gfm-table';
import { toMarkdown } from 'mdast-util-to-markdown';

/** What a picture's address names: a file the ticket holds, or words for one it does not. */
export type MailPicture = { readonly file: string } | { readonly gone: string };

const MAIL = /<html[\s>]|^\s*<(?:div|p|table|body|span|br)\b/i;
/** Whether a ticket's text is a mail's HTML. */
export const isMail = (text: string): boolean => MAIL.test(text);

const isElement = (n: RootContent | ElementContent): n is Element => n.type === 'element';
const textNode = (value: string): Text => ({ type: 'text', value });
const styleOf = (e: Element): string => String(e.properties['style'] ?? '').replace(/\s+/g, '').toLowerCase();

/** What a reader of the mail never sees: a hidden preview line, and the pixel that tells a sender it was opened. */
function unseen(e: Element): boolean {
  if (/(?:^|;)display:none(?:;|$)/.test(styleOf(e))) return true;
  if (e.tagName !== 'img') return false;
  const tiny = (v: unknown): boolean => v !== undefined && v !== null && Number.parseFloat(String(v)) <= 2;
  return tiny(e.properties['width']) && tiny(e.properties['height']);
}

/** Every element inside this one, of a name. */
function holds(e: Element, name: string): boolean {
  return e.children.some((c) => isElement(c) && (c.tagName === name || holds(c, name)));
}
const rowsOf = (e: Element): Element[] => e.children.flatMap((c) => (!isElement(c) ? [] : c.tagName === 'tr' ? [c] : ['tbody', 'thead', 'tfoot'].includes(c.tagName) ? rowsOf(c) : []));

/** A table that only lays the mail out: one inside another, one column, or one row with no heading. */
function layout(e: Element): boolean {
  const rows = rowsOf(e);
  const cells = rows.map((r) => r.children.filter((c) => isElement(c) && (c.tagName === 'td' || c.tagName === 'th')).length);
  return holds(e, 'table') || holds(e, 'img') || rows.length < 2 || Math.max(0, ...cells) < 2;
}

function pictureOf(e: Element, find: (src: string) => MailPicture | undefined): ElementContent[] {
  // YouTrack writes a mail's own picture as Markdown inside the address: src="![](image001.png)".
  const said = String(e.properties['src'] ?? '');
  const src = /^!\[[^\]]*\]\((.*)\)$/s.exec(said)?.[1] ?? said;
  const alt = String(e.properties['alt'] ?? '').replace(/\s+/g, ' ').trim();
  const at = find(src);
  if (at && 'file' in at) return [{ ...e, properties: { src: encodeURIComponent(at.file), alt: alt || at.file }, children: [] }];
  if (at) return [textNode(` (${at.gone}${alt ? `: ${alt}` : ''}) `)];
  if (/^https?:/i.test(src)) return [{ type: 'element', tagName: 'a', properties: { href: src }, children: [textNode(`picture on the web${alt ? `: ${alt}` : ''}`)] }];
  return alt ? [textNode(` (picture: ${alt}) `)] : [];
}

const EMPHASIS: ReadonlySet<string> = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del']);

/** A bold or slanted run with the spaces at its ends outside it, where Markdown needs them; an empty one is only its spaces. */
function spaced(e: Element): ElementContent[] {
  const children = [...e.children];
  const first = children[0];
  const lead = first?.type === 'text' ? /^\s*/.exec(first.value)![0] : '';
  if (first?.type === 'text') children[0] = textNode(first.value.slice(lead.length));
  const last = children.at(-1);
  const tail = last?.type === 'text' ? /\s*$/.exec(last.value)![0] : '';
  if (last?.type === 'text') children[children.length - 1] = textNode(last.value.slice(0, last.value.length - tail.length));
  const kept = children.filter((c) => c.type !== 'text' || c.value);
  return [...(lead ? [textNode(' ')] : []), ...(kept.length ? [{ ...e, children: kept }] : []), ...(tail ? [textNode(' ')] : [])];
}

/** The tree with what a mail program made plain made plain again, in place. */
function tidy(parent: Parents, find: (src: string) => MailPicture | undefined): void {
  const out: ElementContent[] = [];
  for (const c of (parent as Element).children) {
    if (c.type === 'text') {
      // YouTrack marks the fold over earlier mail with >>> in its summary.
      const value = c.value.replace(/\u00a0/g, ' ').replace(/[\u200b-\u200d\u2060\ufeff\u00ad\u034f]/g, '');
      out.push(textNode(parent.type === 'element' && parent.tagName === 'summary' ? value.replace(/^\s*>>>\s*$/, '') : value));
      continue;
    }
    if (!isElement(c) || ['style', 'script', 'title', 'meta', 'xml', 'template'].includes(c.tagName) || unseen(c)) continue;
    if (c.tagName === 'img') {
      out.push(...pictureOf(c, find));
      continue;
    }
    tidy(c, find);
    if (c.tagName === 'summary') out.push({ ...c, tagName: 'div', properties: {} });
    else if (c.tagName === 'details') out.push({ ...c, tagName: 'blockquote', properties: {} });
    else if (EMPHASIS.has(c.tagName)) out.push(...spaced(c));
    else if (/^h[12]$/.test(c.tagName)) out.push({ ...c, tagName: 'h3' });
    else if (c.tagName === 'table' && layout(c)) out.push({ type: 'element', tagName: 'div', properties: {}, children: rowsOf(c).flatMap((r) => r.children.flatMap((x) => (isElement(x) ? [{ ...x, tagName: 'div', properties: {} }] : []))) });
    else out.push(c);
  }
  (parent as Element).children = out;
}

/** A mail's HTML as Markdown; any other text as it stands. `find` says which of the ticket's files a picture's address is. */
export function mailText(text: string, find: (src: string) => MailPicture | undefined): string {
  if (!isMail(text)) return text;
  const tree: Root = fromHtml(text, { fragment: true });
  tidy(tree, find);
  const md = toMdast(tree, { newlines: false }) as Nodes;
  return toMarkdown(md, { bullet: '-', rule: '-', handlers: { break: () => '  \n' }, extensions: [gfmTableToMarkdown({ tablePipeAlign: false }), gfmStrikethroughToMarkdown()] })
    .replace(/&#x20;/g, ' ')
    .replace(/^[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
