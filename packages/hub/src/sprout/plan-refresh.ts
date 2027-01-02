/**
 * Refresh, on a plan (VAN-3211): its person has the plan read again
 * against what is true. The hub opens a conversation of theirs on the plan,
 * where their conversations run, so on their own machine the agent reads
 * the code as well as the hub. It speaks first, and it answers with one
 * proposal, which the plan's page draws as changes to tick
 * (web/plan-refresh.ts); the person's next words go to the same
 * conversation, and it revises that proposal. The hub puts the conversation
 * away once it has answered (tidy.ts), and those words bring it back. One
 * refresh of a plan stands at a time: a new one settles the one before and
 * withdraws its proposal.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { conflict, forbidden } from '../http.ts';
import { isMine } from '../web/library.ts';
import { workspaceSlug } from '../text/links.ts';
import { findItem, reachOf, visibleWhere } from '../tracking/access.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { isPlan, planName } from '../tracking/plans.ts';
import { openRefresh } from '../tracking/plan-refresh.ts';
import { standing, withdraw } from '../tracking/proposal-settle.ts';
import { selfStartDay } from '../tracking/plan-auto.ts';
import type { ItemState } from '../tracking/state.ts';
import { ownSaved } from '../tracking/saved-query.ts';
import { mapPlaces } from '../tracking/scope-map.ts';
import { viewOf } from '../web/orchestrate-page-model.ts';
import { viewRoom } from '../web/orchestrate-views.ts';
import type { Opening } from './about.ts';
import type { SproutChats } from './chats.ts';
import type { ConversationState } from './contract.ts';
import { planTexts, workAround } from './plan-texts.ts';
import { changePlace } from './list.ts';
import { mostNamed, repositoriesOf } from './run-repository.ts';
import { startConversation } from './start.ts';
import { enqueue, type Owner } from './store.ts';

/** The hub's own message that starts the read: the person pressed Refresh. */
export const PLAN_REFRESHED = 'Read this plan again.';

/** Why a plan that starts by itself is read: its day came, and its work sat since its person put it off. */
const cameDue = (key: string, days: number): string =>
  `The day ${key} starts came, and it starts by itself once it is read. Nobody pressed anything. Its work was put off ${days < 1 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`} and has sat since, so what it says may be out of date: look first at what changed in that time.`;

/** What opening the conversation did, and where its answer goes: facts, never how the read is done, which is the guide's. */
const facts = (key: string, proposals: string, waited: number | undefined): string =>
  [
    '## Where the answer goes',
    `${waited === undefined ? `The person pressed Refresh on ${key}.` : cameDue(key, waited)} Nothing moved. The plan and its work are locked until this conversation ends. The plan's page counts the items you are through with, by the line you say on each that starts with its key, and then draws the changes of the open proposal in ${proposals} whose block says \`refresh: { plan: ${key}, read: [...], causes: [...] }\`, each with a box to tick. They apply when the person presses Apply there. A plan that needs no change is marked checked today instead: its \`checked\` label, set to today.${waited === undefined ? '' : ' Then its work starts by itself, with nobody asked. With changes, what they touch waits for the person, and the rest starts.'}`,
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

/** What a conversation that reads a plan again starts with: the plan, its open work in order with each item's own words, the open work beside it, and where it is built. */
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
  const keys = rows.map((r) => r.key);
  const [texts, around, room] = await Promise.all([planTexts(ctx, p, keys), workAround(ctx, p, s.id), roomIn(ctx, p, s.labels['from'], rows.length)]);
  const goal = s.labels['goal'];
  const from = s.labels['from'];
  const checked = s.labels['checked'];
  const lines = [
    `# ${s.key}: ${s.title}`,
    `Link: ${href}`,
    `State: ${s.state}.`,
    ...(goal ? [`Its goal: ${String(goal)}`] : []),
    ...(from ? [`It was filled from \`${String(from)}\`.`] : []),
    ...(room ? [room] : []),
    checked ? `It was last checked on ${String(checked)}.` : 'Nobody has checked it yet.',
    '',
    `## Its open work, in its order (${rows.length})`,
    ...rows.map((r, i) => `${i + 1}. ${r.key}: ${r.title} (${[r.type ?? 'no type', r.state, ...(r.waits.length ? [`waits on ${r.waits.join(', ')}`] : [])].join(', ')})`),
    ...(where.size
      ? ['', '## Where that work is built', ...[...where].map(([repo, keys]) => `- ${repo}: ${keys.join(', ')}`), `The hub names ${main} to the place this conversation starts in, and a place that can starts it in a worktree of that repository. Nothing is built in this conversation.`]
      : []),
    '',
    '## What each item says',
    texts.text,
    ...(texts.unread.length ? ['', `Not handed over, for size. Read each one: ${texts.unread.join(', ')}.`] : []),
    '',
    '## Open work beside it that this plan does not hold',
    ...(around.lines.length ? around.lines : ['None is linked to it, under the same item, or on the same feature.']),
    ...(around.more > 0 ? [`and ${around.more} more, each with fewer ties to the plan.`] : []),
    '',
    facts(s.key, `\`${slug}/work/proposals\``, s.auto && selfStartDay(s) ? Math.max(0, Math.round((Date.now() - Date.parse(s.auto.at)) / 86_400_000)) : undefined),
  ];
  return { about: { href, title: `${s.key}: ${s.title}`, text: lines.join('\n') }, itemId: s.id };
}

