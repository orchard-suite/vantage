/**
 * Code shipped under a box (VAN-0007). Decisions are one way the ground
 * under approved work moves; code is the other. When a release carries a
 * commit that touched files a box's evidence ties name (VAN-3013), the
 * box and every box inside it moved, and work approved to add, change, or
 * retire it reads stale. Kept at ingest from the commits a git connector
 * reads, each with the items it names, so an item's own commits never
 * shake it. Ties, paths, and links: no model call.
 */
import type { Changes } from '@vantage/connectors';
import { loadModelFromText, pathMatches, type EvidenceTie, type Model } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { queueStalePass } from '../jobs/stale-queue.ts';

/** A release a verdict names, as a footing keeps it: `host/owner/name@tag`. */
export const releaseName = (repository: string, tag: string): string => `${repository}@${tag}`;

/** The box a tie names and every box inside it; none for a view or a page section. */
function boxesUnder(model: Model, tie: EvidenceTie): string[] {
  const top = model.nodes.get(tie.to);
  if (!top) return [];
  const out: string[] = [];
  const walk = (id: string): void => {
    out.push(id);
    for (const c of model.nodes.get(id)?.childIds ?? []) walk(c);
  };
  walk(top.id);
  return out;
}

/** Keeps each released commit's moves under the boxes its files are tied to, and queues one recheck pass when any is new. Answers how many it kept. */
export async function keepShipments(ctx: Pick<AppContext, 'db' | 'log'>, orgId: string, changes: readonly Changes[]): Promise<number> {
  let kept = 0;
  for (const c of changes) {
    const released = c.commits.filter((x) => x.release && x.files.length);
    if (!released.length) continue;
    const docs = await ctx.db.query<{ id: string; yaml: string }>('select d.id, v.yaml from documents d join versions v on v.id = d.head_version_id where d.org_id = $1 and strpos(v.yaml, $2) > 0', [orgId, c.repository]);
    for (const d of docs) {
      const model = loadModelFromText(d.yaml).model;
      if (model?.docs?.repository !== c.repository || !model.evidence.length) continue;
      const ties = model.evidence.map((tie) => ({ tie, boxes: boxesUnder(model, tie) })).filter((t) => t.boxes.length);
      if (!ties.length) continue;
      const ids = new Map((await ctx.db.query<{ id: string; name: string }>("select id, name from things where org_id = $1 and kind = 'box' and home_id = $2 and deleted_at is null", [orgId, d.id])).map((t) => [t.name, t.id]));
      for (const commit of released) {
        const moved = new Set(ties.filter((t) => commit.files.some((f) => t.tie.files.some((p) => pathMatches(p, f.path)))).flatMap((t) => t.boxes.flatMap((b) => (ids.has(b) ? [ids.get(b)!] : []))));
        for (const thing of moved) {
          const rows = await ctx.db.query(
            'insert into box_shipments (org_id, thing_id, repository, sha, tag, at, items) values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing returning thing_id',
            [orgId, thing, c.repository, commit.sha, commit.release!.tag, commit.release!.at, commit.work ?? []],
          );
          kept += rows.length;
        }
      }
    }
  }
  if (kept) {
    ctx.log.info('shipments.kept', { orgId, boxes: kept });
    await queueStalePass(ctx.db, orgId);
  }
  return kept;
}
