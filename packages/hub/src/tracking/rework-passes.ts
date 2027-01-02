/**
 * The passes that work many items out again at once: after a landing, a
 * connector run, a changed lifecycle, a release, and each night. Each item
 * takes a transaction of its own (VAN-3120).
 */
import type { AppContext } from '../context.ts';
import { inService } from '../in-service.ts';
import { commitPrefix } from './commit-target.ts';
import { itemTransaction } from './feed.ts';
import type { Appended } from './notify-items.ts';
import { queueFollowUps } from './target-queue.ts';
import { boxDependents, rework, tellReworked } from './worked.ts';

/**
 * Works out these items again, each in a transaction of its own, and tells
 * the people each move names once it commits. A space or a kind holds
 * thousands of items: in one transaction it would keep every one locked,
 * and every other save waiting, until the last was done (VAN-3120).
 */
async function reworkEach(ctx: AppContext, orgId: string, itemIds: readonly string[]): Promise<string[]> {
  const moved = new Set<string>();
  for (const id of new Set(itemIds)) {
    const told: Appended[] = [];
    const keys = await itemTransaction(ctx.db, (tx) => {
      // A try the database gave up tells nobody.
      told.length = 0;
      return rework(tx, orgId, [id], told);
    });
    await tellReworked(ctx, told);
    for (const key of keys) moved.add(key);
  }
  return [...moved];
}

/** After a landing was verified: moves the worked items that hold one of its commits as proof. */
export async function reworkCommits(ctx: AppContext, orgId: string, repository: string, shas: readonly string[]): Promise<string[]> {
  return reworkEach(ctx, orgId, (await ctx.db.query<{ item_id: string }>("select distinct item_id from item_links where rel = 'proof' and target like any($1::text[])", [shas.map((s) => `${commitPrefix(repository, s)}%`)])).map((r) => r.item_id));
}

/** After a connector run changed what a document's boxes saw: moves the worked items that name one of them as proof. */
export async function reworkDocument(ctx: AppContext, orgId: string, documentId: string): Promise<string[]> {
  return reworkEach(ctx, orgId, await boxDependents(ctx.db, documentId));
}

/** After a kind's lifecycle changed: every open item of the kind, worked out again under the moves it draws now. */
export async function reworkKind(ctx: AppContext, orgId: string, kindId: string): Promise<string[]> {
  const moved = await reworkEach(ctx, orgId, (await ctx.db.query<{ id: string }>("select id from items where kind_id = $1 and class in ('in-progress', 'not-started')", [kindId])).map((r) => r.id));
  // How its types follow up may have changed with it.
  await queueFollowUps(ctx.db, orgId);
  ctx.log.info('tracking.kind-reworked', { kind: kindId, moved: moved.length });
  return moved;
}

/** The nightly review's pass: every worked item in a workspace, worked out again from its proof. */
export async function reworkWorkspace(ctx: AppContext, orgId: string, workspaceId: string): Promise<string[]> {
  return reworkEach(ctx, orgId, (await ctx.db.query<{ id: string }>("select i.id from items i where i.workspace_id = $1 and i.class <> 'parked'", [workspaceId])).map((r) => r.id));
}

/**
 * Works out again, each in a transaction of its own, every item nobody is
 * on that is under way or has a landed commit (VAN-3136, VAN-3164). A
 * worker of a new release runs it once the shipped kinds reach the kinds
 * built on them, so an item a rule of an older release left under way, or
 * left not started with work landed, moves at once, not at the night's
 * review. Answers how many items moved.
 */
export async function reworkUnheld(ctx: AppContext): Promise<number> {
  const landed = "exists (select 1 from item_links l where l.item_id = items.id and l.rel = 'proof' and l.target like 'commit:%')";
  const rows = await ctx.db.query<{ id: string; org_id: string }>(`select id, org_id from items where (class = 'in-progress' or (class = 'not-started' and ${landed})) and holders = '[]'::jsonb and (claim_until is null or claim_until <= now()) and ${inService('items.workspace_id')} and not exists (select 1 from workspace_mirrors m where m.workspace_id = items.workspace_id and m.live) order by org_id, key`);
  let moved = 0;
  for (const r of rows) moved += (await reworkEach(ctx, r.org_id, [r.id])).length;
  ctx.log.info('tracking.unheld-reworked', { items: rows.length, moved });
  return moved;
}

/** After a connector run: moves the worked items that name one of its tickets as proof. */
export async function reworkSource(ctx: AppContext, orgId: string, sourceId: string): Promise<string[]> {
  return reworkEach(ctx, orgId, (await ctx.db.query<{ item_id: string }>("select item_id from item_links where rel = 'proof' and target like $1", [`ticket:${sourceId}:%`])).map((r) => r.item_id));
}
