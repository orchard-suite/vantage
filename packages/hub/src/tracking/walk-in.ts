/**
 * A walk-in is an order of its own (VAN-3172 points 3 to 5). A session
 * that claims work outside any order opens one: one goal, the item it
 * claimed, given by the person the session acts for, marked `walk-in`.
 * A program's steering may set `walkins`, the most walk-in orders it runs
 * at once, counted apart from `cap`. A walk-in past it waits: its order is
 * filed held, with the reason, and the claim says why. The order's owner
 * lets it through by moving it on, and its history keeps who did.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { limitsOf, seatsOf, steeringOf, treeOf, type Tree } from '../steering/rules.ts';
import type { Found } from './access.ts';
import { fileOrder } from './order-file.ts';
import { fromLabel } from './order.ts';
import { append, HUB, stateById } from './store.ts';
import { itemTransaction } from './feed.ts';
import { kindById, rootOf } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { claimedBy, link } from './write.ts';

/** The label that marks an order a walk-in, and its value. */
export const WALK_IN = 'walk_in';
const YES = 'yes';
/** The order's held state, where a walk-in past its limit waits. */
export const HELD = 'held';

/** Kinds whose items are no builder's work: claiming one opens no order. */
const NOT_BUILT = new Set(['order', 'task', 'goal', 'milestone', 'insight', 'proposal', 'risk']);

/** An item (aliased `i`) is a goal of an order open or held: itself, or an item above it. */
const ORDERED = `with recursive up(id, parent_id) as (
    select i.id, i.parent_id from items i where i.id = $1
    union all select p.id, p.parent_id from items p join up on p.id = up.parent_id)
  select o.key, o.state, o.class from up join item_links l on l.target = up.id and l.rel = 'waits-on' join items o on o.id = l.item_id join item_kinds k on k.id = o.kind_id
   where coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'order' and (o.class = 'in-progress' or (o.class = 'not-started' and o.state = '${HELD}'))
   order by o.class = 'in-progress' desc, o.created_at desc limit 1`;

/** What a claim is, for the walk-in rule: in an order already, a walk-in within its limit, or one that waits. */
export type WalkIn = { readonly kind: 'ordered' } | { readonly kind: 'open'; readonly scope: string | null; readonly order?: string } | { readonly kind: 'held'; readonly order?: string; readonly why: string; readonly scope: string | null };

/** The program over a scope that steering seats it in, and the walk-in limit that program keeps. */
async function limitOver(db: Db, orgId: string, scope: string | null): Promise<{ readonly program: string; readonly limit: number; readonly tree: Tree } | undefined> {
  if (!scope) return undefined;
  const steering = await steeringOf(db, orgId);
  if (!steering.size) return undefined;
  const tree = await treeOf(db, orgId);
  for (const s of seatsOf(scope, tree, steering)) {
    if (s.program === undefined) continue;
    const limit = limitsOf(steering.get(s.dept)!.rules, s.program).walkins;
    if (limit !== undefined) return { program: s.program, limit, tree };
  }
  return undefined;
}

/** Whether a scope sits at or under another. */
function under(tree: Tree, scope: string | null, root: string): boolean {
  const seen = new Set<string>();
  for (let at: string | null | undefined = scope; at && !seen.has(at); at = tree.parents.get(at)) {
    if (at === root) return true;
    seen.add(at);
  }
  return false;
}

/** The walk-in orders running now under a program, by key and title. */
export async function runningWalkIns(db: Db, orgId: string, program: string, tree: Tree): Promise<{ key: string; title: string }[]> {
  const rows = await db.query<{ key: string; title: string; scope: string | null }>(
    `select o.key, o.title, coalesce(o.scope, (select w.scope from workspaces w where w.id = o.workspace_id)) as scope
       from items o join item_kinds k on k.id = o.kind_id
      where o.org_id = $1 and o.class = 'in-progress' and coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'order' and o.labels ->> '${WALK_IN}' = '${YES}'
      order by o.created_at`,
    [orgId],
  );
  return rows.filter((r) => under(tree, r.scope, program)).map((r) => ({ key: r.key, title: r.title }));
}

/**
 * What the walk-in rule makes of a claim, read before it lands. Only an
 * agent's session that takes work it does not hold, outside any order and
 * with no hand-out, is a walk-in; one past its program's limit waits.
 */
