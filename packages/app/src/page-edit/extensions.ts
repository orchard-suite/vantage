/**
 * The page editor's blocks, marks, and chips (VAN-3046): what read.ts reads
 * a page into, and no more, so everything a person can make here has a
 * Markdown to be written as.
 */
import { Extension, InputRule, Node } from '@tiptap/core';
import { Slice, Fragment, type Schema } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { ReactNodeViewRenderer } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import type { PageEditing } from '../../../viewer/src/page-edit.ts';
import { KeptBlock } from './kept-block.tsx';
import { readPage, type Shape } from './read.ts';

const TOP = ['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'codeBlock', 'horizontalRule', 'kept'];
const attr = (fallback: unknown) => ({ default: fallback, rendered: false, keepOnSplit: false });

/** What a block carries that nobody sees: the block it was read as, and how its Markdown was laid out. */
const Written = Extension.create({
  name: 'written',
  addGlobalAttributes() {
    return [
      { types: TOP, attributes: { at: attr(null) } },
      { types: ['heading'], attributes: { anchor: attr(null) } },
      { types: ['bulletList', 'orderedList'], attributes: { marker: attr('') } },
      { types: ['bulletList', 'orderedList', 'listItem'], attributes: { apart: { ...attr(false), keepOnSplit: true } } },
    ];
  },
});

/** The end of a line inside a paragraph: a space to the reader, kept so a long paragraph stays wrapped where its author wrapped it. */
const SoftBreak = Node.create({ name: 'softBreak', group: 'inline', inline: true, atom: true, selectable: false, renderHTML: () => ['span', { class: 'pe-soft' }, ' '], renderText: () => ' ' });

const words = (attrs: Record<string, unknown>): string => `[[${String(attrs['node'])}${attrs['text'] ? `|${String(attrs['text'])}` : ''}]]`;

/** A box, a record, an item, or a term the page names. */
const mention = (page: PageEditing) =>
  Node.create({
    name: 'mention',
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes: () => ({ node: { default: '' }, text: { default: '' } }),
    parseHTML: () => [{ tag: 'span[data-mention]' }],
    renderHTML: ({ node }) => ['span', { class: 'pe-mention', 'data-mention': '', title: words(node.attrs) }, String(node.attrs['text'] || (page.name(String(node.attrs['node'])) ?? String(node.attrs['node']).replace(/^(decision|item|term):/i, '')))],
    renderText: ({ node }) => words(node.attrs),
    addInputRules() {
      return [new InputRule({ find: /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]$/, handler: ({ state, range, match }) => void state.tr.replaceWith(range.from, range.to, this.type.create({ node: match[1]!.trim(), text: match[2]?.trim() ?? '' })) })];
    },
  });

/** A picture among a paragraph's words; one alone on its line is a kept block. */
const picture = (page: PageEditing) =>
  Node.create({
    name: 'picture',
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes: () => ({ src: { default: '' }, alt: { default: '' }, title: { default: null } }),
    renderHTML: ({ node }) => {
      const src = String(node.attrs['src']);
      const href = /^https?:/i.test(src) ? src : page.file(src.replace(/^(\.\/)+/, ''));
      return href ? ['img', { src: href, alt: String(node.attrs['alt']), referrerpolicy: 'no-referrer' }] : ['span', { class: 'pe-mention' }, `Picture: ${String(node.attrs['alt'] || src)}`];
    },
    renderText: ({ node }) => `![${String(node.attrs['alt'])}](${String(node.attrs['src'])})`,
  });

export interface KeptOptions {
  readonly page: PageEditing;
}

/** A block with no shape here (a table, a figure, a prompt): drawn as the page draws it, and edited as its Markdown. */
const Kept = Node.create<KeptOptions>({
  name: 'kept',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ source: { default: '' } }),
  renderHTML: ({ node }) => ['pre', {}, String(node.attrs['source'])],
  renderText: ({ node }) => String(node.attrs['source']),
  addNodeView() {
    return ReactNodeViewRenderer(KeptBlock, { stopEvent: ({ event }) => event.target instanceof Element && event.target.closest('textarea,button') !== null });
  },
});

/** The page's names for things in a link, beside web addresses. */
const NAMED = /^(node|view|decision|item|term):|^#/i;

/** Pasted plain text is read as Markdown, as the page itself is. */
const PasteMarkdown = Extension.create({
  name: 'pasteMarkdown',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          clipboardTextParser: (text, $at, plain) => {
            const schema = $at.doc.type.schema;
            if (plain || $at.parent.type.spec.code) return null as unknown as Slice;
            return pasted(schema, text);
          },
        },
      }),
    ];
  },
});

function pasted(schema: Schema, text: string): Slice {
  const blocks = readPage(text.replace(/\r\n?/g, '\n')).blocks.map((b) => b.shape);
  const nodes = Fragment.fromArray(blocks.map((b) => schema.nodeFromJSON(b)));
  // One paragraph joins the line it is pasted into.
  return blocks.length === 1 && blocks[0]!.type === 'paragraph' ? new Slice(nodes, 1, 1) : new Slice(nodes, 0, 0);
}

export const pageExtensions = (page: PageEditing) => [
  StarterKit.configure({
    underline: false,
    link: { openOnClick: false, autolink: false, linkOnPaste: true, isAllowedUri: (url, ctx) => NAMED.test(url) || ctx.defaultValidate(url) },
    heading: { levels: [1, 2, 3, 4, 5, 6] },
  }),
  Written,
  SoftBreak,
  mention(page),
  picture(page),
  Kept.configure({ page }),
  PasteMarkdown,
];

/** The editor's document for a page: each top block says which block it was read as. */
export function pageDoc(markdown: string): { readonly page: ReturnType<typeof readPage>; readonly doc: Shape } {
  const page = readPage(markdown);
  const content = page.blocks.map((b, at): Shape => ({ ...b.shape, attrs: { ...b.shape.attrs, at } }));
  return { page, doc: { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] } };
}
