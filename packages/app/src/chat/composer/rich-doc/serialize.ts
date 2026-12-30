// upstream: t3code apps/web/src/composer-rich-text-doc.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { RICH_TEXT_DELIMITERS, type RichTextMark } from '../rich-text.ts';
import { codeBlockSource, isTrailingLineAfterRule } from './blocks.ts';
import { LIST_ITEM_NODE_NAMES, LIST_NODE_NAMES } from './lists.ts';
import { MARK_NESTING_ORDER, TIPTAP_TO_MARK } from './marks.ts';

export interface RichRun {
  kind: 'text' | 'token' | 'break' | 'prefix';
  /** Flat document offset (atoms count 1, markers excluded). */
  flatStart: number;
  docLen: number;
  /** Markdown length (tokens expand to their source). */
  mdLen: number;
  openLen: number;
  closeLen: number;
  pmPos: number;
  mdStart: number;
  nodeName?: string;
}

// Shared by every caller that serializes the same doc, so it must not be mutated.
export interface RichDocMap {
  readonly value: string;
  readonly runs: ReadonlyArray<Readonly<RichRun>>;
  readonly docLength: number;
}

export function readAtomSource(node: ProseMirrorNode): string {
  const source: unknown = node.attrs['source'];
  return (node.type.name === 'composer-mention' || node.type.name === 'composer-citation' || node.type.name === 'composer-chat') && typeof source === 'string' ? source : '';
}

export interface RichAccumulator {
  runs: RichRun[];
  value: string;
  flat: number;
  md: number;
}

export function pushBreakRun(acc: RichAccumulator, position?: number): void {
  const previous = acc.runs[acc.runs.length - 1];
  const pmPos = position ?? (previous ? previous.pmPos + previous.docLen : 1);
  acc.runs.push({
    kind: 'break',
    flatStart: acc.flat,
    docLen: 1,
    mdLen: 1,
    openLen: 0,
    closeLen: 0,
    pmPos,
    mdStart: acc.md,
  });
  acc.value += '\n';
  acc.flat += 1;
  acc.md += 1;
}

export function horizontalRuleSource(block: ProseMirrorNode): string {
  const source = (block.attrs as Record<string, unknown>).source;
  return typeof source === 'string' && source ? source : '---';
}

// A blank line keeps prose out of a quote or list (lazy continuation) and a dash rule from
// underlining the line above into a setext heading; an empty paragraph already separates them.
export function needsBlankLineBetween(blocks: readonly ProseMirrorNode[], index: number): boolean {
  const previous = blocks[index - 1]!;
  const block = blocks[index]!;
  const isEmptyParagraph = (node: ProseMirrorNode | undefined) => node?.type.name === 'paragraph' && node.content.size === 0;
  if (LIST_NODE_NAMES.has(previous.type.name)) {
    let next = index;
    while (isEmptyParagraph(blocks[next])) next += 1;
    return blocks[next]?.type.name === 'paragraph';
  }
  if (previous.type.name === 'blockquote') {
    return block.type.name === 'paragraph' && block.content.size > 0;
  }
  return block.type.name === 'horizontalRule' && previous.type.name === 'paragraph' && previous.content.size > 0 && /^-+[ \t]*\r?$/.test(horizontalRuleSource(block));
}

// Blank-line runs own no document characters; offsets clamp to the start of the next block.
export function pushBlankLineRun(acc: RichAccumulator, pmPos: number): void {
  acc.runs.push({
    kind: 'prefix',
    flatStart: acc.flat,
    docLen: 0,
    mdLen: 1,
    openLen: 0,
    closeLen: 0,
    pmPos,
    mdStart: acc.md,
  });
  acc.value += '\n';
  acc.md += 1;
}