export async function walkInOf(ctx: AppContext, p: Principal, f: Found, handedOut: boolean): Promise<WalkIn> {
  const s = f.item;
  const root = rootOf(f.kind.definition);
  if (!p.agent || !p.run || handedOut || (root !== undefined && NOT_BUILT.has(root))) return { kind: 'ordered' };
  if (s.claim && claimedBy(s.claim, p)) return { kind: 'ordered' };
  const ordered = await maybe<{ key: string; state: string; class: string }>(ctx.db, ORDERED, [s.id]);
  const scope = s.scope ?? (await maybe<{ scope: string | null }>(ctx.db, 'select scope from workspaces where id = $1', [s.workspaceId]))?.scope ?? null;
  if (ordered?.class === 'in-progress') return { kind: 'ordered' };
  // A session walks in once: its next item outside any order joins the walk-in order it opened, open or held.
  const own = await maybe<{ key: string; class: string }>(ctx.db, `select o.key, o.class from items o where o.org_id = $1 and o.labels ->> 'from' = $2 and o.labels ->> '${WALK_IN}' = '${YES}' and (o.class = 'in-progress' or (o.class = 'not-started' and o.state = '${HELD}')) order by o.created_at desc limit 1`, [p.orgId, fromLabel(p)]);
  if (own?.class === 'in-progress') return { kind: 'open', scope, order: own.key };
  if (own) return { kind: 'held', order: own.key, why: `its walk-in order ${own.key} is held until its owner lets it through`, scope };
  const over = await limitOver(ctx.db, p.orgId, scope);
  const running = over ? await runningWalkIns(ctx.db, p.orgId, over.program, over.tree) : [];
  if (!over || running.length < over.limit) {
    // A held walk-in whose program has room again still waits for its owner to let it through.
    if (ordered) return { kind: 'held', order: ordered.key, why: `its walk-in order ${ordered.key} is held until its owner lets it through`, scope };
    return { kind: 'open', scope };
  }
  const names = running.map((r) => `${r.key} (${r.title})`).join(', ');
  const why = `${over.program} runs ${over.limit} walk-in${over.limit === 1 ? '' : 's'} at once${names ? `, and ${names} ${running.length === 1 ? 'is' : 'are'} running` : ''}`;
  return { kind: 'held', ...(ordered ? { order: ordered.key } : {}), why, scope };
}

/** Files the walk-in order for a claim: open, or held with why. Answers its key. Sent twice with one key, it lands once. */
export async function fileWalkIn(ctx: AppContext, p: Principal, f: Found, w: Exclude<WalkIn, { kind: 'ordered' }>, key: string): Promise<string> {
  const s = f.item;
  // The hub writes it for the person the session acts for: the order is theirs, and none of its events is the run's work (its spend, its items).
  // It keeps the run as where it was written (its `from`), while a person's act names no run.
  const giver: Principal = { userId: p.userId, orgId: p.orgId, subject: p.subject, ...(p.system ? { system: p.system } : {}), teamIds: p.teamIds, surface: 'system', via: 'none', ...(p.run ? { run: p.run } : {}) };
  const labels = { [WALK_IN]: YES };
  const order = w.kind === 'open' && w.order ? w.order : await fileOrder(ctx, giver, s.workspaceId, { title: `Walk-in: ${s.title}`, scope: w.scope, body: `${p.agent?.label ?? 'A session'} took ${s.key} outside any order.`, labels }, `${key}:walk-in`);
  await link(ctx, giver, order, { rel: 'waits-on', target: s.key }, `${key}:walk-in-goal`);
  if (w.kind === 'held' && !w.order) await hold(ctx, p.orgId, order, w.why);
  ctx.log.info('order.walk-in', { order, item: s.key, run: p.run ?? null, held: w.kind === 'held' });
  return order;
}

/** Moves a walk-in order to held, as the hub, with why. */
async function hold(ctx: AppContext, orgId: string, key: string, why: string): Promise<void> {
  const row = await maybe<{ id: string }>(ctx.db, 'select id from items where org_id = $1 and key = $2', [orgId, key]);
  if (row) await moveOpen(ctx, orgId, row.id, HELD, `Held: ${why}.`);
}

/** The order's state for a walk-in whose session left it. */
const STOPPED = 'stopped';

/**
 * Carries a walk-in order with goals still open (VAN-3172). A walk-in is
 * its session's own work, so the check never starts its goals; once nobody
 * holds any of them, its session has left it, and it stops, so it no
 * longer counts against the walk-in limit. A session that takes the work
 * again walks in anew.
 */
export async function carryWalkIn(ctx: AppContext, orgId: string, orderId: string, held: boolean): Promise<void> {
  if (!held) await moveOpen(ctx, orgId, orderId, STOPPED, 'Its session left its work open, so the walk-in stopped; a session that takes it again walks in anew.');
}

/** Whether an order is a walk-in. */
export const isWalkIn = (labels: Readonly<Record<string, unknown>>): boolean => labels[WALK_IN] === YES;

/** Moves a working order, as the hub, to a state its kind has, with a note. */
async function moveOpen(ctx: AppContext, orgId: string, id: string, to: string, note: string): Promise<void> {
  await itemTransaction(ctx.db, async (tx) => {
    const s = await stateById(tx, id, true);
    if (!s || s.state === to || s.class !== 'in-progress') return;
    const kind = await kindById(tx, s.kindId);
    const state = kind?.definition.states.find((x) => x.id === to);
    if (!kind || !state) return;
    const members = await membersOf(tx, orgId, kind.definition);
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: state.class, note }, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to}`, named: (x) => namedBy(kind.definition, x, members) });
  });
}

/** The refusal a held walk-in's claim answers. */
export function heldRefusal(itemKey: string, order: string | undefined, why: string): HttpError {
  const where = order ? `Its walk-in order ${order} is held; its owner lets it through there (let through)` : 'Its owner may raise the limit in steering';
  return new HttpError(409, `${itemKey} waits: ${why}. ${where}, and vantage_queue offers ${itemKey} again then`);
}
