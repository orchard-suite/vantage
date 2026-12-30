// upstream: t3code composer.queue@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The messages that wait for Sprout, at the end of the conversation, each
 * in full and dashed: not sent yet. Each can be sent now, which stops the
 * answer under way and makes it the next one taken; edited in the message
 * box; or taken out of the queue. A long queue shows its first messages
 * and a button that shows the rest. Command or Control with Shift and Enter
 * sends the first one now, and Alt with Arrow Up at the start of the box
 * edits the last one.
 */
import { memo, useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import type { Queued } from '../state/conversation.ts';
import { Button, InlineButton } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { ChevronDownIcon, ClockIcon, CloseIcon, SendNowIcon, SquarePenIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { Kbd, KbdGroup } from '../ui/small.tsx';
import { isMac } from './dispatch.ts';
import { commentsIn, personWords } from '../../../../hub/src/page-comments/contract.ts';
import { chatPath } from '../lib/chat-link.ts';
import { MarkdownConversationLink } from '../markdown/conversation-link.tsx';
import { splitPromptIntoComposerSegments } from './mentions.ts';
import { QuoteChip } from '../quote/quote-chip.tsx';

/** A longer queue shows its first messages and a button that shows the rest. */
export const QUEUE_VISIBLE_ROWS = 3;

/** A queued message opened in the message box. */
export interface QueuedEditRequest {
  readonly id: string;
  readonly text: string;
}

export interface QueuedRunsControlHandle {
  /** Sends the first queued message now. True when a queued message took the key, even one it could not send. */
  steerNext(repeat: boolean): boolean;
  /** Opens the last queued message in the box. True when it took the key. */
  editLatest(repeat: boolean): boolean;
}

/** A message sent while Sprout answers that the hub has not put in the queue yet. */
export interface SavingQueued {
  readonly key: string;
  readonly text: string;
}

export interface QueuedRunsControlProps {
  readonly ref?: Ref<QueuedRunsControlHandle>;
  readonly queue: readonly Queued[];
  readonly saving: readonly SavingQueued[];
  /** The queued message open in the box, if any. */
  readonly editingId: string | null;
  readonly onSendNow: (id: string) => Promise<unknown>;
  readonly onRemove: (id: string) => Promise<unknown>;
  readonly onEdit: (request: QueuedEditRequest) => void;
  readonly onCancelEdit: () => void;
}

interface Item {
  readonly key: string;
  /** The hub's id; none while the message is still on its way. */
  readonly id: string | null;
  readonly text: string;
  /** Comments sent as one: they are changed on their page, never in the message box. */
  readonly fixed: boolean;
}

const STEER_KEYS = (mac: boolean): readonly string[] => (mac ? ['⌘', '⇧', '↵'] : ['Ctrl', 'Shift', '↵']);
const steerLabel = (mac: boolean): string => (mac ? '⌘⇧↵' : 'Ctrl+Shift+Enter');
const editLabel = (mac: boolean): string => (mac ? '⌥↑' : 'Alt+Up');

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Drawn again only when the queue or what acts on it changes, not on every word of an answer. */
/** A waiting message's words, with how many files go with it and what it points at. */
function withFiles(q: Queued): string {
  // Comments bring the pictures on them, which are part of each comment.
  const files = commentsIn(q.text) ? [] : (q.attachments ?? []);
  const first = files[0];
  const p = q.points;
  const labels = [first ? (files.length === 1 ? `1 file: ${first.name}` : `${files.length} files`) : '', p?.mail ? `Email: ${p.subject ?? 'from your mailbox'}` : '', p?.url ? `Page: ${p.url}` : '', p?.item ? `Item: ${p.item}` : ''];
  return [personWords(q.text), ...labels].filter((x) => x).join('\n');
}

export const QueuedRunsControl = memo(function QueuedRunsControl({ ref, queue, saving, editingId, onSendNow, onRemove, onEdit, onCancelEdit }: QueuedRunsControlProps) {
  const [showAll, setShowAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const sendInFlight = useRef(false);
  const listId = useId();
  const mac = isMac();

  const items: readonly Item[] = [...queue.map((q) => ({ key: q.id, id: q.id, text: withFiles(q), fixed: commentsIn(q.text) !== undefined })), ...saving.map((s) => ({ key: s.key, id: null, text: s.text, fixed: false }))];

  const sendNow = async (id: string): Promise<void> => {
    if (sendInFlight.current) return;
    sendInFlight.current = true;
    setBusyId(id);
    try {
      await onSendNow(id);
    } finally {
      sendInFlight.current = false;
      setBusyId(null);
    }
  };

  const remove = async (id: string): Promise<void> => {
    setBusyId(id);
    try {
      await onRemove(id);
    } finally {
      setBusyId(null);
    }
  };

  useImperativeHandle(ref, () => ({
    steerNext(repeat) {
      const next = queue[0];
      if (!next) return saving.length > 0;
      // The key stays taken while the first message is open in the box, so it never falls through to a send or a new line.
      if (next.id === editingId) return true;
      if (!repeat && busyId === null) void sendNow(next.id);
      return true;
    },
    editLatest(repeat) {
      const latest = queue.at(-1);
      if (!latest || commentsIn(latest.text) || editingId !== null || busyId !== null) return false;
      if (!repeat) {
        setShowAll(true);
        onEdit({ id: latest.id, text: latest.text });
      }
      return true;
    },
  }));

  if (items.length === 0) return null;

  const collapsible = items.length > QUEUE_VISIBLE_ROWS;
  const visible = collapsible && !showAll ? items.slice(0, QUEUE_VISIBLE_ROWS - 1) : items;

  return (
    <section aria-label={count(items.length, 'queued message', 'queued messages')} data-thread-queue="true" className="relative mx-auto flex w-full max-w-(--chat-content-max-width) flex-col gap-2 pb-4">
      <span className="sr-only" aria-live="polite">
        {`${items.length} queued`}
      </span>
      <ol className="m-0 flex list-none flex-col items-end gap-3 p-0" id={listId}>
        {visible.map((item, position) => {
          const editing = item.id !== null && item.id === editingId;
          const first = item.id !== null && item.id === queue[0]?.id;
          const last = item.id !== null && item.id === queue.at(-1)?.id;
          return (
            <li key={item.key} aria-label={`Queued message ${position + 1} of ${items.length}, not sent`} aria-posinset={position + 1} aria-setsize={items.length} aria-current={editing ? 'true' : undefined} className="group/queued flex w-full flex-col items-end gap-1">
              <QueuedMessage text={item.text} editing={editing}>
                {editing ? null : (
                  <SharedTooltipTrigger render={<span className="flex shrink-0" />} label={first ? `Stop the answer under way and send this message next (${steerLabel(mac)})` : 'Stop the answer under way and send this message next'}>
                    <Button size="xs" variant="ghost-muted" disabled={item.id === null || busyId !== null} onClick={() => (item.id === null ? undefined : void sendNow(item.id))}>
                      <SendNowIcon />
                      Send now
                      {first ? (
                        <span aria-hidden className="inline-flex pointer-coarse:hidden">
                          <KbdGroup>
                            {STEER_KEYS(mac).map((part) => (
                              <Kbd key={part}>{part}</Kbd>
                            ))}
                          </KbdGroup>
                        </span>
                      ) : null}
                    </Button>
                  </SharedTooltipTrigger>
                )}
                {item.id === null ? (
                  <span className="flex items-center gap-1 px-1">
                    <ClockIcon className="size-3" />
                    Saving
                  </span>
                ) : null}
                {editing ? (
                  <>
                    <span className="px-1 text-ink">Editing in the message box</span>
                    <Button size="xs" variant="ghost" aria-label="Cancel editing queued message" onClick={onCancelEdit}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <>
                    {item.fixed ? null : <SharedTooltipTrigger render={<span className="flex shrink-0" />} label={last ? `Edit in the message box (${editLabel(mac)})` : 'Edit in the message box'}>
                      <Button size="icon-xs" variant="ghost-muted" aria-label="Edit queued message" disabled={item.id === null || busyId !== null} onClick={() => (item.id === null ? undefined : onEdit({ id: item.id, text: item.text }))}>
                        <SquarePenIcon />
                      </Button>
                    </SharedTooltipTrigger>}
                    <SharedTooltipTrigger render={<Button size="icon-xs" variant="ghost-muted" aria-label="Remove queued message" disabled={item.id === null || busyId !== null} onClick={() => (item.id === null ? undefined : void remove(item.id))} />} label="Remove from queue">
                      <CloseIcon />
                    </SharedTooltipTrigger>
                  </>
                )}
              </QueuedMessage>
            </li>
          );
        })}
      </ol>
      {collapsible ? (
        <div className="self-end pe-1 text-xs">
          <InlineButton tone="muted" aria-expanded={showAll} aria-controls={listId} onPointerDown={(event) => event.preventDefault()} onClick={() => setShowAll((was) => !was)}>
            {showAll ? 'Show fewer' : `Show all ${items.length} queued`}
            <ChevronDownIcon className={cn('size-3.5 transition-transform duration-(--d-1) motion-reduce:transition-none', showAll && 'rotate-180')} />
          </InlineButton>
        </div>
      ) : null}
    </section>
  );
});

/** The words with each quote and each linked conversation as its chip, which leads there. */
function withChips(text: string): ReactNode {
  return splitPromptIntoComposerSegments(text).map((segment, i) => {
    if (segment.type === 'citation') return <QuoteChip key={i} quote={segment.quote} />;
    if (segment.type === 'chat') return <MarkdownConversationLink key={i} id={segment.id} href={chatPath(segment.id)} label={segment.title || null} />;
    return segment.type === 'text' ? segment.text : segment.source;
  });
}

/** A queued message in full, like a sent one: it is read before it is sent. Dashed and unfilled: it has not been sent yet. */
function QueuedMessage({ text, editing, children }: { readonly text: string; readonly editing: boolean; readonly children: ReactNode }) {
  return (
    <>
      <div className={cn('flex max-w-[80%] min-w-0 flex-col rounded-xl border border-dashed px-3 py-2 text-s', editing ? 'border-accent text-ink' : 'border-line2 text-muted')}>
        <p className="m-0 whitespace-pre-wrap wrap-anywhere">{withChips(text)}</p>
      </div>
      <div className="flex items-center gap-0.5 pe-1 text-xs text-muted">{children}</div>
    </>
  );
}
