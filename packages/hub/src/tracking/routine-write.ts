/**
 * Making, changing, pausing, and ending routines (VAN-3054). A routine sits
 * on a standing delegation in force, so it never lets an agent do more than
 * the delegation does: the person who granted that delegation, or an admin,
 * makes and changes it. The agent's person may also pause or end it, to
 * stop their agent. A person acts; an agent or an app never does.
 */
import { agentAct, usedGrant } from '../grants/write.ts';
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { cronProblem } from '../worker/cron.ts';
import { ulid } from '../decisions/ulid.ts';
import { canonicalJson } from '../canonical.ts';
import { parseQuery } from './query.ts';
import { kindNamed, stateOf } from './kinds.ts';
import { DELEGATIONS, inForce, standingById, standingByNumber, type Standing } from './standing.ts';
import { appendRoutine, HANDOUTS, ROUTINE_EVENTS, ROUTINES, routineById, routineByNumber, type HandoutRule, type Routine, type StampRule, type Terms, type Trigger } from './routine.ts';
import { findItem } from './access.ts';
import type { EventType } from './state.ts';
import { overrides } from '../roles.ts';

/** The longest name and note a routine carries. */
export const ROUTINE_NAME_MAX = 120;
export const ROUTINE_NOTE_MAX = 2_000;
/** The most items one run of a pack routine takes. */
export const PACK_MAX = 50;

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
  /** A starter to stamp when it fires, in place of setting its agent to work; null takes it off. */
  readonly stamp?: string | null | undefined;
  /** Which end of the copy the anchor sets: start (the default) or end. */
  readonly anchor?: string | undefined;
  /** How many days after the fire's day the anchor falls: 0, the default, is that day. */
  readonly days?: number | undefined;
}

