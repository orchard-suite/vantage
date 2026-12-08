// upstream: t3code apps/web/src/composer-rich-text-doc.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { Editor, getSchemaByResolvedExtensions, Node, resolveExtensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskList } from '@tiptap/extension-task-list';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, test } from 'bun:test';
import { collapseExpandedComposerCursor } from './composer-logic.ts';

import { ComposerBlockExtensions, ComposerCodeBlockExtension, ComposerListExtensions, ComposerTaskItemExtension } from './rich-doc/blocks.ts';
import { buildDocJson } from './rich-doc/build.ts';
import { caretTakesMarksBefore, flatToMarkdown, flatToPm, markdownToFlat, pmToFlat, stepCaretAcrossStyledEdge } from './rich-doc/map.ts';
import { ComposerBoldExtension, ComposerCodeExtension, ComposerItalicExtension, ComposerStrikeExtension, surroundSelectionWithMark } from './rich-doc/marks.ts';
import { serializeEditorDoc, serializeSelection } from './rich-doc/serialize.ts';
function stubAtom(name: string, attrs: Record<string, { default: unknown }>) {
  return Node.create({
    name,
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes: () => attrs,
  });
}

const schema = getSchemaByResolvedExtensions(
  resolveExtensions([
    StarterKit.configure({
      blockquote: false,
      bulletList: false,
      codeBlock: false,
      heading: false,
      horizontalRule: false,
      listItem: false,
      orderedList: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
      code: false,
    }),
    ComposerCodeExtension,
    stubAtom('composer-mention', { address: { default: '' }, source: { default: '' } }),
    TaskList,
    ComposerTaskItemExtension,
    ComposerCodeBlockExtension,
    ...ComposerListExtensions,
    ...ComposerBlockExtensions,
  ]),
);

function roundTrip(value: string) {
  const json = buildDocJson(value);
  const doc = ProseMirrorNode.fromJSON(schema, json);
  // `insertContent` validates every node against the schema; `fromJSON` does not.
  doc.check();
  return serializeEditorDoc(doc);
}

describe('editable math source', () => {
  test.each(['Area $x_i^2$ after'])('keeps TeX editable and round trips its source: %s', (source) => {
    const map = roundTrip(source);
    expect(map.value).toBe(source);
    expect(map.runs.some((run) => run.nodeName === 'composer-math')).toBe(false);
    const doc = schema.nodeFromJSON(buildDocJson(source));
    expect(serializeSelection(doc, 1, doc.content.size - 1)).toBe(source);
  });
});

// Plain mode: the same engine with the mark extensions off. Markers stay
// literal characters and task lines stay paragraphs.
const plainSchema = getSchemaByResolvedExtensions(
  resolveExtensions([
    StarterKit.configure({
      blockquote: false,
      bulletList: false,
      codeBlock: false,
      heading: false,
      horizontalRule: false,
      listItem: false,
      orderedList: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
      bold: false,
      italic: false,
      strike: false,
      code: false,
    }),
    stubAtom('composer-mention', { address: { default: '' }, source: { default: '' } }),
    TaskList,
    ComposerTaskItemExtension,
  ]),
);

function roundTripPlain(value: string) {
  const json = buildDocJson(value, { styling: false });
  const doc = ProseMirrorNode.fromJSON(plainSchema, json);
  return serializeEditorDoc(doc);
}

describe('literal editor answers', () => {
  const makeDoc = (value: string) =>
    ProseMirrorNode.fromJSON(
      plainSchema,
      buildDocJson(value, {
        literalText: true,
      }),
    );

  test.each(['  - [X] done\n\n**keep** €20 @SW-12  \n'])('preserves the complete answer through selection and serialization', (value) => {
    const doc = makeDoc(value);
    doc.check();
    const serialized = serializeEditorDoc(doc);
    expect(serialized.value).toBe(value);
    expect(serializeSelection(doc, 1, doc.content.size - 1)).toBe(value);
    for (let offset = 0; offset <= value.length; offset += 1) {
      expect(collapseExpandedComposerCursor(value, flatToMarkdown(serialized, offset), true)).toBe(offset);
    }
  });
});

