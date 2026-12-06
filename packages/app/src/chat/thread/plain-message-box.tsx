/**
 * A plain message box: words, and one button that sends them or stops the
 * turn. Enter sends; Shift and Enter makes a new line. Page Up and Page
 * Down move the conversation once the box itself has nowhere to scroll.
 * This is the page's stand-in until the real message box replaces it.
 */
import type { KeyboardEvent, Ref } from 'react';
import { getTimelinePageScrollKey, type PageScrollKey } from '../timeline/page-scroll-controller.ts';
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
  /** Where the page keys go when the box has nowhere to scroll: the conversation. */
  readonly pageKeys?: PageScrollKeys | undefined;
}

export interface PageScrollKeys {
  readonly onKeyDown: (key: PageScrollKey) => void;
  readonly onKeyUp: (key: string) => void;
  /** The key was let go some other way: the box lost the keyboard, or another key took over. */
  readonly onRelease: () => void;
}

const MODIFIERS = new Set(['Control', 'Meta', 'Alt', 'Shift']);

export function PlainMessageBox({ ref, value, onChange, onSend, onStop, working, blocked, roomy, pageKeys }: PlainMessageBoxProps) {
  const ready = value.trim().length > 0 && blocked === undefined;
  const pageKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (MODIFIERS.has(event.key)) pageKeys?.onRelease();
    if (event.key !== 'PageUp' && event.key !== 'PageDown') return;
    const { clientHeight, scrollHeight, scrollTop } = event.currentTarget;
    const key = getTimelinePageScrollKey({ altKey: event.altKey, clientHeight, ctrlKey: event.ctrlKey, defaultPrevented: event.defaultPrevented, isComposing: event.nativeEvent.isComposing, key: event.key, keyCode: event.keyCode, metaKey: event.metaKey, scrollHeight, scrollTop, shiftKey: event.shiftKey });
    if (!key) return pageKeys?.onRelease();
    if (!pageKeys) return;
    event.preventDefault();
    pageKeys.onKeyDown(key);
  };
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    pageKeyDown(event);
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
          onKeyUp={(event) => pageKeys?.onKeyUp(event.key)}
          onBlur={() => pageKeys?.onRelease()}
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
