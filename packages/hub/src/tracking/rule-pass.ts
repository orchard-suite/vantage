/**
 * What starts a kind's rules (VAN-3176): a pass over the item events since
 * the bookmark, the clock's minute, and a person's press. Each starts the
 * same run (`rule-run.ts`), and none calls a model. A rule never starts on
 * its own act, and one that another rule started is one deeper. A space
 * that takes no write (a live mirror's, a read-only one) runs no rule: its
 * tracker still runs its own.
 */
import type { KindRule } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { enqueue } from '../worker/jobs.ts';
import { cronMatches } from '../worker/cron.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { findItem, reachOf, requireAuthor } from './access.ts';
import { isAsker } from './asker-shape.ts';
import { feedBound } from './feed.ts';
import type { KindRow } from './kinds.ts';
import { find } from './read.ts';
import { compileQuery } from './query-compile.ts';
import { RULE_SURFACE, ruleActor, rulesKey } from './rules.ts';
import { runRule, tally, type RuleRan } from './rule-run.ts';
import { deskSql, writerSql } from './sql-rules.ts';
import type { EventData } from './state.ts';

/** How many item events one pass reads. */
export const RULE_BATCH = 200;
/** The most items one scheduled run works; the rest wait for its next. */
export const RULE_ITEMS = 50;
/** How long a run is kept, in days. */
export const RULE_RUN_DAYS = 90;

/** A space whose rules run: in service, writable, and no tracker's live mirror. */
const RUNS = 'w.disabled_at is null and not w.read_only and not exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live)';

interface Live {
  readonly kind: KindRow;
  readonly space: { readonly id: string; readonly slug: string };
  readonly rule: KindRule;
  readonly since: Date;
}

/** The rules that may run now, by what starts them, in the order their kind keeps them. */
async function live(db: Db, orgId: string, starts: 'event' | 'time' | 'press', kindId?: string): Promise<Live[]> {
  const rows = await db.query<{ kind_id: string; rule_id: string; changed_at: Date }>(`select r.kind_id, r.rule_id, r.changed_at from kind_rules r join item_kinds k on k.id = r.kind_id join workspaces w on w.id = k.workspace_id where r.org_id = $1 and r.starts = $2 and r.stopped_at is null and ($3::text is null or r.kind_id = $3) and ${RUNS}`, [orgId, starts, kindId ?? null]);
  if (!rows.length) return [];
  const kinds = await db.query<KindRow & { slug: string }>('select k.*, w.slug from item_kinds k join workspaces w on w.id = k.workspace_id where k.id = any($1::text[]) order by k.address', [[...new Set(rows.map((r) => r.kind_id))]]);
  const since = new Map(rows.map((r) => [`${r.kind_id}/${r.rule_id}`, new Date(r.changed_at)]));
  return kinds.flatMap(({ slug, ...kind }) => (kind.definition.rules ?? []).flatMap((rule) => (since.has(`${kind.id}/${rule.id}`) ? [{ kind, space: { id: kind.workspace_id!, slug }, rule, since: since.get(`${kind.id}/${rule.id}`)! }] : [])));
}

interface EventRow {
  readonly position: string;
  readonly id: string;
  readonly at: Date;
  readonly item_id: string;
  readonly key: string;
  readonly kind_id: string;
  readonly actor_id: string | null;
  readonly actor_kind: string;
  readonly surface: string | null;
  readonly asker_id: string | null;
  readonly askers: readonly string[];
  readonly data: EventData;
}

/** The fields a change names, as a rule names them. */
function fieldsOf(d: EventData): string[] {
  if (d.type === 'assigned') return ['owner'];
  if (d.type === 'tagged') return ['tags'];
  if (d.type !== 'changed') return [];
  return [...(d.title !== undefined ? ['title'] : []), ...(d.bodyId !== undefined ? ['body'] : []), ...Object.keys(d.labels ?? {})];
}

