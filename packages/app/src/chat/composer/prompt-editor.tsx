// upstream: t3code apps/web/src/components/ComposerPromptEditorTiptap.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
// upstream: t3code composer.editor@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The words of the message box: a rich text editor over a Markdown draft.
 * The draft stays Markdown; the box draws it styled, with mentions as
 * chips. The rest of the box drives it by a handle: focus, where the caret
 * is, and whether it sits on the first or last line, where Arrow Up and
 * Arrow Down walk the person's earlier messages. Page Up and Page Down
 * move the conversation once the box has nowhere to scroll. Keys the box
 * acts on (Enter, the arrows at an edge) go to `onCommandKeyDown` first.
 */
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history';
import { EditorState, Selection, type Transaction } from '@tiptap/pm/state';
import type { Editor as TiptapEditor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type Ref } from 'react';
import { preserveReadingPosition } from '../lib/preserve-reading-position.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { getTimelinePageScrollKey, type PageScrollKey } from '../timeline/page-scroll-controller.ts';
import { cn } from '../ui/cn.ts';
import { clampCollapsedComposerCursor, collapseExpandedComposerCursor, expandCollapsedComposerCursor } from './composer-logic.ts';
import { buildDocJson } from './rich-doc/build.ts';
import { flatToMarkdown, pmToFlat } from './rich-doc/map.ts';
import { serializeEditorDoc, serializeSelection } from './rich-doc/serialize.ts';
import { markAsClipboardEdit } from './undo-grouping.ts';
import { caretLineRect, didComposerSelectionChangeVisibly, installSteadyIdleCaret, revealCaretInEditor, scrollTiptapCaretIntoView, selectMarkdownOffset, type ComposerSelectionRange } from './editor/caret.ts';
import { RICH_TEXT_EXTENSIONS } from './editor/extensions.ts';
import { isInCode } from './editor/input-rules.ts';
import { handleComposerKeyDown, handleComposerTextInput } from './editor/keys.ts';
import { dropClipboardText, insertClipboardText, readPastedComposerClipboard } from './editor/paste.ts';
import { QUOTE_NODE, QuoteCommentContext, type OpenQuoteComment, type QuoteCommentActions } from './editor/quote-node.tsx';
import { serializeQuote, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import type { QuoteSourceAnchor } from '../quote/text-selection.ts';
import { useAgentName } from '../state/agent-name.ts';

export interface PromptEditorSnapshot {
  readonly value: string;
  /** The caret with each mention counted as one character. */
  readonly cursor: number;
  /** The caret as an offset into the Markdown. */
  readonly expandedCursor: number;
}

export interface PromptEditorChange extends PromptEditorSnapshot {
  /** The caret sits in code or beside a chip, where no menu opens. */
  readonly suppressTrigger: boolean;
  /** False when only the caret or selection moved. */
  readonly textChanged: boolean;
  readonly fromHistory: boolean;
}

export interface PromptEditorHandle {
  focus(): void;
  focusAt(cursor: number): void;
  focusAtEnd(): void;
  readSnapshot(): PromptEditorSnapshot;
  readSelectionRange(): ComposerSelectionRange;
  /** Types the text at the end of the draft, as a person would; false when the box is read-only. */
  insertTextAtEnd(text: string): boolean;
  /** Pastes at the end of the draft, verbatim inside a code block that ends it; false when the box is read-only. */
  pasteAtEnd(clipboardData: DataTransfer): boolean;
  /** Inserts Markdown at the end of the draft as a paste of it would, so a mention lands as a chip; false when the box is read-only. */
  insertMarkdownAtEnd(text: string): boolean;
  /** Cites a passage of an answer at the caret, as a chip with its comment editor open; false when the box is read-only. */
  insertQuote(quote: Quote, sourceAnchor: QuoteSourceAnchor): boolean;
  /** Whether the caret, with nothing selected, sits on the first line (`start`) or the last (`end`). */
  isCaretOnVisualEdge(edge: 'start' | 'end'): boolean;
}

export type PromptCommandKey = 'enter' | 'arrow-up' | 'arrow-down' | 'arrow-right' | 'tab' | 'escape';

export interface PageScrollKeys {
  readonly onKeyDown: (key: PageScrollKey) => void;
  readonly onKeyUp: (key: string) => void;
  /** The key was let go some other way: the box lost the keyboard, or another key took over. */
  readonly onRelease: () => void;
}

export interface PromptEditorProps {
  readonly ref?: Ref<PromptEditorHandle>;
  /** Whose draft the box holds; a new key swaps the draft in, with its own undo. */
  readonly draftKey: string;
  /** The value is a question's answer that stands in for the draft until it is sent. */
  readonly answeringQuestion?: boolean;
  readonly value: string;
  /** Where the caret goes when the value comes from outside; the end when not given. */
  readonly cursor?: number;
  readonly onChange: (change: PromptEditorChange) => void;
  /** A key the box may act on; true when it did, so the editor does nothing more. */
  readonly onCommandKeyDown: (key: PromptCommandKey, event: KeyboardEvent) => boolean;
  readonly onVisibleSelectionChange?: () => void;
  readonly onFocus?: () => void;
  readonly onBlur?: () => void;
  readonly placeholder: string;
  readonly disabled?: boolean;
  /** The new chat's box is taller. */
  readonly roomy: boolean;
  readonly pageKeys?: PageScrollKeys | undefined;
  /** Sends the message from a quote's comment editor (Command or Ctrl with Enter); false when nothing was sent. */
  readonly onQuoteSubmitAndSend?: () => boolean;
  /** The menu over the box, while open: the box names it and its highlighted option for a screen reader. */
  readonly listbox?: { readonly id: string; readonly activeOptionId: string | null } | null;
}

const COMMANDS: Readonly<Record<string, PromptCommandKey>> = { ArrowUp: 'arrow-up', ArrowDown: 'arrow-down', ArrowRight: 'arrow-right', Tab: 'tab', Escape: 'escape' };
const MODIFIERS = new Set(['Control', 'Meta', 'Alt', 'Shift']);
const questionAnswerKey = (draftKey: string) => `${draftKey}\u0000answer`;

/** The command a key is, if any: Enter sends unless Shift alone is held, which makes a new line. */
export function promptCommandKey(key: string, event: Pick<KeyboardEvent, 'shiftKey' | 'metaKey' | 'ctrlKey'>): PromptCommandKey | null {
  if (key === 'Enter') return !event.shiftKey || event.metaKey || event.ctrlKey ? 'enter' : null;
  return COMMANDS[key] ?? null;
}

/** Keeps the caret the editor last reported while the same value comes back, so typing never jumps it to the end. */
export function PromptEditor(props: PromptEditorProps) {
  const [echo, setEcho] = useState<PromptEditorSnapshot | null>(null);
  const onChange = (change: PromptEditorChange): void => {
    setEcho({ value: change.value, cursor: change.cursor, expandedCursor: change.expandedCursor });
    props.onChange(change);
  };
  const echoed = echo?.value === props.value && (props.cursor === undefined || echo.cursor === props.cursor) ? echo : null;
  const cursor = echoed ? echoed.cursor : clampCollapsedComposerCursor(props.value, props.cursor ?? Number.POSITIVE_INFINITY);
  const initialExpandedCursor = echoed ? echoed.expandedCursor : expandCollapsedComposerCursor(props.value, cursor);
  return <PromptEditorInner {...props} cursor={cursor} initialExpandedCursor={initialExpandedCursor} onChange={onChange} />;
}

function PromptEditorInner(props: PromptEditorProps & { readonly cursor: number; readonly initialExpandedCursor: number }) {
  const { ref, value, cursor, placeholder, disabled = false, roomy, pageKeys, onFocus, onBlur, listbox } = props;
  const latestValueRef = useRef(value);
  const lastKeydownCodeRef = useRef('');
  // The editor is built once, so its handlers reach the current callbacks through here.
  const readCallbacks = useStableCallback(() => ({ onChange: props.onChange, onCommandKeyDown: props.onCommandKeyDown, onVisibleSelectionChange: props.onVisibleSelectionChange }));
  const initialExpandedCursor = Math.max(0, Math.min(value.length, props.initialExpandedCursor));
  const snapshotRef = useRef<PromptEditorSnapshot>({ value, cursor, expandedCursor: initialExpandedCursor });
  const selectionRangeRef = useRef<ComposerSelectionRange>({ start: initialExpandedCursor, end: initialExpandedCursor });
  const isApplyingControlledUpdateRef = useRef(false);
  const hasAppliedControlledSelectionRef = useRef(false);
  const [isEmpty, setIsEmpty] = useState(value.length === 0);
  const draftKey = props.answeringQuestion ? questionAnswerKey(props.draftKey) : props.draftKey;
  const [renderedDraftKey, setRenderedDraftKey] = useState(draftKey);
  const [openQuote, setOpenQuote] = useState<OpenQuoteComment | null>(null);
  if (renderedDraftKey !== draftKey) {
    setRenderedDraftKey(draftKey);
    setOpenQuote(null);
    setIsEmpty(value.length === 0);
  }
  const quoteActions: QuoteCommentActions = {
    openComment: openQuote,
    onOpenChange: (key, open) => setOpenQuote((current) => (open ? (current?.key === key ? current : { key }) : current?.key === key ? null : current)),
    onSubmitAndSend: () => props.onQuoteSubmitAndSend?.() ?? false,
  };
  const appliedDraftKeyRef = useRef(draftKey);
  const draftSetAsideRef = useRef<{ key: string; state: EditorState } | null>(null);

  const readMarkdownSelection = (state: EditorState) => {
    const map = serializeEditorDoc(state.doc);
    const { from, to } = state.selection;
    const expandedCursor = Math.max(0, Math.min(map.value.length, flatToMarkdown(map, pmToFlat(map, from))));
    const toMarkdown = flatToMarkdown(map, pmToFlat(map, to));
    return { value: map.value, expandedCursor, range: { start: Math.min(expandedCursor, toMarkdown), end: Math.max(expandedCursor, toMarkdown) } };
  };

  const handleEditorChange = (updated: TiptapEditor, transaction: Transaction) => {
    const { value: nextValue, expandedCursor: nextExpandedCursor, range } = readMarkdownSelection(updated.state);
    const previousSelectionRange = selectionRangeRef.current;
    selectionRangeRef.current = range;
    setIsEmpty(nextValue.length === 0);
    const previousSnapshot = snapshotRef.current;
    if (isApplyingControlledUpdateRef.current) return;
    if (previousSnapshot.value === nextValue && previousSnapshot.expandedCursor === nextExpandedCursor) {
      if (didComposerSelectionChangeVisibly(previousSelectionRange, range)) readCallbacks().onVisibleSelectionChange?.();
      return;
    }
    // A selection-only update while a controlled rewrite is pending must not overwrite the new prompt.
    if (previousSnapshot.value === nextValue && nextValue !== latestValueRef.current) return;
    // Tiptap fires both onUpdate and onSelectionUpdate for one edit; collapse after deduping.
    const nextCursor = collapseExpandedComposerCursor(nextValue, nextExpandedCursor);
    snapshotRef.current = { value: nextValue, cursor: nextCursor, expandedCursor: nextExpandedCursor };
    const { $from } = updated.state.selection;
    const suppressTrigger = isInCode(updated.view) || [$from.nodeBefore, $from.nodeAfter].some((node) => node?.isInline && node.isAtom && !node.isText && node.type.name !== 'hardBreak');
    readCallbacks().onChange({ value: nextValue, cursor: nextCursor, expandedCursor: nextExpandedCursor, suppressTrigger, textChanged: previousSnapshot.value !== nextValue, fromHistory: isHistoryTransaction(transaction) });
  };

  const agent = useAgentName();
  const editorAttributes = {
    class: cn('composer-tiptap block max-h-60 overflow-y-auto px-2 py-1.5 whitespace-pre-wrap wrap-break-word font-sans text-m leading-relaxed text-ink outline-none focus-visible:shadow-none! max-sm:text-xl data-idle-caret:[caret-animation:manual]', roomy ? 'min-h-20' : 'min-h-9'),
    'data-testid': 'composer-editor',
    role: 'textbox',
    'aria-multiline': 'true',
    'aria-label': `Message ${agent}`,
    'aria-placeholder': placeholder,
    ...(disabled ? { 'aria-readonly': 'true' } : {}),
    'aria-autocomplete': 'list',
    'aria-expanded': listbox ? 'true' : 'false',
    ...(listbox ? { 'aria-controls': listbox.id } : {}),
    ...(listbox?.activeOptionId ? { 'aria-activedescendant': listbox.activeOptionId } : {}),
  };

  const editor = useEditor(
    {
      extensions: RICH_TEXT_EXTENSIONS,
      editable: !disabled,
      // The box parses pasted and dropped text itself; paste rules would restyle a literal `*`.
      enablePasteRules: false,
      editorProps: {
        attributes: editorAttributes,
        handleDOMEvents: {
          keydown: (_view, event) => {
            lastKeydownCodeRef.current = event.code;
            return false;
          },
        },
        handleKeyDown: (view, event) =>
          handleComposerKeyDown(
            view,
            event,
            (key, keyEvent) => {
              // A key that finishes a word in an input method is the method's own.
              if (keyEvent.isComposing || keyEvent.keyCode === 229) return false;
              const command = promptCommandKey(key, keyEvent);
              return command !== null && readCallbacks().onCommandKeyDown(command, keyEvent);
            },
            lastKeydownCodeRef.current,
          ),
        handleTextInput: (view, from, to, text) => handleComposerTextInput(view, from, to, text),
        handlePaste: (view, event) => {
          const clipboardData = event.clipboardData;
          if (!clipboardData || clipboardData.files.length > 0) return false;
          if (!insertClipboardText(view, readPastedComposerClipboard(clipboardData, isInCode(view)))) return false;
          event.preventDefault();
          return true;
        },
        handleDrop: (view, event, _slice, moved) => dropClipboardText(view, event, moved),
      },
      onUpdate: ({ editor: updated, transaction }) => handleEditorChange(updated, transaction),
      onSelectionUpdate: ({ editor: updated, transaction }) => handleEditorChange(updated, transaction),
    },
    [],
  );

  useEffect(() => {
    if (editor) return installSteadyIdleCaret(editor);
  }, [editor]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [disabled, editor]);

  // Push attributes before layout reads them; Tiptap updates them later, in a passive effect.
  useLayoutEffect(() => {
    if (!editor?.isInitialized) return;
    editor.view.setProps({ attributes: editorAttributes });
  }, [editor, editorAttributes]);

  const readSnapshot = (): PromptEditorSnapshot => {
    if (!editor) return snapshotRef.current;
    const { value: current, expandedCursor, range } = readMarkdownSelection(editor.state);
    selectionRangeRef.current = range;
    snapshotRef.current = { value: current, cursor: collapseExpandedComposerCursor(current, expandedCursor), expandedCursor };
    return snapshotRef.current;
  };

  // The one place the outside value reaches the editor. Handlers compare against it, so it is recorded even before the editor exists.
  useLayoutEffect(() => {
    latestValueRef.current = value;
    if (!editor) return;
    // Another draft swaps into this same editor, far cheaper than a new one; a fresh state keeps undo out of the last draft.
    const previousDraftKey = appliedDraftKeyRef.current;
    const draftChanged = previousDraftKey !== draftKey;
    appliedDraftKeyRef.current = draftKey;
    const initialSelection = !hasAppliedControlledSelectionRef.current || draftChanged;
    hasAppliedControlledSelectionRef.current = true;
    const previousSnapshot = snapshotRef.current;
    if (!initialSelection && previousSnapshot.value === value && previousSnapshot.cursor === cursor) return;
    const expandedCursor = initialSelection ? initialExpandedCursor : expandCollapsedComposerCursor(value, cursor);
    snapshotRef.current = { value, cursor, expandedCursor };
    selectionRangeRef.current = { start: expandedCursor, end: expandedCursor };
    setIsEmpty(value.length === 0);
    const isFocused = document.activeElement === editor.view.dom;
    if (!initialSelection && previousSnapshot.value === value && !isFocused) return;

    isApplyingControlledUpdateRef.current = true;
    const freshState = () => EditorState.create({ doc: editor.schema.nodeFromJSON(buildDocJson(value, { styling: true })), plugins: editor.state.plugins });
    if (draftChanged) {
      // A question's answer borrows the editor, so the draft's state, with its undo, comes back after it.
      const setAside = draftSetAsideRef.current;
      draftSetAsideRef.current = null;
      if (draftKey === questionAnswerKey(previousDraftKey)) draftSetAsideRef.current = { key: previousDraftKey, state: editor.state };
      const restoresDraft = setAside?.key === draftKey && serializeEditorDoc(setAside.state.doc).value === value;
      editor.view.updateState(restoresDraft ? setAside.state.reconfigure({ plugins: editor.state.plugins }) : freshState());
      // The answer's edits were grouped last, so the draft's next edit starts its own step.
      if (restoresDraft) editor.view.dispatch(closeHistory(editor.state.tr));
    } else if (initialSelection && value.length > 0) {
      // A first draft goes in here rather than through useEditor, which would build it again on every render.
      editor.view.updateState(freshState());
    } else if (previousSnapshot.value !== value) {
      editor.commands.setContent(buildDocJson(value, { styling: true }), { emitUpdate: false });
    }
    selectMarkdownOffset(editor, value, expandedCursor);
    if (isFocused) scrollTiptapCaretIntoView(editor);
    // A redraw later in this commit drops the editor's scroll, so reveal on the next frame.
    else if (initialSelection) {
      window.requestAnimationFrame(() => {
        if (!editor.isDestroyed) revealCaretInEditor(editor);
      });
    }
    queueMicrotask(() => {
      isApplyingControlledUpdateRef.current = false;
    });
  }, [cursor, draftKey, editor, initialExpandedCursor, value]);

  useLayoutEffect(() => {
    if (editor) return preserveReadingPosition(editor.view.dom);
  }, [editor]);

  const focusAt = (nextCursor: number, exactExpandedCursor?: number) => {
    if (!editor) return;
    // view.focus() writes the selection now; a bare DOM focus waits and can misplace fast dictation.
    editor.view.focus();
    const current = snapshotRef.current;
    if (current.value !== latestValueRef.current) return;
    const boundedCursor = clampCollapsedComposerCursor(current.value, nextCursor);
    const expandedCursor = exactExpandedCursor ?? expandCollapsedComposerCursor(current.value, boundedCursor);
    selectMarkdownOffset(editor, current.value, expandedCursor);
    scrollTiptapCaretIntoView(editor);
    if (boundedCursor === current.cursor) return;
    snapshotRef.current = { value: current.value, cursor: boundedCursor, expandedCursor };
    selectionRangeRef.current = { start: expandedCursor, end: expandedCursor };
    readCallbacks().onChange({ ...snapshotRef.current, suppressTrigger: false, textChanged: false, fromHistory: false });
  };

  useImperativeHandle(ref, () => ({
    focus: () => focusAt(snapshotRef.current.cursor, snapshotRef.current.expandedCursor),
    focusAt: (at) => focusAt(at),
    focusAtEnd: () => focusAt(collapseExpandedComposerCursor(snapshotRef.current.value, snapshotRef.current.value.length)),
    readSnapshot,
    readSelectionRange: () => {
      readSnapshot();
      return selectionRangeRef.current;
    },
    insertTextAtEnd: (text) => {
      if (!editor?.isEditable) return false;
      const { view } = editor;
      view.focus();
      view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)).insertText(text).scrollIntoView());
      return true;
    },
    pasteAtEnd: (clipboardData) => {
      if (!editor?.isEditable) return false;
      const { view } = editor;
      view.focus();
      view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
      return insertClipboardText(view, readPastedComposerClipboard(clipboardData, isInCode(view)));
    },
    insertMarkdownAtEnd: (text) => {
      if (!editor?.isEditable) return false;
      const { view } = editor;
      view.focus();
      view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
      return insertClipboardText(view, { text });
    },
    insertQuote: (quote, sourceAnchor) => {
      if (!editor?.isEditable) return false;
      const { state } = editor;
      const { from, to } = state.selection;
      const before = state.doc.textBetween(Math.max(0, from - 1), from, '\n', '\ufffc');
      const after = state.doc.textBetween(to, Math.min(state.doc.content.size, to + 1), '\n', '\ufffc');
      const $from = state.doc.resolve(from);
      const spaces = { before: $from.parentOffset > 0 && !/\s/.test(before), after: !/^\s/.test(after) || after === '' };
      const key = crypto.randomUUID();
      const chip = { type: QUOTE_NODE, attrs: { quote, source: serializeQuote(quote), citeKey: key } };
      const content = [...(spaces.before ? [{ type: 'text', text: ' ' }] : []), chip, ...(spaces.after ? [{ type: 'text', text: ' ' }] : [])];
      // Focus now, not on the next frame as the focus command does, or it takes focus back from the comment box this opens.
      editor.view.focus();
      if (!editor.chain().insertContentAt({ from, to }, content).scrollIntoView().run()) return false;
      setOpenQuote({ key, sourceAnchor, removeOnCancel: spaces });
      return true;
    },
    isCaretOnVisualEdge: (edge) => {
      const snapshot = readSnapshot();
      if (snapshot.value.length === 0) return true;
      const { start, end } = selectionRangeRef.current;
      if (start !== end) return false;
      if (edge === 'start' ? snapshot.value.slice(0, snapshot.expandedCursor).includes('\n') : snapshot.value.slice(snapshot.expandedCursor).includes('\n')) return false;
      const root = editor?.view.dom;
      const selection = window.getSelection();
      if (!root || !selection?.isCollapsed || selection.rangeCount === 0 || !selection.anchorNode || !root.contains(selection.anchorNode)) return true;
      const caretRect = caretLineRect(selection.getRangeAt(0), edge);
      if (!caretRect) return true;
      const edgeRect = ((edge === 'start' ? root.firstElementChild : root.lastElementChild) ?? root).getBoundingClientRect();
      const threshold = caretRect.height / 2;
      return edge === 'start' ? caretRect.top - edgeRect.top < threshold : edgeRect.bottom - caretRect.bottom < threshold;
    },
  }));

  // A copy carries the selection's Markdown, so it pastes back as it was.
  const copyOrCut = (event: ReactClipboardEvent, cut: boolean) => {
    if (!editor || (cut && !editor.isEditable)) return;
    const { from, to } = editor.state.selection;
    if (from === to) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', serializeSelection(editor.state.doc, from, to));
    if (!cut) return;
    editor
      .chain()
      .focus()
      .command(({ tr }) => {
        markAsClipboardEdit(tr, 'cut');
        return true;
      })
      .deleteSelection()
      .run();
  };

  const pageKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (MODIFIERS.has(event.key)) pageKeys?.onRelease();
    if (event.key !== 'PageUp' && event.key !== 'PageDown') return;
    const target = editor?.view.dom;
    if (!target) return;
    const { clientHeight, scrollHeight, scrollTop } = target;
    const key = getTimelinePageScrollKey({ altKey: event.altKey, clientHeight, ctrlKey: event.ctrlKey, defaultPrevented: event.defaultPrevented, isComposing: event.nativeEvent.isComposing, key: event.key, keyCode: event.keyCode, metaKey: event.metaKey, scrollHeight, scrollTop, shiftKey: event.shiftKey });
    if (!key) return pageKeys?.onRelease();
    if (!pageKeys) return;
    event.preventDefault();
    pageKeys.onKeyDown(key);
  };

  return (
    <div className="relative grid grid-cols-[minmax(0,1fr)]">
      <QuoteCommentContext value={quoteActions}>
      <EditorContent editor={editor} className="col-start-1 row-start-1" onKeyDown={pageKeyDown} onKeyUp={(event) => pageKeys?.onKeyUp(event.key)}
        onFocus={onFocus}
        onBlur={() => {
          pageKeys?.onRelease();
          onBlur?.();
        }} onCopyCapture={(event) => copyOrCut(event, false)} onCutCapture={(event) => copyOrCut(event, true)} />
      </QuoteCommentContext>
      {isEmpty && placeholder ? (
        <div dir="auto" aria-hidden="true" className="pointer-events-none col-start-1 row-start-1 px-2 py-1.5 text-start font-sans text-m leading-relaxed text-faint max-sm:text-xl">
          {placeholder}
        </div>
      ) : null}
    </div>
  );
}
