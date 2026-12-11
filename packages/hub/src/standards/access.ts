/**
 * Who reads a standard, its lines, and its exceptions (VAN-3093). One
 * check, called by every door: the web pages, the HTTP API, and the text
 * reads the tools use. A domain line (one that reaches by a topic) and the
 * estate's own lines read to every signed-in person. A house line reads to
 * the members of the scope it binds or comes from; an exception reads as
 * its line does, and its reason, safeguard, and things only to the members
 * of the scope it covers. Platform admins and org readers read all of it.
 *
 * A scope's members are the people in its identity groups or a scope below
 * it, the authors of a workspace it owns or a program it is, and the
 * steward of it or a scope above it.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { readsEstate } from '../authz.ts';
import { peopleByAddress } from '../auth/people.ts';
import { normalAddress } from '../auth/address.ts';
import { listScopes, type Scope } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { editionOf } from './repo.ts';
import { scopeKey, splitBinding, type Edition, type ExceptionPin, type ScopeKey, type StandardLine } from './model.ts';

/** What one person may read of every standard, worked out once per request. */
export interface StandardReader {
  /** A Platform admin or an org reader: every line and every exception in full. */
  readonly all: boolean;
  /** The scopes the person is a member of, by key; the whole estate ('') always. */
  readonly members: ReadonlySet<ScopeKey>;
}

/** The words a reader outside a scope sees where its house lines and exception detail would be. */
export const WITHHELD = "House lines and the detail of exceptions read only to the scope's members, org readers, and admins.";

export const everything: StandardReader = { all: true, members: new Set(['']) };

export async function standardReader(db: Db, p: Principal): Promise<StandardReader> {
  if (readsEstate(p)) return everything;
  const tree = await listScopes(db, p.orgId, (await scopeSetting(db, p.orgId)).source);
  const byId = new Map(tree.map((s) => [s.id, s]));
  const groups = new Set((await db.query<{ external_group: string }>('select external_group from teams where id = any($1::text[]) and external_group is not null', [[...p.teamIds]])).map((r) => r.external_group));
  const authored = await db.query<{ scope: string | null; program: string | null }>(
    `select distinct w.scope, w.program from workspaces w
       left join grants g on g.workspace_id = w.id and g.role = 'author'
      where w.org_id = $1 and w.disabled_at is null
        and (w.owner_user_id = $2 or (g.subject_kind = 'user' and g.subject_id = $2) or (g.subject_kind = 'team' and g.subject_id = any($3::text[])))`,
    [p.orgId, p.userId, [...p.teamIds]],
  );
  const stewards = [...new Set(tree.flatMap((s) => (s.steward ? [normalAddress(s.steward)] : [])).filter((a): a is string => a !== undefined))];
  const people = stewards.length ? await peopleByAddress(db, p.orgId, stewards) : new Map<string, string>();
  const stewardOf = (s: Scope): boolean => s.steward !== undefined && people.get(normalAddress(s.steward) ?? '') === p.userId;

  const members = new Set<ScopeKey>(['']);
  const up = (id: string | null | undefined): void => {
    for (let at = id ? byId.get(id) : undefined; at && !members.has(at.id); at = at.parent !== undefined ? byId.get(at.parent) : undefined) members.add(at.id);
  };
  const children = new Map<string, Scope[]>();
  for (const s of tree) if (s.parent !== undefined) children.set(s.parent, [...(children.get(s.parent) ?? []), s]);
  const down = (s: Scope, seen = new Set<string>()): void => {
    if (seen.has(s.id)) return;
    seen.add(s.id);
    members.add(s.id);
    for (const c of children.get(s.id) ?? []) down(c, seen);
  };
  for (const s of tree) if ((s.groups ?? []).some((g) => groups.has(g))) up(s.id);
  for (const w of authored) {
    up(w.scope);
    up(w.program);
  }
  for (const s of tree) if (stewardOf(s)) down(s);
  // An ancestor joined after a descendant's walk stopped on it still needs its own ancestors.
  for (const id of [...members]) up(id);
  return { all: false, members };
}