/** Whether an event is what starts a rule, before what must hold is asked. */
export function starts(rule: KindRule, d: EventData, classOf: (state: string) => string | undefined): boolean {
  if (!('on' in rule.when)) return false;
  const w = rule.when;
  if (w.on === 'created') return d.type === 'created';
  if (w.on === 'noted') return d.type === 'noted';
  if (w.on === 'linked') return d.type === 'linked' && (!w.rel || (w.rel as readonly string[]).includes(d.rel));
  if (w.on === 'moved') {
    const is = (want: readonly string[] | undefined, state: string): boolean => !want || want.includes(state) || want.includes(classOf(state) ?? '');
    return d.type === 'moved' && is(w.from, d.from) && is(w.to, d.to);
  }
  const fields = fieldsOf(d);
  return fields.length > 0 && (!w.fields || w.fields.some((f) => fields.includes(f)));
}

/** Whether who set an event off is who its rule asks for. */
async function byWhom(db: Db, rule: KindRule, e: EventRow, space: string): Promise<boolean> {
  const want = 'by' in rule.when ? rule.when.by : undefined;
  if (!want) return true;
  // A person's own hand, or their own key. An agent that writes first takes nothing for its person.
  if (e.actor_kind !== 'person' && e.actor_kind !== 'token') return false;
  const asked = isAsker({ askerId: e.asker_id, askers: e.askers }, e.actor_id);
  return want === 'asker' ? asked : !asked && !!(await maybe(db, `select 1 as x where ${writerSql('$1::text', '$2::text')} or ${deskSql('$1::text', '$2::text')}`, [space, e.actor_id]));
}

/** One pass over the item events since the bookmark. The first starts where the oldest rule was made: a rule runs on what happens after it, never on history. */
export async function rulePass(ctx: AppContext, orgId: string): Promise<{ read: number; ran: number }> {
  const rules = await live(ctx.db, orgId, 'event');
  if (!rules.length) {
    // With no rule to run there is nothing to go on from: the next one made starts its own bookmark.
    await ctx.db.query('delete from rule_cursors where org_id = $1', [orgId]);
    return { read: 0, ran: 0 };
  }
  const bound = await feedBound(ctx.db);
  const oldest = new Date(Math.min(...rules.map((r) => r.since.getTime())));
  await ctx.db.query('insert into rule_cursors (org_id, position) select $1, coalesce(max(position), 0) from item_events where org_id = $1 and at < $2 on conflict do nothing', [orgId, oldest]);
  const mark = (await maybe<{ position: string }>(ctx.db, 'select position from rule_cursors where org_id = $1', [orgId]))!;
  const byKind = new Map<string, Live[]>();
  for (const r of rules) byKind.set(r.kind.id, [...(byKind.get(r.kind.id) ?? []), r]);
  const events = await ctx.db.query<EventRow>(
    `select e.position, e.id, e.at, e.item_id, i.key, i.kind_id, e.actor_id, e.actor_kind, e.surface, i.asker_id, i.askers, e.data
       from item_events e join items i on i.id = e.item_id
      where e.org_id = $1 and e.position > $2 and e.position <= $3 and i.kind_id = any($4::text[]) order by e.position limit ${RULE_BATCH}`,
    [orgId, mark.position, bound, [...byKind.keys()]],
  );
  const depths = await depthsOf(ctx.db, events);
  // One write may make several events of an item (its title and its owner): a rule runs once for the write.
  const once = new Set<string>();
  let ran = 0;
  for (const e of events) {
    // What an import or a tracker's mirror brings already happened there, and no rule runs on it again.
    if (e.actor_kind === 'import' || e.actor_id?.startsWith('connector:')) continue;
    for (const r of byKind.get(e.kind_id) ?? []) {
      if (new Date(e.at) < r.since || e.actor_id === ruleActor(r.kind.id, r.rule.id)) continue;
      const deep = e.surface?.startsWith(RULE_SURFACE) ? (depths.get(e.surface.slice(RULE_SURFACE.length)) ?? 1) + 1 : 1;
      if (deep > 1 && r.rule.alone) continue;
      if (!starts(r.rule, e.data, (s) => r.kind.definition.states.find((x) => x.id === s)?.class)) continue;
      if (!(await byWhom(ctx.db, r.rule, e, r.space.id))) continue;
      const write = `${r.kind.id}/${r.rule.id}/${e.item_id}/${new Date(e.at).toISOString()}/${e.actor_id}`;
      if (once.has(write)) continue;
      once.add(write);
      const by = ['person', 'agent', 'token'].includes(e.actor_kind) ? e.actor_id : null;
      const out = await runRule(ctx, { ...r, cause: { event: e.id, type: e.data.type }, item: { id: e.item_id, key: e.key }, by, depth: deep });
      await tally(ctx, r, [out]);
      if (out.acts || out.error) ran++;
    }
  }
  const full = events.length === RULE_BATCH;
  await ctx.db.query('update rule_cursors set position = greatest(position, $2) where org_id = $1', [orgId, full ? events.at(-1)!.position : bound]);
  // A full batch means more wait: the next pass reads on at once.
  if (full) await enqueue(ctx.db, { orgId, kind: 'rules', payload: {}, dedupeKey: rulesKey(orgId) });
  return { read: events.length, ran };
}

