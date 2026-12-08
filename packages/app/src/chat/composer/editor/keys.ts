// upstream: t3code apps/web/src/components/ComposerPromptEditorTiptap.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The keys the message box handles before the editor's own keymaps: caret
 * moves across chips and styled edges, line and document jumps on a Mac,
 * Tab and Enter in code blocks and lists, and a typed bracket or quote
 * around a selection. A key the box acts on goes to `onKey` first.
 */
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { newlineInCode, splitBlockKeepMarks } from '@tiptap/pm/commands';
import { TextSelection, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { convertCodeFenceOnEnter, exitCodeBlockOnClosingFence, exitCodeBlockOnTrailingBlankLines, indentCodeBlock, indentedNewlineInCodeBlock, selectionInOneCodeBlock } from '../code-block.ts';
import { isMac } from '../dispatch.ts';
import { collapseShownMarkdownSource } from '../markdown-source.ts';
import { selectionTouchesMentionBoundary } from '../mentions.ts';
import { splitOrLiftListItem } from '../rich-doc/lists.ts';
import { flatToMarkdown, pmToFlat, stepCaretAcrossStyledEdge } from '../rich-doc/map.ts';
import { surroundSelectionWithMark } from '../rich-doc/marks.ts';
import { serializeEditorDoc } from '../rich-doc/serialize.ts';
import { MARKDOWN_SOURCE_MARK } from '../rich-text.ts';
import { caretLineDirection } from '../text-direction.ts';
import { hasAncestor } from './input-rules.ts';

/** A key the box may act on, with whether the caret is in a list item; true when it did. */
export type ComposerKeyHandler = (key: string, event: KeyboardEvent, inListItem: boolean) => boolean;

const SURROUND_CLOSE: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}', "'": "'", '"': '"', '“': '”', '`': '`', '<': '>', '«': '»', '*': '*', _: '_' };

const consume = (event: KeyboardEvent): true => {
  event.preventDefault();
  event.stopPropagation();
  return true;
};

/** Cmd+Arrow and Home or End on a Mac move by line or document the way the system does. */
function moveToBoundary(view: EditorView, event: KeyboardEvent): boolean {
  const backArrow = caretLineDirection(view.state) === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  const boundary = event.metaKey ? (event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? 'lineboundary' : event.key === 'ArrowUp' || event.key === 'ArrowDown' ? 'documentboundary' : null) : event.key === 'Home' || event.key === 'End' ? 'lineboundary' : null;
  if (!isMac() || !boundary || event.altKey || event.ctrlKey || event.isComposing) return false;
  const selection = window.getSelection();
  if (!selection?.anchorNode || !view.dom.contains(selection.anchorNode) || typeof selection.modify !== 'function') return false;
  consume(event);
  const backward = event.key === 'Home' || event.key === 'ArrowUp' || event.key === backArrow;
  selection.modify(event.shiftKey ? 'extend' : 'move', backward ? 'backward' : 'forward', boundary);
  if (selection.anchorNode && selection.focusNode) {
    const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, view.posAtDOM(selection.anchorNode, selection.anchorOffset), view.posAtDOM(selection.focusNode, selection.focusOffset)));
    // A marker has two caret stops at one position; keep the outer stop at a boundary.
    if (tr.selection.empty) {
      const { $head } = tr.selection;
      tr.setStoredMarks((backward ? $head.nodeBefore : $head.nodeAfter)?.marks ?? []);
    }
    view.dispatch(tr.scrollIntoView());
  }
  return true;
}

/** Plain arrows step across a styled edge's second stop and over a chip in one press. */
function stepCaret(view: EditorView, event: KeyboardEvent): boolean {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.isComposing || !view.state.selection.empty) return false;
  const backArrow = caretLineDirection(view.state) === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  const { $from } = view.state.selection;
  const direction = event.key === 'ArrowUp' || event.key === backArrow ? -1 : 1;
  const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
  // At a document edge Up and Down cross markers without moving, so record the stop.
  const atDocumentEdge = $from.pos === (direction === -1 ? TextSelection.atStart(view.state.doc).from : TextSelection.atEnd(view.state.doc).to);
  const step = horizontal || atDocumentEdge ? stepCaretAcrossStyledEdge(view.state, direction) : null;
  if (step) {
    consume(event);
    view.dispatch(step);
    return true;
  }
  const adjacent = direction === -1 ? $from.nodeBefore : $from.nodeAfter;
  if (!horizontal || !adjacent?.type.name.startsWith('composer-')) return false;
  consume(event);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, $from.pos + direction * adjacent.nodeSize)).scrollIntoView());
  return true;
}

