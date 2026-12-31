/**
 * Every thing the hub keeps has one permanent id, minted when it is made
 * and never reused, and one alias history (VAN-3045). The `things` table
 * holds where each thing is now: its home (what it sits in) and its name
 * there. Workspaces, documents, records, items, and comments keep their
 * own rows' ids, and the database keeps their places here as their rows
 * change. The parts of a document (views, boxes, claims, pages, sections) have no
 * rows of their own: each save names them, and syncParts keeps their ids.
 */
import { createHash } from 'node:crypto';
import { formatNumber, markKind, markName, squash, type BoardMark, type ModelNode } from '@vantage/model';
import { canonicalJson } from '../canonical.ts';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';

export const THING_KINDS = ['workspace', 'document', 'page', 'section', 'view', 'box', 'claim', 'record', 'item', 'comment', 'bundle'] as const;
export type ThingKind = (typeof THING_KINDS)[number];

export interface Thing {
  readonly id: string;
  readonly org_id: string;
  readonly kind: ThingKind;
  readonly home_id: string;
  readonly name: string;
  /** A view's file, when it shows a page. */
  readonly path: string | null;
  /** A box's or a claim's hash of what it says, and a page view's of its text; null for every other part, and for a page too short to tell. */
  readonly hash: string | null;
  /** A view's title. */
  readonly title: string | null;
  readonly workspace_id: string | null;
  readonly created_at: Date;
  readonly deleted_at: Date | null;
}

/** A part a document's version holds, as the save reads it. */
export type Part =
  | { readonly kind: 'view'; readonly name: string; readonly path?: string | undefined; readonly title?: string; /** Its page's text, for a doc view. */ readonly hash?: string | undefined }
  /** A box keeps the hash of what it says, which an approved item pins (VAN-3111). */
  | { readonly kind: 'box'; readonly name: string; readonly hash?: string }
  /** A claim, by its place in the document, `claims.<id>`: a decision that rests on one goes stale when it says something else (VAN-3221). */
  | { readonly kind: 'claim'; readonly name: string; readonly hash: string }
  | { readonly kind: 'page'; readonly name: string }
  /** A heading of a page, by its file, or of a doc view with its text inline, by the view's id. */
  | { readonly kind: 'section'; readonly name: string; readonly in: { readonly page: string } | { readonly view: string } };

/** What a box says, as one hash: its words and where it sits, never its look, the boxes inside it, or the records it cites. */
export function boxHash(n: ModelNode): string {
  const said = { name: n.name, type: n.typeName, subtitle: n.subtitle, description: n.description, url: n.url, facts: n.facts, bullets: n.bullets, value: n.value, note: n.note, parent: n.parentId };
  return createHash('sha256').update(canonicalJson(said)).digest('hex').slice(0, 16);
}

/** What a mark on a whiteboard says, whatever its place and color: a mark that took another id is found by it. */
export function markHash(m: BoardMark): string {
  return createHash('sha256').update(canonicalJson({ kind: markKind(m), says: markName(m), picture: m.picture, embed: m.embed })).digest('hex').slice(0, 16);
}

/** What a claim says, as one hash, whatever its spacing. */
export const claimHash = (says: string): string => createHash('sha256').update(squash(says)).digest('hex').slice(0, 16);

/** The fewest words a page has before another that reads the same is worth naming: a stub reads like every stub. */
const PAGE_WORDS = 20;

/** What a page says, as one hash: its words, whatever its line breaks and spacing. */
export function pageHash(text: string): string | undefined {
  const words = text.trim().split(/\s+/);
  return words.length < PAGE_WORDS ? undefined : createHash('sha256').update(words.join(' ')).digest('hex').slice(0, 16);
}

/** The address of a thing by its id alone: it never changes, so a link that must never break names it. */
export const permanentAddress = (id: string): string => `x/${id}`;

/** The permanent link in the hub's web pages. */
export const permanentPath = (id: string): string => `/x/${encodeURIComponent(id)}`;