/** How deep each run that made one of these events was. */
async function depthsOf(db: Db, events: readonly EventRow[]): Promise<Map<string, number>> {
  const runs = [...new Set(events.flatMap((e) => (e.surface?.startsWith(RULE_SURFACE) ? [e.surface.slice(RULE_SURFACE.length)] : [])))];
  return runs.length ? new Map((await db.query<{ id: string; depth: number }>('select id, depth from rule_runs where id = any($1::text[])', [runs])).map((r) => [r.id, r.depth])) : new Map();
}

/** The rules on a time due in the minute containing `at`, across organizations. */
export async function dueRules(db: Db, at: Date): Promise<{ orgId: string; kind: string; rule: string }[]> {
  const rows = await db.query<{ org_id: string; kind_id: string; rule_id: string; cron: string }>(
    `select r.org_id, r.kind_id, r.rule_id, x -> 'when' ->> 'at' as cron from kind_rules r join item_kinds k on k.id = r.kind_id join workspaces w on w.id = k.workspace_id, jsonb_array_elements(k.definition -> 'rules') x
      where r.starts = 'time' and r.stopped_at is null and x ->> 'id' = r.rule_id and ${RUNS}`,
  );
  return rows.filter((r) => cronMatches(r.cron, at)).map((r) => ({ orgId: r.org_id, kind: r.kind_id, rule: r.rule_id }));
}

/** The organizations whose events the net reads: those with a rule an event starts, or a bookmark one left. */
export async function ruleOrgs(db: Db): Promise<string[]> {
  return (await db.query<{ org_id: string }>("select org_id from kind_rules where starts = 'event' and stopped_at is null union select org_id from rule_cursors")).map((r) => r.org_id);
}

/** Runs one rule for its minute: on each item of its kind its find names, those longest untouched first, or once on no item. */
export async function runScheduled(ctx: AppContext, orgId: string, kindId: string, ruleId: string, minute: string): Promise<RuleRan[]> {
  const r = (await live(ctx.db, orgId, 'time', kindId)).find((x) => x.rule.id === ruleId);
  if (!r || !('at' in r.rule.when)) return [];
  const cause = { schedule: minute };
  let ran: RuleRan[];
  try {
    const items = r.rule.when.find ? await found(ctx, r, r.rule.when.find) : [undefined];
    ran = [];
    for (const item of items) ran.push(await runRule(ctx, { ...r, cause, ...(item ? { item } : {}) }));
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    ran = [{ run: '', acts: 0, error: err.message }];
  }
  await tally(ctx, r, ran);
  return ran;
}

