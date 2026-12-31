/**
 * What waits on each person in other systems, kept (VAN-5013). A page draws
 * the copy and never asks the catalog (Orchard decision 1013, point 4). The
 * copy is read again when the catalog's event says what waits on a person
 * changed, the first time a person's page finds none, and by a timed net;
 * an approval a person decides leaves their copy at once. A row the net finds that no event named
 * is a missed event, and is reported as one (Orchard decision 1008, point 6).
 * The catalog stays the source: a kept row can be thrown away and read again.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { channelName, maybe } from '../db/db.ts';
import { peopleByAddress } from '../auth/people.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { enqueue } from '../worker/jobs.ts';
import { askCatalog, type Approval, type Elsewhere } from './ask.ts';
import { catalogAsk } from './setting.ts';
import { itemsWaitingOn, runDecided, runIdOfPage } from './runs.ts';

/** The catalog's event that what waits on some people changed; its data names them by address. */
export const WAITS_EVENT = 'orrery.approvals.changed';
/** What a page says before a person's first read is kept. */
export const NOT_READ = 'they are being read now, and show in a moment';
/** A row read this recently is left to the next net. */
const FRESH_SECONDS = 240;
/** How many people the net reads at once. */
const NET_AT_ONCE = 4;

/** Why a read is made: it is reported with the read, and only the net's finds a missed event. */
export type ReadCause = 'event' | 'net' | 'first';

/** A queued read's cause, as its job carries it. */
export const readCause = (v: unknown): ReadCause => (v === 'net' || v === 'first' ? v : 'event');

interface Kept {
  readonly blueprint: string | null;
  readonly rows: readonly Approval[];
  readonly total: number;
  readonly error: string | null;
}

const keptOf = (db: Db, orgId: string, userId: string): Promise<Kept | undefined> => maybe<Kept>(db, 'select blueprint, rows, total, error from catalog_waits where org_id = $1 and user_id = $2', [orgId, userId]);

/** Queues one read of what waits on a person; a read already queued for them is the same read. */
export function queueRead(db: Db, orgId: string, userId: string, cause: ReadCause): Promise<string | undefined> {
  return enqueue(db, { orgId, kind: 'catalog-read', payload: { user: userId, cause }, dedupeKey: `catalog-read:${orgId}:${userId}` });
}

/** What waits on the reader elsewhere, as last read, or undefined when the hub asks no catalog. Never asks the catalog. */
export async function waitingElsewhere(ctx: AppContext, p: Principal): Promise<Elsewhere | undefined> {
  if (!catalogAsk(ctx.config)) return undefined;
  const kept = await keptOf(ctx.db, p.orgId, p.userId);
  if (!kept) {
    await queueRead(ctx.db, p.orgId, p.userId, 'first');
    return { blueprint: null, rows: [], total: 0, error: NOT_READ };
  }
  // Each row of a run an item waits on names that item, read now: the wait is the hub's, never the catalog's.
  const waiting = await itemsWaitingOn(ctx.db, p.orgId, kept.rows.map((r) => runIdOfPage(r.url)).filter((x): x is string => !!x));
  const rows = waiting.size ? kept.rows.map((r) => { const frees = waiting.get(runIdOfPage(r.url) ?? ''); return frees ? { ...r, frees } : r; }) : kept.rows;
  // A failed read keeps the rows of the read before it; only with none to show does the page say why.
  return { blueprint: kept.blueprint, rows, total: kept.total, ...(kept.error && !kept.rows.length ? { error: kept.error } : {}) };
}

/** One approval that waits on the reader, as last read: the pane draws it from the copy. */
export async function keptApproval(ctx: AppContext, p: Principal, key: string): Promise<Approval | undefined> {
  return (await waitingElsewhere(ctx, p))?.rows.find((r) => r.key === key);
}

/** What one read found: whether the copy moved, and how many rows the net found that no event named. */
export interface WaitsRead {
  readonly moved: boolean;
  readonly missed: number;
}

const UNREAD: WaitsRead = { moved: false, missed: 0 };

