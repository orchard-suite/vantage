/**
 * What the standard and exception pages read (VAN-3018, VAN-3020): the
 * edition that binds a space, its lines with the scope each came from, its
 * open conflicts, the exceptions in force on its lines, and its editions;
 * and one exception with the line it bends, its terms, and who may renew
 * or end it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { HttpError } from '../http.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { bindingOf } from '../standards/inherit.ts';
import { editionOf, editionsOf, type EditionSummary } from '../standards/repo.ts';
import { exceptionOf, inForce, type ExceptionRow } from '../standards/exceptions.ts';
import { scopeName, splitBinding, type Edition, type EditionBody, type ScopeKey, type StandardLine } from '../standards/model.ts';
import { placedByIds, refOf } from '../decisions/repo.ts';
import { actsFor } from '../standards/steward.ts';
import { readException } from '../standards/exception-write.ts';
import type { Position } from '../decisions/types.ts';
import { editionWithheld, readableEdition, readableExceptions, standardReader } from '../standards/access.ts';
import { withoutDetail } from '../standards/exception-text.ts';

export interface StandardModel {
  readonly ws: AccessibleWorkspace;
  /** The edition's scope key, and how a person names it. */
  readonly key: ScopeKey;
  readonly title: string;
  readonly edition?: Edition;
  /** The newest published edition, when the page shows an older one. */
  readonly newest?: number;
  readonly editions: readonly EditionSummary[];
  /** Scope names by key, for where each line came from. */
  readonly scopes: ReadonlyMap<string, string>;
  /** Space names by slug, for the space that set a line through a handed topic. */
  readonly spaces: ReadonlyMap<string, string>;
  /** The origin filter: `own`, or a scope key the lines came from. */
  readonly from?: string;
  /** Some of the edition is the scope's members' alone, and the page shows the rest (VAN-3093). */
  readonly withheld?: true;
  /** An earlier edition the page compares the shown one against, and what changed between them. */
  readonly compare?: { readonly version: number; readonly changes: readonly LineChange[] };
}

/** One line that differs between two editions: its record, and the line it held in each. */
export interface LineChange {
  readonly change: 'added' | 'removed' | 'changed';
  readonly ref: string;
  readonly workspace: string;
  readonly before?: { readonly binding: string; readonly line: string };
  readonly after?: { readonly binding: string; readonly line: string };
}

/** What changed from `older` to `newer`, line by line: added, removed, or changed in its words or binding word, in the newer edition's order. */
export function compareEditions(older: EditionBody, newer: EditionBody): LineChange[] {
  const was = new Map(older.lines.map((l) => [l.record, l]));
  const pos = (l: StandardLine): { binding: string; line: string } => ({ binding: l.position.binding, line: l.position.line });
  const out: LineChange[] = [];
  for (const l of newer.lines) {
    const before = was.get(l.record);
    was.delete(l.record);
    if (!before) out.push({ change: 'added', ref: l.ref, workspace: l.workspace, after: pos(l) });
    else if (before.position.line !== l.position.line || before.position.binding !== l.position.binding) out.push({ change: 'changed', ref: l.ref, workspace: l.workspace, before: pos(before), after: pos(l) });
  }
  for (const l of was.values()) out.push({ change: 'removed', ref: l.ref, workspace: l.workspace, before: pos(l) });
  return out;
}

/** Each scope's name by id, and the whole estate. */
async function scopeNames(ctx: AppContext, orgId: string): Promise<Map<string, string>> {
  const all = await listScopes(ctx.dbRead, orgId, (await scopeSetting(ctx.dbRead, orgId)).source);
  return new Map([['', 'The whole estate'], ...all.map((s) => [s.id, s.name] as [string, string])]);
}

/** A binding key as a person says it: "Platform", or "Platform, serving Beacon". */
export function bindingTitle(key: ScopeKey, names: ReadonlyMap<string, string>): string {
  const pair = splitBinding(key);
  if (!pair) return names.get(key) ?? scopeName(key);
  return `${names.get(pair.owner) ?? scopeName(pair.owner)}, serving ${names.get(pair.program) ?? pair.program}`;
}

/** Whether a line is the space's own: its record is kept in the space's own registries. */
export const ownLine = (l: StandardLine, slug: string): boolean => l.workspace === slug;

/**
 * Where a line comes from, as the page groups and filters it: the space's
 * own; set by another space through a topic a scope handed it (VAN-3075),
 * keyed `set:<slug>`; or inherited from a scope above, keyed by that scope.
 */
export function originOf(l: StandardLine, slug: string): string {
  if (ownLine(l, slug)) return 'own';
  return l.topic !== undefined ? `set:${l.workspace}` : l.from;
}

