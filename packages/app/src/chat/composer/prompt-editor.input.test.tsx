// upstream: t3code apps/web/src/components/ComposerPromptEditorTiptap.input.browser.test.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * What the box does with what a person types, pastes, and presses, ported
 * from T3's own. T3's skill chips, context chips with file bytes, dictation,
 * and drops placed by layout have no form here: Sprout's box takes no skills,
 * its chips name hub things with no bytes behind them, it has no voice yet,
 * and the test browser lays nothing out.
 */
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, cleanup, render } from '@testing-library/react';
import type { Editor, TiptapEditorHTMLElement } from '@tiptap/core';
import { useState } from 'react';
import { isMac } from './dispatch.ts';
import { PromptEditor, type PromptCommandKey } from './prompt-editor.tsx';
import { serializeEditorDoc } from './rich-doc/serialize.ts';

withDom();
afterEach(() => {
  cleanup();
});

type CommandKeys = (key: PromptCommandKey, event: KeyboardEvent) => boolean;

function Box({ value, onCommandKeyDown }: { readonly value: string; readonly onCommandKeyDown: CommandKeys }) {
  const [prompt, setPrompt] = useState({ value, cursor: value.length });
  return (
    <PromptEditor
      draftKey="c1"
      value={prompt.value}
      cursor={prompt.cursor}
      onChange={(change) => setPrompt({ value: change.value, cursor: change.cursor })}
      onCommandKeyDown={onCommandKeyDown}
      placeholder=""
      roomy={false}
    />
  );
}

async function mountEditor(value: string, onCommandKeyDown: CommandKeys = () => false): Promise<Editor> {
  const { container } = render(<Box value={value} onCommandKeyDown={onCommandKeyDown} />);
  await act(async () => {});
  const element = container.querySelector<TiptapEditorHTMLElement>('.tiptap');
  if (!element?.editor) throw new Error('the box did not mount');
  return element.editor;
}

const markdown = (editor: Editor): string => serializeEditorDoc(editor.state.doc).value;

/** Types as the browser's input does, through the editor's input rules. */
function typeText(editor: Editor, from: number, to: number, text: string): void {
  const insert = () => editor.state.tr.insertText(text, from, to);
  if (!editor.view.someProp('handleTextInput', (handler) => handler(editor.view, from, to, text, insert))) editor.view.dispatch(insert());
}

function typeAtCaret(editor: Editor, text: string): void {
  for (const char of text) {
    const { from, to } = editor.state.selection;
    typeText(editor, from, to, char);
  }
}

function textWithMark(editor: Editor, name: string): string[] {
  const text: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.isText && node.marks.some((mark) => mark.type.name === name)) text.push(node.textContent);
  });
  return text;
}

function paste(editor: Editor, text: string): void {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', text);
  editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, cancelable: true }));
}