/** Reads what waits on one person from the catalog and keeps it; the net's read reports what no event named, and a change tells the person's open pages. */
export async function readWaits(ctx: AppContext, orgId: string, userId: string, cause: ReadCause): Promise<WaitsRead> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return UNREAD;
  const person = (await maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1 and org_id = $2', [userId, orgId]))?.email?.toLowerCase();
  if (!person) return UNREAD;
  const kept = await keptOf(ctx.db, orgId, userId);
  const got = await askCatalog(ctx, orgId, setting, person);
  if (got.error) {
    await ctx.db.query(
      `insert into catalog_waits (org_id, user_id, person, error) values ($1, $2, $3, $4)
         on conflict (org_id, user_id) do update set error = excluded.error, read_at = now()`,
      [orgId, userId, person, got.error],
    );
    return UNREAD;
  }
  let missed = 0;
  if (cause === 'net' && kept && !kept.error) {
    const was = new Set(kept.rows.map((r) => r.key));
    const now = new Set(got.rows.map((r) => r.key));
    const added = [...now].filter((k) => !was.has(k)).length;
    const gone = [...was].filter((k) => !now.has(k)).length;
    missed = added + gone;
    if (missed) ctx.log.warn('catalog.waits.missed', { orgId, userId, added, gone });
  }
  await ctx.db.query(
    `insert into catalog_waits (org_id, user_id, person, blueprint, rows, total) values ($1, $2, $3, $4, $5, $6)
       on conflict (org_id, user_id) do update set person = excluded.person, blueprint = excluded.blueprint, rows = excluded.rows, total = excluded.total, error = null, read_at = now()`,
    [orgId, userId, person, got.blueprint, JSON.stringify(got.rows), got.total],
  );
  const waits = new Set(got.rows.map((r) => r.key));
  for (const r of kept?.rows ?? []) if (!waits.has(r.key)) await decided(ctx, orgId, r.url);
  const moved = !kept || kept.total !== got.total || !Bun.deepEquals(kept.rows, got.rows);
  ctx.log.info('catalog.waits.read', { userId, cause, rows: got.rows.length, total: got.total, moved });
  if (moved) await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, userId), '{"approvals":true}');
  return { moved, missed };
}

/** An approval left a person's copy: the run it was for, if an item waits on one, waits on them no more. */
async function decided(ctx: AppContext, orgId: string, url: string | undefined): Promise<void> {
  const run = runIdOfPage(url);
  if (run) await runDecided(ctx.db, orgId, run);
}

/**
 * The reader decided one approval, so it no longer waits on them: it leaves
 * their copy now, and their pages are told. The catalog is not read here:
 * straight after an act it can still list the record, without the act the
 * reader just ran, until it has judged the write. Its event reads the copy
 * again once it has, and the net catches an event it never sends.
 */
export async function actedOn(ctx: AppContext, orgId: string, userId: string, key: string): Promise<void> {
  const row = (await keptOf(ctx.db, orgId, userId))?.rows.find((r) => r.key === key);
  const left = await ctx.db.query(
    `update catalog_waits set rows = coalesce((select jsonb_agg(r) from jsonb_array_elements(rows) r where r->>'key' <> $3), '[]'::jsonb), total = greatest(total - 1, 0)
       where org_id = $1 and user_id = $2 and rows @> jsonb_build_array(jsonb_build_object('key', $3::text)) returning user_id`,
    [orgId, userId, key],
  );
  if (row) await decided(ctx, orgId, row.url);
  if (left.length) await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, userId), '{"approvals":true}');
}

/** The catalog's event: a read for each person it names who is a person of the hub. Answers how many reads it queued. */
export async function hearWaits(ctx: AppContext, orgId: string, addresses: readonly string[]): Promise<number> {
  if (!catalogAsk(ctx.config)) return 0;
  const people = [...new Set((await peopleByAddress(ctx.db, orgId, addresses)).values())];
  for (const userId of people) await queueRead(ctx.db, orgId, userId, 'event');
  return people.length;
}

/** The net: reads again each person whose copy no event read lately; answers how many it read and the rows no event named. */
export async function waitsNet(ctx: AppContext, orgId: string): Promise<{ readonly read: number; readonly missed: number }> {
  const due = await ctx.db.query<{ user_id: string }>(`select user_id from catalog_waits where org_id = $1 and read_at < now() - make_interval(secs => $2) order by read_at`, [orgId, FRESH_SECONDS]);
  let missed = 0;
  for (let i = 0; i < due.length; i += NET_AT_ONCE) for (const r of await Promise.all(due.slice(i, i + NET_AT_ONCE).map((u) => readWaits(ctx, orgId, u.user_id, 'net')))) missed += r.missed;
  if (missed) ctx.log.warn('catalog.waits.net', { orgId, read: due.length, missed });
  return { read: due.length, missed };
}

/** The organizations whose copies the net reads. */
export async function keptOrgs(db: Db): Promise<string[]> {
  return (await db.query<{ org_id: string }>('select distinct org_id from catalog_waits')).map((r) => r.org_id);
}
