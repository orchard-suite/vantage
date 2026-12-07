/**
 * The words of the message box, behind the handle the rest of the box
 * drives it by: focus, where the caret is, and whether it sits on the
 * first or last line, where Arrow Up and Arrow Down walk the person's
 * earlier messages. Page Up and Page Down move the conversation once the
 * box itself has nowhere to scroll. Keys the box acts on (Enter, the
 * arrows at an edge) go to `onCommandKeyDown` first.
 */
import { useImperativeHandle, useRef, type KeyboardEvent, type Ref } from 'react';
import { getTimelinePageScrollKey, type PageScrollKey } from '../timeline/page-scroll-controller.ts';
import { cn } from '../ui/cn.ts';

export interface PromptEditorSnapshot {
  readonly value: string;
  readonly cursor: number;
}

export interface PromptEditorHandle {
  focus(): void;
  focusAt(cursor: number): void;
  focusAtEnd(): void;
  readSnapshot(): PromptEditorSnapshot;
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
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** A key the box may act on; true when it did, so the editor does nothing more. */
  readonly onCommandKeyDown: (key: PromptCommandKey, event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  readonly placeholder: string;
  readonly disabled?: boolean;
  /** The new chat's box is taller. */
  readonly roomy: boolean;
  readonly pageKeys?: PageScrollKeys | undefined;
}

const MODIFIERS = new Set(['Control', 'Meta', 'Alt', 'Shift']);

/** Whether the caret, with nothing selected, is on the first or last line of `value`. */
export function caretOnEdge(value: string, start: number, end: number, edge: 'start' | 'end'): boolean {
  if (start !== end) return false;
  return edge === 'start' ? !value.slice(0, start).includes('\n') : !value.slice(end).includes('\n');
}

const COMMANDS: Readonly<Record<string, PromptCommandKey>> = { ArrowUp: 'arrow-up', ArrowDown: 'arrow-down', ArrowRight: 'arrow-right', Tab: 'tab', Escape: 'escape' };

export function PromptEditor({ ref, value, onChange, onCommandKeyDown, placeholder, disabled = false, roomy, pageKeys }: PromptEditorProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(
    ref,
    () => ({
      focus: () => area.current?.focus({ preventScroll: true }),
      focusAt: (cursor) => {
        const el = area.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        el.setSelectionRange(cursor, cursor);
      },
      focusAtEnd: () => {
        const el = area.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        el.setSelectionRange(el.value.length, el.value.length);
      },
      readSnapshot: () => ({ value: area.current?.value ?? value, cursor: area.current?.selectionStart ?? value.length }),
      isCaretOnVisualEdge: (edge) => {
        const el = area.current;
        return el ? caretOnEdge(el.value, el.selectionStart, el.selectionEnd, edge) : true;
      },
    }),
    [value],
  );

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
    // A key that finishes a word in an input method is the method's own.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const command: PromptCommandKey | null = event.key === 'Enter' && (!event.shiftKey || event.metaKey || event.ctrlKey) ? 'enter' : (COMMANDS[event.key] ?? null);
    if (command && onCommandKeyDown(command, event)) event.preventDefault();
  };

  return (
    <textarea
      ref={area}
      aria-label="Message Sprout"
      placeholder={placeholder}
      rows={1}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.value)}
      onKeyDown={keyDown}
      onKeyUp={(event) => pageKeys?.onKeyUp(event.key)}
      onBlur={() => pageKeys?.onRelease()}
      className={cn('field-sizing-content max-h-60 w-full resize-none border-0 bg-transparent px-2 py-1.5 font-sans text-m leading-relaxed text-ink outline-none placeholder:text-faint focus-visible:shadow-none! max-sm:text-xl', roomy ? 'min-h-20' : 'min-h-9')}
    />
  );
}
