/**
 * Routines (VAN-3054). A routine is a standing delegation with a trigger:
 * a move into a state of a kind (a card dropped in a board column), an item
 * delegated to the delegation's agent, an item event whose item matches a
 * query, or a schedule for work that is periodic by nature. The hub fires
 * it, and the agent's runtime runs. Like a delegation (VAN-2010), a routine
 * is its events: one pure fold turns them into the row, written in the same
 * transaction.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { shared } from '../shared/held.ts';
import { ulid } from '../decisions/ulid.ts';
import { toOutbox } from '../events/outbox.ts';
import { randomId } from '../crypto.ts';
import { wakeWorkers } from '../worker/jobs.ts';
import type { EventType } from './state.ts';

/** Where text and links name the routines, and one by number. */
export const ROUTINES = 'routines';

/** The item events a routine of `on: event` may name. */
export const ROUTINE_EVENTS: readonly EventType[] = ['created', 'changed', 'moved', 'noted', 'attached', 'linked', 'assigned', 'delegated', 'scoped', 'held', 'released', 'ran', 'measured', 'attested', 'waited'];

/** What fires a routine. */
export type Trigger =
  /** An item of a kind moves into a state: a card dropped in a board column. */
  | { readonly on: 'moved'; readonly kind: string; readonly to: string }
  /** An item is delegated to the routine's agent by name. */
  | { readonly on: 'delegated' }
  /** An item event of these types, on an item the query matches. */
  | { readonly on: 'event'; readonly events: readonly EventType[]; readonly query: string }
  /** A five-field cron in the estate's time zone; with a query, the items it matches then are the run's. */
  | { readonly on: 'schedule'; readonly cron: string; readonly query?: string };

/** A routine whose act is to stamp a plan (VAN-0007): the starter it copies, and the anchor rule, the copy's start or end that many days after the fire's day. */
export interface StampRule {
  readonly item: string;
  readonly anchor: 'start' | 'end';
  readonly days: number;
}

/** How a routine hands its items to runs: one item a run, or a pack of up to `pack` items for one run. A new rule is one entry in HANDOUT_RULES. */
export type HandoutRule = 'one' | 'pack';
export const HANDOUT_RULES: Readonly<Record<HandoutRule, (items: readonly string[], pack: number) => string[][]>> = {
  one: (items) => items.map((i) => [i]),
  pack: (items, pack) => Array.from({ length: Math.ceil(items.length / Math.max(1, pack)) }, (_, n) => items.slice(n * pack, (n + 1) * pack)),
};
export const HANDOUTS = Object.keys(HANDOUT_RULES) as HandoutRule[];

export interface Routine {
  readonly id: string;
  readonly orgId: string;
  readonly number: number;
  readonly delegationId: string;
  readonly name: string;
  readonly trigger: Trigger;
  readonly handout: HandoutRule;
  readonly pack: number;
  readonly note: string;
  /** Set, the hub stamps the plan itself when the routine fires, and no agent runs. */
  readonly stamp: StampRule | null;
  readonly madeBy: string;
  readonly madeAt: string;
  readonly paused: boolean;
  readonly endedAt: string | null;
  readonly endedBy: string | null;
  readonly position: number;
}

/** The terms a routine is made with, and the ones a change may set. */
export interface Terms {
  readonly name: string;
  readonly trigger: Trigger;
  readonly handout: HandoutRule;
  readonly pack: number;
  readonly note: string;
  readonly stamp: StampRule | null;
}

export type RoutineData =
  | ({ readonly type: 'made'; readonly number: number; readonly delegationId: string } & Omit<Terms, 'stamp'> & { readonly stamp?: StampRule | null })
  | ({ readonly type: 'changed' } & Partial<Terms>)
  | { readonly type: 'paused' }
  | { readonly type: 'resumed' }
  | { readonly type: 'ended' };

export interface RoutineEvent {
  readonly position: number;
  readonly id: string;
  readonly routineId: string;
  readonly actorId: string | null;
  readonly at: string;
  readonly data: RoutineData;
}

