/**
 * The message box, for a test: find it, type into it, read its draft, and
 * put the caret somewhere. The box is a rich text editor, so typing goes
 * through the editor the way a person's input does, and its draft reads
 * back as the Markdown it holds.
 */
import type { TiptapEditorHTMLElement, Editor } from '@tiptap/core';
import { act } from '@testing-library/react';
import { buildDocJson } from '../composer/rich-doc/build.ts';
import { serializeEditorDoc } from '../composer/rich-doc/serialize.ts';
import { selectMarkdownOffset } from '../composer/editor/caret.ts';
import { page } from './page.ts';

export const promptBox = (): HTMLElement => page().getByRole('textbox', { name: 'Message Sprout' });

function editorOf(box: HTMLElement): Editor {
  const editor = (box as TiptapEditorHTMLElement).editor;
  if (!editor) throw new Error('the message box has no editor');
  return editor;
}

/** Lets the box take in a draft it was just handed, as the next event a person makes would. */
const settleBox = (): Promise<void> => act(async () => {});

/** Replaces the draft with these words, as a person typing them would. */
export async function typeInto(words: string): Promise<void> {
  await settleBox();
  act(() => {
    const editor = editorOf(promptBox());
    editor.commands.setContent(buildDocJson(words, { styling: true }));
    selectMarkdownOffset(editor, words, words.length);
  });
}

/** The draft the box holds, as Markdown. */
export const promptValue = (): string => serializeEditorDoc(editorOf(promptBox()).state.doc).value;

/** Puts the caret at this offset into the draft's Markdown. */
export async function placeCaret(at: number): Promise<void> {
  await settleBox();
  act(() => {
    const editor = editorOf(promptBox());
    selectMarkdownOffset(editor, promptValue(), at);
  });
}

/** What the box shows while it is empty. */
export const promptPlaceholder = (): string | null => promptBox().getAttribute('aria-placeholder');