describe('composer rich text document model', () => {
  test.each([
    'plain text',
    'hello **bold** world',
    'a *italic* word and `code` here',
    'struck ~~out~~ now',
    '**a `code` c**',
    'line one\nline two',
    'trailing newline\n',
    '1. foo\n2. asdf\n',
    '- [x] done\n- [ ] next',
    '- [ ] parent\n  - [ ] child\n  - [ ] sibling\n- [ ] uncle',
    'para\n- [ ] task\n\npara',
    '@"shop/Sale prices" and $20 please',
    'snake_case stays literal',
    '**bold** then @SW-12 then *italic*',
  ])('round-trips %s through a real ProseMirror document', (value) => {
    expect(roundTrip(value).value).toBe(value);
  });

  test.each(['text\n\n', 'para\n- [ ] task\npara', '**before @SW-12 after**'])('maps editable positions in %s', (value) => {
    const doc = ProseMirrorNode.fromJSON(schema, buildDocJson(value));
    const map = serializeEditorDoc(doc);
    for (let flat = 0; flat <= map.docLength; flat += 1) {
      const position = flatToPm(map, flat);
      expect(doc.resolve(position).parent.isTextblock).toBe(true);
      expect(pmToFlat(map, position)).toBe(flat);
      expect(markdownToFlat(map, flatToMarkdown(map, flat))).toBe(flat);
    }
  });

  test.each([
    { parts: [{ text: 'hello ', marks: ['bold'] }], expected: '**hello** ' },
    { parts: [{ text: ' hello ', marks: ['code'] }], expected: '` hello `' },
  ])('keeps boundary whitespace outside emphasis in $expected', ({ parts, expected }) => {
    const doc = schema.node('doc', null, [
      schema.node(
        'paragraph',
        null,
        parts.map(({ text, marks }) =>
          schema.text(
            text,
            marks.map((name) => schema.mark(name)),
          ),
        ),
      ),
    ]);
    const map = serializeEditorDoc(doc);
    expect(map.value).toBe(expected);
    const rebuilt = ProseMirrorNode.fromJSON(schema, buildDocJson(map.value));
    expect(rebuilt.textContent).toBe(doc.textContent);
    expect(serializeEditorDoc(rebuilt).value).toBe(map.value);
    for (let flat = 0; flat <= map.docLength; flat += 1) {
      expect(pmToFlat(map, flatToPm(map, flat))).toBe(flat);
      expect(markdownToFlat(map, flatToMarkdown(map, flat))).toBe(flat);
      if (flat < map.docLength && !/\s/.test(doc.textContent[flat]!)) {
        expect(rebuilt.resolve(flat + 1).nodeAfter!.marks.map((mark) => mark.type.name)).toEqual(doc.resolve(flat + 1).nodeAfter!.marks.map((mark) => mark.type.name));
      }
    }
  });

  test.each(['hello **bold** stays literal', '- [ ] stays a paragraph', '**bold** then @SW-12 then *italic*'])('round-trips %s byte-identically in plain mode', (value) => {
    expect(roundTripPlain(value).value).toBe(value);
  });

  test.each([
    '- one\n- two',
    '* star\n* star two',
    '1. first\n2. second',
    '3. starts at three\n4. four',
    '- parent\n  - child\n  - sibling\n- uncle',
    '1. ordered\n   - bullet child\n2. next',
    '- [ ] task\n- bullet after',
    'para\n- item\n\npara',
    '- item\n\n- after a blank',
    '- item one\n```ts\ncode\n```\n- item two',
  ])('round-trips the list %s through a real ProseMirror document', (value) => {
    expect(roundTrip(value).value).toBe(value);
  });

  test('keeps a ten-digit number at line start as a paragraph, not an ordered list', () => {
    const json = buildDocJson('1234567890. call me');
    expect(json.content?.[0]?.type).toBe('paragraph');
  });

  test.each(['> line one\n> line two', '> **bold** and @SW-12 inside', 'before\n> quoted', '> quoted\n\ncomment'])('round-trips the quote %s through a real ProseMirror document', (value) => {
    expect(roundTrip(value).value).toBe(value);
  });

  describe('a paragraph after a quote', () => {
    const paragraph = (text?: string) => ({
      type: 'paragraph',
      ...(text ? { content: [{ type: 'text', text }] } : {}),
    });
    const quote = (...lines: string[]) => ({
      type: 'blockquote',
      attrs: { prefix: '> ' },
      content: lines.map((line) => paragraph(line)),
    });
    const serialize = (...content: object[]) => {
      const doc = ProseMirrorNode.fromJSON(schema, { type: 'doc', content });
      doc.check();
      return { doc, map: serializeEditorDoc(doc) };
    };

    test('is written after a blank line, or Markdown folds it into the quote', () => {
      expect(serialize(quote('quoted'), paragraph('Comment to it')).map.value).toBe('> quoted\n\nComment to it');
      expect(serialize(quote('a', 'b'), paragraph('comment')).map.value).toBe('> a\n> b\n\ncomment');
    });

    test('keeps every offset mapped through the blank line', () => {
      const { doc, map } = serialize(quote('quoted'), paragraph('Comment'));
      for (let flat = 0; flat <= map.docLength; flat += 1) {
        expect(markdownToFlat(map, flatToMarkdown(map, flat))).toBe(flat);
      }
      // The caret on the end of the quote stays on it, and the blank line is
      // not a place to type: it clamps to the start of the comment.
      expect(flatToMarkdown(map, 'quoted'.length)).toBe('> quoted'.length);
      expect(markdownToFlat(map, '> quoted\n'.length)).toBe('quoted'.length + 1);
      expect(flatToMarkdown(map, 'quoted'.length + 1)).toBe('> quoted\n\n'.length);
      expect(flatToPm(map, 'quoted'.length + 1)).toBe(doc.child(0).nodeSize + 1);
    });
  });

  describe('a paragraph after a list', () => {
    test.each([
      ['a numbered list', '1. a\n2. b\n3. c', 0],
      ['a task list', '- [ ] a', 0],
    ])('is written after a blank line after %s, or Markdown folds it into the last item', (_kind, list, emptyLines) => {
      const listJson = buildDocJson(list);
      const doc = ProseMirrorNode.fromJSON(schema, {
        type: 'doc',
        content: [...listJson.content, ...Array.from({ length: emptyLines }, () => ({ type: 'paragraph' })), { type: 'paragraph', content: [{ type: 'text', text: 'd' }] }],
      });
      doc.check();
      expect(doc.childCount).toBe(2 + emptyLines);
      const { value } = serializeEditorDoc(doc);
      expect(value).toBe(`${list}\n\n${'\n'.repeat(emptyLines)}d`);
      const reopened = ProseMirrorNode.fromJSON(schema, buildDocJson(value));
      expect(reopened.toJSON()).toEqual(doc.toJSON());
    });
  });

  test.each(['---', 'text\n***\nmore'])('round-trips the rule %s through a real ProseMirror document', (value) => {
    expect(roundTrip(value).value).toBe(value);
  });

  test.each(['# Heading', '#1234 is a pull request, not a heading', 'text\n# Heading\ntext', '# Heading\n- item\n> quote\n---'])('round-trips the heading %s through a real ProseMirror document', (value) => {
    expect(roundTrip(value).value).toBe(value);
  });

  test.each([
    '```ts\nconst a = 1;\n```',
    'before\n```ts\nconst a = 1;\n```\nafter',
    '```ts\n  indented\n    deeper\n```',
    '~~~py\ncode\n~~~',
    '````\n```\n````',
    '```ts\ncode without a closing fence',
    '```ts\n**not bold** and @SW-12 stay literal\n```',
  ])('round-trips the fenced block %s', (value) => {
    expect(roundTrip(value).value).toBe(value);
  });

  test('writes code holding a closing fence inside a longer fence', () => {
    const doc = ProseMirrorNode.fromJSON(schema, {
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { fence: '```', close: '\n```' },
          content: [{ type: 'text', text: 'initial\n```\nsecret' }],
        },
      ],
    });
    const stored = serializeEditorDoc(doc).value;
    expect(stored).toBe('````\ninitial\n```\nsecret\n````');
    expect(buildDocJson(stored).content).toHaveLength(1);
    expect(roundTrip(stored).value).toBe(stored);
  });

  test("keeps a chip's source in a fence as literal text", () => {
    const value = '```\nsee @SW-12 now ok\n```\nafter';
    const doc = ProseMirrorNode.fromJSON(schema, buildDocJson(value));
    const map = serializeEditorDoc(doc);
    expect(map.value).toBe(value);
    expect(map.runs.filter((run) => run.kind === 'token')).toEqual([]);
    for (let flat = 0; flat <= map.docLength; flat += 1) {
      expect(markdownToFlat(map, flatToMarkdown(map, flat))).toBe(flat);
    }
  });
});