/** Folds one event into the routine before it; `undefined` before the first. */
export function foldRoutine(before: Routine | undefined, e: RoutineEvent, orgId: string): Routine {
  const d = e.data;
  if (d.type === 'made') {
    if (before) throw new Error(`delegation job ${e.routineId} is made twice`);
    return { id: e.routineId, orgId, number: d.number, delegationId: d.delegationId, name: d.name, trigger: d.trigger, handout: d.handout, pack: d.pack, note: d.note, stamp: d.stamp ?? null, madeBy: e.actorId ?? '', madeAt: e.at, paused: false, endedAt: null, endedBy: null, position: e.position };
  }
  if (!before) throw new Error(`event ${e.id} comes before delegation job ${e.routineId} was made`);
  const s = { ...before, position: e.position };
  switch (d.type) {
    case 'changed': {
      const { type: _type, ...terms } = d;
      return { ...s, ...Object.fromEntries(Object.entries(terms).filter(([, v]) => v !== undefined)) };
    }
    case 'paused':
      return { ...s, paused: true };
    case 'resumed':
      return { ...s, paused: false };
    case 'ended':
      return { ...s, endedAt: before.endedAt ?? e.at, endedBy: before.endedBy ?? e.actorId };
  }
}

/** Whether it fires now: not ended and not paused. Its delegation must hold too, which the firing checks. */
export const live = (r: Pick<Routine, 'endedAt' | 'paused'>): boolean => r.endedAt === null && !r.paused;

export function routineState(r: Pick<Routine, 'endedAt' | 'paused'>): 'on' | 'paused' | 'ended' {
  return r.endedAt !== null ? 'ended' : r.paused ? 'paused' : 'on';
}

interface Row {
  readonly id: string;
  readonly org_id: string;
  readonly number: number;
  readonly delegation_id: string;
  readonly name: string;
  readonly trigger: Trigger;
  readonly handout: HandoutRule;
  readonly pack: number;
  readonly note: string;
  readonly stamp: StampRule | null;
  readonly made_by: string;
  readonly made_at: Date;
  readonly paused: boolean;
  readonly ended_at: Date | null;
  readonly ended_by: string | null;
  readonly position: string | number;
}

const fromRow = (r: Row): Routine => ({
  id: r.id,
  orgId: r.org_id,
  number: Number(r.number),
  delegationId: r.delegation_id,
  name: r.name,
  trigger: r.trigger,
  handout: r.handout,
  pack: Number(r.pack),
  note: r.note,
  stamp: r.stamp ?? null,
  madeBy: r.made_by,
  madeAt: new Date(r.made_at).toISOString(),
  paused: r.paused,
  endedAt: r.ended_at ? new Date(r.ended_at).toISOString() : null,
  endedBy: r.ended_by,
  position: Number(r.position),
});

export async function routineByNumber(db: Db, orgId: string, n: number): Promise<Routine | undefined> {
  const r = await maybe<Row>(db, 'select * from routines where org_id = $1 and number = $2', [orgId, n]);
  return r ? fromRow(r) : undefined;
}

export async function routineById(db: Db, id: string, lock = false): Promise<Routine | undefined> {
  const r = await maybe<Row>(db, `select * from routines where id = $1${lock ? ' for update' : ''}`, [id]);
  return r ? fromRow(r) : undefined;
}

/** The routines in force in an organization: not ended, not paused. */
export async function liveRoutines(db: Db, orgId: string): Promise<Routine[]> {
  return (await shared(db, orgId, ['rules'], 'routines', () => db.query<Row>('select * from routines where org_id = $1 and ended_at is null and not paused order by number', [orgId]))).map(fromRow);
}

/** The routines on delegations a person may read: those they granted, those to their own agents, and every one for an admin; newest first. */
export async function routinesFor(db: Db, orgId: string, userId: string, admin: boolean, limit = 50): Promise<{ rows: Routine[]; total: number }> {
  const where = admin ? 'r.org_id = $1' : 'r.org_id = $1 and (d.granted_by = $2 or d.agent_user = $2 or r.made_by = $2)';
  const params = admin ? [orgId] : [orgId, userId];
  const from = `from routines r join standing_delegations d on d.id = r.delegation_id where ${where}`;
  const total = Number((await db.query<{ n: number }>(`select count(*)::int as n ${from}`, params))[0]?.n ?? 0);
  const rows = await db.query<Row>(`select r.* ${from} order by r.number desc limit ${Math.min(Math.max(1, limit), 200)}`, params);
  return { rows: rows.map(fromRow), total };
}

