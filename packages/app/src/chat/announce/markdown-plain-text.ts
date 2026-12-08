// upstream: t3code timeline.announce@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/** An answer's Markdown as the words a person would say: no marks, no link targets. */
import type { Nodes } from 'hast';
import { markdownLinkTarget } from '../markdown/external-link.logic.ts';
import { markdownTree } from '../markdown/markdown-hast.ts';

// Elements whose children run together; every other element is separated by a space.
// A tight list item holds its text bare, without the paragraph a loose one wraps it in.
const INLINE_PARENTS = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'em', 'strong', 'del', 'a', 'code', 'span', 'sup', 'sub']);

const BLOCKS = new Set(['p', 'ul', 'ol', 'li', 'pre', 'blockquote', 'div', 'table', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

const hubOrigin = (): string => (typeof location === 'undefined' ? '' : location.origin);

function markdownNodeText(node: Nodes, origin: string): string {
  if (node.type === 'text') return node.value;
  if (node.type === 'element' && node.tagName === 'br') return ' ';
  if (node.type === 'element' && node.tagName === 'img') return String(node.properties['alt'] ?? '');
  if (node.type !== 'element' && node.type !== 'root') return '';
  // Footnote markers and the footnote list are not part of the message's prose.
  if (node.type === 'element' && (node.properties['dataFootnotes'] !== undefined || node.properties['dataFootnoteRef'] !== undefined)) return '';
  const inline = node.type === 'element' && INLINE_PARENTS.has(node.tagName);
  // A block inside an inline parent, such as a list or a paragraph in a list item, stands apart from its neighbours.
  const text = node.children.map((child) => (inline && !(child.type === 'element' && BLOCKS.has(child.tagName)) ? markdownNodeText(child, origin) : ` ${markdownNodeText(child, origin)} `)).join('');
  // A link to a conversation that shows only its own address is said as what it is.
  return node.type === 'element' && node.tagName === 'a' && markdownLinkTarget(text, origin).kind === 'conversation' ? 'a conversation' : text;
}

/** Markdown as one line of the text it renders, without markup or link targets. `origin` is the hub's own address. */
export function markdownPlainText(markdown: string, origin: string = hubOrigin()): string {
  return markdownNodeText(markdownTree(markdown, { math: true }), origin).replace(/\s+/g, ' ').trim();
}
