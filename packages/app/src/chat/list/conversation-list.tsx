// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The person's conversations beside the chat, as T3 Code lists threads:
 * a search across titles and what was said, an unsent draft, the chief of
 * staff's conversation for today, the pinned in the order the person placed
 * them, the rest under the day they last wrote, then the snoozed and
 * settled shelves. Rows select with Cmd and Shift, drag to a new place, and open a
 * menu on a right click. An act that takes a row away offers to undo it;
 * settling or snoozing the one on screen moves on to the next.
 */
import { useQuery } from '@tanstack/react-query';
import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useState, type DragEvent, type MouseEvent } from 'react';
import { dayOf } from '../../../../hub/src/day.ts';
import { SPROUT_PAGE, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { searchConversations } from '../state/api.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { ChevronDownIcon, ChevronRightIcon, SearchIcon, SquarePenIcon } from '../ui/icons.tsx';
import { Input } from '../ui/input.tsx';
import { SharedTooltipProvider, SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { PARKS, planAct } from './acts.ts';
import { DraftBlock, useDraftKeys } from './draft-block.tsx';
import { dayDrop, dropChanges, insertAt, planDrop, type DropSection } from './drag.ts';
import { DeleteDialog, ListMenu, type MenuTarget } from './list-menu.tsx';
import { ChiefNotStarted, ListRow, type RowAct } from './list-row.tsx';
import { adjacentAfterRemoval, deriveShelves, groupByDay, partitionList, settledByDay, SETTLED_INITIAL_COUNT, SETTLED_PAGE_COUNT, type DayGroup, type ListSection } from './sections.ts';
import { searchList } from './search.ts';
import { selection, useSelection } from './selection.ts';
import { CustomSnoozeDialog } from './snooze-menu.tsx';
import { UndoNotice } from './undo-notice.tsx';
import { PutAwayNotice } from './put-away.tsx';
import { undoStore, useConversationList, useListActions } from './use-list.ts';
import { NotificationMenu } from '../notify/notification-menu.tsx';
import { useListClock, useVisitTracking } from './use-list-clock.ts';
import { useListKeys } from './use-list-keys.ts';

const DRAG_TYPE = 'application/x-sprout-conversation';
/** A search of what was said starts at this many letters. */
const CONTENT_SEARCH_MIN = 2;

export const addressOf = (id: string): string => `${SPROUT_PAGE}/${encodeURIComponent(id)}`;

export interface ConversationListProps {
  /** The conversation on screen; none on the new chat. */
  readonly openId: string | null;
  readonly onOpen: (id: string | null) => void;
  readonly onNew: () => void;
  /** Opens the chat that stands for today before its first message. */
  readonly onToday: () => void;
  /** That chat is on screen. */
  readonly atToday?: boolean;
}

interface Placed {
  readonly conversation: ConversationSummary;
  readonly section: ListSection;
}

/** Where a drop would land: a section, and among the unpinned one of its days. */
type DropAt = { readonly to: 'pinned' | 'settled'; readonly rows: readonly ConversationSummary[] } | { readonly to: 'active'; readonly group: DayGroup<ConversationSummary> };
const dropKey = (at: DropAt): string => (at.to === 'active' ? at.group.day : at.to);

function SectionHeader({ label, count, open, onToggle }: { readonly label: string; readonly count?: number; readonly open?: boolean; readonly onToggle?: () => void }) {
  const inner = (
    <>
      {onToggle ? open ? <ChevronDownIcon className="size-3" /> : <ChevronRightIcon className="size-3" /> : null}
      <span>{label}</span>
      {count !== undefined ? <span className="text-faint tabular-nums">{count}</span> : null}
    </>
  );
  return onToggle ? (
    <button type="button" aria-expanded={open} className="mx-1 mt-2.5 flex cursor-pointer items-center gap-1 rounded-xs border-0 bg-transparent px-2 py-1 font-sans text-muted text-xs hover:text-ink" onClick={onToggle}>
      {inner}
    </button>
  ) : (
    <div data-section-header className="mx-1 mt-2.5 flex items-center gap-1 px-2 py-1 text-muted text-xs">{inner}</div>
  );
}

export function ConversationList({ openId, onOpen, onNew, onToday, atToday = false }: ConversationListProps) {
  const { conversations, loading } = useConversationList();
  const actions = useListActions();
  const { selected } = useSelection();
  const drafts = useDraftKeys();
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query.trim());
  const [snoozedOpen, setSnoozedOpen] = useState(false);
  const [settledOpen, setSettledOpen] = useState(false);
  const [settledLimit, setSettledLimit] = useState(SETTLED_INITIAL_COUNT);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [doomed, setDoomed] = useState<readonly ConversationSummary[]>([]);
  const [snoozing, setSnoozing] = useState<readonly string[]>([]);
  const [dropAt, setDropAt] = useState<string | null>(null);

  const now = useListClock(conversations);
  const list = useMemo(() => partitionList(conversations, now), [conversations, now]);
  const days = useMemo(() => groupByDay(list.active, now), [list.active, now]);
  const shelves = deriveShelves({ snoozed: list.snoozed, settled: list.settled, snoozedExpanded: snoozedOpen, settledExpanded: settledOpen, shown: openId, settledLimit });
  const byId = useMemo(() => new Map(conversations.map((c) => [c.id, c])), [conversations]);
  const sectionById = useMemo(() => {
    const at = new Map<string, ListSection>();
    for (const s of ['pinned', 'active', 'snoozed', 'settled'] as const) for (const c of list[s]) at.set(c.id, s);
    if (list.today) at.set(list.today.id, 'active');
    return at;
  }, [list]);
  useVisitTracking(openId ? byId.get(openId) : undefined);

  const searching = deferred.length > 0;
  const content = useQuery({
    queryKey: ['sprout', 'search', deferred],
    queryFn: ({ signal }) => searchConversations(deferred, signal),
    enabled: deferred.length >= CONTENT_SEARCH_MIN,
    staleTime: 10_000,
  });
  const matches = useMemo(() => new Map((content.data?.matches ?? []).map((m) => [m.id, m])), [content.data]);
  const found = useMemo(() => (searching ? searchList(list.ordered, deferred, [...matches.keys()]) : null), [searching, list.ordered, deferred, matches]);

  // Conversations that left the list leave the selection too.
  useEffect(() => {
    const gone = [...selected].filter((id) => !byId.has(id));
    if (gone.length > 0) selection.remove(gone);
  }, [byId, selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selection.hasSelection()) selection.clear();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const targetsOf = useCallback((id: string): readonly string[] => (selected.has(id) ? [...selected] : [id]), [selected]);

  const rowIds = useMemo(() => (found ? [...found.titleMatches, ...found.contentMatches] : [...(list.today ? [list.today] : []), ...list.pinned, ...list.active, ...shelves.visibleSnoozed, ...shelves.visibleSettled]).map((c) => c.id), [found, list.today, list.pinned, list.active, shelves.visibleSnoozed, shelves.visibleSettled]);
  const { planForward } = useListKeys({ ordered: list.ordered, rowIds, openId, onOpen, onNew, act: (ids, a) => act(ids, a) });

  const act = useCallback(
    (ids: readonly string[], a: RowAct): Promise<boolean> => {
      if (a.kind === 'delete') return (setDoomed(ids.flatMap((id) => byId.get(id) ?? [])), Promise.resolve(true));
      if (a.kind === 'custom-snooze') return (setSnoozing(ids), Promise.resolve(true));
      const plan = planAct(a);
      if (!plan) return Promise.resolve(false);
      if (a.kind !== 'rename' && a.kind !== 'seen') selection.clear();
      // Parking the conversation on screen moves on once the hub takes it.
      const go = PARKS.has(a.kind) ? planForward(ids) : null;
      return actions
        .change(
          ids.map((id) => ({ id, change: plan.change })),
          plan.undo,
        )
        .then((ok) => (ok && go?.(), ok));
    },
    [actions, byId, planForward],
  );
  const onRowAct = useCallback((id: string, a: RowAct) => act(a.kind === 'rename' || a.kind === 'seen' ? [id] : targetsOf(id), a), [act, targetsOf]);

  const remove = () => {
    const ids = doomed.map((c) => c.id);
    setDoomed([]);
    selection.clear();
    const next = adjacentAfterRemoval(list.ordered, new Set(ids), openId);
    if (next !== openId) onOpen(next);
    void actions.remove(ids);
  };

  const onRowOpen = useCallback(
    (id: string, e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey) {
        e.preventDefault();
        selection.toggle(id, openId);
      } else if (e.shiftKey) {
        e.preventDefault();
        selection.rangeSelectTo(
          id,
          list.ordered.map((c) => c.id),
          openId,
        );
      } else if (e.button === 0 && !e.altKey) {
        e.preventDefault();
        selection.clear();
        onOpen(id);
      }
    },
    [list.ordered, onOpen, openId],
  );

  const onMenu = useCallback((id: string, x: number, y: number) => setMenu({ x, y, targets: targetsOf(id).flatMap((t) => (byId.has(t) ? [{ conversation: byId.get(t)!, section: sectionById.get(t) ?? 'active' }] : [])) }), [byId, sectionById, targetsOf]);
  const onDragStart = useCallback((id: string, e: DragEvent) => {
    e.dataTransfer.setData(DRAG_TYPE, id);
    e.dataTransfer.effectAllowed = 'move';
  }, []);

  const drop = (at: DropAt) => (e: DragEvent) => {
    const to: DropSection = at.to;
    setDropAt(null);
    const moved = e.dataTransfer.getData(DRAG_TYPE);
    const from = sectionById.get(moved);
    if (!moved || !from) return;
    e.preventDefault();
    const over = (e.target as Element).closest('[data-conversation]');
    const overId = over?.getAttribute('data-conversation');
    const ids = (at.to === 'active' ? at.group.conversations : at.rows).map((c) => c.id).filter((id) => id !== moved);
    // Off the rows, a day's name is its top and the space under it its end.
    let index = (e.target as Element).closest('[data-section-header]') ? 0 : ids.length;
    if (over && overId) {
      const box = over.getBoundingClientRect();
      index = ids.indexOf(overId) + (e.clientY > box.top + box.height / 2 ? 1 : 0);
    }
    const plan = planDrop({
      moved,
      from,
      to,
      pinnedOrder: list.pinned.map((c) => c.id),
      pinnedKeys: new Map(list.pinned.map((c) => [c.id, c.pinKey])),
      ...(at.to === 'active' ? dayDrop(at.group, moved, index) : { order: insertAt(ids, moved, index), activeOrder: [], activeKeys: new Map<string, string>() }),
    });
    const changes = dropChanges(plan, moved);
    if (plan.kind === 'settle') {
      const go = planForward([moved]);
      void actions.change(changes, planAct({ kind: 'settle' })?.undo).then((ok) => ok && go?.());
    } else void actions.change(changes);
  };
  const dropZone = (at: DropAt) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dropAt !== dropKey(at)) setDropAt(dropKey(at));
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
    },
    onDrop: drop(at),
    'data-drop': dropAt === dropKey(at) || undefined,
  });

  const row = (c: ConversationSummary, section: ListSection, chief = false) => (
    <ListRow
      key={c.id}
      conversation={c}
      section={section}
      chief={chief}
      open={c.id === openId}
      selected={selected.has(c.id)}
      query={deferred}
      match={found ? matches.get(c.id) : undefined}
      from={c.forkedFrom ? byId.get(c.forkedFrom)?.title : undefined}
      hasDraft={drafts.has(c.id)}
      now={now}
      href={addressOf(c.id)}
      renaming={renaming === c.id}
      onRenaming={setRenaming}
      onOpen={onRowOpen}
      onAct={onRowAct}
      onMenu={onMenu}
      onDragStart={onDragStart}
    />
  );
  const rows = (placed: readonly Placed[]) => placed.map((p) => row(p.conversation, p.section));
  const placed = (cs: readonly ConversationSummary[], section: ListSection): Placed[] => cs.map((conversation) => ({ conversation, section }));
  const ZONE = 'm-0 flex flex-col p-0 data-drop:rounded-m data-drop:bg-accent-soft';
  const empty = !loading && list.ordered.length === 0;

  return (
    <SharedTooltipProvider>
      <nav aria-label="Conversations" className="flex h-full min-h-0 w-full flex-col border-line border-r bg-sunken">
        <div className="flex items-center gap-1 px-2 pt-2">
          <span className="flex-1 px-1 font-medium text-ink text-m">Conversations</span>
          <NotificationMenu />
          <SharedTooltipTrigger render={<Button size="icon-sm" variant="ghost" aria-label="New conversation" onClick={onNew} />} label="New conversation">
            <SquarePenIcon className="size-4 text-ink2" />
          </SharedTooltipTrigger>
        </div>
        <div className="relative mx-2 my-2 flex items-center rounded-s border border-line bg-bg text-m focus-within:border-accent">
          <SearchIcon className="pointer-events-none ml-2 size-3.5 shrink-0 text-muted" />
          <Input
            unstyled
            type="search"
            size="compact"
            className="[&_input]:text-m [&_input]:placeholder:text-muted"
            aria-label="Search conversations"
            placeholder="Search conversations"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.stopPropagation();
                setQuery('');
              }
            }}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pt-0.5 pb-2">
          <DraftBlock open={openId === null && !atToday} onOpen={() => onOpen(null)} undo={undoStore} />
          {found ? (
            <ul className={ZONE} aria-label="Search results">
              {rows([...found.titleMatches, ...found.contentMatches].map((c) => ({ conversation: c, section: sectionById.get(c.id) ?? 'active' })))}
              {found.titleMatches.length + found.contentMatches.length === 0 ? <li className="list-none px-3 py-2 text-muted text-s">{content.isFetching ? 'Searching…' : 'Nothing matches.'}</li> : null}
            </ul>
          ) : (
            <>
              <ul className={ZONE} aria-label="Today">
                {list.today ? (
                  row(list.today, 'active', true)
                ) : loading ? null : (
                  <li className="flex list-none flex-col">
                    <ChiefNotStarted open={atToday} onOpen={onToday} />
                  </li>
                )}
              </ul>
              {list.pinned.length > 0 ? (
                <>
                  <SectionHeader label="Pinned" />
                  <ul className={ZONE} aria-label="Pinned" {...dropZone({ to: 'pinned', rows: list.pinned })}>
                    {rows(placed(list.pinned, 'pinned'))}
                  </ul>
                </>
              ) : null}
              {days.map((group) => (
                <section key={group.day} aria-label={`Conversations, ${group.label}`} className="data-drop:rounded-m data-drop:bg-accent-soft" {...dropZone({ to: 'active', group })}>
                  {group.conversations.length > 0 ? <SectionHeader label={group.label} /> : null}
                  <ul className={cn(ZONE, 'min-h-6')}>{rows(placed(group.conversations, 'active'))}</ul>
                </section>
              ))}
              {empty ? <p className="px-3 py-2 text-muted text-s">No conversations yet. Start one with the pen above.</p> : null}
              {list.snoozed.length > 0 ? (
                <>
                  <SectionHeader label="Snoozed" count={list.snoozed.length} open={snoozedOpen} onToggle={() => setSnoozedOpen((o) => !o)} />
                  <ul className={ZONE} aria-label="Snoozed">
                    {rows(placed(shelves.visibleSnoozed, 'snoozed'))}
                  </ul>
                </>
              ) : null}
              {list.settled.length > 0 ? (
                <>
                  <SectionHeader label="Settled" count={list.settled.length} open={settledOpen} onToggle={() => setSettledOpen((o) => !o)} />
                  <section className={cn(ZONE, 'min-h-4')} aria-label="Settled" {...dropZone({ to: 'settled', rows: shelves.visibleSettled })}>
                    {settledByDay(shelves.visibleSettled, dayOf(now)).map((group) => (
                      <Fragment key={group.day}>
                        {settledOpen ? <SectionHeader label={group.label} /> : null}
                        <ul className="m-0 flex flex-col p-0" aria-label={`Settled, ${group.label}`}>{rows(placed(group.conversations, 'settled'))}</ul>
                      </Fragment>
                    ))}
                  </section>
                  {shelves.hiddenSettledCount > 0 ? (
                    <Button variant="ghost-muted" size="xs" className="mx-2 mt-1" onClick={() => setSettledLimit((n) => n + SETTLED_PAGE_COUNT)}>
                      Show {Math.min(SETTLED_PAGE_COUNT, shelves.hiddenSettledCount)} more
                    </Button>
                  ) : null}
                </>
              ) : null}
            </>
          )}
        </div>
        <PutAwayNotice settled={list.settled} onBringBack={(ids) => void act(ids, { kind: 'unsettle' })} />
        <UndoNotice store={undoStore} />
      </nav>
      <ListMenu at={menu} onClose={() => setMenu(null)} onAct={act} onRename={setRenaming} />
      <DeleteDialog doomed={doomed} onCancel={() => setDoomed([])} onDelete={remove} />
      <CustomSnoozeDialog open={snoozing.length > 0} onOpenChange={(open) => !open && setSnoozing([])} count={snoozing.length} onSnooze={(until) => act(snoozing, { kind: 'snooze', until })} />
    </SharedTooltipProvider>
  );
}