describe('typing into the box', () => {
  test('keeps a typed underscore literal after a word that opens with one', async () => {
    const value = 'clean _build and node';
    const editor = await mountEditor(value);
    await act(async () => {
      editor.commands.focus('end');
      const { from, to } = editor.state.selection;
      typeText(editor, from, to, '_');
    });
    expect(markdown(editor)).toBe(`${value}_`);
    expect(textWithMark(editor, 'italic')).toEqual([]);
    expect(textWithMark(editor, 'code')).toEqual([]);
  });

  test('toggles italic with Mod+i at a collapsed caret', async () => {
    const editor = await mountEditor('ship it');
    // ProseMirror reads the platform once, when it first loads in the process, so Mod is whichever of Command and Control it took.
    const chord = (): void => {
      const before = editor.state;
      for (const mod of isMac() ? (['metaKey', 'ctrlKey'] as const) : (['ctrlKey', 'metaKey'] as const)) {
        editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', [mod]: true, bubbles: true, cancelable: true }));
        if (editor.state !== before) return;
      }
    };
    await act(async () => {
      editor.commands.focus('end');
      typeAtCaret(editor, ' ');
      chord();
      typeAtCaret(editor, 'now');
      chord();
      typeAtCaret(editor, ' done');
    });
    expect(markdown(editor)).toBe('ship it *now* done');
    expect(textWithMark(editor, 'italic')).toEqual(['now']);
  });

  test('a marker typed over selected text surrounds it', async () => {
    const editor = await mountEditor('word');
    await act(async () => {
      editor.commands.setTextSelection({ from: 1, to: 5 });
      typeText(editor, 1, 5, '*');
    });
    expect(markdown(editor)).toBe('*word*');
  });

  test('gives the replayed Enter the key code of the real keydown, so a software keyboard reads as one', async () => {
    for (const [key, code] of [['Unidentified', ''], ['Enter', 'Enter']] as const) {
      const seen: string[] = [];
      const editor = await mountEditor('first', (commandKey, event) => {
        if (commandKey === 'enter') seen.push(event.code);
        return true;
      });
      const { view } = editor;
      // Chrome on Android: ProseMirror ignores the real keydown and replays Enter from the DOM change.
      const replayed = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key: 'Enter', code: 'Enter', keyCode: 13 });
      await act(async () => {
        view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true }));
        view.someProp('handleKeyDown', (handler) => handler(view, replayed as KeyboardEvent));
      });
      expect(seen.at(-1)).toBe(code);
      cleanup();
    }
  });
});

describe('a draft put back in the box', () => {
  test('keeps the typed underscores of a word', async () => {
    const value = 'Check why __init__ is called twice';
    const editor = await mountEditor(value);
    expect(editor.state.doc.textContent).toBe(value);
  });

  test('keeps dollar names as words that can be edited, and a paste of them too', async () => {
    const value = 'echo $HOME $PATH $anything $notaskill $20 $20k ';
    const editor = await mountEditor(value);
    expect(editor.state.doc.textContent).toBe(value);
    expect(markdown(editor)).toBe(value);
    await act(async () => {
      editor.commands.setTextSelection('echo $HO'.length + 1);
      editor.commands.insertContent('X');
    });
    expect(markdown(editor)).toBe(value.replace('$HOME', '$HOXME'));
    await act(async () => {
      editor.commands.selectAll();
      paste(editor, value);
    });
    expect(markdown(editor)).toBe(value);
  });

  test('shows nested styling as Markdown while the caret is in it, and styles it again when the caret leaves', async () => {
    const value = '**a *b* c** d';
    const editor = await mountEditor(value);
    await act(async () => {
      editor.commands.focus('a b'.length + 1);
    });
    expect(editor.state.doc.textContent).toBe(value);
    expect(textWithMark(editor, 'bold')).toEqual([]);
    await act(async () => {
      editor.commands.focus('end');
    });
    expect(editor.state.doc.textContent).toBe('a b c d');
    expect(textWithMark(editor, 'bold')).toEqual(['a ', 'b', ' c']);
    expect(textWithMark(editor, 'italic')).toEqual(['b']);
    expect(markdown(editor)).toBe(value);
  });
});

describe('a paste', () => {
  // Tiptap's paste rules once styled the pasted text a second time.
  for (const pasted of ['Read https://example.com/_handle_/status/1 and open src/__test__.tsx', 'signal = (7 * 2**3 * 5)**4']) {
    test(`sends ${JSON.stringify(pasted)} as pasted`, async () => {
      const editor = await mountEditor('');
      await act(async () => {
        paste(editor, pasted);
      });
      expect(markdown(editor)).toBe(pasted);
    });
  }

  // Pasted lines land as if typed: the first continues the caret's line, the last runs into the text after it.
  test('of two lines lands at the caret, and typing goes on from its end', async () => {
    const editor = await mountEditor('before after');
    await act(async () => {
      editor.commands.setTextSelection('before '.length + 1);
      paste(editor, 'foo\nbar');
    });
    expect(markdown(editor)).toBe('before foo\nbarafter');
    await act(async () => {
      typeAtCaret(editor, '!');
    });
    expect(markdown(editor)).toBe('before foo\nbar!after');
  });
});