/** Whether the reader reads a scope's whole standard: its house lines, packs, and exception detail. An owner and program binding opens to the members of either. */
export function readsScope(r: StandardReader, key: ScopeKey): boolean {
  if (r.all || r.members.has(key)) return true;
  const pair = splitBinding(key);
  return pair !== undefined && (r.members.has(pair.owner) || r.members.has(pair.program));
}

/** A domain line reaches by a topic its scope handed out (VAN-3092); every other line is a house line. */
export const isDomainLine = (l: Pick<StandardLine, 'topic'>): boolean => l.topic !== undefined;

/** Whether the reader reads one line of a scope's standard. */
export function readsLine(r: StandardReader, key: ScopeKey, l: StandardLine): boolean {
  return isDomainLine(l) || readsScope(r, key) || readsScope(r, l.from);
}

/** Whether the reader sees an exception at all: its line reads to them where it bends. A line no edition carries reads as a house line of the scope it covers. */
export function readsException(r: StandardReader, scope: ScopeKey, line: StandardLine | undefined): boolean {
  return line ? readsLine(r, scope, line) : readsScope(r, scope);
}

/** Whether the reader reads an exception's reason, safeguard, and things. */
export const readsExceptionDetail = (r: StandardReader, scope: ScopeKey): boolean => readsScope(r, scope);

/** An exception pin with its detail taken out. */
const bare = (x: ExceptionPin): ExceptionPin => ({ ...x, safeguard: '', things: [] });

/** Whether an edition reads whole to the reader, or with some of it withheld. */
export const editionWithheld = (r: StandardReader, e: Edition): boolean => !readsScope(r, e.scope) && (e.body.lines.some((l) => !readsLine(r, e.scope, l)) || e.body.packs.length > 0 || e.body.exceptions.length > 0 || e.problems.length > 0);

/** The edition as the reader may read it: every line they read, the exceptions on those lines, and the rest only when they read the whole scope. */
export function readableEdition(r: StandardReader, e: Edition): Edition {
  if (readsScope(r, e.scope)) return e;
  const lines = e.body.lines.filter((l) => readsLine(r, e.scope, l));
  const refs = new Set(lines.map((l) => l.ref));
  const records = new Set(lines.map((l) => l.record));
  const exceptions = e.body.exceptions.filter((x) => records.has(x.line_record)).map((x) => (readsExceptionDetail(r, scopeKey(x.scope)) ? x : bare(x)));
  const conflicts = e.body.conflicts?.filter((c) => c.lines.every((ref) => refs.has(ref)));
  return {
    ...e,
    body: { lines, packs: [], exceptions, pages: e.body.pages.filter((pg) => pg.cites.some((ref) => refs.has(ref))), ...(conflicts?.length ? { conflicts } : {}), ...(e.body.domains ? { domains: e.body.domains } : {}) },
    changes: e.changes.filter((c) => c.what === 'line' && refs.has(c.ref)),
    problems: [],
  };
}

/** The line each exception bends, as the newest edition of the scope it covers carries it; absent when none does. */
export async function exceptionLines(db: Db, orgId: string, rows: readonly { readonly scope: ScopeKey; readonly line: string }[]): Promise<Map<string, StandardLine | undefined>> {
  const editions = new Map<ScopeKey, Edition | undefined>();
  for (const scope of new Set(rows.map((e) => e.scope))) editions.set(scope, await editionOf(db, orgId, scope));
  return new Map(rows.map((e) => [`${e.scope} ${e.line}`, editions.get(e.scope)?.body.lines.find((l) => l.record === e.line)]));
}

/** The exceptions the reader sees, each with whether its detail reads to them. */
export async function readableExceptions<T extends { readonly scope: ScopeKey; readonly line: string }>(db: Db, orgId: string, r: StandardReader, rows: readonly T[]): Promise<{ row: T; detail: boolean }[]> {
  if (r.all) return rows.map((row) => ({ row, detail: true }));
  const lines = await exceptionLines(db, orgId, rows);
  return rows.filter((e) => readsException(r, e.scope, lines.get(`${e.scope} ${e.line}`))).map((row) => ({ row, detail: readsExceptionDetail(r, row.scope) }));
}
