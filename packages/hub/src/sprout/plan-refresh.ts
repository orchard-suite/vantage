/**
 * Refresh, on a plan (VAN-3211): its person has the plan read again
 * against what is true. The hub opens a conversation of theirs on the plan,
 * where their conversations run, so on their own machine the agent reads
 * the code as well as the hub. It speaks first, and it answers with one
 * proposal, which the plan's page draws as changes to tick
 * (web/plan-refresh.ts); the person's next words go to the same
 * conversation, and it revises that proposal. One refresh of a plan stands
 * at a time: a new one settles the one before and withdraws its proposal.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { conflict, forbidden } from '../http.ts';
import { workspaceSlug } from '../text/links.ts';
import { findItem, reachOf, visibleWhere } from '../tracking/access.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { isPlan, planName } from '../tracking/plans.ts';
import { openRefresh } from '../tracking/plan-refresh.ts';
import { standing, withdraw } from '../tracking/proposal-settle.ts';
import type { Opening } from './about.ts';
import type { SproutChats } from './chats.ts';
import type { ConversationState } from './contract.ts';
import { changePlace } from './list.ts';
import { mostNamed, repositoriesOf } from './run-repository.ts';
import { startConversation } from './start.ts';
import { enqueue, ownConversation, type Owner } from './store.ts';

/** The hub's own message that starts the read: the person pressed Refresh. */
export const PLAN_REFRESHED = 'Read this plan again.';

/** What opening the conversation did, and where its answer goes: facts, never how the read is done, which is the guide's. */
const facts = (key: string, proposals: string): string =>
  [
    '## Where the answer goes',
    `The person pressed Refresh on ${key}. Nothing moved. The plan's page shows how many of its items you have read, and then the changes of the open proposal in ${proposals} whose block says \`refresh: { plan: ${key}, read: [...] }\`, each with a box to tick. They apply when the person presses Apply there. A plan that needs no change is marked checked today instead: its \`checked\` label, set to today.`,
    "The guide's topic on how a plan is read again: guide#refreshing-a-plan.",
  ].join('\n');

interface OpenRow {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly type: string | null;
  readonly feature: string | null;
  readonly workspaceId: string;
  readonly waits: string[];
}

/** What a conversation that reads a plan again starts with: the plan, its open work in order, and where that work is built. */
export async function aboutPlan(ctx: AppContext, p: Principal, key: string): Promise<Opening> {
  const f = await findItem(ctx, p, key);
  const s = f.item;
  const slug = await workspaceSlug(ctx, s.workspaceId);
  const href = `/w/${encodeURIComponent(slug)}/work/${encodeURIComponent(s.key)}`;
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<OpenRow>(
    `select i.key, i.title, i.state, i.labels ->> 'type' as type, i.labels ->> 'feature' as feature, i.workspace_id as "workspaceId",
            coalesce((select array_agg(o.key order by o.key) from item_links l join items o on o.id = l.target where l.item_id = i.id and l.rel = 'waits-on' and o.class not in ('done', 'parked')), '{}') as waits
       from items i where i.org_id = $1 and i.plan_id = $2 and i.class not in ('done', 'parked') and ${vis.sql} order by i.plan_rank collate "C", i.key`,
    [p.orgId, s.id, ...vis.params],
  );
  const built = await repositoriesOf(ctx, ctx.dbRead, p.orgId, rows);
  const where = new Map<string, string[]>();
  rows.forEach((r, i) => built[i] && where.set(built[i], [...(where.get(built[i]) ?? []), r.key]));
  const main = mostNamed(built);
  const goal = s.labels['goal'];
  const from = s.labels['from'];
  const lines = [
    `# ${s.key}: ${s.title}`,
    `Link: ${href}`,
    `State: ${s.state}.`,
    ...(goal ? [`Its goal: ${String(goal)}`] : []),
    ...(from ? [`It was filled from \`${String(from)}\`.`] : []),
    '',
    `## Its open work, in its order (${rows.length})`,
    ...rows.map((r, i) => `${i + 1}. ${r.key}: ${r.title} (${[r.type ?? 'no type', r.state, ...(r.waits.length ? [`waits on ${r.waits.join(', ')}`] : [])].join(', ')})`),
    ...(where.size
      ? ['', '## Where that work is built', ...[...where].map(([repo, keys]) => `- ${repo}: ${keys.join(', ')}`), `The hub names ${main} to the place this conversation starts in, and a place that can starts it in a worktree of that repository. Nothing is built in this conversation.`]
      : []),
    '',
    facts(s.key, `\`${slug}/work/proposals\``),
  ];
  return { about: { href, title: `${s.key}: ${s.title}`, text: lines.join('\n') }, itemId: s.id };
}

/** A conversation that reads a plan again, as the plan's page and its line on the list read it. */
export interface Reading {
  readonly id: string;
  readonly planId: string;
  readonly userId: string;
  readonly state: ConversationState;
  /** When its person, or Refresh, last spoke in it. */
  readonly since: Date;
}

