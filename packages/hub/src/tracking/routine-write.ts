/**
 * Making, changing, pausing, and ending routines (VAN-3054). A routine sits
 * on a standing delegation in force, so it never lets an agent do more than
 * the delegation does: the person who granted that delegation, or an admin,
 * makes and changes it. The agent's person may also pause or end it, to
 * stop their agent. A person acts; an agent or an app never does.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { cronProblem } from '../worker/cron.ts';
import { ulid } from '../decisions/ulid.ts';
import { canonicalJson } from '../canonical.ts';
import { parseQuery } from './query.ts';
import { kindByPrefix, stateOf } from './kinds.ts';
import { DELEGATIONS, inForce, standingById, standingByNumber, type Standing } from './standing.ts';
import { appendRoutine, HANDOUTS, ROUTINE_EVENTS, ROUTINES, routineById, routineByNumber, type HandoutRule, type Routine, type Terms, type Trigger } from './routine.ts';
import type { EventType } from './state.ts';

/** The longest name and note a routine carries. */
export const ROUTINE_NAME_MAX = 120;
export const ROUTINE_NOTE_MAX = 2_000;
/** The most items one run of a pack routine takes. */
export const PACK_MAX = 50;

function person(p: Principal, what: string): void {
  if (p.module || isAgent(p)) throw forbidden(`${what} is a person's act; an agent or an app never makes it`);
}

/** What a caller sends to make or change a routine: the trigger as plain fields, so text and JSON say it the same way. */
export interface RoutineInput {
  readonly delegation?: number | undefined;
  readonly name?: string | undefined;
  readonly on?: string | undefined;
  readonly kind?: string | undefined;
  readonly to?: string | undefined;
  readonly events?: readonly string[] | undefined;
  readonly query?: string | undefined;
  readonly cron?: string | undefined;
  readonly handout?: string | undefined;
  readonly pack?: number | undefined;
  readonly note?: string | undefined;
}

/** A trigger from its fields, checked: the kind and its state exist, the events are ones a routine reads, the query parses, the cron is valid. */
export async function triggerOf(ctx: AppContext, orgId: string, i: RoutineInput): Promise<Trigger> {
  switch (i.on) {
    case 'moved': {
      if (!i.kind || !i.to) throw badRequest('a routine on moved names the kind and the state a card moves into: kind: VAN, to: building');
      const kind = await kindByPrefix(ctx.db, orgId, i.kind);
      if (!kind) throw new HttpError(404, `no kind ${i.kind}`);
      if (!stateOf(kind.definition, i.to)) throw badRequest(`${kind.prefix} has no state ${i.to}; its states are ${kind.definition.states.map((s) => s.id).join(', ')}`);
      return { on: 'moved', kind: kind.prefix, to: i.to };
    }
    case 'delegated':
      return { on: 'delegated' };
    case 'event': {
      const events = [...new Set(i.events ?? [])];
      if (!events.length) throw badRequest(`a routine on event names the item events it starts on: events: [${ROUTINE_EVENTS.slice(0, 3).join(', ')}]`);
      const bad = events.find((e) => !(ROUTINE_EVENTS as readonly string[]).includes(e));
      if (bad) throw badRequest(`${bad} is not an item event a routine starts on; it starts on ${ROUTINE_EVENTS.join(', ')}`);
      const query = (i.query ?? '').trim();
      if (!query) throw badRequest('a routine on event names the items it starts on with a query: query: "kind: VAN label size: S" (guide#queries)');
      parseQuery(query);
      return { on: 'event', events: events as EventType[], query };
    }
    case 'schedule': {
      const cron = (i.cron ?? '').trim();
      const problem = cronProblem(cron);
      if (problem) throw badRequest(`cron: ${problem}; a schedule is five fields in the estate's time zone, such as "0 9 * * 1" for Mondays at nine`);
      const query = i.query?.trim();
      if (query) parseQuery(query);
      return { on: 'schedule', cron, ...(query ? { query } : {}) };
    }
    default:
      throw badRequest(`on: ${i.on ?? '(none)'} is not a trigger; a routine starts on moved (a card into a state), delegated (an item handed to its agent), event (item events whose item matches a query), or schedule (a cron)`);
  }
}

function handoutOf(i: RoutineInput, was?: Pick<Routine, 'handout' | 'pack'>): { handout: HandoutRule; pack: number } {
  const handout = (i.handout ?? was?.handout ?? 'one') as HandoutRule;
  if (!HANDOUTS.includes(handout)) throw badRequest(`handout: ${handout} is not a rule; a routine hands ${HANDOUTS.join(' or ')}`);
  const pack = handout === 'one' ? 1 : (i.pack ?? (was?.handout === 'pack' ? was.pack : 10));
  if (!Number.isInteger(pack) || pack < 1 || pack > PACK_MAX) throw badRequest(`pack is a whole number of items, 1 to ${PACK_MAX}`);
  return { handout, pack };
}

function words(i: RoutineInput, was?: Pick<Routine, 'name' | 'note'>): { name: string; note: string } {
  const name = (i.name ?? was?.name ?? '').trim();
  if (!name || name.length > ROUTINE_NAME_MAX) throw badRequest(`a routine's name is 1 to ${ROUTINE_NAME_MAX} characters`);
  const note = (i.note ?? was?.note ?? '').trim();
  if (note.length > ROUTINE_NOTE_MAX) throw badRequest(`a routine's note is at most ${ROUTINE_NOTE_MAX} characters`);
  return { name, note };
}