const THING = 'select id, org_id, kind, home_id, name, path, hash, title, workspace_id, created_at, deleted_at from things';

export async function thingsById(db: Db, orgId: string, ids: readonly string[]): Promise<Thing[]> {
  if (!ids.length) return [];
  return db.query<Thing>(`${THING} where org_id = $1 and id = any($2::text[])`, [orgId, [...new Set(ids)]]);
}

export async function thingById(db: Db, orgId: string, id: string): Promise<Thing | undefined> {
  return (await thingsById(db, orgId, [id]))[0];
}

/** The thing at a place now, or the one that held it as an alias, or the newest one that was there and is gone. */
export async function thingAt(db: Db, orgId: string, kinds: readonly ThingKind[], homeId: string, name: string): Promise<{ thing: Thing; alias: boolean } | undefined> {
  const live = await db.query<Thing>(`${THING} where org_id = $1 and kind = any($2::text[]) and home_id = $3 and name = $4 and deleted_at is null order by array_position($2::text[], kind) limit 1`, [orgId, [...kinds], homeId, name]);
  if (live[0]) return { thing: live[0], alias: false };
  const moved = await db.query<Thing>(
    `select t.id, t.org_id, t.kind, t.home_id, t.name, t.path, t.hash, t.title, t.workspace_id, t.created_at, t.deleted_at from thing_aliases a join things t on t.id = a.thing_id
      where a.org_id = $1 and a.kind = any($2::text[]) and a.home_id = $3 and a.name = $4 order by array_position($2::text[], a.kind) limit 1`,
    [orgId, [...kinds], homeId, name],
  );
  if (moved[0]) return { thing: moved[0], alias: true };
  const gone = await db.query<Thing>(`${THING} where org_id = $1 and kind = any($2::text[]) and home_id = $3 and name = $4 order by deleted_at desc limit 1`, [orgId, [...kinds], homeId, name]);
  return gone[0] ? { thing: gone[0], alias: false } : undefined;
}

/** Whether a place is an address another thing held before: it stays that thing's for good (VAN-3045). */
export async function addressHeld(db: Db, orgId: string, kind: ThingKind, homeId: string, name: string, self?: string): Promise<boolean> {
  return (await db.query('select 1 as x from thing_aliases a join things t on t.id = a.thing_id where a.org_id = $1 and a.kind = $2 and a.home_id = $3 and a.name = $4 and a.thing_id is distinct from $5 and t.deleted_at is null', [orgId, kind, homeId, name, self ?? null])).length > 0;
}

/** The places a thing held before, oldest first. */
export async function aliasesOfThings(db: Db, ids: readonly string[]): Promise<{ thing_id: string; kind: ThingKind; home_id: string; name: string; created_at: Date }[]> {
  if (!ids.length) return [];
  return db.query('select thing_id, kind, home_id, name, created_at from thing_aliases where thing_id = any($1::text[]) order by created_at, home_id, name', [[...ids]]);
}

/**
 * The address each thing has now, by id: `workspace`, `workspace/document`,
 * `workspace/document/pages/x.md`, `workspace/document#view-or-box`, a
 * page's `#heading`, `SHOP-2001`, `SHOP-12`. A comment is named by what it
 * is on, with `#comment-<id>`. A thing whose home is gone has none.
 */