/** The items of the rule's own kind a query names, those longest untouched first. */
async function found(ctx: AppContext, r: Live, query: string): Promise<{ id: string; key: string }[]> {
  const p: Principal = { userId: ruleActor(r.kind.id, r.rule.id), orgId: r.kind.org_id, subject: r.rule.name, teamIds: [], surface: 'system', via: 'none', rule: { kindId: r.kind.id, workspaceId: r.space.id, id: r.rule.id, run: 'find' } };
  const reach = await reachOf(ctx, p);
  const c = await compileQuery(ctx, p, reach, query);
  const rows = (await find(ctx, p, { ...c.find, kinds: [r.kind.address], sort: { by: 'updated', desc: false }, limit: RULE_ITEMS }, reach)).rows.map((x) => x.key);
  if (!rows.length) return [];
  const ids = new Map((await ctx.db.query<{ id: string; key: string }>('select id, key from items where org_id = $1 and key = any($2::text[])', [r.kind.org_id, rows])).map((i) => [i.key, i.id]));
  return rows.flatMap((key) => (ids.has(key) ? [{ id: ids.get(key)!, key }] : []));
}

/** The buttons a kind's rules put on its items: each rule a press starts. */
export async function pressRules(db: Db, orgId: string, kind: Pick<KindRow, 'id' | 'definition'>): Promise<{ readonly id: string; readonly words: string; readonly name: string }[]> {
  if (!(kind.definition.rules ?? []).some((r) => 'press' in r.when && !r.off)) return [];
  return (await live(db, orgId, 'press', kind.id)).flatMap((r) => ('press' in r.rule.when ? [{ id: r.rule.id, words: r.rule.when.press, name: r.rule.name }] : []));
}

/** Runs a rule a person pressed on an item, and answers what it did, or why it could not. */
export async function pressRule(ctx: AppContext, p: Principal, ref: string, ruleId: string, key: string | undefined): Promise<{ readonly key: string; readonly acts: number; readonly line: string }> {
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const r = (await live(ctx.db, p.orgId, 'press', f.kind.id)).find((x) => x.rule.id === ruleId);
  if (!r) throw new HttpError(404, `${f.kind.name} has no rule ${ruleId} a press starts`);
  const out = await runRule(ctx, { ...r, cause: { press: key ?? randomId() }, item: { id: f.item.id, key: f.item.key }, by: p.userId });
  // A press refused on one item is that person's news, never a rule that is failing.
  if (out.error) throw new HttpError(409, `"${r.rule.name}" stopped after ${out.acts} act${out.acts === 1 ? '' : 's'}: ${out.error}`);
  if (out.held === false) throw new HttpError(409, `"${r.rule.name}" does not run on ${f.item.key} now: it needs ${[...(r.rule.if ? [`the item to match ${r.rule.if}`] : []), ...(r.rule.parts ? [`every part to match ${r.rule.parts}`] : [])].join(', and ')}`);
  await tally(ctx, r, [out]);
  return { key: f.item.key, acts: out.acts, line: out.acts ? `${f.item.key}: "${r.rule.name}" made ${out.acts} act${out.acts === 1 ? '' : 's'}` : `${f.item.key}: "${r.rule.name}" had nothing to change` };
}

/** Turns a stopped rule on again: it runs on what happens from now. */
export async function restartRule(db: Db, kindId: string, ruleId: string): Promise<boolean> {
  return (await db.query('update kind_rules set stopped_at = null, failures = 0, last_error = null, changed_at = now() where kind_id = $1 and rule_id = $2 and stopped_at is not null returning rule_id', [kindId, ruleId])).length > 0;
}

/** Takes away the runs past their days. */
export async function pruneRuns(db: Db): Promise<void> {
  await db.query(`delete from rule_runs where at < now() - interval '${RULE_RUN_DAYS} days'`);
}
