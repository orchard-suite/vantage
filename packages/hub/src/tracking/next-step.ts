/**
 * A ticket's next step (VAN-3094 point 9, VAN-5108): what its team chose as
 * they last wrote on it, either that they write again by a time or that
 * they wait for the one who asked until one. The choice is an event, and
 * the one fold keeps it until something takes its place: the asker's own
 * word, or anyone's from outside the team, hands the ticket straight back;
 * closing it or sending it to another team ends it.
 */
import { badRequest } from '../http.ts';
import { isAsker } from './asker-shape.ts';
import type { ItemEvent, ItemState } from './state.ts';

/** What a team does next on a ticket, and by when. */
export interface NextStep {
  /** `write`: the team writes again. `wait`: the one who asked has the next word, and the team asks again at this time. */
  readonly what: 'write' | 'wait';
  readonly at: string;
  /** Someone called whoever asked and reached nobody, and this is the last wait before the desk closes it (VAN-3223). */
  readonly called?: true;
}

/** The step a ticket stands on, when it was chosen, and who chose it. */
export interface StandingStep extends NextStep {
  readonly since: string;
  readonly by: string | null;
}

export interface NextEvent {
  readonly type: 'next';
  readonly step: NextStep;
}

/** Whether an event is the word of someone outside the ticket's team: whoever asked, or a person the team wrote to by mail. */
export function outsideWord(s: Pick<ItemState, 'askerId' | 'askers'>, e: Pick<ItemEvent, 'data' | 'actorId'>): boolean {
  const d = e.data;
  if (d.type === 'noted' && (d.mailed || d.outside)) return true;
  return (d.type === 'noted' || d.type === 'answered' || d.type === 'moved') && isAsker(s, e.actorId);
}

/** The step after an event. */
export function stepAfter(before: ItemState, e: ItemEvent): { readonly next: StandingStep | null } {
  const d = e.data;
  if (d.type === 'next') return { next: { ...d.step, since: e.at, by: e.actorId ?? null } };
  if (!before.next) return { next: null };
  const over = 'class' in d && (d.class === 'done' || d.class === 'parked');
  const sentOn = d.type === 'rekinded' && d.workspaceId !== undefined;
  return { next: over || sentOn || outsideWord(before, e) ? null : before.next };
}

/** The furthest ahead a step is set. */
const AHEAD_DAYS = 90;

/** A step a person chose, held to a time that is still to come. */
export function checkedStep(what: NextStep['what'], at: string, now = Date.now()): NextStep {
  const t = Date.parse(at);
  if (Number.isNaN(t)) throw badRequest('then.at is a date and time, such as 2026-03-02T14:00:00Z');
  if (t <= now) throw badRequest('that time has passed; pick a later one');
  if (t > now + AHEAD_DAYS * 86_400_000) throw badRequest(`a next step is at most ${AHEAD_DAYS} days ahead`);
  return { what, at: new Date(t).toISOString() };
}

/** Whether an open ticket (aliased `i`) waits for the one who asked, by its team's choice: until the time they set, or their word. */
export const WAITS_SQL = `coalesce(i.next ->> 'what' = 'wait' and (i.next ->> 'at')::timestamptz > now(), false)`;
