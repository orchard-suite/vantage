/**
 * A job's feed (VAN-3115): the saves of its workspace in order, each thing
 * once at its latest save, read from a cursor the job moves when it has
 * finished with a thing. A cursor is kept per install and person; none is
 * the beginning, so a new job reads the whole workspace, oldest first.
 * Only a run the hub fired reads its install's feed.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { scopeReaches } from '../auth/principal.ts';
import { badRequest, forbidden } from '../http.ts';
import { refOf } from '../decisions/repo.ts';

/** The most things one pull answers. */
export const FEED_PAGE = 50;

export type FeedKind = 'day' | 'document' | 'item' | 'record';

/** One thing in a feed, at its latest save. */
export interface FeedEntry {
  readonly kind: FeedKind;
  /** Where the text verbs read it: a journal day, a document, an item's key, or a record's citation. */
  readonly address: string;
  /** Its latest version: a day's revision, a document's hash, an item's count of events, a record's latest revision. */
  readonly version: string;
  /** Its size in bytes, where the hub keeps one. */
  readonly size: number | null;
  readonly at: string;
  /** Commit through this when the job has finished with it, or pull after it to read on. */
  readonly token: string;
}

/** Whose feed a call reads: the install and person of the run it names. */
export interface FeedReader {
  readonly orgId: string;
  readonly install: string;
  /** The run's person; '' for a workspace job. */
  readonly person: string;
  readonly workspaceId: string;
  readonly workspace: string;
}

/** A point in a feed: microseconds since the epoch, and the thing saved then. */
interface Point {
  readonly atUs: string;
  readonly ref: string;
}

const START: Point = { atUs: '0', ref: '' };
const TOKEN = /^(\d{1,20})~((?:day|document|item):.+)$/;

/** The feed reader for a caller, or why it has none: only a run the hub fired, for its own person or a workspace its install token reaches. */
export async function feedReader(db: Db, p: Principal): Promise<FeedReader> {
  if (!p.run) throw forbidden('only a job run reads a feed, and this call names no run (x-vantage-run)');
  const row = await maybe<{ install_id: string; person: string | null; workspace_id: string; slug: string }>(
    db,
    'select f.install_id, f.person, i.workspace_id, w.slug from job_fires f join job_installs i on i.id = f.install_id join workspaces w on w.id = i.workspace_id where f.run = $1 and f.org_id = $2',
    [p.run, p.orgId],
  );
  if (!row) throw forbidden(`only a job run reads a feed, and ${p.run} is not a run the hub fired`);
  const own = row.person ? row.person === p.userId : p.token?.scope.reach === 'installs' && scopeReaches(p.token.scope, row.workspace_id);
  if (!own) throw forbidden(`the run ${p.run} is not this caller's: a personal job's run reads as its person, a workspace job's with its install token`);
  return { orgId: p.orgId, install: row.install_id, person: row.person ?? '', workspaceId: row.workspace_id, workspace: row.slug };
}

function pointOf(token: string): Point {
  const m = TOKEN.exec(token);
  if (!m) throw badRequest(`${token} is not a feed token: use the token of an entry the feed answered`);
  return { atUs: m[1]!, ref: m[2]! };
}

async function cursorOf(db: Db, r: Pick<FeedReader, 'install' | 'person'>): Promise<Point | undefined> {
  const row = await maybe<{ at_us: string; ref: string }>(db, 'select at_us::text as at_us, ref from job_feed_cursors where install_id = $1 and person = $2', [r.install, r.person]);
  return row ? { atUs: row.at_us, ref: row.ref } : undefined;
}

/**
 * Every thing in a workspace at its latest save, as microseconds since the
 * epoch: its journal days, its documents, its items, and the records of
 * its registries. A thing that moved
 * to another workspace is in that one's feed, not this one's.
 */