// Moves an offset into a parsed `value` past the blank lines its serialization inserted,
// treating other differences as same-length rewrites. When the two
// strings do not align that way end to end, the offset is returned unmapped.
export function serializedMarkdownOffset(value: string, serialized: string, offset: number): number {
  if (value === serialized) return offset;
  let index = 0;
  let mapped = 0;
  let target = -1;
  while (index < value.length && mapped < serialized.length) {
    if (index === offset && target < 0) target = mapped;
    if (value[index] === serialized[mapped] || serialized[mapped] !== '\n') index += 1;
    mapped += 1;
  }
  if (index !== value.length || mapped !== serialized.length) return offset;
  return target < 0 ? mapped + (offset - index) : target;
}

export function appendInlineRuns(container: ProseMirrorNode, contentStart: number, acc: RichAccumulator): void {
  const children: ProseMirrorNode[] = [];
  container.forEach((child) => {
    if (!child.isText || child.marks.some((mark) => mark.type.name === 'code')) {
      children.push(child);
      return;
    }
    const text = child.text!;
    const start = text.length - text.trimStart().length;
    const end = Math.max(start, text.trimEnd().length);
    let offset = 0;
    for (const boundary of [start, end, text.length]) {
      if (boundary > offset) children.push(child.cut(offset, boundary));
      offset = boundary;
    }
  });
  for (const mark of MARK_NESTING_ORDER) {
    if (mark === 'code') continue;
    for (const direction of [1, -1]) {
      let hasContent = false;
      for (let index = direction === 1 ? 0 : children.length - 1; index >= 0 && index < children.length; index += direction) {
        const child = children[index]!;
        if (child.type.name === 'hardBreak' || !child.marks.some((item) => item.type.name === mark)) {
          hasContent = false;
        } else if (child.isText && !child.marks.some((item) => item.type.name === 'code') && /^\s+$/.test(child.text!)) {
          if (!hasContent) children[index] = child.mark(child.marks.filter((item) => item.type.name !== mark));
        } else {
          hasContent = true;
        }
      }
    }
  }
  const markEnds = new Map<RichTextMark, number>();
  const orderedMarks: RichTextMark[][] = [];
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child = children[index]!;
    const marks = child.type.name === 'hardBreak' ? [] : child.marks.map((mark) => TIPTAP_TO_MARK[mark.type.name]).filter((mark): mark is RichTextMark => Boolean(mark));
    for (const mark of MARK_NESTING_ORDER) {
      if (!marks.includes(mark)) markEnds.delete(mark);
      else if (!markEnds.has(mark)) markEnds.set(mark, index);
    }
    orderedMarks[index] = marks.sort((a, b) => markEnds.get(b)! - markEnds.get(a)! || MARK_NESTING_ORDER.indexOf(a) - MARK_NESTING_ORDER.indexOf(b));
  }
  for (let index = 1; index < orderedMarks.length; index += 1) {
    const marks = orderedMarks[index]!;
    const retained: RichTextMark[] = [];
    for (const mark of orderedMarks[index - 1]!) {
      if (!marks.includes(mark)) break;
      retained.push(mark);
    }
    orderedMarks[index] = [...retained, ...marks.filter((mark) => !retained.includes(mark))];
  }
  const commonLength = (left: RichTextMark[], right: RichTextMark[]) => {
    let index = 0;
    while (index < left.length && left[index] === right[index]) index += 1;
    return index;
  };
  let inlineOffset = 0;
  children.forEach((child, index) => {
    const pmPos = contentStart + inlineOffset;
    inlineOffset += child.nodeSize;
    if (child.type.name === 'hardBreak') {
      pushBreakRun(acc, pmPos);
      return;
    }
    const marks = orderedMarks[index]!;
    const open = marks
      .slice(commonLength(marks, orderedMarks[index - 1] ?? []))
      .map((mark) => RICH_TEXT_DELIMITERS[mark])
      .join('');
    const close = marks
      .slice(commonLength(marks, orderedMarks[index + 1] ?? []))
      .toReversed()
      .map((mark) => RICH_TEXT_DELIMITERS[mark])
      .join('');
    const source = child.isText ? child.text! : readAtomSource(child);
    const docLen = child.isText ? source.length : 1;
    const mdText = open + source + close;
    acc.runs.push({
      kind: child.isText ? 'text' : 'token',
      flatStart: acc.flat,
      docLen,
      mdLen: mdText.length,
      openLen: open.length,
      closeLen: close.length,
      pmPos,
      mdStart: acc.md,
      ...(child.isText ? {} : { nodeName: child.type.name }),
    });
    acc.value += mdText;
    acc.flat += docLen;
    acc.md += mdText.length;
  });
  if (children.length === 0) {
    acc.runs.push({
      kind: 'text',
      flatStart: acc.flat,
      docLen: 0,
      mdLen: 0,
      openLen: 0,
      closeLen: 0,
      pmPos: contentStart,
      mdStart: acc.md,
    });
  }
}