export async function addressesOf(db: Db, orgId: string, things: readonly Thing[]): Promise<Map<string, string>> {
  const byId = new Map(things.map((t) => [t.id, t]));
  // Each thing's home, up to the workspace, read a level at a time.
  for (let wanted = homesWanted(byId); wanted.length; wanted = homesWanted(byId)) {
    const found = await thingsById(db, orgId, wanted);
    for (const t of found) byId.set(t.id, t);
    if (found.length < wanted.length) break;
  }
  const records = [...byId.values()].filter((t) => t.kind === 'record').map((t) => t.home_id);
  const items = [...byId.values()].filter((t) => t.kind === 'item').map((t) => t.home_id);
  const prefixes = new Map<string, string>();
  if (records.length) for (const r of await db.query<{ id: string; prefix: string }>('select id, prefix from decision_registries where id = any($1::text[])', [records])) prefixes.set(r.id, r.prefix);
  if (items.length) for (const r of await db.query<{ id: string; prefix: string }>('select series_id as id, code as prefix from key_codes where series_id = any($1::text[]) and retired_at is null', [items])) prefixes.set(r.id, r.prefix);
  const memo = new Map<string, string | undefined>();
  const at = (id: string): string | undefined => {
    if (memo.has(id)) return memo.get(id);
    const t = byId.get(id);
    const home = (): string | undefined => (t ? at(t.home_id) : undefined);
    let out: string | undefined;
    if (!t) out = undefined;
    else if (t.kind === 'workspace') out = t.name;
    else if (t.kind === 'document') out = joined(home(), '/', t.name);
    else if (t.kind === 'page') out = joined(home(), '/', t.name);
    else if (t.kind === 'view' || t.kind === 'box' || t.kind === 'claim' || t.kind === 'section') out = joined(home(), '#', t.name);
    else if (t.kind === 'record') out = prefixes.has(t.home_id) ? `${prefixes.get(t.home_id)}-${formatNumber(Number(t.name))}` : undefined;
    else if (t.kind === 'item') out = prefixes.has(t.home_id) ? `${prefixes.get(t.home_id)}-${t.name}` : undefined;
    else if (t.kind === 'comment') out = joined(home(), '#comment-', t.id);
    else out = permanentAddress(t.id);
    memo.set(id, out);
    return out;
  };
  const out = new Map<string, string>();
  for (const t of things) {
    const a = at(t.id);
    if (a !== undefined) out.set(t.id, a);
  }
  return out;
}

function joined(home: string | undefined, sep: string, name: string): string | undefined {
  return home === undefined ? undefined : `${home}${sep}${name}`;
}

/** The kinds whose address starts at their home's. */
const NESTED: ReadonlySet<ThingKind> = new Set(['document', 'page', 'view', 'box', 'claim', 'section', 'comment']);

function homesWanted(byId: ReadonlyMap<string, Thing>): string[] {
  const out = new Set<string>();
  for (const t of byId.values()) if (NESTED.has(t.kind) && !byId.has(t.home_id)) out.add(t.home_id);
  return [...out];
}

export async function addressOf(db: Db, orgId: string, thing: Thing): Promise<string | undefined> {
  return (await addressesOf(db, orgId, [thing])).get(thing.id);
}

/**
 * Keeps the ids of a document's parts as a version becomes its head: a
 * part it still holds keeps its id, a new one gets one, one that comes
 * back after it was gone takes its old id again, and one it no longer
 * holds is gone from now on.
 */
export async function syncParts(tx: Db, doc: { readonly id: string; readonly org_id: string; readonly workspace_id: string }, versionId: string, parts: readonly Part[]): Promise<void> {
  const flat = parts.filter((p): p is Exclude<Part, { kind: 'section' }> => p.kind !== 'section');
  const pageIds = (await placeAll(tx, doc, [{ homeId: doc.id, kinds: ['view', 'box', 'claim', 'page'], wanted: flat.map((p) => ({ kind: p.kind, name: p.name, path: p.kind === 'view' ? (p.path ?? null) : null, hash: p.kind === 'page' ? null : (p.hash ?? null), title: p.kind === 'view' ? (p.title ?? null) : null })) }]))[0] ?? new Map<string, string>();
  // A section sits in its page's thing, or in its view's when the page is the view's own text.
  const byHome = new Map<string, Wanted[]>();
  for (const p of parts) {
    if (p.kind !== 'section') continue;
    const home = 'page' in p.in ? pageIds.get(`page\0${p.in.page}`) : pageIds.get(`view\0${p.in.view}`);
    if (!home) continue;
    byHome.set(home, [...(byHome.get(home) ?? []), { kind: 'section', name: p.name, path: null, hash: null, title: null }]);
  }
  await placeAll(tx, doc, [...pageIds.values()].map((homeId) => ({ homeId, kinds: ['section'], wanted: byHome.get(homeId) ?? [] })));
  await tx.query('update documents set parts_version_id = $2 where id = $1', [doc.id, versionId]);
}

