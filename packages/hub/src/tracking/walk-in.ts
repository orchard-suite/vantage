/**
 * A walk-in is a go a session's own claim gives (VAN-3172 points 3 to 5).
 * A session that claims work no go holds gives the one item it claimed a
 * go, as the person the session acts for, marked walk-in: its session
 * works it, and the check never starts it. A program's steering may set
 * `walkins`, the most sessions it runs walk-ins for at once, counted apart
 * from `cap`. A walk-in past it waits: its go is held, with the reason, and
 * the claim says why. The item's owner lets it through by pressing Start
 * on it, which gives it a go of their own, and its history keeps who did.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { limitsOf, seatsOf, steeringOf, treeOf, type Tree } from '../steering/rules.ts';
import type { Found } from './access.ts';
import { fromLabel, goesHolding, NOT_BUILDERS } from './go.ts';
import { giveGo, keepGo } from './go-give.ts';
import { HUB } from './store.ts';
import { itemTransaction } from './feed.ts';
import { rootOf } from './kinds.ts';
import { claimedBy } from './fence.ts';
import { workspaceById } from '../workspace-by-id.ts';
import type { ItemState } from './state.ts';

/** What a walk-in past its limit keeps as what holds its go. */
export const WALKINS = 'walkins';

/** What a claim is, for the walk-in rule: work a go holds already, a walk-in within its limit, or one that waits. */
export type WalkIn = { readonly kind: 'started' } | { readonly kind: 'open' } | { readonly kind: 'held'; readonly why: string };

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

/** The sessions that run walk-ins now under a program, each by the first item it walked in on. */
export async function runningWalkIns(db: Db, orgId: string, program: string, tree: Tree): Promise<{ key: string; title: string }[]> {
  const rows = await db.query<{ key: string; title: string; scope: string | null }>(
    `select distinct on (coalesce(g.go ->> 'from', g.id)) g.key, g.title, coalesce(g.scope, (select w.scope from workspaces w where w.id = g.workspace_id)) as scope
       from items g
      where g.org_id = $1 and g.class in ('not-started', 'in-progress') and coalesce((g.go ->> 'walkIn')::boolean, false) and not (g.go ? 'held')
      order by coalesce(g.go ->> 'from', g.id), g.go ->> 'at'`,
    [orgId],
  );
  return rows.filter((r) => under(tree, r.scope, program)).map((r) => ({ key: r.key, title: r.title }));
}

/** Kinds whose items are no builder's work: claiming one gives no go. */
const NOT_BUILT = new Set<string>(NOT_BUILDERS);

/**
 * What the walk-in rule makes of a claim, read before it lands. Only an
 * agent's session that takes work it does not hold, that no go holds, and
 * with no `handout`, is a walk-in; one past its program's limit waits.
 */
export async function walkInOf(ctx: AppContext, p: Principal, f: Found, handedOut: boolean): Promise<WalkIn> {
  const s = f.item;
  const root = rootOf(f.kind.definition);
  if (!p.agent || !p.run || handedOut || (root !== undefined && NOT_BUILT.has(root))) return { kind: 'started' };
  if (s.claim && claimedBy(s.claim, p)) return { kind: 'started' };
  if (s.go?.walkIn && s.go.held) return { kind: 'held', why: 'its walk-in waits until its owner lets it through' };
  if (s.go?.walkIn) return { kind: 'open' };
  if (await maybe(ctx.db, `select 1 as x from ${goesHolding('$1')} h`, [s.id])) return { kind: 'started' };
  // A session walks in once: its next item no go holds joins its walk-in, open or held.
  const own = await maybe<{ held: boolean }>(ctx.db, `select g.go ? 'held' as held from items g where g.org_id = $1 and g.go ->> 'from' = $2 and coalesce((g.go ->> 'walkIn')::boolean, false) and g.class in ('not-started', 'in-progress') order by g.go ->> 'at' desc limit 1`, [p.orgId, fromLabel(p)]);
  if (own) return own.held ? { kind: 'held', why: 'its walk-in waits until its owner lets it through' } : { kind: 'open' };
  const scope = s.scope ?? (await workspaceById(ctx.db, s.workspaceId))?.scope ?? null;
  const over = await limitOver(ctx.db, p.orgId, scope);
  const running = over ? await runningWalkIns(ctx.db, p.orgId, over.program, over.tree) : [];
  if (!over || running.length < over.limit) return { kind: 'open' };
  const names = running.map((r) => `${r.key} (${r.title})`).join(', ');
  return { kind: 'held', why: `${over.program} runs ${over.limit} walk-in${over.limit === 1 ? '' : 's'} at once${names ? `, and ${names} ${running.length === 1 ? 'is' : 'are'} running` : ''}` };
}

/** Gives the claimed item its walk-in go, as the person the session acts for, from the session: open, or held with why. */
export async function giveWalkIn(ctx: AppContext, p: Principal, f: Found, w: Exclude<WalkIn, { kind: 'started' }>): Promise<void> {
  const from = fromLabel(p);
  await itemTransaction(ctx.db, async (tx) => {
    if (!f.item.go?.walkIn) await giveGo(tx, p.orgId, f.item.id, { by: p.userId, ...(from ? { from } : {}), walkIn: true }, HUB);
    if (w.kind === 'held') await keepGo(tx, p.orgId, f.item.id, { held: WALKINS }, HUB);
  });
  ctx.log.info('go.walk-in', { item: f.item.key, run: p.run ?? null, held: w.kind === 'held' });
}

/** Gives an item a commit claimed for a session its walk-in go, in the claim's transaction; undefined when a go holds it already or no builder takes its kind. The work is made, so no limit holds it. */
export async function walkInFor(tx: Db, orgId: string, s: ItemState, at: { readonly run: string; readonly userId: string; readonly agentId: string | null }, root: string | undefined): Promise<ItemState | undefined> {
  if (!at.agentId || (root !== undefined && NOT_BUILT.has(root))) return undefined;
  if (await maybe(tx, `select 1 as x from ${goesHolding('$1')} h`, [s.id])) return undefined;
  const from = fromLabel({ run: at.run });
  return giveGo(tx, orgId, s.id, { by: at.userId, ...(from ? { from } : {}), walkIn: true }, HUB);
}

/** The refusal a held walk-in's claim answers. */
export function heldRefusal(itemKey: string, why: string): HttpError {
  return new HttpError(409, `${itemKey} waits: ${why}. Its owner lets it through by pressing Start on it, or raises the limit in steering, and vantage_queue offers ${itemKey} again then`);
}
