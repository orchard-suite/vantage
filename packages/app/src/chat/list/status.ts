// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * What a row of the conversation list says of its conversation, from T3's
 * status pill: waiting on the person, at work, failed since the person last
 * looked, or done since then. Work the chat started counts as its own
 * (ORC-0069 point 8): its line says when that needs the person, runs, or is
 * done, and says the most pressing thing of the two. A step's conversation at rest says whose turn
 * it is, from its item (VAN-5087): an answer or a yes the person owes, or
 * nothing new while it is paused. A conversation the person has seen as it
 * stands says nothing. The dot never pulses: nothing on a hub page moves
 * without end.
 */
import type { ChatMark, ChatWork, ConversationState } from '../../../../hub/src/sprout/contract.ts';

export type StatusKind = 'waiting' | 'approval' | 'working' | 'failed' | 'completed';

export interface StatusPill {
  readonly kind: StatusKind;
  readonly label: string;
  /** The words' and the dot's color, as token classes. */
  readonly colorClass: string;
  readonly dotClass: string;
}

export interface StatusInput {
  readonly state: ConversationState;
  readonly stateAt?: string | undefined;
  readonly endedAt?: string | undefined;
  readonly visitedAt?: string | undefined;
  readonly mark?: ChatMark | undefined;
  readonly work?: readonly ChatWork[] | undefined;
}

const after = (at: string | undefined, seen: string | undefined): boolean => {
  if (at === undefined) return false;
  if (seen === undefined) return true;
  const atMs = Date.parse(at);
  const seenMs = Date.parse(seen);
  return Number.isNaN(atMs) || Number.isNaN(seenMs) || atMs > seenMs;
};

/** The last turn failed after the person last looked. Only the state's time dates the failure, since a rename also moves the conversation. */
export function hasUnseenFailure(c: StatusInput): boolean {
  return c.state === 'failed' && after(c.stateAt ?? c.endedAt, c.visitedAt);
}

/** Sprout ended a turn after the person last looked. */
export function hasUnseenCompletion(c: StatusInput): boolean {
  return c.state === 'done' && after(c.endedAt, c.visitedAt);
}

/** The work the chat started that its line would speak of: the most pressing, less what finished before the person last looked. */
export const pressingWork = (c: StatusInput): ChatWork | undefined => c.work?.find((w) => w.stand !== 'done' || after(w.at, c.visitedAt));

/** Work the chat started finished after the person last looked. */
const hasUnseenWork = (c: StatusInput): boolean => c.work?.some((w) => w.stand === 'done' && after(w.at, c.visitedAt)) ?? false;

/** Anything new since the person last looked: what the list marks as unread. */
export function isUnread(c: StatusInput): boolean {
  return hasUnseenFailure(c) || hasUnseenCompletion(c) || hasUnseenWork(c);
}

const ANSWER: StatusPill = { kind: 'waiting', label: 'Needs your answer', colorClass: 'text-warn-ink', dotClass: 'bg-warn-ink' };
const APPROVAL: StatusPill = { kind: 'approval', label: 'Needs your approval', colorClass: 'text-warn-ink', dotClass: 'bg-warn-ink' };
const WORKING: StatusPill = { kind: 'working', label: 'Working', colorClass: 'text-accent-ink', dotClass: 'bg-accent' };
const COMPLETED: StatusPill = { kind: 'completed', label: 'Completed', colorClass: 'text-ok-ink', dotClass: 'bg-ok-ink' };

/** What its own turn and its item say, before the work it started. */
function ownPill(c: StatusInput): StatusPill | null {
  const stand = c.mark?.stand?.kind;
  if (c.state === 'waiting' || stand === 'answer') return ANSWER;
  if (c.state === 'working') return WORKING;
  if (stand === 'approval') return APPROVAL;
  if (stand === 'paused') return null;
  if (hasUnseenFailure(c)) return { kind: 'failed', label: 'Failed', colorClass: 'text-bad-ink', dotClass: 'bg-bad-ink' };
  return hasUnseenCompletion(c) ? COMPLETED : null;
}

/** The work the chat's line speaks of; none while it speaks of the chat's own turn. What the person owes the work comes before anything of the chat's but a question of its own; the rest only fills a line the chat leaves empty. */
export function workSaid(c: StatusInput): ChatWork | undefined {
  const work = pressingWork(c);
  const own = ownPill(c)?.kind;
  if (work === undefined || own === 'waiting') return undefined;
  if (work.stand === 'answer') return work;
  if (work.stand === 'approval') return own === 'approval' ? undefined : work;
  return own === undefined && c.mark?.stand === undefined ? work : undefined;
}

const WORK_PILL: Record<ChatWork['stand'], StatusPill | null> = { answer: ANSWER, approval: APPROVAL, working: WORKING, waiting: null, done: COMPLETED };

export function resolveStatusPill(c: StatusInput): StatusPill | null {
  const work = workSaid(c);
  return work ? WORK_PILL[work.stand] : ownPill(c);
}

/** The page's title while a conversation the person is not looking at needs them, as T3 marks its window. */
export function windowTitleStatus(conversations: readonly StatusInput[]): StatusKind | null {
  for (const kind of ['waiting', 'failed'] as const) if (conversations.some((c) => resolveStatusPill(c)?.kind === kind)) return kind;
  return null;
}
