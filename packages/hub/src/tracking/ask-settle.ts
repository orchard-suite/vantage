/**
 * The pass that brings every Inbox in line with what may wait on a person
 * (ask-rules.ts). It reads the turn of every open item nobody works now,
 * the way the Inbox reads it, and for each card a rule refuses:
 *
 * - a rule that settles by a write makes it as the hub: started work goes
 *   to its owner's agents, and an agent's proposal to file, size, or place
 *   work is applied and closed;
 * - an open proposal with nothing left to accept is withdrawn, whoever
 *   filed it (proposal-spent.ts);
 * - the person it waited on is told once, by an `unasked` event on the
 *   item: why it left their Inbox and how they go back. A card the rule
 *   took off with no write is told only when it stood before the rule's
 *   `since`, so work made after a rule was never a card and tells nothing.
 *
 * The worker reads the feed from a bookmark of its own (VAN-3123 point 7)
 * and settles only the items the feed moved since it and those beside
 * them (its parent, its parts, and what links to it either way), so work
 * an agent let go and a proposal it filed settle within a minute, and a
 * quiet hub reads nothing. It reads all it is behind as one set of items,
 * however far: a long stretch of the feed reaches the same items over and
 * over, so read a stretch at a time, a pass far behind would settle every
 * open item once for each stretch. The bookmark moves only once the pass
 * settled what it read, so it says how far the questions are settled,
 * and a worker stopped in a pass leaves it for the next to settle again.
 * The bookmark keeps the version of the rules it read by: a release that
 * changes a rule finds it moved, and the worker runs the pass whole, so a
 * release that changes none reads nothing. It runs whole once a day too,
 * the net under what the feed cannot name. A second run finds nothing to
 * do, so two workers that settle the same items at once tell no one
 * twice.
 */
import { createHash } from 'node:crypto';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { ASK_RULES, ruleById, proposalDoes, type AskRule } from './ask-rules.ts';
import { feedBound, itemTransaction, lockItems } from './feed.ts';
import { LINK_RELS } from './link-shape.ts';
import { membersOf, namedBy } from './gate.ts';
import { itemTurn } from './item-turn.ts';
import { classOf, kindById, rootOf, stateOf, type KindDef } from './kinds.ts';
import { parseProposal, readChanges, type Resolved } from './proposal.ts';
import { closeSpent } from './proposal-spent.ts';
import { eventsOf } from './proposal-accept.ts';
import { bodyOf } from './read.ts';
import type { ItemState, LabelValue } from './state.ts';
import { append, HUB, stateById, statesByIds } from './store.ts';
import { allAtOnce } from './turn-reads.ts';

/** The most items one batch reads the turns of. */
const BATCH = 400;

/** What one pass did, for each rule: cards it settled by a write, and cards it told of. */
export type Settled = Record<string, { readonly acted: number; readonly told: number }>;

const named = (def: KindDef, members: Awaited<ReturnType<typeof membersOf>>) => (x: ItemState) => namedBy(def, x, members);

/** Tells the item's person once that a rule took its card off their Inbox, with what the hub did. Answers whether it wrote. */
async function tell(tx: Db, s: ItemState, def: KindDef, rule: AskRule, ask: string, did?: string): Promise<boolean> {
  const told = await tx.query<{ n: number }>("select count(*)::int as n from item_events where item_id = $1 and type = 'unasked' and data ->> 'rule' = $2 and data ->> 'since' = $3", [s.id, rule.id, rule.since]);
  if (!did && (told[0]?.n ?? 0) > 0) return false;
  const members = await membersOf(tx, s.orgId, def);
  await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'unasked', rule: rule.id, since: rule.since, ask, note: [did, rule.why, rule.back].filter(Boolean).join(' ') }, actor: HUB, key: undefined, answer: `${s.key}: taken off its person's Inbox (${rule.id})`, named: named(def, members) });
  return true;
}

