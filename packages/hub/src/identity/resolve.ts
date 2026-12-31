/**
 * The one resolver (VAN-3045): any address a thing ever had answers with
 * the thing and where it is now. Every surface that names a thing reads
 * it through here.
 *
 *   x/<id>                          the permanent address, by id alone
 *   SHOP-2001, adr:<ULID>           a record, by any number it held
 *   SHOP-12                         an item
 *   ws, ws/doc                      a workspace, a document
 *   ws/doc/pages/x.md               a page, by its file
 *   ws/doc#id                       a view or a box
 *   ws/doc/pages/x.md#heading       a section of a page
 *   ...#comment-<id>                a comment on what the address names
 *
 * A place a thing holds now wins over an alias of another thing there.
 * Access is not decided here: reach.ts says what a reader is told.
 */
import { isUlid, parseDecisionRef } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { resolveRecord } from './records.ts';
import { addressOf, thingAt, thingById, type Thing, type ThingKind } from './things.ts';

export interface Found {
  readonly thing: Thing;
  /** Where it is now; undefined only for a thing that is gone with its home. */
  readonly address: string | undefined;
  /** The address named a place the thing held before. */
  readonly moved: boolean;
  /** What the address named past the thing that is no thing itself: a heading of a record, a YAML path, lines. */
  readonly part?: string | undefined;
}

export interface ResolveOptions {
  /** The registry, by id, that a local number such as ADR-2001 means. */
  readonly home?: string | undefined;
}

/** A record's or an item's key: they share one namespace of prefixes, and the prefix says which. */
const KEYED = /^([A-Z][A-Z0-9]{1,11})-(\d{1,9})$/;
const PERMANENT = /^x\/([A-Za-z0-9_-]{8,64})$/;
const COMMENT = /^comment-([A-Za-z0-9_-]{8,64})$/;

export async function resolve(db: Db, orgId: string, text: string, opts: ResolveOptions = {}): Promise<Found | undefined> {
  const raw = text.trim().replace(/^\/+/, '');
  const hash = raw.indexOf('#');
  const head = (hash < 0 ? raw : raw.slice(0, hash)).replace(/\/+$/, '');
  const part = hash < 0 ? undefined : raw.slice(hash + 1).trim() || undefined;
  const base = await resolveHead(db, orgId, head, opts);
  if (!base) return undefined;
  if (part === undefined) return found(db, orgId, base.thing, base.moved);
  const comment = COMMENT.exec(part);
  if (comment) {
    const c = await thingById(db, orgId, comment[1]!);
    if (c?.kind === 'comment' && c.home_id === base.thing.id) return found(db, orgId, c, base.moved);
  }
  const kinds: readonly ThingKind[] | undefined = base.thing.kind === 'document' ? ['view', 'page', 'box', 'claim'] : base.thing.kind === 'page' || base.thing.kind === 'view' ? ['section'] : undefined;
  const inner = kinds ? await thingAt(db, orgId, kinds, base.thing.id, part) : undefined;
  if (inner && inner.thing.deleted_at === null) return found(db, orgId, inner.thing, base.moved || inner.alias);
  return found(db, orgId, base.thing, base.moved, part);
}

async function found(db: Db, orgId: string, thing: Thing, moved: boolean, part?: string): Promise<Found> {
  return { thing, address: await addressOf(db, orgId, thing), moved, ...(part !== undefined ? { part } : {}) };
}