/** Enter inside one code block: leave on a closing fence or blank lines, else a new line that keeps the indent. */
function enterInCode(view: EditorView, event: KeyboardEvent): boolean {
  if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.isComposing) return false;
  if (selectionInOneCodeBlock(view.state)) {
    consume(event);
    const dispatch = (tr: Transaction) => view.dispatch(tr.scrollIntoView());
    return exitCodeBlockOnClosingFence(view.state, dispatch) || exitCodeBlockOnTrailingBlankLines(view) || indentedNewlineInCodeBlock(view.state, dispatch) || newlineInCode(view.state, dispatch);
  }
  if (!convertCodeFenceOnEnter(view.state, (tr) => view.dispatch(tr))) return false;
  return consume(event);
}

/** Enter the box did not take: split or lift a list item, leave an empty quote line, or split the line. */
function enterNewLine(view: EditorView, inListItem: boolean): boolean {
  const editor = (view.dom as TiptapEditorHTMLElement).editor;
  if (!editor) return splitBlockKeepMarks(view.state, (tr) => view.dispatch(tr.scrollIntoView()));
  if (inListItem && splitOrLiftListItem(editor, collapseShownMarkdownSource)) return true;
  const { $from } = view.state.selection;
  if (hasAncestor($from, 'blockquote') && $from.parent.content.size === 0 && editor.commands.lift('blockquote')) return true;
  // Parse shown Markdown first, or the split leaves each half with one delimiter.
  return editor
    .chain()
    .command(collapseShownMarkdownSource)
    .command(({ state, dispatch }) => splitBlockKeepMarks(state, dispatch))
    .scrollIntoView()
    .run();
}

export function handleComposerKeyDown(view: EditorView, event: KeyboardEvent, onKey: ComposerKeyHandler, lastKeydownCode: string): boolean {
  if (moveToBoundary(view, event) || stepCaret(view, event)) return true;
  if (event.key === 'Enter' && (event.isComposing || event.keyCode === 229)) {
    event.stopPropagation();
    return true;
  }
  // The code block's language field takes its own Enter.
  if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
    event.preventDefault();
    return true;
  }
  if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && selectionInOneCodeBlock(view.state)) {
    consume(event);
    return indentCodeBlock(view.state, event.shiftKey ? 'out' : 'in', (tr) => view.dispatch(tr));
  }
  if (enterInCode(view, event)) return true;
  if (event.key === 'Enter') {
    // On Android and iOS ProseMirror replays Enter as a made-up event whose code is always "Enter"; a software keyboard's real keydown has none.
    if (!(event instanceof KeyboardEvent)) Object.assign(event, { code: lastKeydownCode });
    const editor = (view.dom as TiptapEditorHTMLElement).editor;
    const inListItem = (editor?.isActive('taskItem') ?? false) || (editor?.isActive('listItem') ?? false);
    if (onKey('Enter', event, inListItem)) return consume(event);
    event.preventDefault();
    return enterNewLine(view, inListItem);
  }
  if (!onKey(event.key, event, false)) return false;
  return consume(event);
}

/** A bracket, quote, or emphasis marker typed over a selection wraps it instead of replacing it. */
export function handleComposerTextInput(view: EditorView, from: number, to: number, text: string): boolean {
  if (view.composing || text.length !== 1) return false;
  const closer = SURROUND_CLOSE[text];
  const { selection } = view.state;
  // An input method's preedit replaces a range even with nothing selected.
  if (!closer || !(selection instanceof TextSelection) || selection.empty || selection.from !== from || selection.to !== to) return false;
  // Chips, atoms, and styled text keep the default replacement, which keeps marks. Shown source is plain text, so it wraps.
  let touchesSpecial = false;
  view.state.doc.nodesBetween(from, to, (node) => {
    if ((node.isAtom && node.isInline && !node.isText) || (node.isText && node.marks.some((mark) => mark.type.name !== MARKDOWN_SOURCE_MARK))) {
      touchesSpecial = true;
      return false;
    }
    return true;
  });
  if (touchesSpecial) return false;
  if (!selectionInOneCodeBlock(view.state)) {
    const map = serializeEditorDoc(view.state.doc);
    if (selectionTouchesMentionBoundary(map.value, flatToMarkdown(map, pmToFlat(map, from)), flatToMarkdown(map, pmToFlat(map, to)))) return false;
  }
  const markTr = surroundSelectionWithMark(view.state, from, to, text);
  if (markTr) {
    view.dispatch(markTr);
    return true;
  }
  const tr = view.state.tr.insertText(closer, to).insertText(text, from);
  tr.setSelection(TextSelection.create(tr.doc, from + text.length, to + text.length));
  view.dispatch(tr);
  return true;
}