/** Hands started work to its owner's agents, where it is no goal, nothing of it is open under it, and it is not theirs already. */
async function delegate(tx: Db, s: ItemState, def: KindDef): Promise<string | undefined> {
  if (rootOf(def) === 'goal' || s.delegate || s.owner?.kind !== 'user' || s.heldBack) return undefined;
  const parts = await tx.query<{ n: number }>("select count(*)::int as n from item_links l join items c on c.id = l.item_id where l.rel = 'part-of' and l.target = $1 and c.class not in ('done', 'parked')", [s.id]);
  if ((parts[0]?.n ?? 0) > 0) return undefined;
  const members = await membersOf(tx, s.orgId, def);
  await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'delegated', to: { agentId: null, userId: null, by: s.owner.id } }, actor: HUB, key: undefined, answer: `${s.key}: handed to its owner's agents`, named: named(def, members) });
  return 'The hub handed it to your agents.';
}

/** What an agent's proposal would apply, read before its transaction: each change that reads against the plan, and what is left out. */
interface Plan {
  readonly resolved: readonly Resolved[];
  readonly left: readonly string[];
}

/** Reads an agent's proposal as its owner would accept it, leaving out what no longer reads against the plan. */
async function planOf(ctx: AppContext, s: ItemState): Promise<Plan | undefined> {
  if (!s.owner || s.owner.kind !== 'user') return undefined;
  const p = await personPrincipal(ctx.db, s.owner.id);
  if (!p) return undefined;
  const body = await bodyOf(ctx, s);
  if (!proposalDoes(body)) return undefined;
  // A change that no longer reads against the plan (its item closed or gone) is left out, and the rest go on.
  const { resolved, gone } = await readChanges(ctx, p, parseProposal(body));
  return { resolved: resolved.filter((r) => r.target), left: [...gone.map((g) => g.id), ...resolved.filter((r) => !r.target).map((r) => r.change.id)].map((id) => `${id}, which no longer reads against the plan`) };
}

/** Applies a proposal's plan as the hub, change by change, and closes it. */
async function apply(tx: Db, s: ItemState, def: KindDef, plan: Plan): Promise<string | undefined> {
  const to = def.moves.find((m) => m.from === s.state && stateOf(def, m.to)?.class === 'done')?.to;
  if (!to) return undefined;
  const applied: string[] = [];
  const left = [...plan.left];
  await lockItems(tx, [s.id, ...plan.resolved.map((r) => r.target!.item.id)]);
  for (const r of plan.resolved) {
    const target = await stateById(tx, r.target!.item.id, true);
    if (!target || target.discarded) {
      left.push(`${r.change.id}, which no longer reads against the plan`);
      continue;
    }
    const tdef = r.target!.kind.definition;
    const members = await membersOf(tx, s.orgId, tdef);
    // A label set since it was proposed stands: the hub fills a value, never overrides one.
    if (r.change.do === 'label' && (target.labels[r.change.label] ?? null) !== null) {
      left.push(`${r.change.id}, since ${target.key} has its ${r.change.label} already`);
      continue;
    }
    const labels: Record<string, LabelValue> = { ...target.labels };
    const events = await eventsOf(tx, r, target, labels, members, s.id);
    let before = target;
    for (const e of events) before = await append(tx, { orgId: s.orgId, itemId: e.id, before, data: e.data, actor: HUB, key: undefined, answer: `${target.key}: changed as ${s.key} proposed`, proposal: s.id, named: e.named ?? named(tdef, members) });
    if (events.length) applied.push(r.change.id);
  }
  const now = (await stateById(tx, s.id, true))!;
  const members = await membersOf(tx, s.orgId, def);
  const did = `The hub applied ${applied.length ? applied.join(', ') : 'nothing'}${left.length ? `, and left out ${left.join('; ')}` : ''}.`;
  await append(tx, { orgId: s.orgId, itemId: s.id, before: now, data: { type: 'moved', from: now.state, to, class: classOf(def, to)!, note: did, accepted: applied }, actor: HUB, key: undefined, answer: `${s.key}: applied by the hub`, named: named(def, members) });
  return did;
}

