/**
 * Leases on any thing, and the version each run read (VAN-3066). A thing
 * here is a record, a page, a document, a view, or an item. A lease says
 * who works on it and since when; it never blocks a write, lasts as long
 * as a claim, is renewed by any call its run makes on the thing, and is
 * gone when it lapses. An item's lease is its claim, kept on the item by
 * its events (VAN-3010), so nothing here writes an item. A run's reads are
 * kept so a write made from one carries the version it read.
 */
import { dayLink, journalWorkspace } from '../journal/text.ts';
import { dayText, JOURNAL } from '../journal/store.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { runOf, type Principal } from '../auth/principal.ts';
import { clockOf } from '../day.ts';
import { partOf, type Address } from '../text/address.ts';
import { documentAt } from '../text/things.ts';
import { requireDecision } from '../decisions/read.ts';
import { findReadable } from '../tracking/access.ts';
import { documentLink, recordLink } from '../text/links.ts';
import { CLAIM_MINUTES } from '../tracking/state.ts';

/** How long a lease lasts unless a call on its thing renews it: as long as a claim. */
export const LEASE_MINUTES = CLAIM_MINUTES;
/** How long a run's read is kept to write from. */
export const READ_HOURS = 24;

/** A thing a lease, a read, or a note can name. */
export interface Thing {
  /** `doc:<id>`, `doc:<id>/pages/<path>`, `doc:<id>#views.<id>`, `record:<id>`, `item:<id>`, or `journal:<workspace id>/<day>`. */
  readonly key: string;
  /** What a version of it is kept under: a page and a view share their document's. */
  readonly versionKey: string;
  /** Its address as the hub writes it. */
  readonly address: string;
  readonly workspaceId: string;
  /** The person who answers for it: an item's owner, a document's maker, else the workspace's owner. */
  readonly owner: string | null;
  /** Its page on the hub. */
  readonly link?: string;
  /** The item's key, when the thing is an item. */
  readonly item?: string;
}

export interface Lease {
  readonly thing: string;
  readonly address: string;
  readonly run: string;
  readonly userId: string | null;
  readonly agent: string | null;
  readonly label: string;
  readonly since: string;
  readonly until: string;
}

const workspaceOwner = async (db: Db, id: string): Promise<string | null> => (await maybe<{ owner_user_id: string | null }>(db, 'select owner_user_id from workspaces where id = $1', [id]))?.owner_user_id ?? null;

