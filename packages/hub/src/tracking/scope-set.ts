/**
 * Items read for several scopes at once, each counted under every scope it
 * belongs to, so a read of a department and every scope under it costs the
 * statements of one. Belonging is `scopeSql`'s rule (owner.ts), worked out
 * here from the organization's held scopes and spaces into a map
 * from an item's key to the scopes it counts under: `s:<scope>` for an item
 * that names its scope, `w:<space>` for one that names none, and
 * `p:<space>` for one that names a scope in a space that serves a program
 * read, which counts under that program too unless the program's tree holds
 * its scope. Each read counts under its label: a scope's own, or with
 * `ownLabel`, its own work beside its whole tree in the same pass.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere, type Reach } from './access.ts';
import { scopeRows } from '../scopes/repo.ts';
import { spaces as heldSpaces } from '../shared/facts.ts';
import { KEPT, underSql } from './item-facts.ts';
import type { Part } from './item-parts.ts';

/** The keys an item matches, each beside the scope it then counts under. */
export interface ScopeSet {
  readonly scopes: readonly string[];
  /** Each key, and the scopes read that an item with it counts under. */
  readonly map: Readonly<Record<string, readonly string[]>>;
  /** Each scope read, and every scope under it, as the join reads them. */
  readonly homes: Readonly<Record<string, readonly string[]>>;
  /** Each scope read, and every scope under it. */
  readonly trees: ReadonlyMap<string, ReadonlySet<string>>;
}

interface SpacePlace {
  readonly id: string;
  /** The scope it sits in, its own or its native space's. */
  readonly place: string | null;
  /** The program it serves, its own or its native space's. */
  readonly program: string | null;
  /** Where its work belongs when a read is of a scope's own work: its program, else its scope. */
  readonly keeps: string | null;
  /** What it serves while it is in service, which leaves that work to it. */
  readonly serves: string | null;
}

/** One scope read: whole, or with `own` only the work it keeps itself; `label` is the top its items count under. */
export interface ScopeRead {
  readonly label: string;
  readonly scope: string;
  readonly own: boolean;
}

/** The label of a scope's own work in a read that holds both its whole tree and its own work. */
export const ownLabel = (scope: string): string => `own:${scope}`;

/**
 * The keys for these scopes. With `own`, each holds only the work it keeps
 * itself: the work of a scope under it that a space in service keeps, and of
 * every scope under that one, is left to that space.
 */
export function scopeSet(db: Db, orgId: string, scopes: readonly string[], own = false): Promise<ScopeSet> {
  return scopeSetOf(db, orgId, scopes.map((scope) => ({ label: scope, scope, own })));
}