/** Settles one card a rule refused, in its own transaction. Answers what it did. */
async function settleOne(ctx: AppContext, s0: ItemState, ruleId: string, ask: string): Promise<{ acted: boolean; told: boolean }> {
  const rule = ruleById(ruleId)!;
  const itemId = s0.id;
  // The plan reads through the hub's own pool, so it is read before the transaction holds a connection.
  const plan = rule.settle === 'apply' ? await planOf(ctx, s0) : undefined;
  return itemTransaction(ctx.db, async (tx) => {
    const s = await stateById(tx, itemId, true);
    const def = s ? (await kindById(tx, s.kindId))?.definition : undefined;
    if (!s || !def || s.discarded || s.class === 'done' || s.class === 'parked') return { acted: false, told: false };
    const did = rule.settle === 'delegate' ? await delegate(tx, s, def) : rule.settle === 'apply' && plan ? await apply(tx, s, def, plan) : undefined;
    // A card the rule took off with no write is told once, and only when it stood before the rule.
    if (!did && s.stateSince >= rule.since) return { acted: false, told: false };
    const fresh = did ? (await stateById(tx, s.id, true))! : s;
    return { acted: !!did, told: await tell(tx, fresh, def, rule, ask, did) };
  });
}

/**
 * Takes back from agents each open goal the hub handed them for a rule, of
 * those named or of every one: a goal goes on by the work toward it, and
 * an agent never picks one up. Answers how many it took back.
 */
async function takeBackGoals(ctx: AppContext, ids: readonly string[] | undefined): Promise<number> {
  const rows = await ctx.db.query<{ id: string }>(
    `select i.id from items i join item_kinds k on k.id = i.kind_id
      where i.class in ('not-started', 'in-progress') and i.delegated_by is not null and k.root = 'goal'${ids ? ' and i.id = any($1::text[])' : ''}
        and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'delegated' and e.actor_kind = 'system' and e.answer like '%handed to its owner''s agents')`,
    ids ? [ids] : [],
  );
  let n = 0;
  for (const { id } of rows) {
    await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, id, true);
      const def = s ? (await kindById(tx, s.kindId))?.definition : undefined;
      if (!s || !def || !s.delegate || rootOf(def) !== 'goal') return;
      const members = await membersOf(tx, s.orgId, def);
      await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'delegated', to: null }, actor: HUB, key: undefined, answer: `${s.key}: taken back from agents; a goal goes on by its work`, named: named(def, members) });
      n++;
    });
  }
  return n;
}

/** Runs the pass over every open item nobody works now. Answers, for each rule, what it settled and told. */
export async function settleAsks(ctx: AppContext): Promise<Settled> {
  return settleOpen(ctx, undefined);
}

/** The bookmark of the worker's pass: the feed position it has read to, and the version of the rules it settled by. */
export const ASKS_MARK = 'asks';

/** The pass's step that closes a proposal with nothing left to accept (VAN-3177). */
const SPENT = 'spent-proposals';

/** The rules as this release holds them: what each refuses and how it settles, as a number that moves when any of it does. */
export const RULES_VERSION = createHash('sha256')
  .update(JSON.stringify([...ASK_RULES.map((r) => [r.id, r.since, r.settle ?? null, String(r.refuses), String(r.instead)]), SPENT]))
  .digest()
  .readUInt32BE(0) >>> 1;

/** The items a stretch of the feed moved, and those beside them whose turn reads them. */
const BESIDE = `
  with t as (select distinct item_id as id from item_events where position > $1 and position <= $2)
  select id from t
  union select p.parent_id from items p join t on p.id = t.id where p.parent_id is not null
  union select c.id from items c join t on c.parent_id = t.id
  union select l.item_id from item_links l join t on l.target = t.id and l.rel = any($3::text[])
  union select l.target from item_links l join t on l.item_id = t.id`;

