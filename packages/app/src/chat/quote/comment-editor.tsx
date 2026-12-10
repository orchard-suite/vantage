// upstream: t3code apps/web/src/components/chat/AssistantCitationCommentEditor.tsx@dc31290b8dd3e173eb221723c46d6f9b8328d9f1
/**
 * The comment a person binds to a quote: Enter saves it, Command or Ctrl
 * with Enter saves it and sends the message, Shift with Enter starts a new
 * line, and Escape cancels. Escape or Cancel on a changed comment asks
 * first: Discard, or Keep editing, which puts the caret back where it was.
 * Sprout's message box has no voice input, so T3's dictation is not here.
 */
import { useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { QUOTE_MAX_COMMENT_LENGTH, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import { textDirection } from '../markdown/text-direction.ts';
import { Button } from '../ui/button.tsx';
import { quoteCommentChanged } from './comment-dismissal.ts';

/** Lets the popover ask before its own dismissal throws away a changed comment. */
export interface QuoteCommentEditorHandle {
  /** True when the comment has unsaved changes, after asking whether to discard them. */
  readonly confirmDiscard: () => boolean;
}

export function QuoteCommentEditor({ quote, inputRef, editorRef, onSubmit, onSubmitAndSend, onCancel, onDraftChange }: { quote: Quote; inputRef?: RefObject<HTMLTextAreaElement | null>; editorRef?: Ref<QuoteCommentEditorHandle>; onSubmit: (comment: string) => boolean; onSubmitAndSend?: (comment: string) => boolean; onCancel: () => void; onDraftChange?: (comment: string) => void }) {
  const [comment, setComment] = useState(quote.comment ?? '');
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const localInputRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = inputRef ?? localInputRef;
  const confirmDiscard = (): boolean => {
    if (!quoteCommentChanged(comment, quote.comment)) return false;
    flushSync(() => setConfirmingDiscard(true));
    keepEditingRef.current?.focus();
    return true;
  };
  const cancel = (): void => {
    if (!confirmDiscard()) onCancel();
  };
  // The textarea keeps its caret and selection while blurred, so focusing it resumes exactly there.
  const keepEditing = (): void => {
    flushSync(() => setConfirmingDiscard(false));
    textareaRef.current?.focus();
  };
  useImperativeHandle(editorRef, () => ({ confirmDiscard }));
  const updateComment = (text: string) => {
    setComment(text);
    onDraftChange?.(text);
  };
  const commentTooLong = comment.length > QUOTE_MAX_COMMENT_LENGTH;
  const submit = () => {
    if (!commentTooLong) onSubmit(comment);
  };
  const submitAndSend = () => {
    if (!commentTooLong) (onSubmitAndSend ?? onSubmit)(comment);
  };

  return (
    <div
      data-citation-comment-editor="true"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          if (confirmingDiscard) keepEditing();
          else cancel();
        }
      }}
    >
      <textarea
        ref={textareaRef}
        aria-label="Comment on selected text"
        aria-description="Enter to save the comment; Command or Ctrl with Enter to save and send; Shift with Enter for a new line."
        aria-invalid={commentTooLong || undefined}
        placeholder="Add an optional comment..."
        rows={2}
        dir={textDirection(comment)}
        className="field-sizing-content block max-h-40 min-h-16 w-full resize-none border-0 bg-transparent px-1 py-1.5 font-sans text-m text-ink outline-none placeholder:text-faint"
        value={comment}
        onChange={(event) => {
          setConfirmingDiscard(false);
          updateComment(event.currentTarget.value);
        }}
        onPointerDown={() => flushSync(() => setConfirmingDiscard(false))}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            if (event.metaKey || event.ctrlKey) submitAndSend();
            else submit();
          }
        }}
      />
      {commentTooLong ? (
        <p role="status" className="m-0 pt-1 text-xs text-bad-ink">
          {`Comments can hold up to ${QUOTE_MAX_COMMENT_LENGTH.toLocaleString()} characters.`}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
        {confirmingDiscard ? (
          <>
            <p role="status" className="m-0 me-auto text-xs text-muted">
              Discard your comment?
            </p>
            <Button variant="destructive-outline" size="xs" onClick={onCancel}>
              Discard
            </Button>
            <Button ref={keepEditingRef} size="xs" onClick={keepEditing}>
              Keep editing
            </Button>
          </>
        ) : (
          <>
            {/* Escape cancels; Tab from the comment goes to Save, so Enter cannot drop a new quote. */}
            <Button variant="outline" size="xs" tabIndex={-1} onPointerDown={(event) => event.preventDefault()} onClick={cancel}>
              Cancel
            </Button>
            <Button size="xs" disabled={commentTooLong} onPointerDown={(event) => event.preventDefault()} onClick={submit}>
              {commentTooLong ? 'Shorten comment' : 'Save'}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