export function listItemPrefix(item: ProseMirrorNode, empty: boolean): string {
  const attrs = item.attrs as Record<string, unknown>;
  const indent = typeof attrs.indent === 'string' ? attrs.indent : '';
  if (item.type.name === 'taskItem') {
    const markerSpace = typeof attrs.markerSpace === 'string' ? attrs.markerSpace : ' ';
    const contentSpace = typeof attrs.contentSpace === 'string' ? attrs.contentSpace || (empty ? '' : ' ') : empty ? '' : ' ';
    return `${indent}-${markerSpace}[${attrs.checked === true ? 'x' : ' '}]${contentSpace}`;
  }
  const marker = typeof attrs.marker === 'string' && attrs.marker ? attrs.marker : '-';
  const space = typeof attrs.space === 'string' ? attrs.space || (empty ? '' : ' ') : empty ? '' : ' ';
  return `${indent}${marker}${space}`;
}

export function walkList(list: ProseMirrorNode, listStart: number, acc: RichAccumulator): void {
  let itemPos = listStart + 1;
  let firstItem = true;
  list.content.forEach((item) => {
    if (!firstItem) pushBreakRun(acc);
    firstItem = false;
    const itemContentStart = itemPos + 1;
    const first = item.firstChild;
    const empty = first?.type.name === 'paragraph' && first.content.childCount === 0;
    const prefix = listItemPrefix(item, empty);
    acc.runs.push({
      kind: 'prefix',
      flatStart: acc.flat,
      docLen: 0,
      mdLen: prefix.length,
      openLen: 0,
      closeLen: 0,
      pmPos: itemContentStart + 1,
      mdStart: acc.md,
    });
    acc.value += prefix;
    acc.md += prefix.length;
    let childPos = itemContentStart;
    let firstBlock = true;
    item.content.forEach((child) => {
      if (!firstBlock) pushBreakRun(acc);
      firstBlock = false;
      if (LIST_NODE_NAMES.has(child.type.name)) {
        walkList(child, childPos, acc);
      } else if (child.type.name === 'paragraph') {
        appendInlineRuns(child, childPos + 1, acc);
      }
      childPos += child.nodeSize;
    });
    itemPos += item.nodeSize;
  });
}

export function appendCodeBlockRun(block: ProseMirrorNode, pmPos: number, followed: boolean, acc: RichAccumulator): void {
  const { open, content, close } = codeBlockSource(block, followed);
  const mdLen = open.length + content.length + close.length;
  acc.runs.push({
    kind: 'text',
    flatStart: acc.flat,
    docLen: content.length,
    mdLen,
    openLen: open.length,
    closeLen: close.length,
    pmPos,
    mdStart: acc.md,
    nodeName: 'codeBlock',
  });
  acc.flat += content.length;
  acc.md += mdLen;
  acc.value += open + content + close;
}

export function walkBlockquote(quote: ProseMirrorNode, quoteStart: number, acc: RichAccumulator): void {
  const attrs = quote.attrs as Record<string, unknown>;
  const prefix = typeof attrs.prefix === 'string' ? attrs.prefix : '> ';
  let childPos = quoteStart + 1;
  let firstLine = true;
  quote.content.forEach((child) => {
    if (!firstLine) pushBreakRun(acc);
    firstLine = false;
    acc.runs.push({
      kind: 'prefix',
      flatStart: acc.flat,
      docLen: 0,
      mdLen: prefix.length,
      openLen: 0,
      closeLen: 0,
      pmPos: childPos + 1,
      mdStart: acc.md,
    });
    acc.value += prefix;
    acc.md += prefix.length;
    if (child.type.name === 'paragraph') appendInlineRuns(child, childPos + 1, acc);
    childPos += child.nodeSize;
  });
}

