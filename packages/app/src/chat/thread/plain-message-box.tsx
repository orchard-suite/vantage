/**
 * A plain message box: words, and one button that sends them or stops the
 * turn. Enter sends; Shift and Enter makes a new line. This is the page's
 * stand-in until the real message box replaces it.
 */
import type { KeyboardEvent, Ref } from 'react';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';

export interface PlainMessageBoxProps {
  readonly ref?: Ref<HTMLTextAreaElement>;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSend: () => void;
  readonly onStop: () => void;
  /** Whether a turn is running, so an empty box offers Stop. */
  readonly working: boolean;
  /** Why nothing can be sent; the box says it and sends nothing. */
  readonly blocked?: string | undefined;
  /** The new chat's box is taller. */
  readonly roomy: boolean;
}

export function PlainMessageBox({ ref, value, onChange, onSend, onStop, working, blocked, roomy }: PlainMessageBoxProps) {
  const ready = value.trim().length > 0 && blocked === undefined;
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (ready) onSend();
  };
  return (
    <div className="pb-[calc(env(safe-area-inset-bottom)+0.75rem)]" data-chat-message-box="true">
      <div className="flex flex-col gap-2 rounded-xl border border-line2 bg-raise p-2 shadow-2 focus-within:border-accent">
        <textarea
          ref={ref}
          aria-label="Message Sprout"
          placeholder={blocked ?? 'Ask Sprout anything'}
          rows={1}
          value={value}
          disabled={blocked !== undefined}
          onChange={(event) => onChange(event.currentTarget.value)}
          onKeyDown={keyDown}
          className={cn('field-sizing-content max-h-60 w-full resize-none border-0 bg-transparent px-2 py-1.5 font-sans text-m leading-relaxed text-ink outline-none placeholder:text-faint focus-visible:shadow-none! max-sm:text-xl', roomy ? 'min-h-20' : 'min-h-9')}
        />
        <div className="flex items-center justify-end gap-2">
          {working && !ready ? (
            <Button size="sm" variant="outline" onClick={onStop}>
              Stop
            </Button>
          ) : (
            <Button size="sm" disabled={!ready} onClick={onSend}>
              Send
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