/** A trigger from its fields, checked: the kind and its state exist, the events are ones a routine reads, the query parses, the cron is valid. */
export async function triggerOf(ctx: AppContext, orgId: string, i: RoutineInput): Promise<Trigger> {
  switch (i.on) {
    case 'moved': {
      if (!i.kind || !i.to) throw badRequest('a delegation job on moved names the kind and the state a card moves into: kind: VAN, to: building');
      const kind = await kindNamed(ctx.db, orgId, i.kind);
      if (!kind) throw new HttpError(404, `no kind ${i.kind}`);
      if (!stateOf(kind.definition, i.to)) throw badRequest(`${kind.address} has no state ${i.to}; its states are ${kind.definition.states.map((s) => s.id).join(', ')}`);
      return { on: 'moved', kind: kind.address, to: i.to };
    }
    case 'delegated':
      return { on: 'delegated' };
    case 'event': {
      const events = [...new Set(i.events ?? [])];
      if (!events.length) throw badRequest(`a delegation job on event names the item events it starts on: events: [${ROUTINE_EVENTS.slice(0, 3).join(', ')}]`);
      const bad = events.find((e) => !(ROUTINE_EVENTS as readonly string[]).includes(e));
      if (bad) throw badRequest(`${bad} is not an item event a delegation job starts on; it starts on ${ROUTINE_EVENTS.join(', ')}`);
      const query = (i.query ?? '').trim();
      if (!query) throw badRequest('a delegation job on event names the items it starts on with a query: query: "kind: VAN label size: S" (guide#queries)');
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
      throw badRequest(`on: ${i.on ?? '(none)'} is not a trigger; a delegation job starts on moved (a card into a state), delegated (an item handed to its agent), event (item events whose item matches a query), or schedule (a cron)`);
  }
}

function handoutOf(i: RoutineInput, was?: Pick<Routine, 'handout' | 'pack'>): { handout: HandoutRule; pack: number } {
  const handout = (i.handout ?? was?.handout ?? 'one') as HandoutRule;
  if (!HANDOUTS.includes(handout)) throw badRequest(`handout: ${handout} is not a rule; a delegation job hands ${HANDOUTS.join(' or ')}`);
  const pack = handout === 'one' ? 1 : (i.pack ?? (was?.handout === 'pack' ? was.pack : 10));
  if (!Number.isInteger(pack) || pack < 1 || pack > PACK_MAX) throw badRequest(`pack is a whole number of items, 1 to ${PACK_MAX}`);
  return { handout, pack };
}

function words(i: RoutineInput, was?: Pick<Routine, 'name' | 'note'>): { name: string; note: string } {
  const name = (i.name ?? was?.name ?? '').trim();
  if (!name) throw badRequest(`a delegation job's name is 1 to ${ROUTINE_NAME_MAX} characters`);
  if (name.length > ROUTINE_NAME_MAX) throw badRequest(tooLong('name', name.length, `a delegation job's name is 1 to ${ROUTINE_NAME_MAX} characters`));
  const note = (i.note ?? was?.note ?? '').trim();
  if (note.length > ROUTINE_NOTE_MAX) throw badRequest(tooLong('note', note.length, `a delegation job's note is at most ${ROUTINE_NOTE_MAX} characters`));
  return { name, note };
}

/** The most days an anchor falls after the fire. */
export const STAMP_DAYS_MAX = 3_650;

/** The stamp rule from its fields, checked: the starter is an item with parts the maker may read, and the trigger is not a hand-off to the agent. */
async function stampOf(ctx: AppContext, p: Principal, i: RoutineInput, trigger: Trigger, was?: Pick<Routine, 'stamp'>): Promise<StampRule | null> {
  const item = i.stamp === undefined ? was?.stamp?.item : i.stamp;
  if (!item) {
    if (i.anchor !== undefined || i.days !== undefined) throw badRequest('anchor and days set when a stamp falls; name the plan to stamp too: stamp: INST-1');
    return null;
  }
  if (trigger.on === 'delegated') throw badRequest('a delegation job that stamps a plan fires on moved, event, or schedule; delegated hands its agent work, and a stamp runs no agent');
  const anchor = i.anchor ?? was?.stamp?.anchor ?? 'start';
  if (anchor !== 'start' && anchor !== 'end') throw badRequest(`anchor: ${anchor} is not an end of a plan; the copy's start or end falls on the anchor`);
  const days = i.days ?? was?.stamp?.days ?? 0;
  if (!Number.isInteger(days) || days < 0 || days > STAMP_DAYS_MAX) throw badRequest(`days is a whole number of days after the fire, 0 to ${STAMP_DAYS_MAX}`);
  const f = await findItem(ctx, p, item);
  if (!(await ctx.db.query("select 1 from items i join item_links l on l.item_id = i.id and l.rel = 'part-of' where l.target = $1 and i.class <> 'parked' limit 1", [f.item.id])).length) throw badRequest(`${f.item.key} has no parts, so it is no plan to stamp`);
  return { item: f.item.key, anchor, days };
}

/** Who answers for a routine: the person who granted its delegation, or an admin. */
const answers = (p: Principal, s: Pick<Standing, 'grantedBy'>): boolean => overrides(p) || s.grantedBy === p.userId;

/** Makes a routine on a delegation in force and answers it. */
export async function makeRoutine(ctx: AppContext, p: Principal, i: RoutineInput): Promise<Routine> {
  const grant = await agentAct(ctx, p, 'job', "making a delegation job is a person's act; an agent or an app never makes it");
  if (!i.delegation) throw badRequest(`a delegation job sits on a standing delegation: delegation: <number> (vantage_outline ${DELEGATIONS})`);
  const s = await standingByNumber(ctx.db, p.orgId, i.delegation);
  if (!s || !(answers(p, s) || s.agentUser === p.userId)) throw new HttpError(404, `no ${DELEGATIONS}/${i.delegation} that you may read`);
  if (!answers(p, s)) throw forbidden(`only the person who granted ${DELEGATIONS}/${s.number}, or an admin, sets its agent to work on its own`);
  if (!inForce(s)) throw badRequest(`${DELEGATIONS}/${s.number} is not in force; grant a new one first`);
  const trigger = await triggerOf(ctx, p.orgId, i);
  const terms: Terms = { ...words(i), trigger, ...handoutOf(i), stamp: await stampOf(ctx, p, i, trigger) };
  const made = await ctx.db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext('vantage.routines.' || $1))", [p.orgId]);
    const number = Number((await tx.query<{ n: number }>('select coalesce(max(number), 0) + 1 as n from routines where org_id = $1', [p.orgId]))[0]!.n);
    const r = await appendRoutine(tx, p.orgId, `routine:${ulid()}`, undefined, { type: 'made', number, delegationId: s.id, ...terms }, { userId: p.userId });
    ctx.log.info('routine.made', { number, delegation: s.number, on: terms.trigger.on });
    return r;
  });
  await usedGrant(ctx, p, grant, `made ${ROUTINES}/${made.number}`);
  return made;
}

