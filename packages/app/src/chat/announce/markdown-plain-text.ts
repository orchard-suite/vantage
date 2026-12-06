// upstream: t3code timeline.announce@67bcb9f534a8b47e70216b15a085c615296f94b3
/** An answer's Markdown as the words a person would say: no marks, no link targets. */
import type { Nodes } from 'hast';
import { markdownLinkTarget } from '../markdown/external-link.logic.ts';
import { markdownTree } from '../markdown/markdown-hast.ts';

// Elements whose children run together; every other element is separated by a space.
// A tight list item holds its text bare, without the paragraph a loose one wraps it in.
const INLINE_PARENTS = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'em', 'strong', 'del', 'a', 'code', 'span', 'sup', 'sub']);

const hubOrigin = (): string => (typeof location === 'undefined' ? '' : location.origin);

function markdownNodeText(node: Nodes, origin: string): string {
  if (node.type === 'text') return node.value;
  if (node.type === 'element' && node.tagName === 'br') return ' ';
  if (node.type === 'element' && node.tagName === 'img') return String(node.properties['alt'] ?? '');
  if (node.type !== 'element' && node.type !== 'root') return '';
  // Footnote markers and the footnote list are not part of the message's prose.
  if (node.type === 'element' && (node.properties['dataFootnotes'] !== undefined || node.properties['dataFootnoteRef'] !== undefined)) return '';
  const separator = node.type === 'element' && INLINE_PARENTS.has(node.tagName) ? '' : ' ';
  const text = node.children.map((child) => markdownNodeText(child, origin)).join(separator);
  // A link to a conversation that shows only its own address is said as what it is.
  return node.type === 'element' && node.tagName === 'a' && markdownLinkTarget(text, origin).kind === 'conversation' ? 'a conversation' : text;
}

/** Markdown as one line of the text it renders, without markup or link targets. `origin` is the hub's own address. */
export function markdownPlainText(markdown: string, origin: string = hubOrigin()): string {
  return markdownNodeText(markdownTree(markdown, { math: true }), origin).replace(/\s+/g, ' ').trim();
}