const THINGS = `
  select 'day' as kind, 'day:' || d.day as ref, d.day as name, d.revision as version, d.size::bigint as size, (extract(epoch from v.created_at) * 1000000)::bigint as at_us
    from journal_days d join journal_versions v on v.id = d.head_version_id where d.workspace_id = $1
  union all
  select 'document', 'document:' || d.id, d.slug, v.hash, length(v.yaml) + coalesce((select sum((a ->> 'size')::bigint) from jsonb_array_elements(v.attachments) a), 0), (extract(epoch from v.created_at) * 1000000)::bigint
    from documents d join versions v on v.id = d.head_version_id where d.workspace_id = $1
  union all
  select 'item', 'item:' || i.id, i.key, e.n::text, null, (extract(epoch from e.at) * 1000000)::bigint
    from items i join lateral (select max(at) as at, count(*) as n from item_events where item_id = i.id) e on true where i.workspace_id = $1
  union all
  select 'record', 'record:' || d.id, r.prefix || ':' || d.number, coalesce((select v.id from decision_revisions v where v.decision_id = d.id order by v.created_at desc, v.id limit 1), 'none'), null, (extract(epoch from d.updated_at) * 1000000)::bigint
    from decisions d join decision_registries r on r.id = d.registry_id where r.workspace_id = $1`;

/** A record's citation from the feed's `PREFIX:number`. */
function recordRef(name: string): string {
  const [prefix, number] = name.split(':');
  return refOf({ prefix: prefix!, number: Number(number) });
}

/** The things after a point, oldest first, up to a page; and how many there are after it in all. */
export async function pull(db: Db, r: FeedReader, after?: string): Promise<{ entries: FeedEntry[]; behind: number; from: 'cursor' | 'token' | 'start' }> {
  const kept = after ? undefined : await cursorOf(db, r);
  const from = after ? pointOf(after) : (kept ?? START);
  const rows = await db.query<{ kind: FeedKind; ref: string; name: string; version: string; size: string | null; at_us: string; total: number }>(
    `with things as (${THINGS}) select kind, ref, name, version, size::text as size, at_us::text as at_us, (count(*) over ())::int as total
       from things where (at_us, ref) > ($2::bigint, $3::text) order by at_us, ref limit $4`,
    [r.workspaceId, from.atUs, from.ref, FEED_PAGE],
  );
  const entries = rows.map((x): FeedEntry => ({
    kind: x.kind,
    address: x.kind === 'item' ? x.name : x.kind === 'record' ? recordRef(x.name) : x.kind === 'day' ? `${r.workspace}/journal/${x.name}` : `${r.workspace}/${x.name}`,
    version: x.version,
    size: x.size === null ? null : Number(x.size),
    at: new Date(Number(BigInt(x.at_us) / 1000n)).toISOString(),
    token: `${x.at_us}~${x.ref}`,
  }));
  return { entries, behind: rows[0]?.total ?? 0, from: after ? 'token' : kept ? 'cursor' : 'start' };
}

/** Moves the cursor through a token; never back. Answers whether it moved. */
export async function commit(db: Db, r: FeedReader, token: string): Promise<boolean> {
  const to = pointOf(token);
  const moved = await db.query<{ install_id: string }>(
    `insert into job_feed_cursors (org_id, install_id, person, at_us, ref) values ($1, $2, $3, $4::bigint, $5)
       on conflict (install_id, person) do update set at_us = excluded.at_us, ref = excluded.ref, updated_at = now()
       where (job_feed_cursors.at_us, job_feed_cursors.ref) < (excluded.at_us, excluded.ref) returning install_id`,
    [r.orgId, r.install, r.person, to.atUs, to.ref],
  );
  return moved.length > 0;
}

/** How many things a job has not finished, by its cursor; undefined for a job with no cursor, which has never committed. */
export async function feedBehind(db: Db, install: { readonly id: string; readonly workspaceId: string }, person: string | null): Promise<number | undefined> {
  const at = await cursorOf(db, { install: install.id, person: person ?? '' });
  if (!at) return undefined;
  const rows = await db.query<{ n: number }>(`with things as (${THINGS}) select count(*)::int as n from things where (at_us, ref) > ($2::bigint, $3::text)`, [install.workspaceId, at.atUs, at.ref]);
  return rows[0]?.n ?? 0;
}