export async function standardModel(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, version: number | undefined, from: string | undefined, against?: number): Promise<StandardModel> {
  const key = await bindingOf(ctx.dbRead, p.orgId, ws.id);
  const [names, whole, editions, r] = await Promise.all([scopeNames(ctx, p.orgId), editionOf(ctx.dbRead, p.orgId, key, version), editionsOf(ctx.dbRead, p.orgId, key), standardReader(ctx.dbRead, p)]);
  const edition = whole && readableEdition(r, whole);
  const newest = editions.find((e) => e.state === 'published')?.version;
  const olderWhole = edition && against !== undefined && against !== edition.version ? await editionOf(ctx.dbRead, p.orgId, key, against) : undefined;
  const older = olderWhole && readableEdition(r, olderWhole);
  const slugs = [...new Set((edition?.body.lines ?? []).filter((l) => l.topic !== undefined).map((l) => l.workspace))];
  const spaces = new Map(slugs.length ? (await ctx.dbRead.query<{ slug: string; name: string }>('select slug, name from workspaces where org_id = $1 and slug = any($2::text[])', [p.orgId, slugs])).map((r) => [r.slug, r.name] as [string, string]) : []);
  const compare = edition && older ? { version: older.version, changes: older.version < edition.version ? compareEditions(older.body, edition.body) : compareEditions(edition.body, older.body) } : undefined;
  return { ws, key, ...(compare ? { compare } : {}), ...(whole && editionWithheld(r, whole) ? { withheld: true } : {}), title: bindingTitle(key, names), ...(edition ? { edition } : {}), ...(newest !== undefined && edition && newest !== edition.version ? { newest } : {}), editions, scopes: names, spaces, ...(from ? { from } : {}) };
}

export interface ExceptionModel {
  readonly ws: AccessibleWorkspace;
  readonly e: ExceptionRow;
  /** The citation of the record whose line it bends, and that record's line when it sets one. */
  readonly lineRef: string;
  readonly lineWorkspace?: string;
  readonly position?: Position;
  /** The records it lets depart, by citation. */
  readonly records: readonly string[];
  readonly scopeTitle: string;
  /** The line's number in the space's standard, when the edition carries it. */
  readonly number?: number;
  readonly inForce: boolean;
  /** Its reason, safeguard, and things are the covered scope's members' alone (VAN-3093). */
  readonly withheld?: true;
  /** The reader may renew or end it: its steward, or an admin. The text and version a write sends back. */
  readonly acts?: { readonly text: string; readonly version: string };
}

export async function exceptionModel(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, n: number): Promise<ExceptionModel> {
  const found = await exceptionOf(ctx.dbRead, p.orgId, n);
  const seen = found ? (await readableExceptions(ctx.dbRead, p.orgId, await standardReader(ctx.dbRead, p), [found]))[0] : undefined;
  if (!seen) throw new HttpError(404, `no exception ${n}`);
  const e = seen.detail ? seen.row : withoutDetail(seen.row);
  const [rows, names, key] = await Promise.all([placedByIds(ctx.dbRead, p.orgId, [e.line, ...e.records]), scopeNames(ctx, p.orgId), bindingOf(ctx.dbRead, p.orgId, ws.id)]);
  const line = rows.find((r) => r.id === e.line);
  const edition = await editionOf(ctx.dbRead, p.orgId, key);
  const at = edition?.body.lines.findIndex((l) => l.record === e.line) ?? -1;
  const read = await readException(ctx, p, n);
  const steward = /^steward: (.+)$/m.exec(read.text)?.[1]?.trim();
  const live = inForce(e);
  const acts = seen.detail && (e.state === 'granted' || e.state === 'ended') && (await actsFor(ctx.dbRead, p, steward)) && !p.agent ? { text: read.text, version: read.version } : undefined;
  const slugOf = line ? (await ctx.dbRead.query<{ slug: string }>('select slug from workspaces where id = $1', [line.workspace_id]))[0]?.slug : undefined;
  return {
    ws,
    e,
    lineRef: line ? refOf(line) : e.line,
    ...(slugOf ? { lineWorkspace: slugOf } : {}),
    ...(line?.position ? { position: line.position } : {}),
    records: e.records.map((id) => {
      const r = rows.find((x) => x.id === id);
      return r ? refOf(r) : id;
    }),
    scopeTitle: bindingTitle(e.scope, names),
    ...(at >= 0 ? { number: at + 1 } : {}),
    inForce: live,
    ...(seen.detail ? {} : { withheld: true as const }),
    ...(acts ? { acts } : {}),
  };
}
