// upstream: t3code apps/web/src/components/chat/AssistantCitationCommentEditor.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * The comment a person binds to a quote: Enter saves it, Command or Ctrl
 * with Enter saves it and sends the message, Shift with Enter starts a new
 * line, and Escape cancels. Sprout's message box has no voice input, so
 * T3's dictation is not here.
 */
import { useState, type RefObject } from 'react';
import { QUOTE_MAX_COMMENT_LENGTH, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import { textDirection } from '../markdown/text-direction.ts';
import { Button } from '../ui/button.tsx';

export function QuoteCommentEditor({ quote, inputRef, onSubmit, onSubmitAndSend, onCancel, onDraftChange }: { quote: Quote; inputRef?: RefObject<HTMLTextAreaElement | null>; onSubmit: (comment: string) => boolean; onSubmitAndSend?: (comment: string) => boolean; onCancel: () => void; onDraftChange?: (comment: string) => void }) {
  const [comment, setComment] = useState(quote.comment ?? '');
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
          onCancel();
        }
      }}
    >
      <textarea
        ref={inputRef}
        aria-label="Comment on selected text"
        aria-description="Enter to save the comment; Command or Ctrl with Enter to save and send; Shift with Enter for a new line."
        aria-invalid={commentTooLong || undefined}
        placeholder="Add an optional comment..."
        rows={2}
        dir={textDirection(comment)}
        className="field-sizing-content block max-h-40 min-h-16 w-full resize-none border-0 bg-transparent px-1 py-1.5 font-sans text-m text-ink outline-none placeholder:text-faint"
        value={comment}
        onChange={(event) => updateComment(event.currentTarget.value)}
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
        {/* Escape cancels; Tab from the comment goes to Save, so Enter cannot drop a new quote. */}
        <Button variant="outline" size="xs" tabIndex={-1} onPointerDown={(event) => event.preventDefault()} onClick={onCancel}>
          Cancel
        </Button>
        <Button size="xs" disabled={commentTooLong} onPointerDown={(event) => event.preventDefault()} onClick={submit}>
          {commentTooLong ? 'Shorten comment' : 'Save'}
        </Button>
      </div>
    </div>
  );
}
