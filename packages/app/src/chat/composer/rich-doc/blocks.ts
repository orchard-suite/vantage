// upstream: t3code apps/web/src/composer-rich-text-doc.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { joinBackward, joinForward, joinTextblockBackward } from '@tiptap/pm/commands';
import { type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Blockquote } from '@tiptap/extension-blockquote';
import { CodeBlock } from '@tiptap/extension-code-block';
import { Heading } from '@tiptap/extension-heading';
import { HorizontalRule } from '@tiptap/extension-horizontal-rule';
import { combineTransactionSteps, getChangedRanges, type Editor, mergeAttributes } from '@tiptap/core';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { canJoin, findWrapping } from '@tiptap/pm/transform';
import { BulletList, ListItem, OrderedList } from '@tiptap/extension-list';
import { TaskItem } from '@tiptap/extension-task-item';
import { TaskList } from '@tiptap/extension-task-list';
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state';
import { backspaceAcrossList, deleteAcrossList, listItemTypeAt, startsBelowList } from './lists.ts';
import { withoutBlockChords } from './marks.ts';

export const LIST_ITEM_CONTENT = 'paragraph list*';

/** Task lists come from `- [ ]` alone; Mod-Shift-9 would nest one in a quote. */
export const ComposerTaskListExtension = TaskList.extend({
  addKeyboardShortcuts() {
    return withoutBlockChords(this.parent?.(), ['Mod-Shift-9']);
  },
});

/** Tiptap's nesting shortcuts leave indent unchanged, so rebuilding the draft undoes them. */
export const LIST_NESTING_KEYS = ['Tab', 'Shift-Tab'];

export const ComposerTaskItemExtension = TaskItem.extend({
  content: LIST_ITEM_CONTENT,
  addAttributes() {
    return {
      ...this.parent?.(),
      indent: { default: '' },
      markerSpace: { default: ' ' },
      contentSpace: { default: null },
    };
  },
  addKeyboardShortcuts() {
    return withoutBlockChords(this.parent?.(), LIST_NESTING_KEYS);
  },
}).configure({ nested: true });

export const ComposerCodeBlockExtension = CodeBlock.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      language: { default: '' },
      fence: { default: '```' },
      close: { default: '\n```' },
    };
  },
  addKeyboardShortcuts() {
    return {
      ...withoutBlockChords(this.parent?.(), ['Mod-Alt-c']),
      Backspace: () => unwrapCodeBlockAtStart(this.editor),
    };
  },
});

// Joining with the previous line would lose the fence and leave stray code lines.
export function unwrapCodeBlockAtStart(editor: Editor): boolean {
  const { $from, empty } = editor.state.selection;
  if (!empty || $from.parent.type.name !== 'codeBlock' || $from.parentOffset !== 0) return false;
  const { schema } = editor.state;
  const paragraphs = $from.parent.textContent.split('\n').map((line) => schema.nodes.paragraph!.create(null, line ? schema.text(line) : null));
  const start = $from.before();
  const tr = editor.state.tr.replaceWith(start, $from.after(), paragraphs);
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 1)));
  return true;
}

