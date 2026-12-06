/**
 * The conversation as plain rows, in the order things happened: what the
 * person said, what Sprout answered, and one line for each thing it did.
 * It keeps the reader at the end while they are there, and says when they
 * are not. This is the page's stand-in until the real timeline replaces it.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import { lastFailure, type Conversation, type Entry } from '../state/conversation.ts';
import { cn } from '../ui/cn.ts';
import { Spinner } from '../ui/spinner.tsx';
import { isAtEnd, type PendingSend } from './chat-view.logic.ts';

export interface PlainTimelineHandle {
  scrollToEnd(): void;
}

export interface PlainTimelineProps {
  readonly ref?: Ref<PlainTimelineHandle>;
  /** The conversation shown; its rows start over when this changes. */
  readonly conversationId: string | null;
  readonly conversation: Conversation | undefined;
  /** Sends the hub has not shown yet. */
  readonly pending: readonly PendingSend[];
  /** Whether events the hub holds are still on their way. */
  readonly loading: boolean;
  /** Room to leave under the last row, in pixels: the message box lies over the end. */
  readonly endInset: number;
  /** The new chat draws its own heading in place of the empty words. */
  readonly hideEmpty: boolean;
  readonly onIsAtEndChange: (atEnd: boolean) => void;
}

const BUBBLE = 'max-w-[85%] self-end rounded-l bg-sunken px-3 py-2 whitespace-pre-wrap break-words text-ink';
const NOTE = 'flex items-center gap-2 text-s text-muted';

function Message({ text, note }: { readonly text: string; readonly note?: string }) {
  return (
    <div className="flex flex-col gap-1" data-row="message">
      <div className={BUBBLE}>{text}</div>
      {note ? <div className="self-end text-xs text-muted">{note}</div> : null}
    </div>
  );
}

function Row({ entry }: { readonly entry: Entry }): ReactNode {
  switch (entry.kind) {
    case 'message':
      return <Message text={entry.text} />;
    case 'text':
      return (
        <div className="whitespace-pre-wrap break-words text-ink" data-row="text">
          {entry.text}
        </div>
      );
    case 'thinking':
      return (
        <div className="whitespace-pre-wrap break-words text-s text-muted" data-row="thinking">
          {entry.text}
        </div>
      );
    case 'tool':
      return (
        <div className={NOTE} data-row="tool">
          {entry.ended ? null : <Spinner className="size-3" />}
          <span className="font-mono text-xs">{entry.name}</span>
          <span>{entry.ended ? (entry.ended.error ? 'failed' : 'done') : 'running'}</span>
        </div>
      );
    case 'ask':
      return (
        <div className={NOTE} data-row="ask">
          {entry.answer === undefined ? 'Sprout asked a question and waits for the answer.' : 'Sprout asked a question, and it was answered.'}
        </div>
      );
    case 'compacted':
      return (
        <div className={cn(NOTE, 'justify-center border-line border-t pt-3')} data-row="compacted">
          Earlier messages were summed up to make room.
        </div>
      );
  }
}

export function PlainTimeline({ ref, conversationId, conversation, pending, loading, endInset, hideEmpty, onIsAtEndChange }: PlainTimelineProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const tellAtEnd = useRef(onIsAtEndChange);
  tellAtEnd.current = onIsAtEndChange;

  const setAtEnd = (next: boolean): void => {
    if (atEnd.current === next) return;
    atEnd.current = next;
    tellAtEnd.current(next);
  };
  const toEnd = (): void => {
    const box = scroller.current;
    if (!box) return;
    box.scrollTop = box.scrollHeight;
    setAtEnd(true);
  };
  useImperativeHandle(ref, () => ({ scrollToEnd: toEnd }));

  // Another conversation opens at its end.
  useLayoutEffect(() => {
    atEnd.current = true;
    tellAtEnd.current(true);
    toEnd();
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  // A reader at the end stays there as rows arrive and the message box grows.
  useLayoutEffect(() => {
    if (atEnd.current) toEnd();
  });

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const scrolled = (): void => setAtEnd(isAtEnd(box));
    box.addEventListener('scroll', scrolled, { passive: true });
    return () => box.removeEventListener('scroll', scrolled);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const entries = conversation?.entries ?? [];
  const queue = conversation?.queue ?? [];
  const failure = conversation ? lastFailure(conversation) : undefined;
  const empty = entries.length === 0 && queue.length === 0 && pending.length === 0;
  return (
    <div ref={scroller} className="absolute inset-0 overflow-y-auto overscroll-contain" data-chat-timeline="true">
      <div className="chat-lane">
        <div className="mx-auto flex min-h-full w-full max-w-(--chat-content-max-width) flex-col gap-4 pt-6 font-sans text-m leading-relaxed" style={{ paddingBottom: endInset + 24 }} role="log" aria-label="Conversation">
          {empty && !hideEmpty ? <p className="m-0 py-10 text-center text-muted">{loading ? 'Loading the conversation.' : 'Nothing has been said here yet.'}</p> : null}
          {entries.map((entry) => (
            <Row key={entry.id} entry={entry} />
          ))}
          {conversation?.state === 'working' ? (
            <div className={NOTE} role="status">
              <Spinner className="size-3" />
              Working
            </div>
          ) : null}
          {failure ? (
            <div className="rounded-m border border-bad-line bg-bad-bg px-3 py-2 text-s text-bad-ink" role="alert">
              {failure}
            </div>
          ) : null}
          {queue.map((q) => (
            <Message key={q.id} text={q.text} note="Waiting" />
          ))}
          {pending.map((p) => (
            <Message key={p.key} text={p.text} note="Sending" />
          ))}
        </div>
      </div>
    </div>
  );
}
