/**
 * The steps of the ticket in hand (VAN-3223): the list of its desk's
 * Playbook that fits it, with what is done already. A change to the list
 * shows at once, and a step that was ticked stays, even one the list no
 * longer has. Ticking and picking are events, so the history says who did
 * what, and when.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { dayOf, dayStartOf } from '../day.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import type { WorkCalendar } from '../time/working.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { isRequest } from '../tracking/risk.ts';
import type { EventData, ItemState } from '../tracking/state.ts';
import type { StepDone } from '../tracking/ticket-play.ts';
import { commit } from '../tracking/write.ts';
import { wayOf } from './playbook/answers.ts';
import { MORNING, playsFor, type Play, type PlayStep } from './playbook/plays.ts';
import { playsIn } from './playbook/plays-store.ts';
import { lengthMs } from './playbook/words.ts';
import { desksOf, works } from './roster.ts';

const DAY_MS = 86_400_000;
const SAID_MAX = 500;

export interface StepStand extends PlayStep {
  readonly done?: StepDone;
  /** The list no longer has it. */
  readonly gone?: true;
}

/** A ticket's list as it stands. */
export interface Steps {
  readonly play: Pick<Play, 'id' | 'title'>;
  readonly steps: readonly StepStand[];
  /** The first step nobody did yet, by its place. */
  readonly next?: number;
}

export interface TicketSteps {
  readonly on?: Steps;
  /** The lists it could follow, the closest first. */
  readonly fit: readonly Play[];
}

type Of = Pick<ItemState, 'title' | 'play' | 'labels' | 'workspaceId' | 'orgId'>;

/** A list with what was done on this ticket laid over it. */
function laid(play: Play | undefined, item: Of): Steps | undefined {
  const at = play ?? item.play ?? undefined;
  if (!at) return undefined;
  const done = (item.play?.done ?? []).filter((d) => d.play === at.id);
  const now = play?.steps ?? [];
  const gone = done.filter((d) => !now.some((s) => s.id === d.step)).map((d): StepStand => ({ id: d.step, kind: 'do', text: d.text, done: d, gone: true }));
  if (!play && !gone.length) return undefined;
  const steps = [...gone, ...now.map((s): StepStand => ({ ...s, ...(done.find((d) => d.step === s.id) ? { done: done.find((d) => d.step === s.id)! } : {}) }))];
  const next = steps.findIndex((s) => !s.done);
  return { play: { id: at.id, title: at.title }, steps, ...(next >= 0 ? { next } : {}) };
}

/** The steps a ticket follows now, and the lists it could. */
export async function stepsOf(db: Db, item: Of, body: string): Promise<TicketSteps> {
  const plays = await playsIn(db, item.orgId, item.workspaceId);
  const type = item.labels['type'];
  const { best, all } = playsFor(plays, { type: typeof type === 'string' ? type : undefined, title: item.title, body });
  const own = item.play && laid(plays.find((x) => x.id === item.play!.id), item);
  const on = own ?? (best && laid(best, item));
  return { ...(on ? { on } : {}), fit: all };
}

/** A ticket's steps as an agent reads them, a line each. */
export function stepsText({ on }: TicketSteps): readonly string[] | undefined {
  return on && [`When "${on.play.title}":`, ...on.steps.map((s, i) => `${i + 1}. ${s.text}${s.done ? ` (done ${s.done.at.slice(0, 10)}${s.done.said ? `: ${s.done.said}` : ''})` : i === on.next ? ' (next)' : ''}`)];
}

/** When a ticket comes back for a later step. */
export function laterAt(s: Pick<PlayStep, 'when'>, cal: WorkCalendar, now: number): number {
  const when = s.when ?? MORNING;
  return (when === MORNING ? cal.after(+dayStartOf(dayOf(now + DAY_MS)), 0) : cal.after(now, lengthMs(when, cal.dayHours))) ?? now + DAY_MS;
}

/** The step the ticket waits to come back for, when that is the next one. */
export const waitsFor = (s: Steps | undefined): StepStand | undefined => (s?.next !== undefined && s.steps[s.next]!.kind === 'later' ? s.steps[s.next] : undefined);

export interface Press {
  readonly ticket: string;
  readonly play: string;
  /** The step; the list itself is picked when absent. */
  readonly step?: string | undefined;
  readonly done: boolean;
  readonly said?: string | undefined;
}

async function onDesk(ctx: AppContext, p: Principal, f: Found): Promise<void> {
  if (!isRequest(f.kind.definition) || !(await desksOf(ctx.db, p)).some((d) => d.id === f.item.workspaceId && works(d))) throw forbidden(`only the people who work the desk of ${f.item.key} follow its steps`);
}

/** Picks the list a ticket follows, ticks a step of it, or takes a tick back. */
export async function press(ctx: AppContext, p: Principal, a: Press, key: string | undefined): Promise<{ readonly key: string; readonly line: string }> {
  const f = await findItem(ctx, p, a.ticket);
  await onDesk(ctx, p, f);
  const plays = await playsIn(ctx.db, p.orgId, f.item.workspaceId);
  const play = plays.find((x) => x.id === a.play);
  const gone = f.item.play?.done.find((d) => d.play === a.play && d.step === a.step);
  const step = play?.steps.find((s) => s.id === a.step) ?? (gone ? { id: gone.step, text: gone.text, kind: 'do' as const } : undefined);
  const title = play?.title ?? (f.item.play?.id === a.play ? f.item.play.title : undefined);
  if (title === undefined || (a.step !== undefined && !step)) throw new HttpError(404, `The Playbook has no such ${a.step === undefined ? 'list of steps' : 'step'} any more. Read ${f.item.key} again.`);
  if (a.step !== undefined && a.done && step!.kind === 'ask' && !a.said?.trim()) throw badRequest(`"${step!.text}" asks something, so say what they answered`);
  const on = { id: a.play, title };
  const way = await wayOf(ctx.db, p.orgId, f.item.workspaceId);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const data: EventData = step ? { type: 'play', play: on, step: { id: step.id, text: step.text }, ...(a.done ? {} : { off: true as const }), ...(a.done && a.said?.trim() ? { said: a.said.trim().slice(0, SAID_MAX) } : {}) } : { type: 'play', play: on };
    const events: { id: string; data: EventData }[] = [{ id: s.id, data }];
    // The next step is for later, so the ticket comes back for it by itself.
    if (step && a.done && play && s.class !== 'done' && s.class !== 'parked') {
      const left = play.steps.find((x) => x.id !== step.id && !s.play?.done.some((d) => d.play === a.play && d.step === x.id));
      if (left?.kind === 'later') events.push({ id: s.id, data: { type: 'next', step: { what: 'write', at: new Date(laterAt(left, way.calendar, Date.now())).toISOString() } } });
    }
    return { events, line: step ? `${s.key}: "${step.text}" is ${a.done ? 'done' : 'open again'}` : `${s.key} follows "${title}"`, key: s.key, named: (x: ItemState) => namedBy(f.kind.definition, x, members) };
  });
}