export function codeBlockSource(
  node: ProseMirrorNode,
  followed: boolean,
): {
  open: string;
  content: string;
  close: string;
} {
  const attrs = node.attrs as Record<string, unknown>;
  let fence = typeof attrs.fence === 'string' && attrs.fence ? attrs.fence : '```';
  const language = typeof attrs.language === 'string' ? attrs.language : '';
  let close = typeof attrs.close === 'string' ? attrs.close : '';
  const content = node.textContent;
  // Use a longer fence when code contains a closing fence.
  const longest = Math.max(
    0,
    ...content
      .split('\n')
      .filter((line) => isClosingFence(line.replace(/^ {1,3}/, ''), fence))
      .map((line) => /^ {0,3}([`~]+)/.exec(line)![1]!.length),
  );
  if (longest > 0) {
    fence = fence[0]!.repeat(longest + 1);
    if (close) close = `\n${fence}`;
  }
  // Close before a following block so rebuilding does not absorb it as code.
  if (!close && followed) close = `\n${fence}`;
  return { open: `${fence}${language}${content ? '\n' : ''}`, content, close };
}

export const ComposerListItemExtension = ListItem.extend({
  content: LIST_ITEM_CONTENT,
  addAttributes() {
    return {
      ...this.parent?.(),
      indent: { default: '' },
      marker: { default: '-' },
      space: { default: ' ' },
    };
  },
  addCommands() {
    return {
      ...this.parent?.(),
      // Tiptap's Cmd/Option/Shift+Backspace join backward, which would nest an item under the one above.
      joinBackward:
        () =>
        ({ state, dispatch }) =>
          ((listItemTypeAt(state.selection.$from) !== null || startsBelowList(state.selection.$from)) && joinTextblockBackward(state, dispatch)) || joinBackward(state, dispatch),
      // Cmd/Option+Delete join forward, which would nest the next item under this one.
      joinForward:
        () =>
        ({ state, dispatch }) =>
          (listItemTypeAt(state.selection.$from) !== null && deleteAcrossList(state, dispatch)) || joinForward(state, dispatch),
    };
  },
  addKeyboardShortcuts() {
    return {
      ...withoutBlockChords(this.parent?.(), LIST_NESTING_KEYS),
      // Replacing Tiptap's Backspace drops its undoInputRule, which keeps a just-typed "+ " literal.
      Backspace: () => this.editor.commands.undoInputRule() || backspaceAcrossList(this.editor),
      Delete: () => deleteAcrossList(this.editor.state, this.editor.view.dispatch),
    };
  },
  // ProseMirror can reuse the parent list when only an item's marker changes.
  // Item metadata lets CSS resize its gutter through CommonMark's nine-digit limit.
  renderHTML({ node, HTMLAttributes }) {
    const marker = String(node.attrs.marker);
    return [
      'li',
      mergeAttributes(HTMLAttributes, {
        'data-marker': marker,
        'data-marker-width': Math.min(marker.length, 10),
      }),
      0,
    ];
  },
});

export const ComposerListExtensions = [
  BulletList.extend({
    addProseMirrorPlugins() {
      return [...(this.parent?.() ?? []), listNormalizationPlugin(() => this.editor.view.composing)];
    },
    addKeyboardShortcuts() {
      return withoutBlockChords(this.parent?.(), ['Mod-Shift-8']);
    },
  }),
  OrderedList.extend({
    addKeyboardShortcuts() {
      return withoutBlockChords(this.parent?.(), ['Mod-Shift-7']);
    },
  }),
  ComposerListItemExtension,
];

export const ComposerBlockquoteExtension = Blockquote.extend({
  content: 'paragraph+',
  addAttributes() {
    return { ...this.parent?.(), prefix: { default: '> ' } };
  },
  addKeyboardShortcuts() {
    return withoutBlockChords(this.parent?.(), ['Mod-Shift-b']);
  },
});

export const ComposerHorizontalRuleExtension = HorizontalRule.extend({
  addAttributes() {
    return { ...this.parent?.(), source: { default: '---' } };
  },
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        appendTransaction: (transactions, _, state) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          if (state.doc.lastChild?.type.name !== 'horizontalRule') return null;
          return state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph!.create());
        },
      }),
    ];
  },
});

export function isTrailingLineAfterRule(doc: ProseMirrorNode, index: number): boolean {
  const block = doc.child(index);
  return index === doc.childCount - 1 && index > 0 && block.type.name === 'paragraph' && block.content.size === 0 && doc.child(index - 1).type.name === 'horizontalRule';
}

export const ComposerHeadingExtension = Heading.extend({
  addAttributes() {
    return { ...this.parent?.(), space: { default: ' ' } };
  },
  addKeyboardShortcuts() {
    return {};
  },
});

export const ComposerBlockExtensions = [ComposerBlockquoteExtension, ComposerHorizontalRuleExtension, ComposerHeadingExtension];

export function randomNodeKey(): string {
  return `tiptap-${Math.random().toString(36).slice(2)}`;
}

export interface TaskLinePrefix {
  indent: string;
  checked: boolean;
  markerSpace: string;
  contentSpace: string;
}

export function parseTaskPrefix(head: string): { prefix: TaskLinePrefix; markerLength: number } | null {
  const match = head.match(/^([ \t]*)-([ \t]+)\[([ xX])\]([ \t]*)/);
  if (!match) return null;
  const after = head.slice(match[0].length);
  if (after.length > 0 && !match[4]) return null;
  return {
    prefix: {
      indent: match[1] ?? '',
      checked: (match[3] ?? ' ').toLowerCase() === 'x',
      markerSpace: match[2]!,
      contentSpace: match[4]!,
    },
    markerLength: match[0].length,
  };
}

export function parseOpeningFence(line: string): { fence: string; language: string } | null {
  // Unlike `.`, `[^\n]` accepts the stored \r in CRLF lines.
  const match = /^(`{3,}|~{3,})([^\n]*)$/.exec(line);
  if (!match) return null;
  const fence = match[1]!;
  const language = match[2]!;
  if (fence.startsWith('`') && language.includes('`')) return null;
  return { fence, language };
}

export function isClosingFence(line: string, fence: string): boolean {
  const match = /^(`{3,}|~{3,})[ \t]*\r?$/.exec(line);
  if (!match) return false;
  const run = match[1]!;
  return run[0] === fence[0] && run.length >= fence.length;
}

export type ListLinePrefix = ({ kind: 'task' } & TaskLinePrefix) | { kind: 'bullet' | 'ordered'; indent: string; marker: string; space: string };

export function parseListPrefix(line: string): { prefix: ListLinePrefix; markerLength: number } | null {
  const task = parseTaskPrefix(line);
  if (task) return { prefix: { kind: 'task', ...task.prefix }, markerLength: task.markerLength };
  const ordered = /^([ \t]*)(\d{1,9}[.)])((?:[ \t]+)|$)/.exec(line);
  if (ordered) {
    return {
      prefix: { kind: 'ordered', indent: ordered[1]!, marker: ordered[2]!, space: ordered[3]! },
      markerLength: ordered[0].length,
    };
  }
  const bullet = /^([ \t]*)([-*+])((?:[ \t]+)|$)/.exec(line);
  if (bullet) {
    return {
      prefix: { kind: 'bullet', indent: bullet[1]!, marker: bullet[2]!, space: bullet[3]! },
      markerLength: bullet[0].length,
    };
  }
  return null;
}

/** Only changed top-level paragraphs can acquire a literal list prefix outside an input rule. */
export function listNormalizationPlugin(isComposing: () => boolean) {
  let pending = new Set<number>();
  const key = new PluginKey('composerListNormalization');
  return new Plugin({
    key,
    props: {
      handleDOMEvents: {
        // ProseMirror tags the DOM flush after compositionend as composition, so nothing else would normalize.
        compositionend(view) {
          setTimeout(() => {
            if (!view.isDestroyed && !view.composing && pending.size > 0) {
              view.dispatch(view.state.tr);
            }
          });
          return false;
        },
      },
    },
    appendTransaction(transactions, oldState, state) {
      // Tiptap's undoInputRule (Backspace right after a rule) restores the typed text on purpose.
      const undoesInputRule = oldState.plugins.some((plugin) => plugin.spec.isInputRules && plugin.getState(oldState));
      if (undoesInputRule || transactions.some(isHistoryTransaction)) {
        pending.clear();
        return null;
      }
      if (pending.size === 0 && !transactions.some((tr) => tr.docChanged)) return null;
      const changes = combineTransactionSteps(oldState.doc, [...transactions]);
      pending = new Set(
        [...pending].flatMap((pos) => {
          const mapped = changes.mapping.mapResult(pos, 1);
          return mapped.deleted ? [] : [mapped.pos];
        }),
      );
      for (const { newRange } of getChangedRanges(changes)) {
        state.doc.nodesBetween(newRange.from, newRange.to, (node, pos) => {
          if (node.type.name !== 'paragraph') return false;
          const parsed = parseListPrefix(paragraphText(node));
          // Typing after a marker left literal keeps it literal; only an edit reaching the marker converts.
          if (parsed && newRange.from <= pos + 1 + parsed.markerLength) pending.add(pos);
          return false;
        });
      }
      // The next non-composition transaction can normalize after the browser finishes its DOM edits.
      if (isComposing() || transactions.some((tr) => tr.getMeta('composition') != null)) return null;

      const tr = state.tr;
      for (const pos of [...pending].sort((a, b) => b - a)) {
        pending.delete(pos);
        if (state.doc.resolve(pos).depth !== 0) continue;
        const node = state.doc.nodeAt(pos);
        if (node?.type.name !== 'paragraph') continue;
        const text = paragraphText(node);
        const parsed = parseListPrefix(text);
        // Input rules only introduce unindented top-level lists; keep the same boundary here.
        if (!parsed || parsed.prefix.indent) continue;
        const { prefix, markerLength } = parsed;
        if (Object.values(state.schema.marks).some((mark) => node.rangeHasMark(0, markerLength, mark))) continue;
        const active = state.selection.$from.depth === 1 && state.selection.$from.before(1) === pos;
        const content = text.slice(markerLength);
        // Keep `- ` and unfinished task markers literal while the user is entering the gesture.
        if (active && (prefix.kind === 'task' ? !prefix.contentSpace : prefix.kind === 'bullet' && prefix.marker === '-' && (!content || /^\[(?:[ xX]\]?)?$/.test(content)))) {
          pending.add(pos);
          continue;
        }
        if (prefix.kind !== 'task' && !prefix.space) continue;
        const listType = state.schema.nodes[prefix.kind === 'task' ? 'taskList' : prefix.kind === 'ordered' ? 'orderedList' : 'bulletList'];
        if (!listType) continue;
        const attrs = prefix.kind === 'ordered' ? { start: Number.parseInt(prefix.marker, 10) || 1 } : {};
        const $from = tr.doc.resolve(pos + 1);
        const range = $from.blockRange();
        const wrapping = range && findWrapping(range, listType, attrs);
        if (!range || !wrapping) continue;
        tr.wrap(range, wrapping);
        tr.setNodeMarkup(
          pos + 1,
          undefined,
          prefix.kind === 'task'
            ? {
                checked: prefix.checked,
                indent: prefix.indent,
                markerSpace: prefix.markerSpace,
                contentSpace: prefix.contentSpace,
              }
            : { indent: prefix.indent, marker: prefix.marker, space: prefix.space },
        );
        tr.delete(pos + 3, pos + 3 + markerLength);
        joinCompatibleLists(tr, pos + tr.doc.nodeAt(pos)!.nodeSize);
        joinCompatibleLists(tr, pos);
      }
      pending = new Set([...pending].map((pos) => tr.mapping.map(pos, 1)));
      return tr.docChanged ? tr : null;
    },
  });
}

export function paragraphText(node: ProseMirrorNode): string {
  return node.textBetween(0, node.content.size, undefined, '\ufffc');
}

/** Rebuilding from Markdown merges adjacent lists of one type whose markers share a delimiter. */
export function joinCompatibleLists(tr: Transaction, pos: number): void {
  const $pos = tr.doc.resolve(pos);
  const before = $pos.nodeBefore;
  const after = $pos.nodeAfter;
  const delimiter = (list: ProseMirrorNode) => String(list.firstChild?.attrs.marker ?? '').slice(-1);
  if (before && after && before.type === after.type && delimiter(before) === delimiter(after) && canJoin(tr.doc, pos)) {
    tr.join(pos);
  }
}

export function listKey(prefix: ListLinePrefix): string {
  if (prefix.kind === 'task') return 'task';
  if (prefix.kind === 'ordered') return `ordered:${prefix.marker.slice(-1)}`;
  return `bullet:${prefix.marker}`;
}
