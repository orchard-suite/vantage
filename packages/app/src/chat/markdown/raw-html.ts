// upstream: t3code markdown.render@2b60931f05267b572f8c5b1dd03919de67ba588d
/**
 * HTML written in an answer. The tags on the list below draw as what they
 * are, such as a section that folds (`<details>`) or a line break in a
 * table cell. The list is GitHub's own, the one T3 Code sanitizes with, and
 * nothing on it runs a script, styles the page, or loads a page inside it.
 * Any other tag is not HTML here: it stays in the answer as the words it
 * was written as, so `<branch>` in a sentence is never lost.
 *
 * An HTML parser joins the tags with the Markdown between them, and the
 * sanitizer then keeps only the attributes on the list.
 */
import type { Element, ElementContent, Properties, Root } from 'hast';
import { raw } from 'hast-util-raw';
import { defaultSchema, sanitize, type Schema } from 'hast-util-sanitize';
import type MarkdownIt from 'markdown-it';
import htmlBlock from 'markdown-it/lib/rules_block/html_block.mjs';
import { mathElement } from './math.logic.ts';

const DRAWN = new Set(defaultSchema.tagNames ?? []);

const SCHEMA: Schema = {
  ...defaultSchema,
  // A `<source>` would load its picture past the rules a picture's own address goes through.
  tagNames: [...DRAWN].filter((name) => name !== 'source'),
  attributes: {
    ...defaultSchema.attributes,
    '*': (defaultSchema.attributes?.['*'] ?? []).filter((name) => name !== 'title'),
    code: [['className', /^language-./], 'dataCodeMeta', 'dataInlineCode'],
    img: [...(defaultSchema.attributes?.['img'] ?? []), 'title'],
    span: ['dataMarkdownMath'],
  },
  // A picture may carry itself in its address; the renderer checks every address after this.
  protocols: { ...defaultSchema.protocols, src: [...(defaultSchema.protocols?.['src'] ?? []), 'data'] },
};

/** Whether this is where a tag that draws, or a comment, starts. A bare `<a>` links nowhere, so it is words. */
const opensHtml = (source: string): boolean => {
  if (source.startsWith('<!--')) return true;
  const name = /^<\/?([a-z][\w:-]*)/i.exec(source)?.[1]?.toLowerCase();
  return name !== undefined && DRAWN.has(name) && !/^<a\s*\/?>/i.test(source);
};

/** Reads the tags that draw as HTML, and leaves every other one to be read as words. */
export function markdownRawHtml(md: MarkdownIt): void {
  md.block.ruler.at(
    'html_block',
    (state, startLine, endLine, silent) => opensHtml(state.src.slice((state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0), state.eMarks[startLine])) && htmlBlock(state, startLine, endLine, silent),
    { alt: ['paragraph', 'reference', 'blockquote'] },
  );
  // After a bare web address in angle brackets had its turn, and before HTML has its own.
  md.inline.ruler.before('html_inline', 'html_as_words', (state, silent) => {
    if (state.src[state.pos] !== '<' || opensHtml(state.src.slice(state.pos, state.pos + 80))) return false;
    if (!silent) state.pending += '<';
    state.pos += 1;
    return true;
  });
}

/** HTML as it was written, waiting to be joined with what is around it. */
interface RawHtml {
  readonly type: 'raw';
  readonly value: string;
}

/** A node of HTML as written: comments are gone, and a tag that does not draw is words. */
export function rawHtml(written: string): ElementContent {
  const value = written.replace(/<!--[\s\S]*?(?:-->|$)|</g, (found, at: number) => (found !== '<' ? '' : opensHtml(written.slice(at, at + 80)) ? found : '&lt;'));
  const node: RawHtml = { type: 'raw', value };
  return node as unknown as ElementContent;
}

const holdsRaw = (node: Root | Element): boolean => node.children.some((child) => (child.type as string) === 'raw' || (child.type === 'element' && holdsRaw(child)));

/** Only what is on the list is left of a formula too, so each is made again from its own TeX. */
function restoreMath(node: Root | Element): void {
  node.children.forEach((child, index) => {
    if (child.type !== 'element') return;
    const kind: Properties[string] = child.properties['dataMarkdownMath'];
    const tex = child.children[0];
    if (child.tagName === 'span' && (kind === 'inline' || kind === 'display') && tex?.type === 'text') node.children[index] = mathElement(tex.value, kind === 'display');
    else restoreMath(child);
  });
}

/** The tree with its HTML joined in and made safe. A tree with none is left as it is. */
export function joinRawHtml(tree: Root): Root {
  if (!holdsRaw(tree)) return tree;
  const safe = sanitize(raw(tree), SCHEMA) as Root;
  restoreMath(safe);
  return safe;
}
