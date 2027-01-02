/**
 * A plan that starts by itself on its day (VAN-3211). Its person picked the
 * day, and that pick is their yes: that morning the plan is read again
 * (sprout/plan-morning.ts), and what still holds starts. A plan whose
 * person only wrote dates on it never has this fact, and asks them first.
 *
 * The fact is set and taken back by events (`self-start`) and read by one
 * fold. A person who runs, stops, or puts the plan away has settled it by
 * hand, so their move takes it off; the hub's own start keeps it, so the
 * plan says it started by itself.
 *
 * Work put off from a Start card keeps one of its own (`from`): the agent its
 * plan starts it on, and what stays broken until then.
 */
import { dayName } from '../day.ts';
import type { ItemEvent, ItemState } from './state.ts';

/** What work put off from a Start card keeps of the card: the agent template its plan starts it on, and what stays broken or blocked until it starts. */
export interface PutOffFrom {
  readonly seat?: string;
  readonly stuck?: string;
}

/** What a plan that starts by itself keeps, or work put off from a Start card. */
export interface SelfStart {
  /** Whose yes it is: the work starts in their name. */
  readonly by: string;
  /** When they gave it. */
  readonly at: string;
  /** It is the one plan that holds all they put off to its day, and it is named for the day. */
  readonly day?: true;
  /** When it started by itself. */
  readonly ran?: string;
  /** Its person asked for the check anew: a reading from before this settles nothing. */
  readonly since?: string;
  /** What they told that check, in their words. */
  readonly says?: string;
  /** On work put off from a Start card, never a plan: what the card said of it. */
  readonly from?: PutOffFrom;
}

export interface SelfStartEvent {
  readonly type: 'self-start';
  /** Whose yes it is; on one taken back, or a check asked for anew, who did that. */
  readonly by: string;
  /** It no longer starts by itself. */
  readonly off?: true;
  readonly day?: true;
  /** It is checked again before it starts. */
  readonly again?: true;
  readonly says?: string;
  readonly from?: PutOffFrom;
}

/** The header of the hub's question when a plan's check could not be done. */
export const UNCHECKED_HEAD = 'The check did not finish';
/** Whether a question is the hub's own of a plan whose check could not be done. */
export const isUncheckedAsk = (q: { readonly by?: string | null | undefined; readonly header?: string | undefined }): boolean => (q.by ?? null) === null && q.header === UNCHECKED_HEAD;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const startOf = (labels: Readonly<Record<string, unknown>>): string | undefined => (typeof labels['start'] === 'string' && DAY.test(labels['start']) ? labels['start'] : undefined);

/** The day a plan starts by itself, while that is still ahead of it: a day that came and is not yet checked counts too. */
export const selfStartDay = (s: Pick<ItemState, 'auto' | 'class' | 'labels'>): string | undefined => (s.auto && !s.auto.ran && !s.auto.from && s.class === 'not-started' ? startOf(s.labels) : undefined);

/** Whether a plan that started by itself was checked for its day, and nothing in it had to change. */
export const selfStartHeld = (s: Pick<ItemState, 'labels'>): boolean => {
  const [day, checked] = [startOf(s.labels), s.labels['checked']];
  return day !== undefined && typeof checked === 'string' && checked >= day;
};

/** What an event leaves of a plan's start by itself. */
function autoAfter(before: ItemState, e: ItemEvent): SelfStart | null {
  const d = e.data;
  const { auto } = before;
  if (d.type === 'self-start') {
    if (d.off) return null;
    if (d.again) return auto && { ...auto, since: e.at, ...(d.says ? { says: d.says } : {}) };
    return { by: d.by, at: e.at, ...(d.day ? { day: true as const } : {}), ...(d.from ? { from: d.from } : {}) };
  }
  if (!auto) return null;
  if (d.type === 'moved' && !(d.class === 'not-started' && before.class === 'not-started')) {
    if (e.by !== 'system') return null;
    return d.class === 'in-progress' ? { ...auto, ran: e.at } : auto;
  }
  return d.type === 'changed' && d.labels?.['start'] === null ? null : auto;
}

/**
 * A plan's start by itself after an event, with what follows from it: the
 * day's own plan is named for the day it moves to, and the question of a
 * check that could not be done goes once the plan starts, moves to another
 * day, or no longer starts by itself.
 */
export function selfStartAfter(before: ItemState, e: ItemEvent): { readonly auto: SelfStart | null } & Partial<Pick<ItemState, 'title' | 'questions'>> {
  const auto = autoAfter(before, e);
  if (!before.auto) return { auto };
  const [was, to] = [startOf(before.labels), e.data.type === 'changed' ? startOf(e.data.labels ?? {}) : undefined];
  const moved = to !== undefined && to !== was;
  const named = moved && auto?.day && was !== undefined && before.title === dayName(was);
  const over = moved || !auto || !!auto.ran;
  return { auto, ...(named ? { title: dayName(to) } : {}), ...(over && before.questions.some(isUncheckedAsk) ? { questions: before.questions.filter((q) => !isUncheckedAsk(q)) } : {}) };
}

/** What was done to a plan's start by itself, as its history says it. */
export const selfStartText = (d: SelfStartEvent): string => (d.from ? 'starts when its plan does' : d.off ? 'no longer starts by itself' : d.again ? `asked for its check again${d.says ? `: ${d.says}` : ''}` : 'starts by itself on its day, once it is checked that morning');
