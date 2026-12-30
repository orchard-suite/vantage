/** Rows and reads for publications and their runs. */
import { PublicationSchema, type Publication, type SiteOptions } from '@vantage/publish';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { inService } from '../in-service.ts';
import { bundlesHolding } from '../bundles/contents.ts';

export type PublicationTrigger = Publication['trigger'];

export interface PublicationLastRun {
  readonly at: string;
  readonly status: 'ok' | 'failed';
  readonly trigger: string;
  readonly written: number;
  readonly skipped: number;
  readonly error?: string;
}

/** An admin's decision on a publication: none yet, approved, or stopped. */
export type Approval = 'pending' | 'approved' | 'stopped';

export interface PublicationRow {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string;
  /** Its workspace is in service; a publication in an archived or deleted workspace never runs (VAN-3077). */
  readonly workspace_live: boolean;
  /** The document it sends; none for a bundle's site. */
  readonly document_id: string | null;
  /** The bundle it sends as a static site (VAN-3089); none for a document. */
  readonly bundle_id: string | null;
  /** With a bundle: where its site is served, and its telemetry. */
  readonly site: SiteOptions | null;
  readonly name: string;
  readonly views: readonly string[] | null;
  readonly formats: readonly Publication['formats'][number][];
  readonly target: string;
  readonly config: Record<string, unknown>;
  readonly trigger: PublicationTrigger;
  readonly audience: Publication['audience'];
  readonly theme: Publication['theme'] | null;
  readonly title_block: boolean;
  readonly enabled: boolean;
  readonly created_by: string | null;
  readonly approval: Approval;
  readonly approval_by: string | null;
  readonly approval_at: Date | null;
  /** It carries a key, or reaches further than a plain web address: it runs only once an admin approves it, whatever the hub's setting says. */
  readonly held: boolean;
  /** Where it sends, and with which settings, is what an admin last approved. */
  readonly cleared: boolean;
  /** Says exactly where it sends, for an approval to name what was read. */
  readonly mark: string;
  readonly last_run: PublicationLastRun | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface PublicationRunRow {
  readonly id: string;
  readonly org_id: string;
  readonly publication_id: string;
  readonly job_id: string | null;
  readonly trigger: string;
  readonly status: 'ok' | 'failed';
  readonly version_id: string | null;
  readonly started_at: Date;
  readonly finished_at: Date;
  readonly written: readonly { artifact: string; location: string; bytes: number }[];
  readonly skipped: readonly { artifact: string; reason: string }[];
  readonly error: string | null;
}

/** Where a publication sends and with which settings, as one short value; `cleared` keeps the one an admin approved. */
export const publicationMark = (t: string): string => `md5(${t}.target || ' ' || ${t}.config::text)`;
const CLEARED = (t: string): string => `coalesce(${t}.cleared_mark = ${publicationMark(t)}, false) as cleared, ${publicationMark(t)} as mark`;

const PUB = `select publications.*, ${CLEARED('publications')}, ${inService('publications.workspace_id')} as workspace_live from publications`;

/** The SQL condition for a publication that may run: on, not stopped by an admin, and approved when approval is required or the publication is held. */
function live(approvalRequired: boolean): string {
  return `enabled and approval <> 'stopped'${approvalRequired ? " and approval = 'approved'" : " and (approval = 'approved' or not held)"} and ${inService('publications.workspace_id')}`;
}

/** Whether a publication waits for an admin: every one does where the hub says so, and a held one everywhere. */
export const needsApproval = (row: Pick<PublicationRow, 'held'>, approvalRequired: boolean): boolean => approvalRequired || row.held;

/** Why an admin's decision keeps a publication from running, or undefined when it may run. Every run path asks it; pausing (enabled) only holds back the automatic triggers. */
export function blockedReason(row: Pick<PublicationRow, 'approval' | 'workspace_live' | 'held'>, approvalRequired: boolean): string | undefined {
  if (!row.workspace_live) return 'its space is archived or deleted';
  if (row.approval === 'stopped') return 'an admin stopped this publication';
  if (needsApproval(row, approvalRequired) && row.approval !== 'approved') return 'this publication is waiting for an admin to approve it';
  return undefined;
}

/** Fields that say what leaves the hub and where it goes; changing any of them takes back an approval. */
export const DESTINATION_FIELDS = ['document_id', 'bundle_id', 'site', 'views', 'formats', 'target', 'config', 'trigger', 'audience'] as const;

export function destinationChanged(before: PublicationRow, after: Pick<PublicationRow, (typeof DESTINATION_FIELDS)[number]>): boolean {
  return DESTINATION_FIELDS.some((f) => JSON.stringify(before[f]) !== JSON.stringify(after[f]));
}

export async function listPublications(db: Db, workspaceId: string, documentId?: string): Promise<PublicationRow[]> {
  return documentId === undefined
    ? db.query<PublicationRow>(`${PUB} where workspace_id = $1 order by name`, [workspaceId])
    : db.query<PublicationRow>(`${PUB} where workspace_id = $1 and document_id = $2 order by name`, [workspaceId, documentId]);
}

export async function publicationById(db: Db, id: string): Promise<PublicationRow | undefined> {
  return maybe<PublicationRow>(db, `${PUB} where id = $1`, [id]);
}

/** The on-save publications a save of a document starts: its own, and the sites of the bundles that hold it. */
/** A bundle's site publications (VAN-3089), oldest first. */
export async function sitePublications(db: Db, bundleId: string): Promise<PublicationRow[]> {
  return db.query<PublicationRow>(`${PUB} where publications.bundle_id = $1 order by publications.created_at`, [bundleId]);
}

export async function onSavePublications(db: Db, documentId: string, approvalRequired: boolean): Promise<PublicationRow[]> {
  const bundles = (await bundlesHolding(db, documentId)).map((b) => b.id);
  return db.query<PublicationRow>(`${PUB} where (document_id = $1 or bundle_id = any($2::text[])) and ${live(approvalRequired)} and trigger->>'kind' = 'on-save' order by name`, [documentId, bundles]);
}

/** Every scheduled publication not stopped, in every organization; each organization's approval rule is the caller's to apply (blockedReason). */
export async function scheduledPublications(db: Db): Promise<PublicationRow[]> {
  return db.query<PublicationRow>(`${PUB} where enabled and approval <> 'stopped' and ${inService('publications.workspace_id')} and trigger->>'kind' = 'schedule' order by org_id, name`);
}

/** Every publication in the organization, for admins: waiting ones first, then by workspace and name. */
export async function orgPublications(db: Db, orgId: string): Promise<(PublicationRow & { workspace_slug: string; workspace_name: string; source_slug: string; source_name: string; created_by_name: string | null })[]> {
  return db.query(
    `select p.*, ${CLEARED('p')}, w.disabled_at is null as workspace_live, w.slug as workspace_slug, w.name as workspace_name, ${SOURCE_SLUG} as source_slug, ${SOURCE_NAME} as source_name, coalesce(u.display_name, u.email) as created_by_name
       from publications p
       join workspaces w on w.id = p.workspace_id
       left join documents d on d.id = p.document_id
       left join bundles b on b.id = p.bundle_id
       left join users u on u.id = p.created_by
      where p.org_id = $1
      order by case p.approval when 'pending' then 0 when 'approved' then 1 else 2 end, w.name, p.name`,
    [orgId],
  );
}

/** What a publication sends, for a list: a document by its slug and name, or a bundle's site. Joined as `d` and `b`. */
export const SOURCE_SLUG = "coalesce(d.slug, 'bundle/' || b.slug)";
export const SOURCE_NAME = "coalesce(d.name, b.name || ' (site)')";

/** Records an admin's decision; an approval clears where it sends as it stands. False when it no longer stands as `mark` says it did. */
export async function setApproval(db: Db, id: string, approval: Exclude<Approval, 'pending'>, by: string, mark?: string): Promise<boolean> {
  const rows = await db.query(`update publications p set approval = $2, approval_by = $3, approval_at = now(), updated_at = now()${approval === 'approved' ? `, cleared_mark = ${publicationMark('p')}` : ''} where id = $1 and ($4::text is null or ${publicationMark('p')} = $4) returning id`, [id, approval, by, mark ?? null]);
  return rows.length > 0;
}

/** Clears where an approved publication sends after an edit that kept its approval (VAN-2028). */
export async function clearDestination(db: Db, id: string): Promise<void> {
  await db.query(`update publications p set cleared_mark = ${publicationMark('p')} where id = $1 and approval = 'approved'`, [id]);
}

/** The @vantage/publish record for a row; the schema is the single source of what a publication may say. */
export function toPublication(row: PublicationRow): Publication {
  return PublicationSchema.parse({
    id: row.id,
    ...(row.document_id ? { document: row.document_id } : {}),
    ...(row.bundle_id ? { bundle: row.bundle_id } : {}),
    ...(row.site ? { site: row.site } : {}),
    ...(row.views ? { views: row.views } : {}),
    formats: row.formats,
    target: row.target,
    config: row.config,
    trigger: row.trigger,
    audience: row.audience,
    ...(row.theme ? { theme: row.theme } : {}),
    titleBlock: row.title_block,
  });
}

export async function recordPublicationRun(db: Db, run: Omit<PublicationRunRow, 'org_id'> & { readonly orgId: string }): Promise<void> {
  await db.query('insert into publication_runs (id, org_id, publication_id, job_id, trigger, status, version_id, started_at, finished_at, written, skipped, error) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)', [
    run.id,
    run.orgId,
    run.publication_id,
    run.job_id,
    run.trigger,
    run.status,
    run.version_id,
    run.started_at,
    run.finished_at,
    JSON.stringify(run.written),
    JSON.stringify(run.skipped),
    run.error,
  ]);
  const last: PublicationLastRun = { at: run.finished_at.toISOString(), status: run.status, trigger: run.trigger, written: run.written.length, skipped: run.skipped.length, ...(run.error ? { error: run.error } : {}) };
  await db.query('update publications set last_run = $2, updated_at = now() where id = $1', [run.publication_id, JSON.stringify(last)]);
}

export async function listPublicationRuns(db: Db, publicationId: string, limit = 50): Promise<PublicationRunRow[]> {
  return db.query<PublicationRunRow>('select * from publication_runs where publication_id = $1 order by started_at desc limit $2', [publicationId, Math.min(limit, 500)]);
}