/** The thing a placed address names, or undefined for an address that names no single thing a lease can hold. */
export async function thingAt(ctx: AppContext, p: Principal, a: Address): Promise<Thing | undefined> {
  if (a.kind === 'item') {
    const f = await findReadable(ctx, p, a.key);
    const key = `item:${f.item.id}`;
    return { key, versionKey: key, address: f.item.key, workspaceId: f.item.workspaceId, owner: f.item.owner?.kind === 'user' ? f.item.owner.id : null, item: f.item.key };
  }
  if (a.kind === 'document' || a.kind === 'page') {
    const at = await documentAt(ctx, p, a, 'viewer');
    if (!at) return undefined;
    const doc = `doc:${at.doc.id}`;
    const base = `${at.ws.slug}/${at.doc.slug}`;
    const owner = at.doc.created_by ?? (await workspaceOwner(ctx.db, at.ws.id));
    const link = documentLink(ctx, at.ws.slug, at.doc.slug);
    if (a.kind === 'page') return { key: `${doc}/${a.page}`, versionKey: doc, address: `${base}/${a.page}`, workspaceId: at.ws.id, owner, link };
    const view = /^views\.([^.#]+)$/.exec(partOf(a) ?? '')?.[1];
    if (view) return { key: `${doc}#views.${view}`, versionKey: doc, address: `${base}#views.${view}`, workspaceId: at.ws.id, owner, link: `${link}#${encodeURIComponent(view)}` };
    return { key: doc, versionKey: doc, address: base, workspaceId: at.ws.id, owner, link };
  }
  if (a.kind === 'journal-day') {
    // A day is a thing once it has a page; before that a write names no revision.
    const ws = await journalWorkspace(ctx, p, a.workspace, 'viewer');
    if (!(await dayText(ctx, ws, a.day)).head) return undefined;
    const key = `journal:${ws.id}/${a.day}`;
    return { key, versionKey: key, address: `${ws.slug}/${JOURNAL}/${a.day}`, workspaceId: ws.id, owner: ws.owner_user_id, link: dayLink(ctx, ws.slug, a.day) };
  }
  if (a.kind === 'record') {
    const { row, registry, workspace } = await requireDecision(ctx, p, a.ref, 'viewer');
    const key = `record:${row.id}`;
    return { key, versionKey: key, address: a.ref, workspaceId: registry.workspace_id, owner: await workspaceOwner(ctx.db, registry.workspace_id), link: recordLink(ctx, workspace, a.ref) };
  }
  return undefined;
}

interface LeaseRow {
  thing: string;
  address: string;
  run: string;
  user_id: string | null;
  agent: string | null;
  label: string | null;
  since: Date;
  until: Date;
}

const leaseOf = (r: LeaseRow): Lease => ({ thing: r.thing, address: r.address, run: r.run, userId: r.user_id, agent: r.agent, label: r.label ?? 'someone', since: new Date(r.since).toISOString(), until: new Date(r.until).toISOString() });

const LEASE_COLUMNS = `l.thing, l.address, l.run, l.user_id, l.agent, coalesce(u.display_name, u.email, u.subject) || coalesce(' (agent ' || l.agent || ')', '') as label, l.since, l.until`;

/** The live leases on these things, by thing key. */
export async function leasesOn(db: Db, orgId: string, keys: readonly string[]): Promise<Map<string, Lease>> {
  if (!keys.length) return new Map();
  const rows = await db.query<LeaseRow>(`select ${LEASE_COLUMNS} from leases l left join users u on u.id = l.user_id where l.org_id = $1 and l.thing = any($2::text[]) and l.until > now()`, [orgId, [...new Set(keys)]]);
  return new Map(rows.map((r) => [r.thing, leaseOf(r)]));
}

/** The live leases on a document and on each of its pages and views, by thing key. */
export async function leasesInDocument(db: Db, orgId: string, documentId: string): Promise<Lease[]> {
  const doc = `doc:${documentId}`;
  const rows = await db.query<LeaseRow>(`select ${LEASE_COLUMNS} from leases l left join users u on u.id = l.user_id where l.org_id = $1 and (l.thing = $2 or l.thing like $3 or l.thing like $4) and l.until > now() order by l.since`, [orgId, doc, `${doc}/%`, `${doc}#views.%`]);
  return rows.map(leaseOf);
}

/** The live leases whose thing's address is one of these, or under one of these (a document's pages and views), for a list. */
export async function leasesAt(db: Db, orgId: string, addresses: readonly string[]): Promise<Lease[]> {
  if (!addresses.length) return [];
  const rows = await db.query<LeaseRow>(
    `select ${LEASE_COLUMNS} from leases l left join users u on u.id = l.user_id
      where l.org_id = $1 and l.until > now() and (l.address = any($2::text[]) or exists (select 1 from unnest($2::text[]) a where l.address like a || '/%' or l.address like a || '#%'))
      order by l.address`,
    [orgId, [...new Set(addresses)]],
  );
  return rows.map(leaseOf);
}

/** For a list: each lease under an address, as `; leased by Ada since …` after its line, a page or view lease naming what it holds. */
export function leasesText(leases: readonly Lease[], address: string, p: Principal): string {
  const mine = leases.filter((l) => l.address === address || l.address.startsWith(`${address}/`) || l.address.startsWith(`${address}#`));
  return mine.map((l) => `; ${l.address === address ? '' : `${l.address.slice(address.length + 1)} `}${leaseLine(l, p)}`).join('');
}

/** Whether this call's run holds the lease. */
export const heldBy = (l: Pick<Lease, 'run'>, p: Principal): boolean => l.run === runOf(p);

/** A lease as one line: `leased by Ada (agent Builder) since 2026-11-29 17:04 CST`, or `leased by you` for the caller's own run. */
export function leaseLine(l: Lease, p: Principal): string {
  return heldBy(l, p) ? `leased by you since ${clockOf(l.since)}, until ${clockOf(l.until)}` : `leased by ${l.label} since ${clockOf(l.since)}`;
}

/** Takes a lease, or renews the caller's own; a live lease another run holds is answered, not taken. */
export async function takeLease(db: Db, p: Principal, t: Thing): Promise<{ lease: Lease; mine: boolean }> {
  await db.query(
    `insert into leases (org_id, thing, address, run, user_id, agent, since, until) values ($1, $2, $3, $4, $5, $6, now(), now() + ($7::int * interval '1 minute'))
     on conflict (org_id, thing) do update set address = excluded.address, run = excluded.run, user_id = excluded.user_id, agent = excluded.agent,
       since = case when leases.run = excluded.run and leases.until > now() then leases.since else now() end, until = excluded.until
     where leases.run = excluded.run or leases.until <= now()`,
    [p.orgId, t.key, t.address, runOf(p), p.userId, p.agent?.label ?? null, LEASE_MINUTES],
  );
  const lease = (await leasesOn(db, p.orgId, [t.key])).get(t.key)!;
  return { lease, mine: heldBy(lease, p) };
}

/** Lets a lease go; only the run that holds it may. Answers whether it held one. */
export async function dropLease(db: Db, p: Principal, t: Thing): Promise<boolean> {
  return (await db.query<{ thing: string }>('delete from leases where org_id = $1 and thing = $2 and run = $3 returning thing', [p.orgId, t.key, runOf(p)])).length > 0;
}

/** Renews the caller's live leases on these things: any call a run makes on a thing it leases keeps the lease. */
export async function renewLeases(db: Db, p: Principal, keys: readonly string[]): Promise<void> {
  if (keys.length) await db.query(`update leases set until = now() + ($4::int * interval '1 minute') where org_id = $1 and thing = any($2::text[]) and run = $3 and until > now()`, [p.orgId, [...new Set(keys)], runOf(p), LEASE_MINUTES]);
}

/** Keeps the version a run read, for a write made from it. */
export async function rememberRead(db: Db, p: Principal, t: Pick<Thing, 'versionKey'>, version: string): Promise<void> {
  await db.query('insert into run_reads (org_id, run, thing, version, at) values ($1, $2, $3, $4, now()) on conflict (org_id, run, thing) do update set version = excluded.version, at = excluded.at', [p.orgId, runOf(p), t.versionKey, version]);
}

/** Line ranges, first to last, inclusive. */
type Spans = readonly (readonly [number, number])[];

/** Joins ranges that touch or overlap, in order. */
export function mergeSpans(spans: Spans): [number, number][] {
  const out: [number, number][] = [];
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/**
 * Keeps the lines a run read of a thing at one version. Reads in pages at
 * one version that together cover every line are a whole read, kept as the
 * version the run read; a read at a newer version starts the tally again.
 */
export async function rememberLines(db: Db, p: Principal, t: Pick<Thing, 'key' | 'versionKey'>, version: string, from: number, to: number, total: number): Promise<void> {
  const run = runOf(p);
  const had = await maybe<{ version: string; spans: Spans }>(db, 'select version, spans from run_read_spans where org_id = $1 and run = $2 and thing = $3', [p.orgId, run, t.key]);
  const spans = mergeSpans([...(had?.version === version ? had.spans : []), [from, to]]);
  const whole = spans.length === 1 && spans[0]![0] <= 1 && spans[0]![1] >= total;
  if (whole) {
    await db.query('delete from run_read_spans where org_id = $1 and run = $2 and thing = $3', [p.orgId, run, t.key]);
    await rememberRead(db, p, t, version);
    return;
  }
  await db.query('insert into run_read_spans (org_id, run, thing, version, spans, at) values ($1, $2, $3, $4, $5, now()) on conflict (org_id, run, thing) do update set version = excluded.version, spans = excluded.spans, at = excluded.at', [p.orgId, run, t.key, version, JSON.stringify(spans)]);
}

/** Keeps a whole read of whatever thing an address names, when it is one a lease can hold. */
export async function keepRead(ctx: AppContext, p: Principal, a: Address, version: string): Promise<void> {
  const t = await thingAt(ctx, p, a);
  if (t) await rememberRead(ctx.db, p, t, version);
}

/** The version this run last read of a thing, while it is kept. */
export async function versionRead(db: Db, p: Principal, t: Pick<Thing, 'versionKey'>): Promise<string | undefined> {
  return (await maybe<{ version: string }>(db, `select version from run_reads where org_id = $1 and run = $2 and thing = $3 and at > now() - ($4::int * interval '1 hour')`, [p.orgId, runOf(p), t.versionKey, READ_HOURS]))?.version;
}

/** Drops lapsed leases and reads past their keeping, for the history sweep. */
export async function pruneLeases(db: Db, orgId: string): Promise<number> {
  const leases = await db.query<{ thing: string }>('delete from leases where org_id = $1 and until <= now() returning thing', [orgId]);
  const reads = await db.query<{ thing: string }>(`delete from run_reads where org_id = $1 and at <= now() - ($2::int * interval '1 hour') returning thing`, [orgId, READ_HOURS]);
  const spans = await db.query<{ thing: string }>(`delete from run_read_spans where org_id = $1 and at <= now() - ($2::int * interval '1 hour') returning thing`, [orgId, READ_HOURS]);
  return leases.length + reads.length + spans.length;
}
