/**
 * Routines as text (VAN-3054, VAN-5002): the list at `routines`, one at
 * `routines/<n>` with its runs at `routines/<n>#runs`, and the text a write
 * makes one from. The header holds its terms: a patch of them changes it,
 * and `state: paused`, `on`, or `ended` pauses, resumes, or ends it.
 */
import { parse } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { agentLabels } from '../auth/agents.ts';
import { badRequest, forbidden } from '../http.ts';
import { clockOf } from '../day.ts';
import { DELEGATIONS } from './standing.ts';
import { ROUTINES, routinesFor, routineState, type Routine } from './routine.ts';
import { actOnRoutine, makeRoutine, readableRoutine, type RoutineInput } from './routine-write.ts';
import { amountText, reachedText, standings } from './budget.ts';

const labels = async (db: Db, ids: readonly string[]): Promise<Map<string, string>> => new Map((await db.query<{ id: string; label: string }>('select id, coalesce(email, display_name, subject) as label from users where id = any($1::text[])', [[...new Set(ids)]])).map((r) => [r.id, r.label]));

/** A trigger in words, for a list. */
export function triggerText(r: Pick<Routine, 'trigger'>): string {
  const t = r.trigger;
  if (t.on === 'moved') return `when a ${t.kind} item moves to ${t.to}`;
  if (t.on === 'delegated') return 'when an item is delegated to its agent';
  if (t.on === 'event') return `on ${t.events.join(', ')} where ${t.query}`;
  return `on schedule ${t.cron}${t.query ? ` for ${t.query}` : ''}`;
}

/** What a routine does when it fires, in words: stamps its plan, or hands items to its agent. */
export function actText(r: Pick<Routine, 'stamp' | 'handout' | 'pack'>): string {
  if (r.stamp) return `stamps a plan like ${r.stamp.item}, its ${r.stamp.anchor} ${r.stamp.days ? `${r.stamp.days} day${r.stamp.days === 1 ? '' : 's'} after the fire` : 'on the day it fires'}`;
  return `hands ${r.handout === 'one' ? 'one item a run' : `up to ${r.pack} items a run`}`;
}

/** The routines the caller may read, newest first. */
export async function routinesOutline(ctx: AppContext, p: Principal): Promise<string[]> {
  const { rows, total } = await routinesFor(ctx.db, p.orgId, p.userId, p.admin);
  if (!total) return [`no routines on delegations you granted or your agents hold; a vantage_write to ${ROUTINES} makes one (guide#routines)`];
  const numbers = new Map((await ctx.db.query<{ id: string; number: number }>('select id, number from standing_delegations where id = any($1::text[])', [rows.map((r) => r.delegationId)])).map((d) => [d.id, d.number]));
  return [`${total} routine${total === 1 ? '' : 's'} you may read, newest first:`, ...rows.map((r) => `${ROUTINES}/${r.number}  ${routineState(r)}  ${r.name}  ${triggerText(r)}  ${actText(r)}  on ${DELEGATIONS}/${numbers.get(r.delegationId) ?? '?'}`)];
}

/** One routine as text: its terms in a header, its note, its budgets, and how many runs it fired. */
export async function readRoutine(ctx: AppContext, p: Principal, n: number): Promise<{ text: string; routine: Routine }> {
  const { routine: r, standing: s } = await readableRoutine(ctx, p, n);
  const people = await labels(ctx.db, [r.madeBy, s.agentUser]);
  const agent = (await agentLabels(ctx.db, [s.agentId])).get(s.agentId) ?? 'an agent';
  const t = r.trigger;
  const head = [
    '---',
    `routine: ${ROUTINES}/${r.number}`,
    `delegation: ${s.number}`,
    `agent: ${agent} (${s.agentId}) for ${people.get(s.agentUser) ?? 'a person'}`,
    `made_by: ${people.get(r.madeBy) ?? 'a person'}`,
    `made: ${clockOf(r.madeAt)}`,
    `name: ${JSON.stringify(r.name)}`,
    `on: ${t.on}`,
    ...(t.on === 'moved' ? [`kind: ${t.kind}`, `to: ${t.to}`] : []),
    ...(t.on === 'event' ? [`events: [${t.events.join(', ')}]`, `query: ${JSON.stringify(t.query)}`] : []),
    ...(t.on === 'schedule' ? [`cron: ${JSON.stringify(t.cron)}`, ...(t.query ? [`query: ${JSON.stringify(t.query)}`] : [])] : []),
    `handout: ${r.handout}`,
    ...(r.handout === 'pack' ? [`pack: ${r.pack}`] : []),
    ...(r.stamp ? [`stamp: ${r.stamp.item}`, `anchor: ${r.stamp.anchor}`, `days: ${r.stamp.days}`] : []),
    `state: ${routineState(r)}`,
    '---',
  ];
  const fires = Number((await ctx.db.query<{ n: number }>('select count(*)::int as n from routine_fires where routine_id = $1', [r.id]))[0]?.n ?? 0);
  const budgets = (await standings(ctx.db, p.orgId, [{ routine: r.id }])).map((b) => `- ${amountText(b.budget.measure, b.budget.amount, b.budget.currency)} a ${b.budget.span}; ${reachedText(b).split(', and ')[1]}`);
  const tail = [
    budgets.length ? `Budgets (vantage_read budgets):\n${budgets.join('\n')}` : 'No budget of its own; its agent\'s budgets still hold (vantage_read budgets).',
    fires ? `Fired ${fires} time${fires === 1 ? '' : 's'}; vantage_read ${ROUTINES}/${r.number}#runs lists each run, newest first.` : 'It has not fired yet.',
  ];
  return { text: [...head, '', ...(r.note ? [r.note, ''] : []), ...tail].join('\n'), routine: r };
}

