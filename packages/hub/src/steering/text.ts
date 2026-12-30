/**
 * Steering as text at `steering` (VAN-3086): each scope that steers, by
 * id, with its caps, floors, shares, quiet days, hours, and lineup. Read and
 * changed with the five verbs like every other thing (VAN-5002); the REST
 * route and a drag on a lineup roadmap call the same `changeSteering`.
 *
 * Who changes a scope's steering: its steward, a steward of a scope above
 * it, or an admin; an agent in a session writes what its person may, and
 * an agent under a standing delegation writes none of it. A lineup shows
 * each reader only the open items they may see; a write keeps the ones it
 * could not see where they stood, and drops items that are done.
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit, type Surface } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { sha256 } from '../crypto.ts';
import { actsFor } from '../standards/steward.ts';
import { lineage } from '../scopes/repo.ts';
import { delegated } from '../decisions/policy-text.ts';
import { whoOf } from '../decisions/write.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { entriesOf, LINEUP_MAX, limitsOf, programsOf, RulesSchema, treeOf, type Rules, type Steering } from './rules.ts';
import { overrides } from '../roles.ts';
import { checkUntils } from './lift.ts';
import { queueGoPass } from '../tracking/go-queue.ts';

/** The address of every scope's steering. */
export const STEERING = 'steering';

const ScopeDocSchema = RulesSchema.extend({
  lineup: z.array(z.string().min(1)).max(LINEUP_MAX).optional().describe('Open items under the scope, in any kind, in the order work is taken'),
}).strict();
export type ScopeDoc = z.output<typeof ScopeDocSchema>;

export const SteeringDocSchema = z
  .object({ scopes: z.record(z.string().min(1), ScopeDocSchema).optional().describe('By scope id') })
  .strict();
export type SteeringDoc = z.output<typeof SteeringDocSchema>;

const OPEN = "i.class in ('not-started', 'in-progress')";
const EFFECTIVE = 'coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id))';

/** A value with its object keys in one order, so two entries compare by what they say, not how the store ordered them; a list keeps its order. */
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v);

/** A scope's entry with nothing empty in it; undefined when it says nothing. */
function tidy(x: ScopeDoc | undefined): ScopeDoc | undefined {
  if (!x) return undefined;
  const { lineup, programs, ...rest } = x;
  const kept = Object.fromEntries(Object.entries(programs ?? {}).filter(([, v]) => Object.keys(v).length));
  const out: ScopeDoc = { ...rest, ...(Object.keys(kept).length ? { programs: kept } : {}), ...(lineup?.length ? { lineup: lineup.map((k) => k.trim().toUpperCase()) } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/** The ids of the open items among `ids` the caller may see, with their keys. */
async function seen(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.db.query<{ id: string; key: string }>(`select i.id, i.key from items i where i.org_id = $1 and i.id = any($2::text[]) and ${OPEN} and ${vis.sql}`, [p.orgId, [...ids], ...vis.params]);
  return new Map(rows.map((r) => [r.id, r.key]));
}

/** Every scope's steering, its lineup as the caller may see it. */
export async function steeringDoc(ctx: AppContext, p: Principal, stored?: ReadonlyMap<string, Steering>): Promise<SteeringDoc> {
  const all = stored ?? (await entriesOf(ctx.db, p.orgId));
  const keys = await seen(ctx, p, [...all.values()].flatMap((s) => s.lineup));
  const scopes: Record<string, ScopeDoc> = {};
  for (const s of all.values()) {
    const x = tidy({ ...RulesSchema.parse(s.rules), lineup: s.lineup.flatMap((id) => (keys.has(id) ? [keys.get(id)!] : [])) });
    if (x) scopes[s.scope] = x;
  }
  return Object.keys(scopes).length ? { scopes } : {};
}

export const steeringText = (doc: SteeringDoc): string => (Object.keys(doc).length ? stringify(doc, { lineWidth: 0 }) : '{}\n');

export async function steeringThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const text = steeringText(await steeringDoc(ctx, p));
  return { address: STEERING, version: (await sha256(text)).slice(0, 16), text };
}

export function parseSteeringText(text: string): SteeringDoc {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`${STEERING} is not YAML: ${(err as Error).message}`);
  }
  const r = SteeringDocSchema.safeParse(raw);
  if (!r.success) throw badRequest(`${STEERING} does not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'text'}: ${i.message}`).join('; ')}`);
  return r.data;
}

/** Refuses limits that cannot hold: a program the scope does not steer, a floor over its cap, or shares past the whole. */
function checkRules(id: string, rules: Rules, programs: readonly string[]): void {
  for (const program of Object.keys(rules.programs ?? {})) if (!programs.includes(program)) throw badRequest(`scopes.${id}.programs.${program}: ${program} is not a program under ${id}; its programs are ${programs.join(', ') || 'none'} (guide#steering-a-department)`);
  for (const program of ['', ...programs]) {
    const l = program ? limitsOf(rules, program) : { cap: rules.cap, floor: rules.floor };
    if (l.cap !== undefined && l.floor !== undefined && l.floor > l.cap) throw badRequest(`scopes.${id}${program ? `.programs.${program}` : ''}: a floor of ${l.floor} is over its cap of ${l.cap}`);
  }
  const shares = Object.values(rules.programs ?? {}).reduce((s, x) => s + (x.share ?? 0), 0);
  if (shares > 100) throw badRequest(`scopes.${id}: the programs' shares add up to ${shares}, past 100`);
}