/** What the view a plan was filled from still has for it, in a line; none for a plan filled another way. */
async function roomIn(ctx: AppContext, p: Principal, from: unknown, held: number): Promise<string | undefined> {
  if (typeof from !== 'string' || !viewOf(from)) return undefined;
  const mine = (await accessibleWorkspaces(ctx.db, p)).find((w) => isMine(w, p.userId));
  if (!mine) return undefined;
  const { places } = await mapPlaces(ctx, p, mine.slug, 'mine');
  const room = await viewRoom(ctx, p, await ownSaved(ctx, p), from, [...new Set(places.flatMap((x) => x.workspaces))], held);
  if (!room) return undefined;
  const took = `The view ${room.name} gives a plan at most ${room.limit} of its items at once.`;
  return room.keys.length ? `${took} It has ${room.keys.length} more this plan has room for: ${room.keys.join(', ')}.` : `${took} This plan has no room for its next ones; they are the next plan's.`;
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

/** A plan's read stands until its person puts it away: the hub takes one that gave its answer off their list, and it still is the read. */
const STANDS = "(c.settled_at is null or c.settled_why = 'finished')";

/** The newest conversation reading each plan that stands, whose plan was not checked since it was last spoken in. */
export async function readingsOf(db: Db, orgId: string, planIds: readonly string[]): Promise<Map<string, Reading>> {
  if (!planIds.length) return new Map();
  const rows = await db.query<{ id: string; item_id: string; user_id: string; state: ConversationState; since: Date }>(
    `select distinct on (c.item_id) c.id, c.item_id, c.user_id, coalesce(c.sent_at, c.created_at) as since,
            case when exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state = 'queued') then 'working' else c.state end as state
       from sprout_conversations c
      where c.org_id = $1 and c.item_id = any($2::text[]) and c.works = 'refresh' and ${STANDS}
        and not exists (select 1 from item_events e where e.item_id = c.item_id and e.type = 'changed' and e.data -> 'labels' ? 'checked' and e.at > coalesce(c.sent_at, c.created_at))
      order by c.item_id, c.created_at desc`,
    [orgId, [...planIds]],
  );
  return new Map(rows.map((r) => [r.item_id, { id: r.id, planId: r.item_id, userId: r.user_id, state: r.state, since: r.since }]));
}

/** The caller's own reading of the plan, if one stands. */
const mine = (db: Db, o: Owner, planId: string): Promise<{ id: string; state: ConversationState; away: boolean } | undefined> =>
  maybe<{ id: string; state: ConversationState; away: boolean }>(
    db,
    `select c.id, c.state, c.settled_at is not null as away from sprout_conversations c where c.org_id = $1 and c.user_id = $2 and c.item_id = $3 and c.works = 'refresh' and ${STANDS} order by c.created_at desc limit 1`,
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

/** Withdraws the changes the last read of a plan left unanswered, which a read that starts over takes the place of. */
async function dropOld(ctx: AppContext, orgId: string, planKey: string): Promise<void> {
  const old = await openRefresh(ctx.db, orgId, planKey);
  if (!old) return;
  await itemTransaction(ctx.db, async (tx) => {
    const at = await standing(tx, old.id, true);
    if (at) await withdraw(tx, at, `${planKey} is read again`);
  });
}

/**
 * Has a plan whose day came read again, for the person on whose word it
 * starts by itself (plan-auto.ts). Their last read of it, which is at rest,
 * is put away, and what it proposed with it.
 */
export async function readForItsDay(ctx: AppContext, p: Principal, plan: Pick<ItemState, 'id' | 'key'>, says: string | undefined): Promise<void> {
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const held = await mine(ctx.db, o, plan.id);
  if (held && !held.away) await changePlace(ctx.db, o, held.id, { settled: true });
  await dropOld(ctx, p.orgId, plan.key);
  await startConversation(ctx, p, o, { about: { item: plan.key, refresh: true }, ...(says ? { says } : {}) });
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
  if (held && !held.away) {
    await chats.control(held.id, { kind: 'stop' });
    await changePlace(ctx.db, o, held.id, { settled: true });
  }
  // One told what to change keeps the last one's changes until it writes its own.
  if (!says) await dropOld(ctx, p.orgId, f.item.key);
  const { row } = await startConversation(ctx, p, o, { about: { item: f.item.key, refresh: true }, ...(says ? { says } : {}) });
  return { conversation: row.id };
}
