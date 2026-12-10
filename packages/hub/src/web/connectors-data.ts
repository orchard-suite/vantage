/**
 * What the Connectors and drift room reads past every connector and
 * publication (VAN-5048 point 4): the open connector's recent reads; the
 * documents whose boxes disagree with what their connectors read; and the
 * hub's links to the estate's catalog.
 */
import type { Db } from '../db/db.ts';
import type { Config } from '../config.ts';
import { listRuns, type SourceRunRow } from '../sources/repo.ts';
import type { Drift } from '@vantage/connectors';

export interface DriftDoc {
  readonly name: string;
  readonly slug: string;
  readonly workspace: string;
  readonly counts: Drift['counts'];
  readonly updatedAt: Date;
}

export interface CatalogLinks {
  /** Whether the hub pushes its inventory to the catalog, and when it last did. */
  readonly push: { readonly set: boolean; readonly at?: Date; readonly entities?: number };
  /** Whether the hub reads approvals waiting in other systems. */
  readonly ask: boolean;
  /** Documents with a box bound to a connector. */
  readonly bound: number;
}

export async function openRuns(db: Db, sourceId: string): Promise<readonly SourceRunRow[]> {
  return listRuns(db, sourceId, 20);
}

/** For each connector whose last read failed, when its failing began: the first failed read after its last good one. */
export async function failingSince(db: Db, orgId: string): Promise<ReadonlyMap<string, Date>> {
  const rows = await db.query<{ source_id: string; since: Date }>(
    `select r.source_id, min(r.started_at) as since from source_runs r
      where r.org_id = $1 and r.status = 'failed'
        and r.started_at > coalesce((select max(o.started_at) from source_runs o where o.source_id = r.source_id and o.status = 'ok'), '-infinity'::timestamptz)
      group by r.source_id`,
    [orgId],
  );
  return new Map(rows.map((r) => [r.source_id, new Date(r.since)]));
}

export async function driftFacts(db: Db, orgId: string, config: Pick<Config, 'CATALOG_PUSH' | 'CATALOG_ASK'>): Promise<{ readonly drift: readonly DriftDoc[]; readonly catalog: CatalogLinks }> {
  const [drift, pushed, bound] = await Promise.all([
    db.query<{ name: string; slug: string; workspace: string; counts: Drift['counts']; updated_at: Date }>(
      `select d.name, d.slug, w.slug as workspace, r.counts, r.updated_at
         from drift_reports r join documents d on d.id = r.document_id and d.head_version_id = r.version_id join workspaces w on w.id = d.workspace_id
        where r.org_id = $1 and w.disabled_at is null
          and coalesce((r.counts->>'declaredNotObserved')::int, 0) + coalesce((r.counts->>'observedNotDeclared')::int, 0) + coalesce((r.counts->>'factMismatch')::int, 0) > 0
        order by r.updated_at desc limit 200`,
      [orgId],
    ),
    db.query<{ entities: number; pushed_at: Date }>('select entities, pushed_at from catalog_pushed where org_id = $1', [orgId]),
    db.query<{ n: number }>("select count(*)::int as n from documents d join workspaces w on w.id = d.workspace_id where d.org_id = $1 and w.disabled_at is null and d.bind_sources <> '[]'::jsonb", [orgId]),
  ]);
  const last = pushed[0];
  return {
    drift: drift.map((r) => ({ name: r.name, slug: r.slug, workspace: r.workspace, counts: r.counts, updatedAt: r.updated_at })),
    catalog: { push: { set: config.CATALOG_PUSH !== undefined, ...(last ? { at: last.pushed_at, entities: last.entities } : {}) }, ask: config.CATALOG_ASK !== undefined, bound: bound[0]?.n ?? 0 },
  };
}