/** The lineup a write states, as item ids, with the open items the writer could not see kept after the item that stood before them. */
async function lineupIds(ctx: AppContext, p: Principal, id: string, keys: readonly string[], before: readonly string[], parents: ReadonlyMap<string, string | null>): Promise<string[]> {
  const dup = keys.find((k, i) => keys.indexOf(k) !== i);
  if (dup) throw badRequest(`scopes.${id}.lineup names ${dup} twice`);
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = keys.length ? await ctx.db.query<{ id: string; key: string; class: string; scope: string | null }>(`select i.id, i.key, i.class, ${EFFECTIVE} as scope from items i where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, [...keys], ...vis.params]) : [];
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const under = (scope: string | null): boolean => {
    for (let at: string | null | undefined = scope, n = 0; at && n < 50; at = parents.get(at), n++) if (at === id) return true;
    return false;
  };
  const next = keys.map((k) => {
    const r = byKey.get(k);
    if (!r) throw badRequest(`scopes.${id}.lineup: no item ${k} you may see`);
    if (r.class !== 'not-started' && r.class !== 'in-progress') throw badRequest(`scopes.${id}.lineup: ${k} is ${r.class}; a lineup holds open work`);
    if (!under(r.scope)) throw badRequest(`scopes.${id}.lineup: ${k} serves ${r.scope ?? 'no scope'}, not ${id} or a scope under it`);
    return r.id;
  });
  const shown = await seen(ctx, p, before);
  const open = new Set((before.length ? await ctx.db.query<{ id: string }>(`select i.id from items i where i.org_id = $1 and i.id = any($2::text[]) and ${OPEN}`, [p.orgId, [...before]]) : []).map((r) => r.id));
  const out = [...next];
  let front = 0;
  before.forEach((x, i) => {
    if (shown.has(x) || !open.has(x) || out.includes(x)) return;
    const prev = before.slice(0, i).reverse().find((y) => out.includes(y));
    if (prev === undefined) out.splice(front++, 0, x);
    else out.splice(out.indexOf(prev) + 1, 0, x);
  });
  return out;
}

/** Whether the caller steers a scope: its steward, a steward above it, or an admin. */
export async function maySteer(ctx: AppContext, p: Principal, scope: string): Promise<boolean> {
  if (overrides(p)) return true;
  for (const s of await lineage(ctx.db, p.orgId, scope)) if (await actsFor(ctx.db, p, s.steward)) return true;
  return false;
}

export interface SteeringChange {
  readonly status: 'saved' | 'unchanged';
  readonly version: string;
  readonly message: string;
}

/** Saves what a document states for each scope whose steering it changes. */
export async function changeSteering(ctx: AppContext, p: Principal, given: SteeringDoc, surface: Surface): Promise<SteeringChange> {
  const stored = await entriesOf(ctx.db, p.orgId);
  const now = await steeringDoc(ctx, p, stored);
  const next: Record<string, ScopeDoc> = Object.fromEntries(Object.entries(given.scopes ?? {}).flatMap(([id, x]) => (tidy(x) ? [[id, tidy(x)!] as const] : [])));
  const same = (a: ScopeDoc | undefined, b: ScopeDoc | undefined): boolean => JSON.stringify(sorted(a ?? null)) === JSON.stringify(sorted(b ?? null));
  const changed = [...new Set([...Object.keys(now.scopes ?? {}), ...Object.keys(next)])].sort().filter((id) => !same(tidy(now.scopes?.[id]), next[id]));
  const version = async (): Promise<string> => (await sha256(steeringText(await steeringDoc(ctx, p)))).slice(0, 16);
  if (!changed.length) {
    const v = await version();
    return { status: 'unchanged', version: v, message: `unchanged: ${STEERING} is still version ${v}` };
  }
  if (await delegated(ctx.db, p)) throw forbidden('an agent under a standing delegation never changes steering; tell the person it acts for');
  const tree = await treeOf(ctx.db, p.orgId);
  const writes: { id: string; rules: Rules; lineup: string[] | null }[] = [];
  for (const id of changed) {
    if (!tree.parents.has(id)) throw badRequest(`scopes.${id}: no scope ${id} in the tree (vantage_outline scopes)`);
    if (!(await maySteer(ctx, p, id))) throw forbidden(`only the steward of ${id}, a steward above it, or an admin steers ${id}`);
    const x = next[id];
    if (!x) {
      writes.push({ id, rules: {}, lineup: null });
      continue;
    }
    const { lineup, ...rules } = x;
    checkRules(id, rules, programsOf(id, tree));
    await checkUntils(ctx, p.orgId, id, rules);
    writes.push({ id, rules, lineup: await lineupIds(ctx, p, id, lineup ?? [], stored.get(id)?.lineup ?? [], tree.parents) });
  }
  await ctx.db.transaction(async (tx) => {
    for (const w of writes) {
      if (w.lineup === null) await tx.query('delete from steering where org_id = $1 and scope = $2', [p.orgId, w.id]);
      else await tx.query('insert into steering (org_id, scope, rules, lineup, set_by) values ($1, $2, $3, $4, $5) on conflict (org_id, scope) do update set rules = excluded.rules, lineup = excluded.lineup, set_by = excluded.set_by, set_at = now()', [p.orgId, w.id, JSON.stringify(w.rules), w.lineup, p.userId]);
    }
    // Work a limit held looks again: the new limits may let it start (VAN-3200).
    await queueGoPass(tx, p.orgId);
    await audit(tx, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'steering.change', surface, target: STEERING, details: { scopes: changed, before: Object.fromEntries(changed.map((id) => [id, now.scopes?.[id] ?? null])), after: Object.fromEntries(changed.map((id) => [id, next[id] ?? null])) } });
  });
  ctx.metrics.steeringChanges.add(changed.length);
  ctx.log.info('steering.changed', { scopes: changed.length });
  const v = await version();
  return { status: 'saved', version: v, message: `saved ${STEERING} version ${v}: ${changed.map((id) => `${id} ${next[id] ? 'set' : 'cleared'}`).join('; ')}` };
}

/** The outline of `steering`: one line per scope that steers. */
export function steeringOutline(doc: SteeringDoc): string[] {
  const out = Object.entries(doc.scopes ?? {}).map(([id, x]) => {
    const said = [x.hours !== undefined ? `${x.hours} hours a week` : '', x.builders !== undefined ? `${x.builders} builder${x.builders === 1 ? '' : 's'} at once` : '', x.cap !== undefined ? `cap ${x.cap}` : '', x.floor !== undefined ? `floor ${x.floor}` : '', x.quiet_days !== undefined ? `quiet after ${x.quiet_days} days` : '', x.programs ? `${Object.keys(x.programs).length} program${Object.keys(x.programs).length === 1 ? '' : 's'} with their own limits` : '', `lineup ${x.lineup?.length ?? 0} item${x.lineup?.length === 1 ? '' : 's'}`].filter(Boolean);
    return `scopes.${id}  ${said.join('; ')}`;
  });
  return out.length ? out : ['no scope steers: the queue offers delegated work in its owners\' order: a running plan\'s first, then a draft plan\'s, then priority, then place (guide#agents-on-items)'];
}
