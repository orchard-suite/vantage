// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The person's conversations beside the chat, as T3 Code lists threads by
 * project: a search across titles and what was said, an unsent draft, the
 * chief of staff's conversation for today, the pinned in the order the
 * person placed them, the rest under the space each is about with what needs
 * the person first (turns.ts), then the snoozed and settled shelves at the
 * foot. Rows select with Cmd and Shift, drag to the pins or a shelf, and
 * open a menu on a right click; a space drags to its place among the spaces.
 * An act that takes a row away offers to undo it; settling or snoozing the
 * one on screen moves on to the next.
 */
import { useQuery } from '@tanstack/react-query';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { SPROUT_PAGE, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { searchConversations } from '../state/api.ts';
import { Button } from '../ui/button.tsx';
import { COMPOSER_MENTION_DRAG_TYPE } from '../composer/mention-drag.ts';
import { chatSource } from '../lib/chat-link.ts';
import { cn } from '../ui/cn.ts';
import { PinIcon, SearchIcon, SquarePenIcon } from '../ui/icons.tsx';
import { Input } from '../ui/input.tsx';
import { SharedTooltipProvider, SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { PARKS, planAct } from './acts.ts';
import { DraftBlock, useDraftKeys } from './draft-block.tsx';
import { dropChanges, planDrop, takesDrop, type DropSection } from './drag.ts';
import { DeleteDialog, ListMenu, type MenuTarget } from './list-menu.tsx';
import { ChiefNotStarted, ChiefRow, ListRow, type RowAct } from './list-row.tsx';
import { adjacentAfterRemoval, deriveShelves, partitionList, SETTLED_INITIAL_COUNT, SETTLED_PAGE_COUNT, type ListSection } from './sections.ts';
import { searchList } from './search.ts';
import { selection, useSelection } from './selection.ts';
import { CustomSnoozeDialog } from './snooze-menu.tsx';
import { NEW_CHAT } from '../../frame/dock-store.ts';
import { spacePicker } from '../start/picker-store.ts';
import { spaceOfChat, useNewChat } from '../start/use-new-chat.ts';
import { ShelfHead, ShelfMore, SpaceGroups, type Press } from './space-groups.tsx';
import { NO_SPACE } from './turns.ts';
import { UndoNotice } from './undo-notice.tsx';
import { useUndoNotice } from './undo.ts';
import { PutAwayNotice } from './put-away.tsx';
import { undoStore, useConversationList, useListActions } from './use-list.ts';
import { NotificationMenu } from '../notify/notification-menu.tsx';
import { useListClock, useVisitTracking } from './use-list-clock.ts';
import { useListKeys } from './use-list-keys.ts';
import { useSpaceGroups, type ShownSpace } from './use-space-groups.ts';

const DRAG_TYPE = 'application/x-sprout-conversation';
const SPACE_DRAG_TYPE = 'application/x-sprout-space';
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

/** A press on the page's own list: a plain button. */
const ListPress: Press = ({ className, ...props }) => <button type="button" className={cn('flex cursor-pointer items-center gap-2 font-sans text-m outline-none hover:bg-hover focus-visible:shadow-(--halo)', className)} {...props} />;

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
  const [dropAt, setDropAt] = useState<DropSection | null>(null);
  const [spaceAt, setSpaceAt] = useState<{ readonly key: string; readonly after: boolean } | null>(null);
  /** The conversation or the space under the pointer's drag, which the browser hides from a target until the drop. */
  const dragged = useRef<string | null>(null);
  const undoing = useUndoNotice(undoStore) !== null;
  const newChat = useNewChat(onNew);

  const now = useListClock(conversations);
  const list = useMemo(() => partitionList(conversations, now), [conversations, now]);
  const groups = useSpaceGroups(list.active, now, openId);
  const { spaces } = groups;
  /** Every listed conversation, in the order the list shows them, folds open. */
  const ordered = useMemo(() => [...(list.today ? [list.today] : []), ...list.pinned, ...spaces.flatMap((s) => s.all), ...list.snoozed, ...list.settled], [list, spaces]);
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
  const found = useMemo(() => (searching ? searchList(ordered, deferred, [...matches.keys()]) : null), [searching, ordered, deferred, matches]);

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

  /** The rows in view, in order: what the walk keys move through and Shift selects. */
  const rowIds = useMemo(
    () => (found ? [...found.titleMatches, ...found.contentMatches] : [...(list.today ? [list.today] : []), ...list.pinned, ...spaces.flatMap((s) => [...s.seen, ...s.awaySeen]), ...shelves.visibleSnoozed, ...shelves.visibleSettled]).map((c) => c.id),
    [found, list.today, list.pinned, spaces, shelves.visibleSnoozed, shelves.visibleSettled],
  );
  const { planForward } = useListKeys({ ordered, rowIds, openId, onOpen, onNew, act: (ids, a) => act(ids, a) });

  const act = useCallback(
    (ids: readonly string[], a: RowAct): Promise<boolean> => {
      if (a.kind === 'delete') return (setDoomed(ids.flatMap((id) => byId.get(id) ?? [])), Promise.resolve(true));
      if (a.kind === 'pick-space') {
        const spaces = new Set(ids.map((id) => byId.get(id)?.space?.slug ?? null));
        spacePicker.ask({ title: ids.length === 1 ? 'Move the conversation to' : `Move ${ids.length} conversations to`, ...(spaces.size === 1 ? { current: [...spaces][0]! } : {}), pick: (space) => void act(ids, { kind: 'move', space }) });
        return Promise.resolve(true);
      }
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
    const next = adjacentAfterRemoval(ordered, new Set(ids), openId);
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
        selection.rangeSelectTo(id, rowIds, openId);
      } else if (e.button === 0 && !e.altKey) {
        e.preventDefault();
        selection.clear();
        onOpen(id);
      }
    },
    [rowIds, onOpen, openId],
  );

  const onMenu = useCallback((id: string, x: number, y: number) => setMenu({ x, y, targets: targetsOf(id).flatMap((t) => (byId.has(t) ? [{ conversation: byId.get(t)!, section: sectionById.get(t) ?? 'active' }] : [])) }), [byId, sectionById, targetsOf]);
  const onDragStart = useCallback((id: string, e: DragEvent) => {
    dragged.current = id;
    e.dataTransfer.setData(DRAG_TYPE, id);
    // Moved in the list, or dropped on a message box, where it is linked.
    const conversation = byId.get(id);
    if (conversation) e.dataTransfer.setData(COMPOSER_MENTION_DRAG_TYPE, chatSource(conversation));
    e.dataTransfer.effectAllowed = 'copyMove';
  }, [byId]);

  const drop = (to: DropSection) => (e: DragEvent) => {
    setDropAt(null);
    const moved = e.dataTransfer.getData(DRAG_TYPE);
    const from = sectionById.get(moved);
    if (!moved || !from) return;
    e.preventDefault();
    const over = (e.target as Element).closest('[data-conversation]');
    const overId = over?.getAttribute('data-conversation');
    const rest = list.pinned.map((c) => c.id).filter((id) => id !== moved);
    let index = rest.length;
    if (over && overId && overId !== moved) {
      const box = over.getBoundingClientRect();
      index = rest.indexOf(overId) + (e.clientY > box.top + box.height / 2 ? 1 : 0);
    }
    const plan = planDrop({ moved, from, to, index, pinnedOrder: list.pinned.map((c) => c.id), pinnedKeys: new Map(list.pinned.map((c) => [c.id, c.pinKey])) });
    const changes = dropChanges(plan, moved);
    if (plan.kind === 'settle') {
      const go = planForward([moved]);
      void actions.change(changes, planAct({ kind: 'settle' })?.undo).then((ok) => ok && go?.());
    } else void actions.change(changes);
  };
  const dropZone = (to: DropSection) => ({
    onDragOver: (e: DragEvent) => {
      const from = sectionById.get(dragged.current ?? '');
      if (!e.dataTransfer.types.includes(DRAG_TYPE) || (from && !takesDrop(from, to))) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDropAt(to);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
    },
    onDrop: drop(to),
    'data-drop': dropAt === to || undefined,
  });

  /** Whether the pointer is over the lower half of a space, so a space dropped there lands after it. "No space" is always last. */
  const isAfter = (e: DragEvent, key: string): boolean => {
    const box = e.currentTarget.getBoundingClientRect();
    return key !== NO_SPACE && e.clientY > box.top + box.height / 2;
  };
  const spaceSection = (s: ShownSpace, inner: ReactNode) => (
    <section
      key={s.key}
      aria-label={s.name}
      data-after={(spaceAt?.key === s.key && spaceAt.after) || undefined}
      data-before={(spaceAt?.key === s.key && !spaceAt.after) || undefined}
      className="relative mt-2.5 before:pointer-events-none before:absolute before:inset-x-0 before:h-0.5 before:rounded-pill data-after:before:-bottom-1.5 data-after:before:bg-accent data-before:before:-top-1.5 data-before:before:bg-accent"
      onDragStart={(e) => {
        if (!(e.target as Element).closest('[data-space]')) return;
        dragged.current = s.key;
        e.dataTransfer.setData(SPACE_DRAG_TYPE, s.key);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(SPACE_DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const after = isAfter(e, s.key);
        if (spaceAt?.key !== s.key || spaceAt.after !== after) setSpaceAt({ key: s.key, after });
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSpaceAt(null);
      }}
      onDrop={(e) => {
        const moved = e.dataTransfer.getData(SPACE_DRAG_TYPE);
        setSpaceAt(null);
        if (!moved) return;
        e.preventDefault();
        const before = isAfter(e, s.key) ? (spaces[spaces.indexOf(s) + 1]?.key ?? null) : s.key;
        if (before !== moved && s.key !== moved) groups.place(moved, before);
      }}
    >
      {inner}
    </section>
  );

  const rowProps = (c: ConversationSummary, section: ListSection) => ({
    conversation: c,
    section,
    open: c.id === openId,
    selected: selected.has(c.id),
    query: deferred,
    match: found ? matches.get(c.id) : undefined,
    from: c.forkedFrom ? byId.get(c.forkedFrom)?.title : undefined,
    hasDraft: drafts.has(c.id),
    now,
    href: addressOf(c.id),
    renaming: renaming === c.id,
    onRenaming: setRenaming,
    onOpen: onRowOpen,
    onAct: onRowAct,
    onMenu,
    onDragStart,
  });
  const rows = (cs: readonly ConversationSummary[], section: ListSection) => cs.map((c) => <ListRow key={c.id} {...rowProps(c, section)} />);
  const ZONE = 'm-0 flex flex-col p-0 data-drop:rounded-m data-drop:bg-accent-soft';
  const empty = !loading && ordered.length === 0;

  return (
    <SharedTooltipProvider>
      <nav aria-label="Conversations" className="flex h-full min-h-0 w-full min-w-0 flex-col border-line border-r bg-sunken">
        <div className="flex items-center gap-0.5 px-2 pt-2 pb-1.5">
          <div className="mr-1 flex min-w-0 flex-1 items-center rounded-s border border-line2 bg-panel text-m focus-within:border-accent">
            <SearchIcon className="pointer-events-none ml-2.25 size-3.5 shrink-0 text-muted" />
            <Input
              unstyled
              type="search"
              size="compact"
              className="min-w-0 flex-1 [&_input]:h-7.5 [&_input]:px-1.75 [&_input]:text-m [&_input]:placeholder:text-muted"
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
          <NotificationMenu />
          <SharedTooltipTrigger render={<Button size="icon-sm" variant="ghost" aria-label="New conversation" className="sm:size-7.5" onClick={() => newChat(spaceOfChat(openId ?? (atToday ? null : NEW_CHAT), conversations))} />} label="New conversation">
            <SquarePenIcon className="size-4 text-ink2" />
          </SharedTooltipTrigger>
        </div>
        <div className="@container flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-1.5 pt-0.5 pb-1.5 [--on:var(--sunken)] [scrollbar-width:thin] *:shrink-0" {...groups.hold}>
          <DraftBlock open={openId === null && !atToday} onOpen={() => onOpen(null)} undo={undoStore} />
          {found ? (
            <ul className={ZONE} aria-label="Search results">
              {[...found.titleMatches, ...found.contentMatches].map((c) => (
                <ListRow key={c.id} {...rowProps(c, sectionById.get(c.id) ?? 'active')} />
              ))}
              {found.titleMatches.length + found.contentMatches.length === 0 ? <li className="list-none px-2 py-2 text-muted text-s">{content.isFetching ? 'Searching…' : 'Nothing matches.'}</li> : null}
            </ul>
          ) : (
            <>
              <ul className={ZONE} aria-label="Today">
                {list.today ? (
                  <ChiefRow {...rowProps(list.today, 'active')} />
                ) : loading ? null : (
                  <li className="list-none">
                    <ChiefNotStarted open={atToday} onOpen={onToday} />
                  </li>
                )}
              </ul>
              {list.pinned.length > 0 ? (
                <section aria-label="Pinned" className={cn(ZONE, 'mt-2.5')} {...dropZone('pinned')}>
                  <div className="flex min-h-7.5 items-center gap-2 px-2 font-semibold text-ink text-m">
                    <PinIcon className="size-3.5 shrink-0" />
                    Pinned
                  </div>
                  <ul className="m-0 flex flex-col p-0">{rows(list.pinned, 'pinned')}</ul>
                </section>
              ) : null}
              <div className={cn(ZONE, 'min-h-6')} {...dropZone('active')}>
                <SpaceGroups list={groups} now={now} press={ListPress} row={(c) => <ListRow key={c.id} {...rowProps(c, 'active')} inSpace />} onNew={newChat} wrap={spaceSection} />
              </div>
              {empty ? <p className="px-2 py-2 text-muted text-s">No conversations yet. Start one with the pen above.</p> : null}
              <div className="mt-auto pt-3.5">
                {list.snoozed.length > 0 ? (
                  <>
                    <ShelfHead label="Snoozed" count={list.snoozed.length} open={snoozedOpen} press={ListPress} onToggle={() => setSnoozedOpen((o) => !o)} />
                    <ul className={ZONE} aria-label="Snoozed">
                      {rows(shelves.visibleSnoozed, 'snoozed')}
                    </ul>
                  </>
                ) : null}
                {list.settled.length > 0 ? (
                  <section aria-label="Settled" className={ZONE} {...dropZone('settled')}>
                    <ShelfHead label="Settled" count={list.settled.length} open={settledOpen} press={ListPress} onToggle={() => setSettledOpen((o) => !o)} />
                    <ul className="m-0 flex flex-col p-0">{rows(shelves.visibleSettled, 'settled')}</ul>
                    {shelves.hiddenSettledCount > 0 ? (
                      <ShelfMore press={ListPress} onClick={() => setSettledLimit((n) => n + SETTLED_PAGE_COUNT)}>
                        Show {Math.min(SETTLED_PAGE_COUNT, shelves.hiddenSettledCount)} more
                      </ShelfMore>
                    ) : null}
                  </section>
                ) : null}
              </div>
            </>
          )}
        </div>
        {undoing ? null : <PutAwayNotice settled={list.settled} onBringBack={(ids) => void act(ids, { kind: 'unsettle' })} />}
        <UndoNotice store={undoStore} />
      </nav>
      <ListMenu at={menu} onClose={() => setMenu(null)} onAct={act} onRename={setRenaming} />
      <DeleteDialog doomed={doomed} onCancel={() => setDoomed([])} onDelete={remove} />
      <CustomSnoozeDialog open={snoozing.length > 0} onOpenChange={(open) => !open && setSnoozing([])} count={snoozing.length} onSnooze={(until) => act(snoozing, { kind: 'snooze', until })} />
    </SharedTooltipProvider>
  );
}