describe('serializeSelection', () => {
  function copy(value: string, first: string, last: string) {
    const doc = ProseMirrorNode.fromJSON(schema, buildDocJson(value));
    let from = -1;
    let to = -1;
    doc.descendants((node, pos) => {
      if (!node.isText) return true;
      const text = node.text ?? '';
      if (from < 0 && text.includes(first)) from = pos + text.indexOf(first);
      if (text.includes(last)) to = pos + text.lastIndexOf(last) + last.length;
      return false;
    });
    return serializeSelection(doc, from, to);
  }

  test('keeps the markers of the list items it spans', () => {
    expect(copy('- one\n- two\n- three', 'one', 'two')).toBe('- one\n- two');
    expect(copy('3) one\n4) two', 'one', 'two')).toBe('3) one\n4) two');
    expect(copy('- [ ] one\n- [x] two', 'one', 'two')).toBe('- [ ] one\n- [x] two');
  });
});

describe('caret stops at styled edges', () => {
  function stateAt(value: string, pmPos: number) {
    const doc = ProseMirrorNode.fromJSON(schema, buildDocJson(value));
    return EditorState.create({ doc, selection: TextSelection.create(doc, pmPos) });
  }

  function typed(state: EditorState, text: string) {
    return serializeEditorDoc(state.apply(state.tr.insertText(text)).doc).value;
  }

  test('lets the caret step out in front of bold that starts the line', () => {
    const inside = stateAt('**bold** tail', 1);
    expect(caretTakesMarksBefore(inside)).toBe(false);
    expect(typed(inside, 'x')).toBe('**xbold** tail');

    const step = stepCaretAcrossStyledEdge(inside, -1);
    expect(step).not.toBeNull();
    const outside = inside.apply(step!);
    expect(caretTakesMarksBefore(outside)).toBe(true);
    expect(typed(outside, 'x')).toBe('x**bold** tail');
    expect(stepCaretAcrossStyledEdge(outside, -1)).toBeNull();

    const back = outside.apply(stepCaretAcrossStyledEdge(outside, 1)!);
    expect(typed(back, 'x')).toBe('**xbold** tail');
  });

  test('lets the caret step out after bold that ends the line', () => {
    const inside = stateAt('head **bold**', 10);
    expect(caretTakesMarksBefore(inside)).toBe(true);
    expect(typed(inside, 'x')).toBe('head **boldx**');
    expect(stepCaretAcrossStyledEdge(inside, -1)).toBeNull();

    const outside = inside.apply(stepCaretAcrossStyledEdge(inside, 1)!);
    expect(caretTakesMarksBefore(outside)).toBe(false);
    expect(typed(outside, 'x')).toBe('head **bold**x');
  });
});