const RUNS_PAGE = 20;

/** Each run a routine fired, newest first: when, why, its items, and what it did and cost; or why it held back. */
export async function routineRuns(ctx: AppContext, p: Principal, n: number): Promise<string[]> {
  const { routine: r } = await readableRoutine(ctx, p, n);
  const rows = await ctx.db.query<{ run: string; at: Date; cause: Record<string, string>; keys: string[] | null; held: string | null; ended: string | null; events: number | null; amount: string | null; currency: string | null; tokens: string | null }>(
    `select f.run, f.at, f.cause, (select array_agg(i.key order by i.key) from items i where i.id = any(f.items)) as keys, f.held, r.ended, r.events,
            (select sum((e.data -> 'run' -> 'cost' ->> 'amount')::numeric) from item_events e where e.org_id = f.org_id and e.run = f.run and e.type = 'ran') as amount,
            (select max(e.data -> 'run' -> 'cost' ->> 'currency') from item_events e where e.org_id = f.org_id and e.run = f.run and e.type = 'ran') as currency,
            (select sum((e.data -> 'run' -> 'cost' ->> 'tokens')::numeric) from item_events e where e.org_id = f.org_id and e.run = f.run and e.type = 'ran') as tokens
       from routine_fires f left join runs r on r.org_id = f.org_id and r.id = f.run where f.routine_id = $1 order by f.at desc limit ${RUNS_PAGE}`,
    [r.id],
  );
  if (!rows.length) return [`${ROUTINES}/${n} has not fired yet`];
  return rows.map((f) => {
    const why = f.cause['schedule'] ? `on its schedule (${f.cause['schedule']})` : `on ${f.cause['type']} of ${f.cause['item']}`;
    const items = f.keys?.length ? f.keys.join(', ') : 'no item';
    if (f.held) return `${clockOf(f.at)}  held back ${why}: ${f.held}; ${items} not handed`;
    const state = f.ended ? `ended ${f.ended}` : f.events ? 'working' : 'not started';
    const cost = [f.amount ? amountText('money', Number(f.amount), f.currency) : '', f.tokens ? `${f.tokens} tokens` : ''].filter(Boolean).join(', ');
    return `${clockOf(f.at)}  run ${f.run} ${why}: ${items}; ${state}${f.events ? `, ${f.events} event${f.events === 1 ? '' : 's'}` : ''}${cost ? `, cost ${cost}` : ''} (vantage_read runs/${f.run})`;
  });
}