/** Appends one event and writes the row it folds to; the broker hears of it once the transaction commits (VAN-6002). Call inside a transaction. */
export async function appendRoutine(tx: Db, orgId: string, routineId: string, before: Routine | undefined, data: RoutineData, actor: { readonly userId: string }): Promise<Routine> {
  const id = ulid();
  const row = (await tx.query<{ position: string | number; at: Date }>('insert into routine_events (id, org_id, routine_id, type, actor_id, data) values ($1, $2, $3, $4, $5, $6) returning position, at', [id, orgId, routineId, data.type, actor.userId, JSON.stringify(data)]))[0]!;
  const a = foldRoutine(before, { position: Number(row.position), id, routineId, actorId: actor.userId, at: new Date(row.at).toISOString(), data }, orgId);
  if (before) await tx.query('update routines set name = $2, trigger = $3, handout = $4, pack = $5, note = $6, paused = $7, ended_at = $8, ended_by = $9, position = $10, stamp = $11 where id = $1', [a.id, a.name, JSON.stringify(a.trigger), a.handout, a.pack, a.note, a.paused, a.endedAt, a.endedBy, a.position, a.stamp ? JSON.stringify(a.stamp) : null]);
  else await tx.query('insert into routines (id, org_id, number, delegation_id, name, trigger, handout, pack, note, made_by, made_at, paused, ended_at, ended_by, position, stamp) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)', [a.id, a.orgId, a.number, a.delegationId, a.name, JSON.stringify(a.trigger), a.handout, a.pack, a.note, a.madeBy, a.madeAt, a.paused, a.endedAt, a.endedBy, a.position, a.stamp ? JSON.stringify(a.stamp) : null]);
  const subject = `${ROUTINES}/${a.number}`;
  await toOutbox(tx, orgId, {
    id,
    type: `vantage.routine.${data.type}`,
    subject,
    time: new Date(row.at).toISOString(),
    suite: { actor: `person:${actor.userId}`, authority: `person:${actor.userId}`, cause: 'request', effects: [subject] },
    data: { routine: a.number, name: a.name, trigger: { ...a.trigger }, handout: a.handout, pack: a.pack, ...(a.stamp ? { stamp: { ...a.stamp } } : {}), state: routineState(a) },
  });
  return a;
}

/** A routine's events folded from the start, beside the row; equal when the row comes from the events. */
export async function rebuildRoutine(db: Db, id: string): Promise<{ folded: Routine | undefined; stored: Routine | undefined }> {
  const stored = await routineById(db, id);
  const rows = await db.query<{ position: string; id: string; routine_id: string; actor_id: string | null; at: Date; data: RoutineData }>('select position, id, routine_id, actor_id, at, data from routine_events where routine_id = $1 order by position', [id]);
  const folded = rows.reduce<Routine | undefined>((s, r) => foldRoutine(s, { position: Number(r.position), id: r.id, routineId: r.routine_id, actorId: r.actor_id, at: new Date(r.at).toISOString(), data: r.data }, stored?.orgId ?? ''), undefined);
  return { folded, stored };
}

/** The routine a run was fired by, when one was: its number and its delegation. */
export async function routineOfRun(db: Db, orgId: string, run: string): Promise<{ routine: Routine; fire: string } | undefined> {
  const r = await maybe<Row & { fire: string }>(db, 'select r.*, f.id as fire from routine_fires f join routines r on r.id = f.routine_id where f.org_id = $1 and f.run = $2 order by f.at desc limit 1', [orgId, run]);
  return r ? { routine: fromRow(r), fire: r.fire } : undefined;
}

/** The key that keeps one pass of an organization's routines queued at a time. */
export const routinesKey = (orgId: string): string => `routines:${orgId}`;

/**
 * Queues a pass for the organization once this transaction commits, when a
 * routine that starts on item events is in force. Call inside the
 * transaction that appends the events.
 */
export async function queueRoutines(tx: Db, orgId: string): Promise<void> {
  const rows = await tx.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'routines', '{}'::jsonb, now(), 3, $3 where exists (select 1 from routines where org_id = $2 and ended_at is null and not paused and trigger ->> 'on' <> 'schedule')
     on conflict do nothing returning id`,
    [randomId(), orgId, routinesKey(orgId)],
  );
  if (rows.length) await wakeWorkers(tx);
}
