// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * What the conversation's details card may show, and in what order, from
 * T3's thread details items: each item the person turns on or off, and the
 * card's blocks, which they drag into their own order. Only a choice that
 * differs from the default is kept, so a later default reaches everyone
 * else. Sprout has no worktree, branch, scripts, or servers, so the items
 * are the ones a conversation has.
 */

// Ids are stored on the device, so never rename one.
export const THREAD_DETAILS_ITEMS = [
  { id: 'lineage', label: 'Lineage', defaultVisible: true },
  { id: 'sideChats', label: 'Side chats', defaultVisible: true },
  { id: 'issues', label: 'Changed items', defaultVisible: true },
  { id: 'tasks', label: 'Agent tasks', defaultVisible: false },
  { id: 'usage', label: 'Usage limits', defaultVisible: false },
  { id: 'context', label: 'Context window', defaultVisible: false },
] as const;

export type ThreadDetailsItem = (typeof THREAD_DETAILS_ITEMS)[number];
export type ThreadDetailsItemId = ThreadDetailsItem['id'];
export type ThreadDetailsVisibility = Readonly<Record<ThreadDetailsItemId, boolean>>;

/** What the device keeps: the items set apart from their default, and the order the person dragged. */
export interface ThreadDetailsSettings {
  readonly items: Readonly<Partial<Record<string, boolean>>>;
  readonly order: readonly string[];
}

export const DEFAULT_THREAD_DETAILS_SETTINGS: ThreadDetailsSettings = { items: {}, order: [] };

export function resolveThreadDetailsVisibility(settings: Pick<ThreadDetailsSettings, 'items'>): ThreadDetailsVisibility {
  return Object.fromEntries(THREAD_DETAILS_ITEMS.map((item) => [item.id, settings.items[item.id] ?? item.defaultVisible])) as Record<ThreadDetailsItemId, boolean>;
}

/** Keeps only choices that differ from the default. */
export function setThreadDetailsItem(settings: Pick<ThreadDetailsSettings, 'items'>, item: ThreadDetailsItem, visible: boolean): ThreadDetailsSettings['items'] {
  const { [item.id]: _previous, ...rest } = settings.items;
  return visible === item.defaultVisible ? rest : { ...rest, [item.id]: visible };
}

export function isDefaultThreadDetailsVisibility(visibility: ThreadDetailsVisibility): boolean {
  return THREAD_DETAILS_ITEMS.every((item) => visibility[item.id] === item.defaultVisible);
}

// The card's movable blocks. Ids are stored on the device, so never rename one.
export const THREAD_DETAILS_BLOCKS = [
  { id: 'relationships', label: 'Lineage and side chats' },
  { id: 'issues', label: 'Changed items' },
  { id: 'tasks', label: 'Agent tasks' },
  { id: 'usage', label: 'Usage limits' },
  { id: 'context', label: 'Context window' },
] as const;

export type ThreadDetailsBlock = (typeof THREAD_DETAILS_BLOCKS)[number];
export type ThreadDetailsBlockId = ThreadDetailsBlock['id'];

const DEFAULT_BLOCK_ORDER: readonly ThreadDetailsBlockId[] = THREAD_DETAILS_BLOCKS.map((block) => block.id);
const isBlockId = (id: string): id is ThreadDetailsBlockId => (DEFAULT_BLOCK_ORDER as readonly string[]).includes(id);

/** Saved order first; a block it never mentions, such as one added later, keeps its default neighbor. */
export function resolveThreadDetailsOrder(settings: Pick<ThreadDetailsSettings, 'order'>): readonly ThreadDetailsBlockId[] {
  const order = [...new Set(settings.order.filter(isBlockId))];
  DEFAULT_BLOCK_ORDER.forEach((id, index) => {
    if (order.includes(id)) return;
    const previous = DEFAULT_BLOCK_ORDER[index - 1];
    order.splice(previous === undefined ? 0 : order.indexOf(previous) + 1, 0, id);
  });
  return order;
}

function arrayMove<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

/** Moves a block to where `target` is; an order equal to the default saves as `[]`. */
export function moveThreadDetailsBlock(order: readonly ThreadDetailsBlockId[], id: ThreadDetailsBlockId, target: ThreadDetailsBlockId): readonly ThreadDetailsBlockId[] {
  const next = arrayMove(order, order.indexOf(id), order.indexOf(target));
  return isDefaultThreadDetailsOrder(next) ? [] : next;
}

export function isDefaultThreadDetailsOrder(order: readonly ThreadDetailsBlockId[]): boolean {
  return order.join() === DEFAULT_BLOCK_ORDER.join();
}

export const blockLabel = (id: string): string => THREAD_DETAILS_BLOCKS.find((block) => block.id === id)?.label ?? id;