function header(text: string): { head: Record<string, unknown>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^﻿/, ''));
  if (!m) throw badRequest('a routine is a header between two --- lines (delegation, name, on, and its trigger fields), then an optional note (guide#routines)');
  let raw: unknown;
  try {
    raw = parse(m[1]!) ?? {};
  } catch (err) {
    throw badRequest(`the routine's header does not parse: ${(err as Error).message}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw badRequest("the routine's header is a map of fields");
  return { head: raw as Record<string, unknown>, body: m[2]!.trim() };
}

/** The lines the hub adds below a routine's note; a write leaves them out of the note. */
const TAIL = /^(Budgets \(vantage_read budgets\):|No budget of its own;|Fired \d+ times?;|It has not fired yet\.)/;

/** The note a routine's text carries: its body above the hub's own lines. */
function noteOf(body: string): string {
  const lines = body.split('\n');
  const end = lines.findIndex((l) => TAIL.test(l));
  return (end < 0 ? lines : lines.slice(0, end)).join('\n').trim();
}

const str = (v: unknown): string | undefined => (v === undefined || v === null ? undefined : String(v).trim());

/** The terms a routine's text names. */
export function inputOfText(text: string): RoutineInput & { readonly state?: string | undefined } {
  const { head, body } = header(text);
  const events = head['events'];
  if (events !== undefined && !Array.isArray(events)) throw badRequest('events is a list: [moved, noted]');
  const pack = head['pack'];
  const delegation = head['delegation'] !== undefined ? Number(String(head['delegation']).replace(/^delegations\//, '')) : undefined;
  return {
    ...(delegation !== undefined ? { delegation } : {}),
    ...(str(head['name']) !== undefined ? { name: str(head['name']) } : {}),
    ...(str(head['on']) !== undefined ? { on: str(head['on']) } : {}),
    ...(str(head['kind']) !== undefined ? { kind: str(head['kind']) } : {}),
    ...(str(head['to']) !== undefined ? { to: str(head['to']) } : {}),
    ...(Array.isArray(events) ? { events: events.map((e) => String(e).trim()) } : {}),
    ...(str(head['query']) !== undefined ? { query: str(head['query']) } : {}),
    ...(str(head['cron']) !== undefined ? { cron: str(head['cron']) } : {}),
    ...(str(head['handout']) !== undefined ? { handout: str(head['handout']) } : {}),
    ...(pack !== undefined ? { pack: Number(pack) } : {}),
    // The text is the whole routine: with no stamp line it stamps nothing.
    stamp: str(head['stamp']) ?? null,
    ...(str(head['anchor']) !== undefined ? { anchor: str(head['anchor']) } : {}),
    ...(head['days'] !== undefined ? { days: Number(head['days']) } : {}),
    ...(str(head['state']) !== undefined ? { state: str(head['state']) } : {}),
    note: noteOf(body),
  };
}

/** The header fields only the hub writes. */
const FIXED = ['routine', 'agent', 'made_by', 'made'] as const;

/** A write to `routines` makes one; a write to `routines/<n>` changes its terms, or pauses, resumes, or ends it by its state. */
export async function writeRoutine(ctx: AppContext, p: Principal, n: number | undefined, text: string): Promise<{ number: number; status: 'created' | 'saved' | 'unchanged'; message: string }> {
  const input = inputOfText(text);
  if (n === undefined) {
    if (input.state !== undefined && input.state !== 'on') throw badRequest('a new routine starts on; pause it once it is made');
    const r = await makeRoutine(ctx, p, input);
    return { number: r.number, status: 'created', message: r.stamp ? `made ${ROUTINES}/${r.number}: it fires ${triggerText(r)} and ${actText(r)}, as its agent within ${DELEGATIONS}/${input.delegation}` : `made ${ROUTINES}/${r.number}: it fires ${triggerText(r)}, and its agent works within ${DELEGATIONS}/${input.delegation}` };
  }
  const current = await readRoutine(ctx, p, n);
  const was = header(current.text).head;
  const { head } = header(text);
  for (const k of FIXED) if (JSON.stringify(was[k]) !== JSON.stringify(head[k])) throw forbidden(`${ROUTINES}/${n}'s ${k} is the hub's to write; change its name, trigger, handout, pack, stamp, note, or state`);
  const { state, ...terms } = input;
  const before = routineState(current.routine);
  let changed = false;
  const said: string[] = [];
  if (state === 'ended' && before !== 'ended') {
    await actOnRoutine(ctx, p, n, { end: true });
    return { number: n, status: 'saved', message: `ended ${ROUTINES}/${n}; it fires no more` };
  }
  const r = await actOnRoutine(ctx, p, n, { change: terms });
  if (r.changed) {
    changed = true;
    said.push('changed its terms');
  }
  if (state && state !== before) {
    if (state !== 'paused' && state !== 'on') throw badRequest(`state is on, paused, or ended; ${state} is not one`);
    const r = await actOnRoutine(ctx, p, n, state === 'paused' ? { pause: true } : { resume: true });
    if (r.changed) {
      changed = true;
      said.push(state === 'paused' ? 'paused it' : 'resumed it');
    }
  }
  return changed ? { number: n, status: 'saved', message: `saved ${ROUTINES}/${n}: ${said.join(', ')}` } : { number: n, status: 'unchanged', message: `unchanged: ${ROUTINES}/${n}` };
}
