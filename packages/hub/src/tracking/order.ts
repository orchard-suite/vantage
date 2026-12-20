/**
 * An order (VAN-5049): what a person asked to have done, kept on the hub
 * as an item of the shipped kind `order`. Its items are the ones it
 * waits on, in the order the links were made. The hub stamps where it was
 * written, and keeps whose move it is and how often its item was tried;
 * the check in order-check.ts carries it.
 */
import type { Principal } from '../auth/principal.ts';
import { rootOf, type KindDef } from './kinds.ts';
import type { LabelValue, Owner } from './state.ts';

export function isOrder(def: Pick<KindDef, 'base' | 'root'>): boolean {
  return rootOf(def) === 'order';
}

/** Whose move an open order is: a run's, the person's machine's, the person's, or the hub's, while every open item waits only on proof the hub reads (a release, a deploy), or while a fuse holds its next item (VAN-3200). */
export const MOVES = ['run', 'machine', 'person', 'proof', 'held'] as const;
export type OrderMove = (typeof MOVES)[number];

/** An open order's move as its check keeps it; none for one closed or not carried yet. The fold of who moves next reads it here (ORC-4026). */
export function orderMoveOf(item: { readonly class: string; readonly labels: Readonly<Record<string, LabelValue>> }): OrderMove | undefined {
  return item.class === 'in-progress' ? MOVES.find((m) => m === item.labels['move']) : undefined;
}

/** Where an order runs its items when it names no agent template. */
export const MACHINE = 'machine';
/** Where an order runs its items: the agent template its seat names, or its person's machine. */
export const seatOf = (o: { readonly labels: Readonly<Record<string, LabelValue>> }): string => (typeof o.labels['seat'] === 'string' && o.labels['seat'].trim() ? o.labels['seat'].trim() : MACHINE);
/** The value of `together` that runs every ready item at once. */
export const TOGETHER = 'together';

/** Where an order was written: a Sprout conversation in the hub, or an agent run on a person's machine. */
export type OrderFrom = { readonly conversation: string } | { readonly run: string };

const SPROUT = 'sprout:';
const RUN = 'run:';

/** The `from` label for what a principal writes from, or none when it writes from neither. */
export function fromLabel(p: Pick<Principal, 'conversation' | 'run'>): string | undefined {
  if (p.conversation) return `${SPROUT}${p.conversation}`;
  if (p.run) return `${RUN}${p.run}`;
  return undefined;
}

/** Where an order was written, from its `from` label. */
export function fromOf(v: LabelValue | undefined): OrderFrom | undefined {
  if (typeof v !== 'string') return undefined;
  if (v.startsWith(SPROUT) && v.length > SPROUT.length) return { conversation: v.slice(SPROUT.length) };
  if (v.startsWith(RUN) && v.length > RUN.length) return { run: v.slice(RUN.length) };
  return undefined;
}

/**
 * A new order's labels: the hub stamps where it was written over any the
 * caller gave, and keeps whose move it is and its tries itself.
 */
export function orderLabels(def: Pick<KindDef, 'base' | 'root'>, p: Pick<Principal, 'conversation' | 'run'>, labels: Record<string, LabelValue>): void {
  if (!isOrder(def)) return;
  const from = fromLabel(p);
  if (from) labels['from'] = from;
  else delete labels['from'];
  delete labels['move'];
  delete labels['tries'];
}

/** An order and a plan (VAN-3211) are their person's own: with no owner named, the person who made it owns it, never its scope's steward. A module that files one names its owner. */
export function orderOwner(def: Pick<KindDef, 'base' | 'root'>, p: Pick<Principal, 'userId' | 'module'>): Owner | undefined {
  return (isOrder(def) || rootOf(def) === 'plan') && !p.module ? { kind: 'user', id: p.userId } : undefined;
}

/**
 * What a pass found on an order, in three parts. A woken turn tells its
 * person two of them: what shipped, and what waits on them. What runs next
 * is for the agent alone, to act on: the order of work is the person's, and
 * they read it on the hub (VAN-3186 point 4).
 */
export interface OrderNews {
  readonly shipped: readonly string[];
  readonly next: readonly string[];
  readonly waits: readonly string[];
}

/** The words a woken conversation hears: each part on its own line, an empty one said as empty, then what to tell its person and what to leave out. */
/** How a hub wake's words open: a turn that opens so was not typed by its person (VAN-3196). */
export const WAKE_OPENING = 'Vantage: your order ';

export function wakeWords(s: { readonly key: string; readonly title: string }, news: OrderNews): string {
  const part = (label: string, lines: readonly string[], none: string) => `${label}: ${lines.length ? lines.join(' ') : none}`;
  return [
    `${WAKE_OPENING}${s.key} (${s.title}) moved.`,
    part('Shipped', news.shipped, 'nothing new.'),
    part('Next', news.next, 'nothing starts now.'),
    part('Waits on you', news.waits, 'nothing.'),
    `Read ${s.key} and its items on the hub, and act on what is yours. Then tell your person in a few lines what shipped and what waits on them. The Next line is for you alone, to act on: say nothing to them about what runs next or what else is open, because they steer that on the hub. When nothing shipped and nothing waits on them, tell them nothing.`,
  ].join('\n');
}