/** A routine the caller may read: its delegation's grantor, the agent's person, its maker, or an admin. */
export async function readableRoutine(ctx: AppContext, p: Principal, n: number): Promise<{ routine: Routine; standing: Standing }> {
  const r = await routineByNumber(ctx.db, p.orgId, n);
  const s = r ? await standingById(ctx.db, r.delegationId) : undefined;
  if (!r || !s || !(overrides(p) || s.grantedBy === p.userId || s.agentUser === p.userId || r.madeBy === p.userId)) throw new HttpError(404, `no ${ROUTINES}/${n} that you may read; vantage_outline ${ROUTINES} lists yours`);
  return { routine: r, standing: s };
}

export type RoutineAct = { readonly change: RoutineInput } | { readonly pause: true } | { readonly resume: true } | { readonly end: true };

/** Changes a routine's terms, or pauses, resumes, or ends it. Answers whether anything changed. */
export async function actOnRoutine(ctx: AppContext, p: Principal, n: number, act: RoutineAct): Promise<{ routine: Routine; changed: boolean }> {
  const grant = await agentAct(ctx, p, 'job', "changing a delegation job is a person's act; an agent or an app never makes it");
  const { routine, standing } = await readableRoutine(ctx, p, n);
  const stops = 'pause' in act || 'end' in act;
  if (!answers(p, standing) && !(stops && standing.agentUser === p.userId)) throw forbidden(`${ROUTINES}/${n} is changed by the person who granted ${DELEGATIONS}/${standing.number}, or an admin; the agent's person may pause or end it`);
  if (routine.endedAt) throw new HttpError(409, `${ROUTINES}/${n} has ended; make a new one`);
  // A trigger is checked against the kinds before the transaction, which reads nothing else.
  const trigger = 'change' in act && act.change.on !== undefined ? await triggerOf(ctx, p.orgId, act.change) : undefined;
  const stamp = 'change' in act ? await stampOf(ctx, p, act.change, trigger ?? routine.trigger, routine) : undefined;
  const out = await ctx.db.transaction(async (tx) => {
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
    const next: Terms = { ...words(c, before), trigger: trigger ?? before.trigger, ...handoutOf(c, before), stamp: stamp ?? null };
    const changed = Object.fromEntries((Object.keys(next) as (keyof Terms)[]).filter((k) => canonicalJson(next[k]) !== canonicalJson(before[k])).map((k) => [k, next[k]])) as Partial<Terms>;
    if (!Object.keys(changed).length) return { routine: before, changed: false };
    return { routine: await appendRoutine(tx, p.orgId, before.id, before, { type: 'changed', ...changed }, { userId: p.userId }), changed: true };
  });
  if (out.changed) await usedGrant(ctx, p, grant, `${'pause' in act ? 'paused' : 'resume' in act ? 'resumed' : 'end' in act ? 'ended' : 'changed'} ${ROUTINES}/${n}`);
  return out;
}
