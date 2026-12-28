// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The orders of the conversation list, from T3's thread sort: pins by the
 * key the person placed them at, the rest by a key that a conversation
 * nobody moved takes from when its person last wrote, it began, or it came
 * back, newest first, and the settled by when they were settled. A move writes only the conversation
 * moved.
 */
import { generateSpreadPinOrderKeys, LEADING_ORDER_TIER, pinOrderKeyBetween } from './order-key.ts';

export { generateSpreadPinOrderKeys, pinOrderKeyBetween };

export function toSortableTimestamp(iso: string | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export interface ActivityInput {
  readonly updatedAt: string;
  /** The person last wrote. */
  readonly sentAt?: string | undefined;
  /** Sprout last ended a turn. */
  readonly endedAt?: string | undefined;
}

export interface SettledInput extends ActivityInput {
  readonly settledAt?: string | undefined;
}

/** When a conversation was last at work: the person's last message or Sprout's last answer, else its last change. */
export function resolveActivityTimestamp(c: ActivityInput): string | null {
  let latest: string | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const candidate of [c.sentAt, c.endedAt]) {
    const parsed = toSortableTimestamp(candidate);
    if (candidate !== undefined && parsed !== null && parsed > latestMs) {
      latest = candidate;
      latestMs = parsed;
    }
  }
  if (latest !== null) return latest;
  return toSortableTimestamp(c.updatedAt) === null ? null : c.updatedAt;
}

export function resolveSettledTimestamp(c: SettledInput): string | null {
  if (c.settledAt !== undefined && toSortableTimestamp(c.settledAt) !== null) return c.settledAt;
  return resolveActivityTimestamp(c);
}

/** The settled, the most recently settled first. */
export function sortSettled<T extends SettledInput & { readonly id: string }>(conversations: readonly T[]): T[] {
  return conversations
    .map((c) => {
      const timestamp = resolveSettledTimestamp(c);
      return { c, timestampMs: timestamp === null ? 0 : Date.parse(timestamp) };
    })
    .sort((left, right) => right.timestampMs - left.timestampMs || (left.c.id < right.c.id ? -1 : left.c.id > right.c.id ? 1 : 0))
    .map(({ c }) => c);
}

/**
 * The keys a move among the pins writes: only the moved one where a key fits
 * between its neighbors; else the smaller side of a tie, else every pin anew,
 * spread out, never on a key a hidden pin holds.
 */
export function planPinnedReorder(input: {
  readonly orderedIds: readonly string[];
  /** Include the keys of hidden rows; only orderedIds receive writes. */
  readonly keysById: ReadonlyMap<string, string | null | undefined>;
  readonly movedId: string;
  readonly writableIds?: ReadonlySet<string>;
  readonly topKey?: string | null;
}): ReadonlyArray<{ readonly id: string; readonly orderKey: string }> {
  const { orderedIds, keysById, movedId, writableIds, topKey } = input;
  const visibleIds = new Set(orderedIds);
  const reservedKeys = new Set([...keysById].flatMap(([id, key]) => (!visibleIds.has(id) && key != null ? [key] : [])));
  const movedIndex = orderedIds.indexOf(movedId);
  if (movedIndex === -1) return [];
  const beforeId = movedIndex > 0 ? orderedIds[movedIndex - 1] : null;
  const afterId = movedIndex < orderedIds.length - 1 ? orderedIds[movedIndex + 1] : null;
  const beforeKey = beforeId != null ? (keysById.get(beforeId) ?? null) : null;
  const afterKey = afterId != null ? (keysById.get(afterId) ?? null) : null;
  const beforeUsable = beforeId === null || beforeKey != null;
  const afterUsable = afterId === null || afterKey != null;
  const between = (before: string | null, after: string | null) => {
    const lower = before === null && topKey && (after === null || topKey < after) ? topKey : before;
    let key = pinOrderKeyBetween(lower, after);
    while (key !== null && reservedKeys.has(key)) key = pinOrderKeyBetween(key, after);
    return key;
  };
  if (beforeUsable && afterUsable) {
    const key = between(beforeKey, afterKey);
    if (key !== null) return [{ id: movedId, orderKey: key }];
  }
  // Two pins can hold the same key. Split just the smaller writable side of that tie.
  if (writableIds && beforeKey !== null && beforeKey === afterKey) {
    const at = (index: number) => keysById.get(orderedIds[index]!) ?? null;
    let left = movedIndex - 1;
    let right = movedIndex + 1;
    while (left > 0 && at(left - 1) === beforeKey) left--;
    while (right + 1 < orderedIds.length && at(right + 1) === beforeKey) right++;
    const sides = [
      { start: left, end: movedIndex },
      { start: movedIndex, end: right },
    ];
    if (right - movedIndex < movedIndex - left) sides.reverse();
    for (const { start, end } of sides) {
      let lower = start === 0 ? null : at(start - 1);
      const upper = end + 1 === orderedIds.length ? null : at(end + 1);
      const assignments = [];
      for (let i = start; i <= end; i++) {
        const id = orderedIds[i]!;
        if (!writableIds.has(id)) break;
        const orderKey = between(lower, upper);
        if (orderKey === null) break;
        assignments.push({ id, orderKey });
        lower = orderKey;
      }
      if (assignments.length === end - start + 1) return assignments;
    }
  }
  const keys = generateSpreadPinOrderKeys(orderedIds.length + reservedKeys.size)
    .filter((key) => !reservedKeys.has(key))
    .slice(0, orderedIds.length);
  return orderedIds.flatMap((id, index) => {
    const key = keys[index]!;
    return keysById.get(id) === key ? [] : [{ id, orderKey: key }];
  });
}