/** Who answers for a routine: the person who granted its delegation, or an admin. */
const answers = (p: Principal, s: Pick<Standing, 'grantedBy'>): boolean => p.admin || s.grantedBy === p.userId;

/** Makes a routine on a delegation in force and answers it. */
export async function makeRoutine(ctx: AppContext, p: Principal, i: RoutineInput): Promise<Routine> {
  person(p, 'making a routine');
  if (!i.delegation) throw badRequest(`a routine sits on a standing delegation: delegation: <number> (vantage_outline ${DELEGATIONS})`);
  const s = await standingByNumber(ctx.db, p.orgId, i.delegation);
  if (!s || !(answers(p, s) || s.agentUser === p.userId)) throw new HttpError(404, `no ${DELEGATIONS}/${i.delegation} that you may read`);
  if (!answers(p, s)) throw forbidden(`only the person who granted ${DELEGATIONS}/${s.number}, or an admin, sets its agent to work on its own`);
  if (!inForce(s)) throw badRequest(`${DELEGATIONS}/${s.number} is not in force; grant a new one first`);
  const terms: Terms = { ...words(i), trigger: await triggerOf(ctx, p.orgId, i), ...handoutOf(i), };
  return ctx.db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext('vantage.routines.' || $1))", [p.orgId]);
    const number = Number((await tx.query<{ n: number }>('select coalesce(max(number), 0) + 1 as n from routines where org_id = $1', [p.orgId]))[0]!.n);
    const r = await appendRoutine(tx, p.orgId, `routine:${ulid()}`, undefined, { type: 'made', number, delegationId: s.id, ...terms }, { userId: p.userId });
    ctx.log.info('routine.made', { number, delegation: s.number, on: terms.trigger.on });
    return r;
  });
}

/** A routine the caller may read: its delegation's grantor, the agent's person, its maker, or an admin. */
export async function readableRoutine(ctx: AppContext, p: Principal, n: number): Promise<{ routine: Routine; standing: Standing }> {
  const r = await routineByNumber(ctx.db, p.orgId, n);
  const s = r ? await standingById(ctx.db, r.delegationId) : undefined;
  if (!r || !s || !(p.admin || s.grantedBy === p.userId || s.agentUser === p.userId || r.madeBy === p.userId)) throw new HttpError(404, `no ${ROUTINES}/${n} that you may read; vantage_outline ${ROUTINES} lists yours`);
  return { routine: r, standing: s };
}

export type RoutineAct = { readonly change: RoutineInput } | { readonly pause: true } | { readonly resume: true } | { readonly end: true };

/** Changes a routine's terms, or pauses, resumes, or ends it. Answers whether anything changed. */
export async function actOnRoutine(ctx: AppContext, p: Principal, n: number, act: RoutineAct): Promise<{ routine: Routine; changed: boolean }> {
  person(p, 'changing a routine');
  const { routine, standing } = await readableRoutine(ctx, p, n);
  const stops = 'pause' in act || 'end' in act;
  if (!answers(p, standing) && !(stops && standing.agentUser === p.userId)) throw forbidden(`${ROUTINES}/${n} is changed by the person who granted ${DELEGATIONS}/${standing.number}, or an admin; the agent's person may pause or end it`);
  if (routine.endedAt) throw new HttpError(409, `${ROUTINES}/${n} has ended; make a new one`);
  // A trigger is checked against the kinds before the transaction, which reads nothing else.
  const trigger = 'change' in act && act.change.on !== undefined ? await triggerOf(ctx, p.orgId, act.change) : undefined;
  return ctx.db.transaction(async (tx) => {
    const before = (await routineById(tx, routine.id, true))!;
    if ('pause' in act || 'resume' in act) {
      const pause = 'pause' in act;
      if (before.paused === pause) return { routine: before, changed: false };
      if (!pause && !inForce(standing)) throw badRequest(`${DELEGATIONS}/${standing.number} is not in force, so ${ROUTINES}/${n} cannot fire; end it`);
      return { routine: await appendRoutine(tx, p.orgId, before.id, before, { type: pause ? 'paused' : 'resumed' }, { userId: p.userId }), changed: true };
    }
    if ('end' in act) return { routine: await appendRoutine(tx, p.orgId, before.id, before, { type: 'ended' }, { userId: p.userId }), changed: true };
    const c = act.change;
    if (c.delegation !== undefined && c.delegation !== standing.number) throw badRequest(`${ROUTINES}/${n} stays on ${DELEGATIONS}/${standing.number}; end it and make a new one on another`);
    const next: Terms = { ...words(c, before), trigger: trigger ?? before.trigger, ...handoutOf(c, before) };
    const changed = Object.fromEntries((Object.keys(next) as (keyof Terms)[]).filter((k) => canonicalJson(next[k]) !== canonicalJson(before[k])).map((k) => [k, next[k]])) as Partial<Terms>;
    if (!Object.keys(changed).length) return { routine: before, changed: false };
    return { routine: await appendRoutine(tx, p.orgId, before.id, before, { type: 'changed', ...changed }, { userId: p.userId }), changed: true };
  });
}