/** The keys for several reads at once, each counted under its own label, so a tree read whole and its own work cost one pass. */
export async function scopeSetOf(db: Db, orgId: string, reads: readonly ScopeRead[]): Promise<ScopeSet> {
  const [tree, held] = await Promise.all([scopeRows(db, orgId), heldSpaces(db, orgId)]);
  const spaces: SpacePlace[] = held.rows.map((w) => {
    const s = w.sister_id !== null ? held.byId.get(w.sister_id) : undefined;
    const program = w.program ?? s?.program ?? null;
    const place = w.scope ?? s?.scope ?? null;
    return { id: w.id, place, program, keeps: program ?? place, serves: w.disabled_at === null ? (w.program ?? w.scope) : null };
  });
  const children = new Map<string, string[]>();
  for (const s of tree) if (s.parent) children.set(s.parent, [...(children.get(s.parent) ?? []), s.id]);
  const known = new Set(tree.map((s) => s.id));
  const below = (from: readonly string[]): Set<string> => {
    const out = new Set<string>();
    const todo = [...from];
    for (let id = todo.pop(); id !== undefined; id = todo.pop())
      for (const c of children.get(id) ?? []) {
        if (out.has(c)) continue;
        out.add(c);
        todo.push(c);
      }
    return out;
  };
  const served = new Set(spaces.map((w) => w.serves).filter((x): x is string => x !== null));
  const read = [...new Map(reads.map((r) => [r.label, r])).values()];
  const trees = new Map<string, ReadonlySet<string>>();
  const kept = new Map<string, ReadonlySet<string>>();
  for (const { label, scope, own } of read) {
    const strict = below([scope]);
    trees.set(label, known.has(scope) ? new Set([scope, ...strict]) : new Set<string>());
    const keepers = own ? [...strict].filter((s) => served.has(s)) : [];
    kept.set(label, new Set([...keepers, ...below(keepers)]));
  }
  const map: Record<string, string[]> = {};
  const add = (key: string, top: string): void => {
    (map[key] ??= []).push(top);
  };
  for (const { label, scope } of read) {
    const homes = trees.get(label)!;
    const keeps = kept.get(label)!;
    for (const x of homes) if (!keeps.has(x)) add(`s:${x}`, label);
    for (const w of spaces) {
      const inTree = (w.place !== null && homes.has(w.place)) || w.program === scope;
      if (inTree && !(w.keeps !== null && keeps.has(w.keeps))) add(`w:${w.id}`, label);
      if (w.program === scope) add(`p:${w.id}`, label);
    }
  }
  return { scopes: read.map((r) => r.label), map, homes: Object.fromEntries([...trees].map(([top, t]) => [top, [...t]])), trees };
}

/**
 * The join that follows `items i` to read a scope set: `tops.top` is the
 * scope read an item counts under, once for each. An item finds its scopes
 * by one lookup of its key in the set's map (parameter 2), and, where it
 * names a scope in a space that serves a program read, that program too,
 * unless the program's tree (parameter 3) holds its scope already.
 */
export const SET_JOIN = `cross join lateral (
    select t.top from jsonb_array_elements_text($2::jsonb -> coalesce('s:' || i.scope, 'w:' || i.workspace_id)) t(top)
    union all
    select t.top from jsonb_array_elements_text($2::jsonb -> ('p:' || i.workspace_id)) t(top) where i.scope is not null and not coalesce(($3::jsonb -> t.top) ? i.scope, false)
  ) tops`;

/** The scope reads an item of scope `scope` in space `space` counts under, as `SET_JOIN` finds them. */
export function topsOf(set: Pick<ScopeSet, 'map' | 'homes'>, scope: string | null, space: string): string[] {
  const own = set.map[scope !== null ? `s:${scope}` : `w:${space}`] ?? [];
  const program = scope !== null ? (set.map[`p:${space}`] ?? []).filter((t) => !(set.homes[t] ?? []).includes(scope)) : [];
  return [...own, ...program];
}

/** The items of a scope set, with their kinds, as `i` and `k`, and the scope each counts under as `tops.top`. */
export const SET_ITEMS = `items i ${SET_JOIN} join item_kinds k on k.id = i.kind_id`;

/** A read of several scopes as one caller: who reads, what each scope holds, and the condition `SET_ITEMS` takes. */
export interface SetRead {
  readonly orgId: string;
  readonly reach: Reach;
  readonly set: ScopeSet;
  /** The parts are kept (item-parts.ts): a part reads its candidates by index. Until they are, it reads every item of the set. */
  readonly kept: boolean;
  /** The organization, what the caller may see, and the set's items, over `i`. */
  readonly sql: string;
  /**
   * The items of the set, or of one part's candidates in it, with their
   * kinds and the scope each counts under (`i`, `k`, `tops.top`), and the
   * condition that keeps the caller's: `<from> where <condition>`. A query
   * adds its part's exact condition after it.
   */
  readonly items: (part?: Part) => string;
  /** The organization, the set's map and homes (`SET_JOIN`), the visibility's, then the scopes and programs the item facts narrow to. */
  readonly params: readonly unknown[];
  /** The next free parameter. */
  readonly next: number;
}

export function setRead(ctx: AppContext, p: Principal, scopes: readonly string[], own = false): Promise<SetRead> {
  return setReadOf(ctx, p, scopes.map((scope) => ({ label: scope, scope, own })));
}

