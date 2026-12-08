// upstream: t3code timeline.quote@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * A quote in the message box: an atom that holds the quote and its
 * `[Sprout quote](...)` source, drawn as the quote's chip. The pencil on
 * the chip edits the comment bound to it; a quote just cited opens it at
 * once, and its Cancel takes the quote back out.
 */
import { Node } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { createContext, use, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { serializeQuote, withQuoteComment, type Quote } from '../../../../../hub/src/sprout/quotes.ts';
import { QuoteChip } from '../../quote/quote-chip.tsx';
import type { QuoteSourceAnchor } from '../../quote/text-selection.ts';

export const QUOTE_NODE = 'composer-citation';

/** The spaces Cite put around a new quote, which its Cancel takes back with it. */
export interface QuoteInsertedSpaces {
  readonly before: boolean;
  readonly after: boolean;
}

/** The quote whose comment editor is open. */
export interface OpenQuoteComment {
  readonly key: string;
  readonly sourceAnchor?: QuoteSourceAnchor | undefined;
  readonly removeOnCancel?: QuoteInsertedSpaces | undefined;
}

export interface QuoteCommentActions {
  readonly openComment: OpenQuoteComment | null;
  readonly onOpenChange: (key: string, open: boolean) => void;
  /** Sends the message the quote is in; false when nothing was sent. */
  readonly onSubmitAndSend: () => boolean;
}

export const QuoteCommentContext = createContext<QuoteCommentActions>({ openComment: null, onOpenChange: () => {}, onSubmitAndSend: () => false });

const CHIP_NODE_SELECTION_CLASS_NAME =
  "relative inline-flex min-w-0 max-w-full select-none items-baseline data-[composer-chip-selected]:after:pointer-events-none data-[composer-chip-selected]:after:absolute data-[composer-chip-selected]:after:inset-0 data-[composer-chip-selected]:after:rounded-s data-[composer-chip-selected]:after:bg-[Highlight] data-[composer-chip-selected]:after:opacity-30 data-[composer-chip-selected]:after:content-['']";

function QuoteNodeView({ node, editor, getPos }: NodeViewProps) {
  const actions = use(QuoteCommentContext);
  const quote = node.attrs['quote'] as Quote;
  const citeKey = node.attrs['citeKey'] as string;
  const target = actions.openComment?.key === citeKey && citeKey !== '' ? actions.openComment : null;
  const nodePos = () => {
    const pos = typeof getPos === 'function' ? getPos() : null;
    return typeof pos === 'number' ? pos : null;
  };

  const onSaveComment = (comment: string): boolean => {
    if (!editor.isEditable) return false;
    const pos = nodePos();
    if (pos === null) return false;
    const current = editor.state.doc.nodeAt(pos);
    if (!current || current.type.name !== QUOTE_NODE) return false;
    const was = current.attrs['quote'] as Quote;
    const next = withQuoteComment(was, comment);
    // An unchanged comment would still record an undo step that does nothing.
    if (next.comment === was.comment) return true;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, quote: next, source: serializeQuote(next) }));
    return true;
  };

  const removeOnCancel = target?.removeOnCancel;
  const onRemove = () => {
    if (!removeOnCancel) return;
    const pos = nodePos();
    if (pos === null) return;
    const { doc } = editor.state;
    const current = doc.nodeAt(pos);
    if (!current) return;
    const end = pos + current.nodeSize;
    const from = removeOnCancel.before && doc.textBetween(pos - 1, pos) === ' ' ? pos - 1 : pos;
    const to = removeOnCancel.after && doc.textBetween(end, end + 1) === ' ' ? end + 1 : end;
    const chain = editor.chain();
    (editor.isEditable ? chain.focus() : chain).deleteRange({ from, to }).run();
  };

  const sentRef = useRef(false);
  const onRestoreFocus = () => {
    const sent = sentRef.current;
    sentRef.current = false;
    if (!editor.isEditable) return;
    const pos = nodePos();
    const current = pos === null ? null : editor.state.doc.nodeAt(pos);
    if (pos === null || current?.type.name !== QUOTE_NODE) {
      if (sent) editor.view.focus();
      return;
    }
    // Cite ends the text with a space after the chip; typing before it would glue the words to the quote.
    const end = pos + current.nodeSize;
    const { doc } = editor.state;
    const trailingSpace = doc.textBetween(end, end + 1) === ' ' && doc.resolve(end).end() === end + 1;
    editor.chain().focus(trailingSpace ? end + 1 : end).run();
  };

  return (
    <NodeViewWrapper
      as="span"
      className={CHIP_NODE_SELECTION_CLASS_NAME}
      contentEditable={false}
      spellCheck={false}
      data-composer-citation-chip="true"
      onKeyDown={(event: ReactKeyboardEvent<HTMLElement>) => {
        if (!editor.isEditable || event.key !== 'Tab' || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || !(event.target instanceof HTMLElement) || event.target.dataset['citationCommentTrigger'] === undefined) return;
        event.preventDefault();
        onRestoreFocus();
      }}
    >
      <QuoteChip
        quote={quote}
        commentEditor={{
          open: target !== null,
          sourceAnchor: target?.sourceAnchor,
          onOpenChange: (open) => {
            if (open && !editor.isEditable) return;
            actions.onOpenChange(citeKey, open);
          },
          onCancel: removeOnCancel ? onRemove : undefined,
          onSave: onSaveComment,
          onSaveAndSend: (comment) => {
            if (!onSaveComment(comment)) return false;
            sentRef.current = actions.onSubmitAndSend();
            return true;
          },
          onRestoreFocus,
        }}
      />
    </NodeViewWrapper>
  );
}

export const ComposerQuoteExtension = Node.create({
  name: QUOTE_NODE,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { quote: { default: null }, source: { default: '' }, citeKey: { default: '' } };
  },
  parseHTML() {
    return [{ tag: 'span[data-composer-citation]' }];
  },
  renderHTML() {
    return ['span', { 'data-composer-citation': '' }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(QuoteNodeView);
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            // A mousedown on the source link would select the chip, so the next keystroke would replace the quote.
            mousedown: (_view, event) => event.target instanceof Element && event.target.closest('[data-composer-citation-chip] a[href]') !== null,
          },
        },
      }),
    ];
  },
});