describe('inline code entry', () => {
  const editors: Editor[] = [];
  afterEach(() => editors.splice(0).forEach((editor) => editor.destroy()));

  function editorFor(block = 'paragraph', mark?: string) {
    const editor = new Editor({
      element: null,
      extensions: [
        StarterKit.configure({
          bold: false,
          code: false,
          codeBlock: false,
          italic: false,
          strike: false,
          trailingNode: false,
        }),
        ComposerBoldExtension,
        ComposerItalicExtension,
        ComposerStrikeExtension,
        ComposerCodeExtension,
        ComposerCodeBlockExtension,
        stubAtom('composer-mention', { address: { default: '' }, source: { default: '' } }),
      ],
      content: { type: 'doc', content: [{ type: block }] },
    });
    // Unmounted editors need the same plugins that Tiptap installs on mount.
    editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
    if (mark) editor.commands.setMark(mark);
    editors.push(editor);
    return editor;
  }

  function type(editor: Editor, text: string) {
    for (const ch of text) {
      const { from, to } = editor.state.selection;
      const insert = () => editor.state.tr.insertText(ch, from, to);
      const handled = editor.state.plugins.some((plugin) => plugin.props.handleTextInput?.call(plugin, editor.view, from, to, ch, insert));
      if (!handled) editor.view.dispatch(insert());
    }
  }

  test.each<string>(["prefix "])('formats a filled pair after %j, leaves following text plain, and keeps the normal input rule', (prefix) => {
    const editor = editorFor();
    if (prefix === '@SW-12') {
      editor.commands.insertContent({
        type: 'composer-mention',
        attrs: { address: 'SW-12', source: prefix },
      });
    } else {
      type(editor, prefix);
    }
    const offset = editor.state.selection.from - 1;
    type(editor, '``');
    editor.commands.setTextSelection(offset + 2);
    type(editor, 'hello world');
    expect(serializeEditorDoc(editor.state.doc).value).toBe(`${prefix}\`hello world\``);
    expect(editor.state.doc.firstChild?.lastChild?.marks).toEqual([]);

    editor.commands.setTextSelection(offset + 14);
    expect(editor.state.doc.textContent).toBe(`${prefix === '@SW-12' ? '' : prefix}hello world`);
    expect(serializeEditorDoc(editor.state.doc).value).toBe(`${prefix}\`hello world\``);
    type(editor, ' next `typed`');
    expect(serializeEditorDoc(editor.state.doc).value).toBe(`${prefix}\`hello world\` next \`typed\``);
    const formatted = editor.state.doc.toJSON();
    let undos = 0;
    while (editor.commands.undo()) undos += 1;
    expect(undos).toBeGreaterThan(0);
    expect(serializeEditorDoc(editor.state.doc).value).toBe('');
    for (let i = 0; i < undos; i += 1) expect(editor.commands.redo()).toBe(true);
    expect(editor.state.doc.toJSON()).toEqual(formatted);
  });

  test.each([
    [
      'formats a pair',
      'do ',
      [
        { type: 'text', text: 'do ' },
        { type: 'text', marks: [{ type: 'code' }], text: 'xyz' },
      ],
    ],
  ])('%s whose backticks came from a dead key', (_name, prefix, content) => {
    const editor = editorFor();
    type(editor, prefix);
    editor.view.dispatch(editor.state.tr.insertText('`').setMeta('composition', 1));
    editor.view.dispatch(editor.state.tr.insertText('`').setMeta('composition', 2));
    editor.commands.setTextSelection(prefix.length + 2);
    type(editor, 'xyz');
    expect(editor.state.doc.textContent).toBe(`${prefix}\`xyz\``);

    editor.commands.setTextSelection(prefix.length + 6);
    expect(editor.state.doc.firstChild?.toJSON().content).toEqual(content);
  });

  function marked(editor: Editor, name: string) {
    const text: string[] = [];
    editor.state.doc.descendants((node) => {
      if (node.isText && node.marks.some((mark) => mark.type.name === name)) {
        text.push(node.text ?? '');
      }
    });
    return text;
  }

  /** Types `text` into a backtick pair and steps the caret out so it formats. */
  function typeCode(editor: Editor, text: string) {
    const offset = editor.state.selection.from;
    type(editor, '``');
    editor.commands.setTextSelection(offset + 1);
    type(editor, text);
    editor.commands.setTextSelection(offset + text.length + 2);
    expect(marked(editor, 'code')).toContain(text);
  }

  test.each([{ mark: 'bold', open: '**' }])('keeps a $mark delimiter inside an earlier code span literal', ({ mark, open }) => {
    const editor = editorFor();
    typeCode(editor, `${open}foo`);
    type(editor, ` bar \`${open}`);
    expect(serializeEditorDoc(editor.state.doc).value).toBe(`\`${open}foo\` bar \`${open}`);
    expect(marked(editor, mark)).toEqual([]);
    expect(marked(editor, 'code')).toEqual([`${open}foo`]);
  });

  test.each(['use __dirname and __filename', 'open __init__.py now'])('keeps typed double underscores literal in %j', (input) => {
    const editor = editorFor();
    type(editor, input);
    expect(serializeEditorDoc(editor.state.doc).value).toBe(input);
    expect(marked(editor, 'bold')).toEqual([]);
  });
});

describe('surroundSelectionWithMark', () => {
  test.each([
    ['`', 'hello', 'say `hello` now'],
    ['*', 'hello', 'say *hello* now'],
  ])('formats a selection with %s like typed markers (%j)', (marker, selected, expected) => {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, schema.text(`say ${selected} now`))]);
    const to = 5 + selected.length;
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 5, to) });
    const tr = surroundSelectionWithMark(state, 5, to, marker);
    expect(tr).not.toBeNull();
    const formatted = state.apply(tr!);
    const typed = ProseMirrorNode.fromJSON(schema, buildDocJson(expected));
    expect(formatted.doc.eq(typed)).toBe(true);
    expect(serializeEditorDoc(formatted.doc).value).toBe(expected);
    expect(formatted.doc.textBetween(formatted.selection.from, formatted.selection.to)).toBe(selected);
  });
});