/**
 * The worker's pass: the items the feed moved since its bookmark, and
 * those beside them; or every open item, when the rules moved since the
 * bookmark was kept, or it is the first. It settles, then moves the
 * bookmark to the end of the feed it read; a bookmark another worker moved
 * meanwhile stays. Answers what it did, or nothing when nothing was new.
 */
export async function settleMoved(ctx: AppContext): Promise<Settled | undefined> {
  const db = ctx.db;
  const mark = (await db.query<{ position: string; version: number }>('select position, version from feed_bookmarks where name = $1', [ASKS_MARK]))[0];
  const bound = await feedBound(db);
  if (!mark || mark.version !== RULES_VERSION) {
    const settled = await settleAsks(ctx);
    await db.query(
      'insert into feed_bookmarks (name, position, version) values ($1, $2, $3) on conflict (name) do update set position = excluded.position, version = excluded.version where feed_bookmarks.version is distinct from excluded.version or feed_bookmarks.position < excluded.position',
      [ASKS_MARK, bound, RULES_VERSION],
    );
    return settled;
  }
  const from = Number(mark.position);
  if (bound <= from) return undefined;
  const ids = (await db.query<{ id: string }>(BESIDE, [from, bound, [...LINK_RELS]])).map((r) => r.id);
  const settled = await settleOpen(ctx, ids);
  await db.query('update feed_bookmarks set position = $2 where name = $1 and position < $2', [ASKS_MARK, bound]);
  return settled;
}

/** Settles the open items nobody works now, of those named or of every one. */
async function settleOpen(ctx: AppContext, ids: readonly string[] | undefined): Promise<Settled> {
  const out: Record<string, { acted: number; told: number }> = Object.fromEntries(ASK_RULES.map((r) => [r.id, { acted: 0, told: 0 }]));
  if (ids && !ids.length) return out;
  const back = await takeBackGoals(ctx, ids);
  if (back) out['goals-taken-back'] = { acted: back, told: 0 };
  const spent = await closeSpent(ctx, ids);
  if (spent) out[SPENT] = { acted: spent, told: 0 };
  const rows = await ctx.db.query<{ id: string }>(
    `select id from items where class in ('not-started', 'in-progress') and (claim_until is null or claim_until < now())${ids ? ' and id = any($1::text[])' : ''} order by org_id, id`,
    ids ? [ids] : [],
  );
  const kinds = new Map<string, KindDef | undefined>();
  for (let at = 0; at < rows.length; at += BATCH) {
    const states = await statesByIds(ctx.db, rows.slice(at, at + BATCH).map((r) => r.id));
    for (const org of new Set(states.map((s) => s.orgId))) {
      const here = states.filter((s) => s.orgId === org);
      const reads = await allAtOnce({ ...ctx, dbRead: ctx.db }, here);
      for (const s of here) {
        if (!kinds.has(s.kindId)) kinds.set(s.kindId, (await kindById(ctx.db, s.kindId))?.definition);
        const def = kinds.get(s.kindId);
        if (!def) continue;
        const { turn } = await itemTurn({ ...ctx, dbRead: ctx.db }, s, def, reads);
        if (!turn?.ruled) continue;
        const r = await settleOne(ctx, s, turn.ruled, turn.asked ?? turn.text);
        if (r.acted) out[turn.ruled]!.acted++;
        if (r.told) out[turn.ruled]!.told++;
      }
    }
  }
  return out;
}

/** The pass's answer in one line: each rule that did anything. */
export const settledText = (s: Settled): string =>
  Object.entries(s)
    .filter(([, v]) => v.acted || v.told)
    .map(([id, v]) => `${id} ${v.acted} settled, ${v.told} told`)
    .join('; ') || 'nothing';