/** A read of several scope reads as one caller, each under its label. */
export async function setReadOf(ctx: AppContext, p: Principal, reads: readonly ScopeRead[]): Promise<SetRead> {
  const [reach, set, kept] = await Promise.all([reachOf(ctx, p), scopeSetOf(ctx.dbRead, p.orgId, reads), ctx.dbRead.query<{ kept: boolean }>(`select ${KEPT} as kept`)]);
  const vis = visibleWhere(reach, 4);
  const at = 4 + vis.params.length;
  const homes = [...new Set(Object.values(set.homes).flat())];
  const programs = [...new Set(reads.map((r) => r.scope))];
  const sql = `i.org_id = $1 and ${vis.sql} and ${underSql('$1', `$${at}::text[]`, `$${at + 1}::text[]`)}`;
  const isKept = kept[0]?.kept === true;
  const items = (part?: Part): string =>
    part && isKept
      ? // The candidates are read first, once, as a list, and their items by key: the planner never starts from the items on a guess at how few a kind holds.
        `items i ${SET_JOIN} join item_kinds k on k.id = i.kind_id where i.id = any(array(select ip.item_id from item_parts ip where ip.org_id = $1 and ip.part = '${part}' and (ip.scope = any($${at}::text[]) or ip.program = any($${at + 1}::text[])))) and i.org_id = $1 and ${vis.sql}`
      : `${SET_ITEMS} where ${sql}`;
  return { orgId: p.orgId, reach, set, kept: isKept, sql, items, params: [p.orgId, JSON.stringify(set.map), JSON.stringify(set.homes), ...vis.params, homes, programs], next: at + 2 };
}

/**
 * The items of one space under each of a set's reads, as only the space's
 * own members read them: what a worker keeps for each scope and space
 * (program/cells.ts), so a reader takes only the spaces they may open. It
 * reads the kept parts, so it is only for a hub that keeps them.
 */
export function cellRead(orgId: string, workspaceId: string, set: ScopeSet): SetRead {
  const items = (part?: Part): string =>
    part
      ? `items i ${SET_JOIN} join item_kinds k on k.id = i.kind_id where i.id = any(array(select ip.item_id from item_parts ip where ip.org_id = $1 and ip.part = '${part}' and ip.workspace_id = $4)) and i.org_id = $1 and i.workspace_id = $4`
      : `items i ${SET_JOIN} join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.workspace_id = $4`;
  const reach: Reach = { roles: new Map([[workspaceId, 'viewer']]), userId: '', teamIds: [] };
  return { orgId, reach, set, kept: true, sql: 'i.org_id = $1 and i.workspace_id = $4', items, params: [orgId, JSON.stringify(set.map), JSON.stringify(set.homes), workspaceId], next: 5 };
}

export interface SetPage<T> {
  readonly rows: readonly T[];
  readonly total: number;
}

/**
 * One page of each scope's items that meet `cond`, in `order`, and how
 * many meet it, in one statement, from `part`'s candidates when it names
 * one. `head` is a `with` the condition reads; with `key`, each row carries
 * it as `key_`.
 */
export async function pagesIn<T extends object>(db: Db, r: SetRead, q: { readonly cond: string; readonly order: string; readonly select: string; readonly limit: number; readonly part?: Part; readonly extra?: readonly unknown[]; readonly head?: string; readonly key?: string }): Promise<Map<string, SetPage<T>>> {
  const rows = await db.query<T & { top_: string; total_: number }>(
    `${q.head ?? ''} select * from (select tops.top as top_, ${q.select}${q.key ? `, ${q.key} as key_` : ''}, count(*) over (partition by tops.top)::int as total_, row_number() over (partition by tops.top order by ${q.order}) as n_ from ${r.items(q.part)} and ${q.cond}) x where n_ <= ${q.limit} order by top_, n_`,
    [...r.params, ...(q.extra ?? [])],
  );
  const out = new Map<string, { rows: T[]; total: number }>(r.set.scopes.map((s) => [s, { rows: [], total: 0 }]));
  for (const { top_, total_, n_: _n, ...row } of rows as (T & { top_: string; total_: number; n_: unknown })[]) {
    const page = out.get(top_)!;
    page.rows.push(row as unknown as T);
    page.total = Number(total_);
  }
  return out;
}