interface Wanted {
  readonly kind: ThingKind;
  readonly name: string;
  readonly path: string | null;
  readonly hash: string | null;
  readonly title: string | null;
}

/** One home's parts of the kinds it keeps, exactly as they should stand. */
interface Placing {
  readonly homeId: string;
  readonly kinds: readonly ThingKind[];
  readonly wanted: readonly Wanted[];
}

/**
 * Places exactly these parts in each home, by kind and name, and answers
 * each home's ids by `kind\0name`. Every home is read in one statement and
 * each kind of change is one statement, however many homes a document has.
 */
async function placeAll(tx: Db, doc: { readonly org_id: string; readonly workspace_id: string }, homes: readonly Placing[]): Promise<Map<string, string>[]> {
  if (!homes.length) return [];
  const kinds = [...new Set(homes.flatMap((h) => h.kinds))];
  const held = await tx.query<Thing>(`${THING} where home_id = any($1::text[]) and kind = any($2::text[]) order by deleted_at desc nulls first`, [homes.map((h) => h.homeId), kinds]);
  const key = (kind: string, name: string): string => `${kind}\0${name}`;
  const heldBy = new Map<string, Thing[]>();
  for (const t of held) heldBy.set(t.home_id, [...(heldBy.get(t.home_id) ?? []), t]);
  const fresh: ({ id: string; home: string } & Wanted)[] = [];
  const back: string[] = [];
  const leaving: string[] = [];
  const changed: Pick<Thing, 'id' | 'path' | 'hash' | 'title'>[] = [];
  const answers = homes.map((home) => {
    const live = new Map<string, Thing>();
    const gone = new Map<string, Thing>();
    for (const t of heldBy.get(home.homeId) ?? []) {
      if (!home.kinds.includes(t.kind)) continue;
      const k = key(t.kind, t.name);
      if (t.deleted_at === null) live.set(k, t);
      else if (!gone.has(k)) gone.set(k, t);
    }
    const out = new Map<string, string>();
    const seen = new Set<string>();
    for (const w of home.wanted) {
      const k = key(w.kind, w.name);
      if (seen.has(k)) continue;
      seen.add(k);
      const t = live.get(k) ?? gone.get(k);
      if (!t) {
        const id = randomId();
        fresh.push({ id, home: home.homeId, ...w });
        out.set(k, id);
        continue;
      }
      out.set(k, t.id);
      if (t.deleted_at !== null) back.push(t.id);
      if (t.path !== w.path || t.hash !== w.hash || t.title !== w.title) changed.push({ id: t.id, path: w.path, hash: w.hash, title: w.title });
    }
    for (const [k, t] of live) if (!seen.has(k)) leaving.push(t.id);
    return out;
  });
  if (leaving.length) await tx.query('select things_gone(id) from unnest($1::text[]) as id', [leaving]);
  if (back.length) await tx.query('update things set deleted_at = null, workspace_id = $2 where id = any($1::text[])', [back, doc.workspace_id]);
  if (fresh.length) {
    await tx.query(
      `insert into things (id, org_id, kind, home_id, name, path, hash, title, workspace_id)
         select t.id, $1, t.kind, t.home, t.name, t.path, t.hash, t.title, $2 from jsonb_to_recordset($3::jsonb) as t(id text, home text, kind text, name text, path text, hash text, title text)`,
      [doc.org_id, doc.workspace_id, JSON.stringify(fresh)],
    );
  }
  if (changed.length) await tx.query('update things t set path = r.path, hash = r.hash, title = r.title from jsonb_to_recordset($1::jsonb) as r(id text, path text, hash text, title text) where t.id = r.id', [JSON.stringify(changed)]);
  return answers;
}
