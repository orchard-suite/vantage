// upstream: t3code apps/web/src/composer-block-shortcuts.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { Editor, type Extensions } from '@tiptap/core';
import { redo, undo } from '@tiptap/pm/history';
import { keydownHandler } from '@tiptap/pm/keymap';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, test, onTestFinished, vi } from 'bun:test';

import { ComposerBlockExtensions, ComposerCodeBlockExtension, ComposerListExtensions, ComposerTaskItemExtension, ComposerTaskListExtension } from './rich-doc/blocks.ts';
import { buildDocJson } from './rich-doc/build.ts';
import { serializeEditorDoc } from './rich-doc/serialize.ts';

// ProseMirror reads the platform once, when it first loads, which may be under another test file's browser; ask it which key Mod is.
let modIsMeta: boolean | undefined;
const metaA = { key: 'a', keyCode: 65, metaKey: true, ctrlKey: false, altKey: false, shiftKey: false } as unknown as KeyboardEvent;
const isModMeta = (view: EditorView): boolean => (modIsMeta ??= keydownHandler({ 'Mod-a': () => true })(view, metaA));

function chord(spec: string, mac = false) {
  const parts = spec.split('-');
  const key = parts.pop()!;
  const has = (name: string) => parts.includes(name);
  const base = key.length === 1 ? key.toUpperCase() : key;
  return {
    key: has('Shift') && /^\d$/.test(key) ? '!@#$%^&*('[Number(key) - 1]! : key,
    keyCode: base.length === 1 ? base.charCodeAt(0) : 0,
    shiftKey: has('Shift'),
    altKey: has('Alt'),
    metaKey: has('Mod') && mac,
    ctrlKey: has('Mod') && !mac,
    preventDefault() {},
    stopPropagation() {},
  } as unknown as KeyboardEvent;
}

function createEditor(value: string, extra: Extensions = []) {
  const editor = new Editor({
    extensions: [
      StarterKit.configure({
        blockquote: false,
        bulletList: false,
        codeBlock: false,
        heading: false,
        horizontalRule: false,
        listItem: false,
        orderedList: false,
        trailingNode: false,
        listKeymap: false,
      }),
      ComposerCodeBlockExtension,
      ...ComposerBlockExtensions,
      ...ComposerListExtensions,
      ComposerTaskListExtension,
      ComposerTaskItemExtension,
      ...extra,
    ],
    content: buildDocJson(value),
  });
  // Headless editors need the plugins installed explicitly because there is no mounted view.
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc)));
  onTestFinished(() => editor.destroy());
  return editor;
}

function press(value: string, spec: string, caret?: number) {
  const editor = createEditor(value);
  if (caret !== undefined) {
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, caret)));
  }
  const event = chord(spec, isModMeta(editor.view));
  const before = editor.state.doc;
  const handled = editor.extensionManager.plugins.some((plugin) => plugin.props.handleKeyDown?.call(plugin, editor.view, event));
  return {
    handled,
    changed: !editor.state.doc.eq(before),
    value: serializeEditorDoc(editor.state.doc).value,
  };
}

describe('modified Backspace in a list', () => {
  test('joins a line after a numbered list into its last item, like Backspace', () => {
    // Position 8 is the start of "b", below the list.
    expect(press('1. a\n\nb', 'Backspace', 8).value).toBe('1. ab');
    expect(press('1. a\n\nb', 'Mod-Backspace', 8).value).toBe('1. ab');
  });
});

describe('composer list normalization', () => {

  test.each(['- ', '4. ', '- [ ] '])('converts %j inserted in front of existing text', (marker) => {
    const editor = createEditor('existing text');
    editor.view.dispatch(editor.state.tr.insertText(marker, 1));
    const list = editor.state.doc.firstChild!;
    expect(list.type.name).toBe(marker.includes('[') ? 'taskList' : /^\d/.test(marker) ? 'orderedList' : 'bulletList');
    expect(list.firstChild?.textContent).toBe('existing text');
    expect(serializeEditorDoc(editor.state.doc).value).toBe(`${marker}existing text`);
  });

  test('waits for a non-composition transaction before changing paragraph structure', () => {
    const editor = createEditor('');
    editor.view.dispatch(editor.state.tr.insertText('- text').setMeta('composition', 1));
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
    editor.view.dispatch(editor.state.tr.insertText('日本語', 3, 7).setMeta('composition', 1));
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
    editor.view.dispatch(editor.state.tr.insertText('確定', 3, 6).setMeta('composition', 1));
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    for (const plugin of editor.state.plugins) {
      plugin.props.handleDOMEvents?.compositionend?.call(plugin, editor.view, new Event('compositionend') as CompositionEvent);
    }
    vi.runAllTimers();
    expect(editor.state.doc.firstChild?.type.name).toBe('bulletList');
    expect(serializeEditorDoc(editor.state.doc).value).toBe('- 確定');
    expect(undo(editor.state, editor.view.dispatch)).toBe(true);
    expect(editor.state.doc.textContent).toBe('');
    expect(redo(editor.state, editor.view.dispatch)).toBe(true);
    expect(editor.state.doc.firstChild?.type.name).toBe('bulletList');
  });

});