/**
 * One term of an order, typed so the same order is SQL for a statement and
 * a key a merge compares: text sorts by code point (`collate "C"`) in both,
 * and nulls go where the term says (Postgres's own default when it says
 * nothing: last going up, first going down).
 */
export interface Term {
  readonly sql: string;
  readonly kind: 'num' | 'time' | 'text';
  readonly desc?: true;
  readonly nulls?: 'first' | 'last';
}

const nullsOf = (t: Term): 'first' | 'last' => t.nulls ?? (t.desc ? 'first' : 'last');

/** An order as SQL. */
export const orderSql = (terms: readonly Term[]): string => terms.map((t) => `${t.sql}${t.kind === 'text' ? ' collate "C"' : ''}${t.desc ? ' desc' : ''} nulls ${nullsOf(t)}`).join(', ');

/** An order as a key each row carries, which `compareKeys` sorts as the statement sorts: for each term, where its null goes, then its value. */
export function keySql(terms: readonly Term[]): string {
  return `jsonb_build_array(${terms
    .flatMap((t) => {
      if (t.kind === 'text' && t.desc) throw new Error('a text term sorts going up only');
      const sign = t.desc ? -1 : 1;
      const value = t.kind === 'num' ? `coalesce((${t.sql})::float8, 0) * ${sign}` : t.kind === 'time' ? `coalesce(extract(epoch from (${t.sql}))::float8, 0) * ${sign}` : `coalesce((${t.sql})::text, '')`;
      return [nullsOf(t) === 'last' ? `(${t.sql}) is null` : `(${t.sql}) is not null`, value];
    })
    .join(', ')})`;
}

/** Two keys `keySql` made, in the order their statement sorts them. */
export function compareKeys(a: readonly unknown[], b: readonly unknown[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    if (typeof x === 'boolean' && typeof y === 'boolean') return x ? 1 : -1;
    return String(x) < String(y) ? -1 : 1;
  }
  return a.length - b.length;
}

/**
 * One part of a read that pages a scope's items: the part whose candidates
 * it reads, its exact condition, its order, the columns it selects, and how
 * a selected row becomes the row it answers. Its condition takes no
 * parameters of its own, so a read of the part live and a worker that keeps
 * it (program/cells.ts) send the same statement.
 * A day in it is written as a literal, from `dayOf`, never from a person.
 */
export interface PartSpec<T> {
  readonly part: Part;
  /** A `with` its condition and its columns read, from the read's own candidates (`items`, an open `where`). */
  readonly head?: (items: string) => string;
  /** The exact condition on the day it is read for, `today` a day as YYYY-MM-DD. */
  readonly cond: (today: string) => string;
  readonly order: readonly Term[];
  readonly select: string;
  readonly row: (r: Record<string, unknown>, today: string) => T;
}

/** A part's statement for one read, all but how many rows it takes. */
export const specQuery = (r: SetRead, spec: PartSpec<unknown>, today: string) => ({ part: spec.part, cond: spec.cond(today), order: orderSql(spec.order), select: spec.select, ...(spec.head ? { head: spec.head(r.items(spec.part)) } : {}) });

/** Each scope's page of a part, its rows as the part answers them. */
export async function specPages<T>(db: Db, r: SetRead, spec: PartSpec<T>, limit: number, today: string): Promise<Map<string, SetPage<T>>> {
  const pages = await pagesIn<Record<string, unknown>>(db, r, { ...specQuery(r, spec, today), limit });
  return new Map([...pages].map(([s, pg]) => [s, { rows: pg.rows.map((x) => spec.row(x, today)), total: pg.total }]));
}