/** The newest conversation reading each plan that its person has not settled, whose plan was not checked since it was last spoken in. */
export async function readingsOf(db: Db, orgId: string, planIds: readonly string[]): Promise<Map<string, Reading>> {
  if (!planIds.length) return new Map();
  const rows = await db.query<{ id: string; item_id: string; user_id: string; state: ConversationState; since: Date }>(
    `select distinct on (c.item_id) c.id, c.item_id, c.user_id, coalesce(c.sent_at, c.created_at) as since,
            case when exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state = 'queued') then 'working' else c.state end as state
       from sprout_conversations c
      where c.org_id = $1 and c.item_id = any($2::text[]) and c.works = 'refresh' and c.settled_at is null
        and not exists (select 1 from item_events e where e.item_id = c.item_id and e.type = 'changed' and e.data -> 'labels' ? 'checked' and e.at > coalesce(c.sent_at, c.created_at))
      order by c.item_id, c.created_at desc`,
    [orgId, [...planIds]],
  );
  return new Map(rows.map((r) => [r.item_id, { id: r.id, planId: r.item_id, userId: r.user_id, state: r.state, since: r.since }]));
}

/**
 * How many of these items a reading has opened since it was last spoken in:
 * by the keys its tools were given, and by the items its tools answered, as
 * a read heads each one (`=== SHOP-12  version`). A machine may tell of a
 * call before it knows what the call was given, so the answer counts too.
 */
export async function readSoFar(db: Db, r: Pick<Reading, 'id'>, keys: readonly string[]): Promise<number> {
  const rows = await db.query<{ named: string | null }>(
    `select case e.body ->> 'kind' when 'tool.started' then e.body ->> 'input'
              else (select string_agg(m[1], ' ') from regexp_matches(e.body ->> 'output', '=== ([A-Z][A-Z0-9]*-[0-9]+)', 'g') m) end as named
       from sprout_events e
      where e.conversation_id = $1 and e.body ->> 'kind' in ('tool.started', 'tool.ended')
        and e.seq > coalesce((select max(s.seq) from sprout_events s where s.conversation_id = $1 and s.body ->> 'kind' = 'sent'), 0)`,
    [r.id],
  );
  const named = new Set(rows.flatMap((x) => (x.named ?? '').toUpperCase().match(/[A-Z][A-Z0-9]*-\d+/g) ?? []));
  return keys.filter((k) => named.has(k)).length;
}

/** The caller's own reading of the plan, if one stands. */
const mine = (db: Db, o: Owner, planId: string): Promise<{ id: string; state: ConversationState } | undefined> =>
  maybe<{ id: string; state: ConversationState }>(
    db,
    "select id, state from sprout_conversations where org_id = $1 and user_id = $2 and item_id = $3 and works = 'refresh' and settled_at is null order by created_at desc limit 1",
    [o.orgId, o.userId, planId],
  );

/** The plan, once the caller may have it read again: one they write, with open work. */
async function readable(ctx: AppContext, p: Principal, key: string) {
  const f = await findItem(ctx, p, key);
  if (!isPlan(f.kind.definition)) throw conflict(`${f.item.key} is not a plan`);
  if (f.caller.role !== 'author' || f.locked) throw forbidden(`${planName(f.item)} is read only here`);
  if (f.item.class === 'done' || f.item.class === 'parked') throw conflict(`${planName(f.item)} is finished; there is nothing left to check`);
  if (!(await maybe(ctx.db, "select 1 as x from items where plan_id = $1 and class not in ('done', 'parked') limit 1", [f.item.id]))) throw conflict(`${planName(f.item)} has no open work to check`);
  return f;
}

/** Puts the caller's reading of a plan away, stopping it first. */
async function putAway(ctx: AppContext, chats: SproutChats, o: Owner, id: string): Promise<void> {
  await chats.control(id, { kind: 'stop' });
  await changePlace(ctx.db, o, id, { settled: true });
}

/**
 * Has a plan read again. With `says`, the person tells the read that
 * stands what to change, in its own conversation. Pressed again while one
 * works, it answers that one.
 */
export async function refreshPlan(ctx: AppContext, chats: SproutChats, p: Principal, key: string, says: string | undefined): Promise<{ readonly conversation: string }> {
  const f = await readable(ctx, p, key);
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const held = await mine(ctx.db, o, f.item.id);
  if (held && says && held.state !== 'failed') {
    await enqueue(ctx.db, held.id, says);
    await chats.wake(held.id);
    return { conversation: held.id };
  }
  if (held?.state === 'working' && !says) return { conversation: held.id };
  if (held) await putAway(ctx, chats, o, held.id);
  // A read that starts over takes the place of the changes the last one left unanswered; one told what to change keeps them until it writes its own.
  if (!says) {
    const old = await openRefresh(ctx.db, p.orgId, f.item.key);
    if (old) {
      await itemTransaction(ctx.db, async (tx) => {
        const at = await standing(tx, old.id, true);
        if (at) await withdraw(tx, at, `${f.item.key} is read again`);
      });
    }
  }
  const { row } = await startConversation(ctx, p, o, { about: { item: f.item.key, refresh: true }, ...(says ? { says } : {}) });
  return { conversation: row.id };
}

/** Stops the caller's reading of a plan and puts it away; what it proposed before stands. */
export async function stopRefresh(ctx: AppContext, chats: SproutChats, p: Principal, key: string): Promise<void> {
  const f = await findItem(ctx, p, key);
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const held = await mine(ctx.db, o, f.item.id);
  if (held) await putAway(ctx, chats, o, (await ownConversation(ctx.db, o, held.id)).id);
}
