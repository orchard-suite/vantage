// upstream: t3code apps/web/src/components/ComposerPromptEditorTiptap.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/** Where the caret is and how it shows: placed by Markdown offset, kept in view, and still when the box rests. */
import type { Editor as TiptapEditor, JSONContent } from '@tiptap/core';
import { buildTiptapContent } from '../rich-doc/build.ts';
import { flatToPm, markdownToFlat } from '../rich-doc/map.ts';
import { serializeEditorDoc, serializedMarkdownOffset } from '../rich-doc/serialize.ts';

export interface ComposerSelectionRange {
  start: number;
  end: number;
}

/** Whether a selection of some text appeared or moved, which a person sees. */
export function didComposerSelectionChangeVisibly(previous: ComposerSelectionRange, next: ComposerSelectionRange | null): boolean {
  return next !== null && next.start !== next.end && (next.start !== previous.start || next.end !== previous.end);
}

// Pausing native caret blink after 15s of rest keeps Chromium's compositor idle when nothing changes.
export function installSteadyIdleCaret(editor: TiptapEditor) {
  if (typeof CSS === 'undefined' || !CSS.supports?.('caret-animation', 'manual')) return;
  const { view } = editor;
  const controller = new AbortController();
  const idleDelayMs = 15_000;
  let timer: number | undefined;
  let activeUntil = 0;

  const clearIdle = () => {
    window.clearTimeout(timer);
    timer = undefined;
    view.dom.removeAttribute('data-idle-caret');
  };

  const settle = () => {
    const remaining = activeUntil - performance.now();
    if (remaining > 0) {
      timer = window.setTimeout(settle, remaining);
      return;
    }
    timer = undefined;
    if (view.hasFocus() && !view.composing) {
      view.dom.setAttribute('data-idle-caret', '');
    }
  };

  const wake = () => {
    activeUntil = performance.now() + idleDelayMs;
    if (timer !== undefined) return;
    view.dom.removeAttribute('data-idle-caret');
    timer = window.setTimeout(settle, idleDelayMs);
  };

  const onSelectionUpdate = () => {
    if (view.hasFocus()) wake();
  };

  for (const eventType of ['focus', 'keydown', 'pointerdown', 'beforeinput', 'compositionstart', 'compositionend']) {
    view.dom.addEventListener(eventType, wake, { signal: controller.signal });
  }
  view.dom.addEventListener('blur', clearIdle, { signal: controller.signal });
  editor.on('selectionUpdate', onSelectionUpdate);
  if (view.hasFocus()) wake();

  return () => {
    controller.abort();
    editor.off('selectionUpdate', onSelectionUpdate);
    clearIdle();
  };
}

/** Split newlines into paragraphs; trailing hard breaks render no visible line. */
export function insertMarkdownParagraphs(
  value: string,
  options: {
    styling: boolean;
    blocks?: boolean;
    literalText?: boolean;
    literalLength?: number;
  },
  insertContent: (content: JSONContent[] | JSONContent) => void,
): void {
  const blocks = buildTiptapContent(value, options);
  if (blocks.length === 1 && blocks[0]?.type === 'paragraph') {
    const inline = (blocks[0]?.content ?? []) as JSONContent[];
    if (inline.length === 0) return;
    insertContent(inline);
    return;
  }
  insertContent(blocks as JSONContent[]);
}

/** Placing the caret can show Markdown markers, so place it again in the shown source. */
export function selectMarkdownOffset(editor: TiptapEditor, source: string, offset: number): void {
  for (let pass = 0; pass < 2; pass += 1) {
    const map = serializeEditorDoc(editor.state.doc);
    const pos = flatToPm(map, markdownToFlat(map, serializedMarkdownOffset(source, map.value, offset)));
    const { selection } = editor.state;
    if (pass > 0 && selection.empty && selection.from === pos) return;
    editor.commands.setTextSelection(pos);
  }
}

/** Native scrolling follows only real input; explicitly reveal programmatically placed carets. */
export function scrollTiptapCaretIntoView(editor: TiptapEditor): void {
  editor.view.dispatch(editor.state.tr.scrollIntoView());
}

/** Scrolls only the editor's own box: a mounting composer must not move the timeline or page. */
export function revealCaretInEditor(editor: TiptapEditor): void {
  const scroller = editor.view.dom;
  const caret = editor.view.coordsAtPos(editor.state.selection.head);
  const box = scroller.getBoundingClientRect();
  // Padding can be reserved for controls drawn over the box, such as mobile pending-answer actions.
  const style = getComputedStyle(scroller);
  const bottom = box.bottom - parseFloat(style.paddingBottom);
  const top = box.top + parseFloat(style.paddingTop);
  if (caret.bottom > bottom) scroller.scrollTop += caret.bottom - bottom;
  else if (caret.top < top) scroller.scrollTop -= top - caret.top;
}

export function caretLineRect(range: Range, edge: 'start' | 'end'): DOMRect | null {
  const collapsedRects = Array.from(range.getClientRects()).filter((rect) => rect.height > 0);
  const collapsedRect = edge === 'start' ? collapsedRects.at(-1) : collapsedRects[0];
  if (collapsedRect) return collapsedRect;

  const container = range.startContainer;
  if (container.nodeType === 3) {
    const textNode = container as Text;
    if (textNode.data.length === 0) return null;
    const probeStart = Math.max(0, Math.min(edge === 'start' ? range.startOffset : range.startOffset - 1, textNode.data.length - 1));
    const probeRange = document.createRange();
    probeRange.setStart(textNode, probeStart);
    probeRange.setEnd(textNode, probeStart + 1);
    const probeRect = Array.from(probeRange.getClientRects()).find((rect) => rect.height > 0);
    if (probeRect) return probeRect;
    const boundingRect = probeRange.getBoundingClientRect();
    return boundingRect.height > 0 ? boundingRect : null;
  }

  if (!(container instanceof HTMLElement)) return null;
  const neighbour = container.childNodes[Math.max(0, range.startOffset - 1)] ?? container.childNodes[range.startOffset];
  if (neighbour instanceof HTMLElement) {
    const neighbourRect = neighbour.getBoundingClientRect();
    if (neighbourRect.height > 0) return neighbourRect;
  } else if (neighbour instanceof Text && neighbour.data.length > 0) {
    const isBeforeCaret = neighbour === container.childNodes[range.startOffset - 1];
    const probeStart = isBeforeCaret ? neighbour.data.length - 1 : 0;
    const probeRange = document.createRange();
    probeRange.setStart(neighbour, probeStart);
    probeRange.setEnd(neighbour, probeStart + 1);
    const probeRect = Array.from(probeRange.getClientRects()).find((rect) => rect.height > 0);
    if (probeRect) return probeRect;
  }
  const containerRect = container.getBoundingClientRect();
  return containerRect.height > 0 ? containerRect : null;
}