/** Pins with a key by their key; pins with none after them, the newest pinned first. */
export function sortPinned<T extends { readonly id: string; readonly pinnedAt?: string | undefined; readonly createdAt: string; readonly pinKey?: string | undefined }>(conversations: readonly T[]): T[] {
  if (conversations.length < 2) return [...conversations];
  const keyed: T[] = [];
  const keyless: T[] = [];
  for (const c of conversations) (c.pinKey !== undefined ? keyed : keyless).push(c);
  keyed.sort((left, right) => (left.pinKey! < right.pinKey! ? -1 : left.pinKey! > right.pinKey! ? 1 : left.id.localeCompare(right.id)));
  const at = (c: T) => toSortableTimestamp(c.pinnedAt) ?? toSortableTimestamp(c.createdAt) ?? 0;
  keyless.sort((left, right) => at(right) - at(left) || left.id.localeCompare(right.id));
  return [...keyed, ...keyless];
}

const IMPLIED_KEY_WIDTH = 10;
const IMPLIED_KEY_MAX_MS = 26 ** IMPLIED_KEY_WIDTH - 1;

export interface ActiveOrderInput {
  readonly createdAt: string;
  readonly unsettledAt?: string | undefined;
  /** The person last wrote. */
  readonly sentAt?: string | undefined;
  readonly activeKey?: string | undefined;
}

function activeAnchorTimestampMs(c: ActiveOrderInput): number {
  return Math.max(toSortableTimestamp(c.createdAt) ?? 0, toSortableTimestamp(c.unsettledAt) ?? 0, toSortableTimestamp(c.sentAt) ?? 0);
}

/** The key the person placed it at. One from before the list had days names no time, so it places nothing. */
const placedKey = (c: ActiveOrderInput): string | undefined => (c.activeKey?.startsWith(LEADING_ORDER_TIER) ? c.activeKey : undefined);

/** The instant a conversation stands at among the unpinned: the one its placed key falls at, else when its person last wrote, it began, or it came back. */
export function activeAt(c: ActiveOrderInput): number {
  const key = placedKey(c);
  if (key === undefined) return activeAnchorTimestampMs(c);
  let value = 0;
  for (let i = 0; i < IMPLIED_KEY_WIDTH; i += 1) value = value * 26 + Math.max(0, (key.charCodeAt(LEADING_ORDER_TIER.length + i) || 97) - 97);
  return IMPLIED_KEY_MAX_MS - value;
}

/**
 * A conversation's key among the unpinned. One nobody moved takes an implied
 * key from the instant it stands at, newest first, and a placed one a key
 * between its neighbors', so a move writes only the conversation moved.
 */
export function activeSortKey(c: ActiveOrderInput): string {
  return placedKey(c) ?? activeOrderKeyAt(activeAnchorTimestampMs(c));
}

export function activeOrderKeyAt(timestamp: number): string {
  let value = IMPLIED_KEY_MAX_MS - Math.min(Math.max(timestamp, 0), IMPLIED_KEY_MAX_MS);
  let digits = '';
  for (let index = 0; index < IMPLIED_KEY_WIDTH; index += 1) {
    digits = String.fromCharCode(97 + (value % 26)) + digits;
    value = Math.floor(value / 26);
  }
  // A trailing "a" leaves no room to place a conversation directly above this one.
  return `${LEADING_ORDER_TIER}${digits}n`;
}

export function sortActive<T extends ActiveOrderInput & { readonly id: string }>(conversations: readonly T[], keyOf: (c: T) => string = activeSortKey): T[] {
  if (conversations.length < 2) return [...conversations];
  const keys = new Map(conversations.map((c) => [c, keyOf(c)]));
  return [...conversations].sort((left, right) => {
    const leftKey = keys.get(left)!;
    const rightKey = keys.get(right)!;
    return (leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0) || left.id.localeCompare(right.id);
  });
}