async function resolveHead(db: Db, orgId: string, head: string, opts: ResolveOptions): Promise<{ thing: Thing; moved: boolean } | undefined> {
  if (!head) return undefined;
  const permanent = PERMANENT.exec(head);
  if (permanent) {
    const t = await thingById(db, orgId, permanent[1]!);
    return t ? { thing: t, moved: false } : undefined;
  }
  const ref = parseDecisionRef(head);
  if (ref?.kind === 'machine' && isUlid(ref.id)) {
    const t = await thingById(db, orgId, ref.id);
    return t ? { thing: t, moved: false } : undefined;
  }
  const keyed = KEYED.exec(head);
  if (keyed || ref?.kind === 'local') return resolveKeyed(db, orgId, head, keyed?.[1], Number(keyed?.[2] ?? 0), opts);
  const [ws, doc, ...rest] = head.split('/');
  const workspace = await thingAt(db, orgId, ['workspace'], orgId, ws!);
  if (!workspace || doc === undefined) return workspace ? { thing: workspace.thing, moved: workspace.alias } : undefined;
  const document = await thingAt(db, orgId, ['document'], workspace.thing.id, doc);
  if (!document) return undefined;
  const moved = workspace.alias || document.alias;
  if (!rest.length) return { thing: document.thing, moved };
  // A page by its file: the page things of the document hold it by name.
  const page = await thingAt(db, orgId, ['page'], document.thing.id, rest.join('/'));
  return page ? { thing: page.thing, moved: moved || page.alias } : undefined;
}

async function resolveKeyed(db: Db, orgId: string, head: string, prefix: string | undefined, number: number, opts: ResolveOptions): Promise<{ thing: Thing; moved: boolean } | undefined> {
  const record = parseDecisionRef(head) ? await resolveRecord(db, orgId, head, opts.home) : undefined;
  if (record) {
    const t = await thingById(db, orgId, record.row.id);
    if (t) return { thing: t, moved: record.alias };
  }
  if (!prefix) return undefined;
  const registry = await maybe<{ id: string }>(db, 'select id from decision_registries where org_id = $1 and prefix = $2', [orgId, prefix]);
  if (registry) {
    // A record that is gone: its number answers with when it went, until another takes it.
    const gone = await thingAt(db, orgId, ['record'], registry.id, String(number));
    return gone ? { thing: gone.thing, moved: gone.alias } : undefined;
  }
  // A code a series carries, or once carried (VAN-3144): its numbers are looked up where they were given.
  const code = await maybe<{ home_id: string; retired_at: Date | null }>(db, 'select home_id, retired_at from key_codes where org_id = $1 and code = $2', [orgId, prefix]);
  if (!code) return undefined;
  const item = await thingAt(db, orgId, ['item'], code.home_id, String(number));
  return item ? { thing: item.thing, moved: item.alias || code.retired_at !== null } : undefined;
}

/** Where the document that left a slug of a workspace is now, as workspace/document; undefined when one is there, or none ever left it. */
export async function documentMovedTo(db: Db, orgId: string, workspaceId: string, slug: string): Promise<string | undefined> {
  const at = await thingAt(db, orgId, ['document'], workspaceId, slug);
  return at && at.alias && at.thing.deleted_at === null ? addressOf(db, orgId, at.thing) : undefined;
}

/** Where a view of a document is now, when another document holds it (a split sent it there); undefined while the document holds it, or none ever did. */
export async function viewMovedTo(db: Db, orgId: string, documentId: string, viewId: string): Promise<string | undefined> {
  const at = await thingAt(db, orgId, ['view', 'page'], documentId, viewId);
  if (!at || !at.alias || at.thing.deleted_at !== null) return undefined;
  const doc = await thingById(db, orgId, at.thing.home_id);
  return doc ? addressOf(db, orgId, doc) : undefined;
}

/** Every view a document once held that another document holds now (a split, VAN-3045), with that document's path: the viewer sends an old `#view` link there, since a hash never reaches the hub. */
export async function movedViews(db: Db, orgId: string, documentId: string): Promise<Record<string, string>> {
  const rows = await db.query<{ name: string; workspace: string; slug: string }>(
    `select a.name, w.slug as workspace, d.slug from thing_aliases a
       join things t on t.id = a.thing_id and t.deleted_at is null
       join documents d on d.id = t.home_id and d.id <> a.home_id
       join workspaces w on w.id = d.workspace_id
       where a.org_id = $1 and a.home_id = $2 and a.kind in ('view', 'page')`,
    [orgId, documentId],
  );
  return Object.fromEntries(rows.map((r) => [r.name, `/w/${encodeURIComponent(r.workspace)}/${encodeURIComponent(r.slug)}`]));
}
