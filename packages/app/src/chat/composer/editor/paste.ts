// upstream: t3code apps/web/src/components/composerInlineTokenPaste.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Text pasted or dropped into the message box. A paste keeps the links a
 * copied page carried, inserts Markdown as the blocks it writes, and lands
 * verbatim inside a code block or in shown Markdown source.
 */
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { Fragment, Slice, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { restorePastedMarkdownLinks } from '../../markdown/clipboard-paste.ts';
import { pastedChatLink } from '../../lib/chat-link.ts';
import { pastedMentionQueryLength } from '../composer-logic.ts';
import { collapseShownMarkdownSource } from '../markdown-source.ts';
import { collectComposerPromptInlineTokens } from '../mentions.ts';
import { flatToMarkdown, pmToFlat } from '../rich-doc/map.ts';
import { serializeEditorDoc } from '../rich-doc/serialize.ts';
import { MARKDOWN_SOURCE_MARK } from '../rich-text.ts';
import { markAsClipboardEdit } from '../undo-grouping.ts';
import { insertMarkdownParagraphs, scrollTiptapCaretIntoView } from './caret.ts';
import { hasAncestor, isInCode, isInCodeBlock } from './input-rules.ts';

export interface PastedComposerClipboard {
  readonly text: string;
}

// Matches ProseMirror's own clipboard parser, which a custom handlePaste bypasses. A leading BOM is not content, and kept it would stop a first-line fence from opening a code block.
export function readPastedPlainText(clipboardData: Pick<DataTransfer, 'getData'>): string {
  return clipboardData
    .getData('text/plain')
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n');
}

export function readPastedComposerClipboard(clipboardData: Pick<DataTransfer, 'getData'>, plainTextOnly = false): PastedComposerClipboard {
  const plain = readPastedPlainText(clipboardData);
  if (plainTextOnly || !plain) return { text: plain };
  const html = clipboardData.getData('text/html');
  return { text: pastedChatLink(plain, html) ?? restorePastedMarkdownLinks(plain, html) };
}

/** Inserts a paste at the selection; `newLineAt` puts it on a fresh line at that block boundary, in the same undo step. */
export function insertClipboardText(view: EditorView, paste: PastedComposerClipboard, newLineAt?: number): boolean {
  const { text: pastedText } = paste;
  if (!pastedText) return false;
  const onNewLine = newLineAt !== undefined;
  // Verbatim inside fences: parsing Markdown there would split blocks and make chips.
  if (!onNewLine && isInCodeBlock(view)) {
    const { from, to } = view.state.selection;
    view.dispatch(markAsClipboardEdit(view.state.tr.insertText(pastedText, from, to), 'paste').scrollIntoView());
    return true;
  }
  // Shown Markdown source is parsed when the caret leaves, so one line pastes into it as text.
  const sourceType = view.state.schema.marks[MARKDOWN_SOURCE_MARK];
  const { from: pasteFrom, to: pasteTo, $from: $pasteFrom } = view.state.selection;
  if (!onNewLine && sourceType?.isInSet($pasteFrom.marks()) && !pastedText.includes('\n') && collectComposerPromptInlineTokens(`${pastedText}\n`).length === 0) {
    view.dispatch(markAsClipboardEdit(view.state.tr.insertText(pastedText, pasteFrom, pasteTo), 'paste').scrollIntoView());
    return true;
  }
  let text = pastedText;
  const tokens = collectComposerPromptInlineTokens(`${text}\n`);
  if (tokens.at(-1)?.end === text.length) text += ' ';
  if (!onNewLine && tokens[0]?.start === 0) {
    const map = serializeEditorDoc(view.state.doc);
    const offset = flatToMarkdown(map, pmToFlat(map, view.state.selection.from));
    if (offset > 0 && !/\s/.test(map.value[offset - 1] ?? '')) text = ` ${text}`;
  }
  const { $from } = view.state.selection;
  const lineBefore = onNewLine ? '' : $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
  const literalLength = pastedMentionQueryLength(lineBefore, text);
  const editor = (view.dom as TiptapEditorHTMLElement).editor;
  if (!editor) return true;
  const $paste = onNewLine ? view.state.doc.resolve(newLineAt) : view.state.selection.$from;
  const nested = ['listItem', 'taskItem', 'blockquote'].some((name) => hasAncestor($paste, name));
  insertMarkdownParagraphs(text, { styling: true, blocks: !nested, literalLength }, (content) => {
    editor
      .chain()
      .command(({ tr }) => {
        markAsClipboardEdit(tr, 'paste');
        const paragraph = tr.doc.type.schema.nodes['paragraph'];
        if (newLineAt !== undefined && paragraph) {
          tr.insert(newLineAt, paragraph.create());
          tr.setSelection(TextSelection.create(tr.doc, newLineAt + 1));
        }
        return true;
      })
      // Pasted chips and lines would split shown Markdown, so parse it first.
      .command(collapseShownMarkdownSource)
      .command(({ tr, commands }) => {
        const nodes = Array.isArray(content) ? content.map((json) => tr.doc.type.schema.nodeFromJSON(json)) : [];
        const first = nodes[0];
        const last = nodes.at(-1);
        if (!first || !last || nodes.length < 2 || !nodes.every((node) => node.isBlock)) return commands.insertContent(content);
        // Open paragraph edges join the caret's line and the text after it, as typed lines do.
        const open = (node: ProseMirrorNode) => (node.type.name === 'paragraph' ? 1 : 0);
        tr.replaceSelection(new Slice(Fragment.from(nodes), open(first), open(last)));
        return true;
      })
      .command(({ tr }) => {
        // Step past a pasted rule so the next key cannot replace it, adding a line after it when none follows.
        const { selection } = tr;
        if (!(selection instanceof NodeSelection) || !selection.node.isBlock) return true;
        const paragraph = tr.doc.type.schema.nodes['paragraph'];
        if (!tr.doc.resolve(selection.to).nodeAfter?.isTextblock && paragraph) tr.insert(selection.to, paragraph.create());
        tr.setSelection(TextSelection.create(tr.doc, selection.to + 1));
        return true;
      })
      .run();
  });
  scrollTiptapCaretIntoView(editor);
  return true;
}

/** A drop of text from outside the box lands where it was let go. Files and drags inside the box keep ProseMirror's own drop. */
export function dropClipboardText(view: EditorView, event: DragEvent, moved: boolean): boolean {
  const data = event.dataTransfer;
  if (moved || view.dragging || !data || data.files.length > 0) return false;
  const target = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!target || !readPastedPlainText(data)) return false;
  let pos = target.pos;
  const $target = view.state.doc.resolve(pos);
  if (!$target.parent.inlineContent) {
    // Between blocks, fill a next empty paragraph (an empty box's padding) or start a new line; a nearby selection would replace or join a block.
    const isEmptyParagraph = (node: ProseMirrorNode | null) => node?.type.name === 'paragraph' && node.content.size === 0;
    if (isEmptyParagraph($target.nodeAfter)) pos += 1;
    else if (isEmptyParagraph($target.nodeBefore)) pos -= 1;
    else {
      const index = $target.index();
      const paragraph = view.state.schema.nodes['paragraph'];
      // Between list items a paragraph does not fit; ProseMirror's drop adds an item there.
      if (!paragraph || !$target.parent.canReplaceWith(index, index, paragraph)) return false;
      view.focus();
      return insertClipboardText(view, readPastedComposerClipboard(data), pos);
    }
  }
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
  // Handling the drop skips ProseMirror's own focus call.
  view.focus();
  return insertClipboardText(view, readPastedComposerClipboard(data, isInCode(view)));
}
