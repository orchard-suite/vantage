// upstream: t3code thread.linked@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The conversation's lineage and side chats, from T3's thread relationships
 * panel: the conversation it was forked from, the forks made from it, the
 * agents it started (running first, finished ones folded under "Previous
 * agents"), and its side chats. The builders its cards started (ORC-0069)
 * are agents of its own too, by their items: one at work opens beside the
 * chat, and one that asks leads to its card here. A long group shows six and then twelve more
 * at a time. A fork or the parent opens in this chat's place; a side chat
 * opens beside it in the panel, or in its place with the modifier held; an
 * agent with a conversation of its own opens where its host keeps it.
 */
import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { ConversationState, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import type { ChatBuilder } from '../../../../hub/src/sprout/mark-shape.ts';
import { tickTextContent } from '../lib/tick-text.ts';
import { rightPanelStore } from '../panel/panel-store.ts';
import type { Task } from '../state/conversation.ts';
import { cn } from '../ui/cn.ts';
import { ArrowIcon, BeeIcon, ChatIcon, ChevronDownIcon, ForkIcon, PlusIcon } from '../ui/icons.tsx';
import { minutesText } from '../work-log/step-words.ts';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { DETAILS_ICON_CLASS, RowStatus, ThreadDetailsLink, ThreadDetailsRow, ThreadDetailsSection } from './details-parts.tsx';

export const THREAD_LINEAGE_INITIAL_COUNT = 6;
export const THREAD_LINEAGE_PAGE_COUNT = 12;

export function resolveThreadLineageWindow<Row>(rows: readonly Row[], visibleCount: number): { readonly visibleRows: readonly Row[]; readonly hiddenCount: number } {
  const visibleRows = rows.slice(0, visibleCount);
  return { visibleRows, hiddenCount: rows.length - visibleRows.length };
}

export type RelationRow = { readonly kind: 'parent' | 'fork' | 'side'; readonly id: string; readonly title: string; readonly state: ConversationState } | { readonly kind: 'agent'; readonly id: string; readonly title: string; readonly status: 'running' | NonNullable<Task['ended']>['status']; readonly link?: string } | { readonly kind: 'builder'; readonly id: string; readonly title: string; readonly at: ChatBuilder };

/** The addresses an agent's row may open: T3 Code's app, and the web. A host says the link, so no other scheme is followed. */
const OPENS = /^(?:t3code|https):\/\//i;

export interface Relationships {
  readonly related: readonly RelationRow[];
  readonly active: readonly RelationRow[];
  readonly previous: readonly RelationRow[];
  readonly sideChats: readonly RelationRow[];
}

const isOver = (b: ChatBuilder): boolean => b.stand === 'done' || b.stand === 'aside';

const byNewest = (a: ConversationSummary, b: ConversationSummary): number => b.updatedAt.localeCompare(a.updatedAt);

/** The conversation's relations, grouped as the card shows them. A relation the list no longer has is gone. */
export function threadRelationships(id: string, list: readonly ConversationSummary[], tasks: readonly Task[], builders: readonly ChatBuilder[] = []): Relationships {
  const self = list.find((c) => c.id === id);
  const parent = self?.forkedFrom === undefined ? undefined : list.find((c) => c.id === self.forkedFrom);
  const children = list.filter((c) => c.forkedFrom === id && c.id !== id).toSorted(byNewest);
  const row = (kind: 'parent' | 'fork' | 'side', c: ConversationSummary): RelationRow => ({ kind, id: c.id, title: c.title || 'Untitled conversation', state: c.state });
  const agent = (t: Task): RelationRow => ({ kind: 'agent', id: t.id, title: t.description || 'Agent', status: t.ended?.status ?? 'running', ...(t.link && OPENS.test(t.link) ? { link: t.link } : {}) });
  const builder = (b: ChatBuilder): RelationRow => ({ kind: 'builder', id: b.key, title: b.title, at: b });
  return {
    related: [...(parent ? [row('parent', parent)] : []), ...children.filter((c) => c.side !== true).map((c) => row('fork', c))],
    active: [...builders.filter((b) => !isOver(b)).toReversed().map(builder), ...tasks.filter((t) => t.ended === undefined).map(agent)],
    previous: [...builders.filter(isOver).map((b) => ({ at: b.at, row: builder(b) })), ...tasks.flatMap((t) => (t.ended ? [{ at: t.ended.at, row: agent(t) }] : []))].toSorted((a, b) => b.at.localeCompare(a.at)).map((x) => x.row),
    sideChats: children.filter((c) => c.side === true).map((c) => row('side', c)),
  };
}

/** Where a builder's item stands, in a word; one at work says its minutes in place of it. */
const STANDS: Readonly<Record<ChatBuilder['stand'], string>> = { answer: 'Answer', approval: 'Approve', working: 'Working', waiting: 'Waiting', paused: 'Paused', done: 'Done', aside: 'Set aside' };
/** The reader owes it something, which its card in the chat takes. */
const asksReader = (b: ChatBuilder): boolean => b.stand === 'answer' || b.stand === 'approval';

/** A relation's state in the words a person reads; none for one that is idle. */
export function relationStatusLabel(row: RelationRow): string | null {
  if (row.kind === 'builder') return row.at.stand === 'done' && row.at.worked ? `${STANDS.done} · ${minutesText(row.at.worked)}` : STANDS[row.at.stand];
  if (row.kind === 'agent') return row.status === 'running' ? 'Running' : row.status === 'completed' ? 'Done' : row.status === 'failed' ? 'Failed' : 'Stopped';
  return row.state === 'working' ? 'Running' : row.state === 'waiting' ? 'Needs input' : row.state === 'failed' ? 'Failed' : null;
}

const isRunning = (row: RelationRow): boolean => (row.kind === 'agent' ? row.status === 'running' : row.kind === 'builder' ? row.at.stand === 'working' : row.state === 'working');
const isFailed = (row: RelationRow): boolean => (row.kind === 'agent' ? row.status === 'failed' : row.kind !== 'builder' && row.state === 'failed');

function hint(row: RelationRow): string {
  if (row.kind === 'builder') return asksReader(row.at) ? 'Answer it on its card in this chat' : !row.at.chat ? 'Open its page' : row.at.stand === 'working' ? 'Watch it work, beside this chat' : 'See what it did, beside this chat';
  if (row.kind === 'agent') return row.link === undefined ? 'An agent this conversation started, with no page of its own to open' : row.link.startsWith('https:') ? "Open this agent's conversation" : "Open this agent's conversation in T3 Code";
  if (row.kind === 'side') return 'Open side chat';
  if (row.kind === 'parent') return 'Open parent conversation in this chat';
  return 'Open fork in this chat';
}

function RowList({ hiddenCount, onShowMore, children }: { readonly hiddenCount: number; readonly onShowMore: () => void; readonly children: ReactNode }) {
  const listRef = useRef<HTMLUListElement>(null);
  const showMore = () => {
    const exhausting = hiddenCount <= THREAD_LINEAGE_PAGE_COUNT;
    onShowMore();
    // The button unmounts on the final page; focus the list so focus isn't dropped.
    if (exhausting) listRef.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <ul ref={listRef} tabIndex={-1} aria-label="Related conversations" className="m-0 max-h-54 list-none overflow-y-auto p-0 outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset">
        {children}
      </ul>
      {hiddenCount > 0 ? (
        <ThreadDetailsRow tone="muted" onClick={showMore}>
          <PlusIcon className="size-4 shrink-0" />
          {`Show ${Math.min(hiddenCount, THREAD_LINEAGE_PAGE_COUNT)} more`}
        </ThreadDetailsRow>
      ) : null}
    </>
  );
}

function LineageGroup({ label, rows, expanded, onExpandedChange, children }: { readonly label: string | null; readonly rows: readonly RelationRow[]; readonly expanded: boolean; readonly onExpandedChange?: (expanded: boolean) => void; readonly children: (rows: readonly RelationRow[]) => ReactNode }) {
  const [uncontrolled, setUncontrolled] = useState(expanded);
  const open = onExpandedChange ? expanded : uncontrolled;
  const [visibleCount, setVisibleCount] = useState(THREAD_LINEAGE_INITIAL_COUNT);
  const { visibleRows, hiddenCount } = resolveThreadLineageWindow(rows, visibleCount);
  const failed = rows.filter(isFailed).length;
  if (rows.length === 0) return null;
  return (
    <div>
      {label ? (
        <ThreadDetailsRow aria-expanded={open} onClick={() => (onExpandedChange ? onExpandedChange(!open) : setUncontrolled(!open))}>
          <BeeIcon className={DETAILS_ICON_CLASS} />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {failed > 0 ? <RowStatus bad>{`${failed} failed`}</RowStatus> : null}
          {open ? null : <span className="shrink-0 font-normal text-muted text-xs tabular-nums">{rows.length}</span>}
          <ChevronDownIcon className={cn(DETAILS_ICON_CLASS, 'transition-transform duration-(--d-1)', !open && '-rotate-90')} />
        </ThreadDetailsRow>
      ) : null}
      {open ? (
        <RowList hiddenCount={hiddenCount} onShowMore={() => setVisibleCount((n) => n + THREAD_LINEAGE_PAGE_COUNT)}>
          {children(visibleRows)}
        </RowList>
      ) : null}
    </div>
  );
}

const ICON = { parent: ArrowIcon, fork: ForkIcon, side: ChatIcon, agent: BeeIcon, builder: BeeIcon } as const;

/** A builder's word at the end of its row: how long it has worked, moving while it does; what it needs of the reader; or how it ended. */
function BuilderStatus({ b, label }: { readonly b: ChatBuilder; readonly label: string | null }) {
  const { turnAt, worked = 0 } = b;
  if (b.stand === 'working' && turnAt)
    return (
      <span className="shrink-0 font-normal text-muted text-xs tabular-nums">
        <span className="sr-only">Working, </span>
        <span ref={tickTextContent((now) => minutesText(worked + now - Date.parse(turnAt)), true)} />
      </span>
    );
  return <span className={cn('shrink-0 text-xs tabular-nums', asksReader(b) ? 'font-semibold text-warn-ink' : b.stand === 'done' ? 'font-normal text-ok-ink' : 'font-normal text-muted')}>{label}</span>;
}

export interface RelationshipsPanelProps {
  readonly conversationId: string;
  readonly list: readonly ConversationSummary[];
  readonly tasks: readonly Task[];
  readonly builders: readonly ChatBuilder[];
  readonly showLineage: boolean;
  readonly showSideChats: boolean;
  /** Opens a conversation in this chat's place. */
  readonly onOpen: (summary: ConversationSummary) => void;
  /** Shows the card of a run this chat started, by its item's page. */
  readonly onShowRun: (href: string) => void;
}

export function ThreadRelationshipsPanel({ conversationId, list, tasks, builders, showLineage, showSideChats, onOpen, onShowRun }: RelationshipsPanelProps) {
  const [previousExpanded, setPreviousExpanded] = useState(false);
  const { related, active, previous, sideChats } = threadRelationships(conversationId, list, tasks, builders);
  const runningCount = active.filter(isRunning).length + related.filter(isRunning).length;
  const runningSideChats = sideChats.filter(isRunning).length;
  const lineageVisible = showLineage && (related.length > 0 || active.length > 0 || previous.length > 0);
  const sideChatsVisible = showSideChats && sideChats.length > 0;
  if (!lineageVisible && !sideChatsVisible) return null;

  const open = (row: RelationRow, event: MouseEvent) => {
    const summary = list.find((c) => c.id === row.id);
    if (summary === undefined) return;
    // A side chat opens beside the chat; with the modifier, in its place.
    if (row.kind === 'side' && !(event.metaKey || event.ctrlKey)) rightPanelStore.openThread(conversationId, row.id);
    else onOpen(summary);
  };

  const openBuilder = (b: ChatBuilder): void => {
    if (asksReader(b)) onShowRun(b.href);
    else if (b.chat) rightPanelStore.openThread(conversationId, b.chat, b.key);
  };

  const renderRow = (row: RelationRow) => {
    const Icon = ICON[row.kind];
    const status = relationStatusLabel(row);
    const content = (
      <>
        <span className="relative inline-flex shrink-0">
          <Icon className={cn(DETAILS_ICON_CLASS, row.kind === 'parent' && '-rotate-90')} />
          {isRunning(row) ? <span aria-hidden className="absolute -top-0.5 -right-0.5 size-1.5 rounded-pill bg-accent" /> : null}
        </span>
        <span className="min-w-0 flex-1 truncate text-ink">{row.title}</span>
        {row.kind === 'builder' ? <BuilderStatus b={row.at} label={status} /> : status === null ? null : <RowStatus bad={isFailed(row)}>{status}</RowStatus>}
      </>
    );
    return (
      <li key={`${row.kind}:${row.id}`} className="group relative flex h-8 items-center rounded-l">
        <SharedTooltipTrigger
          side="left"
          label={
            <span className="flex flex-col">
              <span className="text-ink">{row.title}</span>
              <span className="text-muted">{hint(row)}</span>
            </span>
          }
          render={
            row.kind === 'builder' ? (
              !row.at.chat && !asksReader(row.at) ? (
                <ThreadDetailsLink href={row.at.href}>{content}</ThreadDetailsLink>
              ) : (
                <ThreadDetailsRow className={row.at.stand === 'working' ? 'bg-accent-soft/45 hover:bg-accent-soft' : undefined} onClick={() => openBuilder(row.at)}>
                  {content}
                </ThreadDetailsRow>
              )
            ) : row.kind === 'agent' && row.link !== undefined ? (
              <ThreadDetailsLink href={row.link} {...(row.link.startsWith('https:') ? { target: '_blank', rel: 'noreferrer' } : {})}>
                {content}
              </ThreadDetailsLink>
            ) : row.kind === 'agent' ? (
              <div tabIndex={0} className="flex h-8 w-full min-w-0 cursor-default items-center gap-2.5 rounded-l px-2.5 font-medium text-s outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset">
                {content}
              </div>
            ) : (
              <ThreadDetailsRow onClick={(event) => open(row, event)}>{content}</ThreadDetailsRow>
            )
          }
        />
      </li>
    );
  };

  return (
    <>
      {lineageVisible ? (
        <ThreadDetailsSection headingId="thread-details-lineage-heading" title={runningCount > 0 ? `Lineage · ${runningCount} running` : 'Lineage'} showHeading={runningCount > 0 || related.length > 0 || active.length > 0} data-thread-relationships-panel>
          <LineageGroup key={`${conversationId}:related`} label={null} rows={related} expanded>
            {(rows) => rows.map(renderRow)}
          </LineageGroup>
          <LineageGroup key={`${conversationId}:active`} label={null} rows={active} expanded>
            {(rows) => rows.map(renderRow)}
          </LineageGroup>
          <LineageGroup key={`${conversationId}:previous`} label="Previous agents" rows={previous} expanded={previousExpanded} onExpandedChange={setPreviousExpanded}>
            {(rows) => rows.map(renderRow)}
          </LineageGroup>
        </ThreadDetailsSection>
      ) : null}
      {sideChatsVisible ? (
        <ThreadDetailsSection headingId="thread-details-side-chats-heading" title={runningSideChats > 0 ? `Side chats · ${runningSideChats} running` : 'Side chats'} data-thread-side-chats-panel>
          <LineageGroup key={`${conversationId}:side-chats`} label={null} rows={sideChats} expanded>
            {(rows) => rows.map(renderRow)}
          </LineageGroup>
        </ThreadDetailsSection>
      ) : null}
    </>
  );
}
