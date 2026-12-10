/**
 * What the Data lifecycle room reads (VAN-5048 point 4): how long the hub
 * keeps each kind of data, every archived or deleted workspace with what it
 * holds, what the nightly cleanup and purge would let go of if they ran
 * now, and every restore from a backup. Counts only; nothing here deletes.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { diskByWorkspace } from './admin-data.ts';
import { conversationsPast, retentionDays } from '../sprout/retention.ts';
import { recordsSettings } from '../sprout/records.ts';
import { TURN_HOLD_DAYS } from '../journal/turns.ts';
import { listRestores, type Restore } from '../restore/restore.ts';
import { hubPolicy } from '../hub-settings.ts';

export interface OffSpace {
  readonly slug: string;
  readonly name: string;
  readonly disabledAt: Date;
  /** When the purge lets it go; null for an archived one, kept until someone deletes it. */
  readonly purgeAfter: Date | null;
  readonly items: number;
  readonly documents: number;
  readonly bytes: number;
}

export interface LifecycleFacts {
  readonly versions: number;
  readonly historyDays: number;
  readonly graceDays: number;
  readonly turnHoldDays: number;
  readonly sprout: { readonly days: number; readonly records: boolean };
  /** Workspaces that keep their own count of versions. */
  readonly ownVersions: readonly { readonly slug: string; readonly name: string; readonly keep: number }[];
  readonly spaces: readonly OffSpace[];
  /** What the cleanup would let go of now. */
  readonly cleanup: { readonly versions: number; readonly versionBytes: number; readonly jobs: number; readonly runs: number; readonly notifications: number; readonly conversations: number };
  readonly restores: readonly Restore[];
}

const days = (n: number): string => String(n);

/** The versions past each document's count, as the cleanup reads them, with `keep` as the hub's count: never a document's head. */
export async function versionsPast(db: Db, orgId: string, keep: number): Promise<{ readonly n: number; readonly bytes: number }> {
  const r = await db.query<{ n: number; bytes: number }>(
    `select count(*)::int as n, coalesce(sum(x.bytes), 0)::float8 as bytes from (
       select v.id, d.head_version_id, octet_length(v.yaml) + octet_length(v.imports::text) + octet_length(v.pins::text) as bytes,
              row_number() over (partition by v.document_id order by v.created_at desc) as rank,
              greatest(1, coalesce((w.settings->>'retentionVersions')::int, $2)) as keep
         from versions v join documents d on d.id = v.document_id join workspaces w on w.id = d.workspace_id where d.org_id = $1
     ) x where x.rank > x.keep and x.id <> coalesce(x.head_version_id, '')`,
    [orgId, keep],
  );
  return { n: Number(r[0]?.n ?? 0), bytes: Number(r[0]?.bytes ?? 0) };
}

export async function lifecycleFacts(ctx: AppContext, orgId: string): Promise<LifecycleFacts> {
  const db = ctx.dbRead;
  const keepDays = days(ctx.config.HISTORY_DAYS);
  const count = async (sql: string): Promise<number> => Number((await db.query<{ n: number }>(sql, [orgId, keepDays]))[0]?.n ?? 0);
  const pol = await hubPolicy(ctx, orgId);
  const [own, off, disk, versions, jobs, runs, notifications, conversations, sproutDays, records, restores] = await Promise.all([
    db.query<{ slug: string; name: string; keep: number }>("select slug, name, (settings->>'retentionVersions')::int as keep from workspaces where org_id = $1 and settings ? 'retentionVersions' and disabled_at is null order by name", [orgId]),
    db.query<{ id: string; slug: string; name: string; disabled_at: Date; purge_after: Date | null; items: number; documents: number }>(
      `select w.id, w.slug, w.name, w.disabled_at, w.purge_after,
              (select count(*) from items i where i.workspace_id = w.id)::int as items,
              (select count(*) from documents d where d.workspace_id = w.id)::int as documents
         from workspaces w where w.org_id = $1 and w.disabled_at is not null and w.area_of is null`,
      [orgId],
    ),
    diskByWorkspace(db, orgId),
    versionsPast(db, orgId, pol.RETENTION_VERSIONS),
    count("select count(*)::int as n from job_history where org_id = $1 and updated_at < now() - ($2 || ' days')::interval"),
    count("select ((select count(*) from source_runs where org_id = $1 and started_at < now() - ($2 || ' days')::interval) + (select count(*) from publication_runs where org_id = $1 and started_at < now() - ($2 || ' days')::interval))::int as n"),
    count("select count(*)::int as n from notifications where org_id = $1 and created_at < now() - ($2 || ' days')::interval"),
    conversationsPast(ctx, orgId),
    retentionDays(ctx, orgId),
    recordsSettings(db, orgId),
    listRestores(db),
  ]);
  const bytesOf = (id: string): number => Object.values(disk.get(id) ?? {}).reduce((s, b) => s + b, 0);
  return {
    versions: pol.RETENTION_VERSIONS,
    historyDays: ctx.config.HISTORY_DAYS,
    graceDays: pol.PURGE_GRACE_DAYS,
    turnHoldDays: TURN_HOLD_DAYS,
    sprout: { days: sproutDays, records: records.mode === 'records' },
    ownVersions: own.map((o) => ({ slug: o.slug, name: o.name, keep: Number(o.keep) })),
    spaces: off.map((w) => ({ slug: w.slug, name: w.name, disabledAt: w.disabled_at, purgeAfter: w.purge_after, items: Number(w.items), documents: Number(w.documents), bytes: bytesOf(w.id) })),
    cleanup: { versions: versions.n, versionBytes: versions.bytes, jobs, runs, notifications, conversations },
    restores: restores.restores,
  };
}