/** Restores list and quote markers omitted by slices that contain only shared-block content. */
export function serializeSelection(doc: ProseMirrorNode, from: number, to: number): string {
  const slice = doc.slice(from, to);
  const $from = doc.resolve(from);
  let depth = $from.sharedDepth(to);
  let content: Fragment | ProseMirrorNode = slice.content;
  if (slice.content.firstChild?.isInline) {
    content = doc.type.schema.nodes.paragraph!.create(null, slice.content);
  } else {
    while (depth > 0) {
      const shared = $from.node(depth);
      content = shared.copy(Fragment.from(content));
      if (!LIST_ITEM_NODE_NAMES.has(shared.type.name)) break;
      depth -= 1;
    }
  }
  return serializeEditorDoc(doc.type.create(null, content)).value;
}

// Docs are immutable, and one keystroke serializes the same doc from the marker
// plugin, onUpdate, and onSelectionUpdate.
export const serializedDocs = new WeakMap<ProseMirrorNode, RichDocMap>();

export function serializeEditorDoc(doc: ProseMirrorNode): RichDocMap {
  let map = serializedDocs.get(doc);
  if (!map) {
    map = serializeDoc(doc);
    serializedDocs.set(doc, map);
  }
  return map;
}

export function serializeDoc(doc: ProseMirrorNode): RichDocMap {
  const acc: RichAccumulator = { runs: [], value: '', flat: 0, md: 0 };
  const blocks: ProseMirrorNode[] = [];
  doc.content.forEach((node) => {
    blocks.push(node);
  });

  let pmBlockStart = 0;
  blocks.forEach((block, blockIndex) => {
    if (blockIndex > 0 && !isTrailingLineAfterRule(doc, blockIndex)) pushBreakRun(acc);
    if (blockIndex > 0 && needsBlankLineBetween(blocks, blockIndex)) {
      pushBlankLineRun(acc, pmBlockStart + 1);
    }
    if (LIST_NODE_NAMES.has(block.type.name)) {
      walkList(block, pmBlockStart, acc);
    } else if (block.type.name === 'codeBlock') {
      appendCodeBlockRun(block, pmBlockStart + 1, blockIndex < blocks.length - 1, acc);
    } else if (block.type.name === 'blockquote') {
      walkBlockquote(block, pmBlockStart, acc);
    } else if (block.type.name === 'heading') {
      const attrs = block.attrs as Record<string, unknown>;
      const level = typeof attrs.level === 'number' ? attrs.level : 1;
      const space = typeof attrs.space === 'string' ? attrs.space : ' ';
      const prefix = `${'#'.repeat(level)}${space}`;
      acc.runs.push({
        kind: 'prefix',
        flatStart: acc.flat,
        docLen: 0,
        mdLen: prefix.length,
        openLen: 0,
        closeLen: 0,
        pmPos: pmBlockStart + 1,
        mdStart: acc.md,
      });
      acc.value += prefix;
      acc.md += prefix.length;
      appendInlineRuns(block, pmBlockStart + 1, acc);
    } else if (block.type.name === 'horizontalRule') {
      const source = horizontalRuleSource(block);
      acc.runs.push({
        kind: 'prefix',
        flatStart: acc.flat,
        docLen: 0,
        mdLen: source.length,
        openLen: 0,
        closeLen: 0,
        pmPos: pmBlockStart + block.nodeSize,
        mdStart: acc.md,
      });
      acc.value += source;
      acc.md += source.length;
    } else if (block.type.name === 'paragraph') {
      appendInlineRuns(block, pmBlockStart + 1, acc);
    }
    pmBlockStart += block.nodeSize;
  });

  return {
    value: acc.value,
    runs: acc.runs,
    docLength: acc.flat,
  };
}
