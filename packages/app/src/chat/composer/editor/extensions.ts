// upstream: t3code apps/web/src/components/ComposerPromptEditorTiptap.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The editor's parts: the mention, quote, and conversation chips, the highlight a chip gets inside
 * a selection, undo steps grouped by the kind of change, and the block
 * Markdown a person types. Plain mode keeps the same engine with no
 * styling, so markers stay literal characters.
 */
import { Extension, Node } from '@tiptap/core';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { ReactNodeViewRenderer } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { ComposerMarkdownSourceExtension } from '../markdown-source.ts';
import { ComposerBlockExtensions, ComposerCodeBlockExtension, ComposerListExtensions, ComposerTaskItemExtension, ComposerTaskListExtension } from '../rich-doc/blocks.ts';
import { ComposerBoldExtension, ComposerCodeExtension, ComposerItalicExtension, ComposerStrikeExtension } from '../rich-doc/marks.ts';
import { ComposerTextDirectionExtension } from '../text-direction.ts';
import { COMPOSER_UNDO_GROUP_DELAY, groupUndoByChangeKind, markAsCompositionReplace, type ComposerChangeKind } from '../undo-grouping.ts';
import { ComposerCodeBlockNodeView } from './code-block-view.tsx';
import { ComposerCodeBlockHighlightExtension } from './code-highlight.ts';
import { blockquoteInputRule, bulletToTaskInputRule, headingInputRule, horizontalRuleInputRule, listMarkerInputRule, taskInputRule } from './input-rules.ts';
import { ComposerChatExtension } from './conversation-chip.tsx';
import { ComposerMentionNodeView } from './mention-chip.tsx';
import { ComposerQuoteExtension } from './quote-node.tsx';

const ComposerMentionExtension = Node.create({
  name: 'composer-mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { address: { default: '' }, source: { default: '' } };
  },
  parseHTML() {
    return [{ tag: 'span[data-composer-mention]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', { 'data-composer-mention': '', ...HTMLAttributes }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ComposerMentionNodeView);
  },
});

const ChipSelectionPluginKey = new PluginKey<DecorationSet>('composer-chip-range-selection');

function chipSelectionDecorations({ doc, selection }: EditorState): DecorationSet {
  if (selection.empty) return DecorationSet.empty;
  const decorations: Decoration[] = [];
  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (!node.type.name.startsWith('composer-')) return true;
    decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'composer-chip-range-selected' }));
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

/** Highlights chips inside a text selection; their node views draw no native highlight. */
const ComposerChipSelectionExtension = Extension.create({
  name: 'composer-chip-range-selection',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: ChipSelectionPluginKey,
        state: {
          init: (_, state) => chipSelectionDecorations(state),
          apply: (tr, old, _, state) => (tr.docChanged || tr.selectionSet ? chipSelectionDecorations(state) : old),
        },
        props: {
          decorations: (state) => ChipSelectionPluginKey.getState(state),
          handleDOMEvents: {
            // Chrome's IME skips deleting a range bounded by a user-select: none chip.
            compositionstart: (view) => {
              if (ChipSelectionPluginKey.getState(view.state)?.find().length) {
                view.dispatch(markAsCompositionReplace(view.state.tr.deleteSelection()));
              }
              return false;
            },
          },
        },
      }),
    ];
  },
});

/** Decide grouping in dispatch middleware before the history plugin applies the transaction. */
const ComposerUndoGroupingExtension = Extension.create<Record<string, never>, { previous: ComposerChangeKind | null }>({
  name: 'composer-undo-grouping',
  addStorage() {
    return { previous: null };
  },
  dispatchTransaction({ transaction, next }) {
    this.storage.previous = groupUndoByChangeKind(transaction, this.storage.previous);
    next(transaction);
  },
});

function createComposerExtensions(richText: boolean) {
  return [
    StarterKit.configure({
      blockquote: false,
      bulletList: false,
      codeBlock: false,
      heading: false,
      horizontalRule: false,
      listItem: false,
      link: false,
      orderedList: false,
      underline: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
      code: false,
      listKeymap: false,
      undoRedo: { newGroupDelay: COMPOSER_UNDO_GROUP_DELAY },
      italic: false,
      bold: false,
      strike: false,
      paragraph: false,
    }),
    // Ctrl/Cmd+click would node-select and outline the whole line.
    Paragraph.extend({ selectable: false }),
    ComposerUndoGroupingExtension,
    ComposerTextDirectionExtension,
    ComposerMentionExtension,
    ComposerQuoteExtension,
    ComposerChatExtension,
    ComposerChipSelectionExtension,
    ...(richText
      ? [
          ComposerMarkdownSourceExtension,
          ComposerItalicExtension,
          ComposerBoldExtension,
          ComposerStrikeExtension,
          ComposerCodeExtension,
          ComposerCodeBlockExtension.extend({
            addNodeView() {
              return ReactNodeViewRenderer(ComposerCodeBlockNodeView, {
                // Tiptap shields only the button; header clicks would move ProseMirror's selection.
                stopEvent: ({ event }) => event.target instanceof Element && event.target.closest('.chat-markdown-codeblock-header') !== null,
              });
            },
            // Tiptap's fence rule allows unserializable lists and quotes; top-level Enter makes a block instead.
            addInputRules() {
              return [];
            },
          }),
          ComposerCodeBlockHighlightExtension,
          ...ComposerBlockExtensions.map((extension) =>
            extension.name === 'blockquote'
              ? extension.extend({ addInputRules: () => [blockquoteInputRule] })
              : extension.name === 'horizontalRule'
                ? extension.extend({ addInputRules: () => [horizontalRuleInputRule] })
                : extension.name === 'heading'
                  ? extension.extend({ addInputRules: () => [headingInputRule] })
                  : extension,
          ),
          ...ComposerListExtensions.map((extension) =>
            extension.name === 'listItem'
              ? extension
              : extension.extend({
                  addInputRules() {
                    return this.name === 'bulletList'
                      ? [listMarkerInputRule(/^(?<marker>[*+])(?<space>\s)$/, 'bulletList'), listMarkerInputRule(/^(?<marker>-)(?<space>[ \t]+)(?<carried>[^\s[])$/, 'bulletList')]
                      : [listMarkerInputRule(/^(?<marker>\d{1,9}[.)])(?<space>\s)$/, 'orderedList')];
                  },
                }),
          ),
          ComposerTaskListExtension,
          ComposerTaskItemExtension.extend({
            addInputRules() {
              return [taskInputRule(this.type), bulletToTaskInputRule];
            },
          }),
        ]
      : []),
  ];
}

export const RICH_TEXT_EXTENSIONS = createComposerExtensions(true);
