/**
 * How records tie to each other, as a reader may see them (VAN-3002,
 * VAN-3019): what a record leans on, from its links and from every citation
 * in its text, each with the part that names it; and for a whole list, how
 * many records cite each one and which still holds while it cites one that
 * does not.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { resolveRecords } from '../identity/records.ts';
import { placedByIds, refOf, type PlacedRow } from './repo.ts';
import { reach, recordUrl, type Reach } from './read.ts';
import { RELATED, citedWhere, inDecision } from './points.ts';
import type { Decision, DecisionStatus } from './types.ts';

/** One record tied to another. */
export interface Tie {
  readonly ref: string;
  readonly title: string;
  readonly status: DecisionStatus;
  readonly href: string;
  /** What the tie is, or the part of the citing record where the citation stands. */
  readonly where: string;
  /** The record that took its place. */
  readonly next?: { readonly ref: string; readonly href: string };
}

export interface Leans {
  readonly ties: readonly Tie[];
  /** How many more it names that the reader cannot open. */
  readonly hidden: number;
  /** What each citation in its text resolves to, by the citation as written. */
  readonly cited: ReadonlyMap<string, Tie>;
}

/** A record people no longer follow. */
export const GONE: ReadonlySet<DecisionStatus> = new Set(['superseded', 'deprecated', 'declined']);

/** How a record stands toward a rule it inherits. */
const STANCE: Record<Decision['inherits'][number]['stance'], string> = { builds: 'Builds on its rule', refines: 'Makes its rule stricter', departs: 'An exception to its rule' };
export const REPLACES = 'Replaces it';

const rank = (where: string): number => (where === REPLACES || Object.values(STANCE).includes(where) || inDecision(where) ? 0 : where === RELATED ? 2 : 1);
/** The decision's own ties first, then the rest of its text, then its Related list. */
export const byWhere = (a: Pick<Tie, 'where' | 'ref'>, b: Pick<Tie, 'where' | 'ref'>): number => rank(a.where) - rank(b.where);

/** What the record leans on: the record it replaces, the rules it inherits, every record its text cites, and its Related list. */
export async function leansOf(ctx: AppContext, p: Principal, d: Decision, home: string, r?: Reach): Promise<Leans> {
  const seen = r ?? (await reach(ctx, p));
  const open = new Set(seen.registries.map((g) => g.id));
  const text = citedWhere(d);
  const found = await resolveRecords(ctx.dbRead, p.orgId, [...text.keys()], home);
  const ids = [...new Set([d.supersedes?.id, ...d.inherits.map((i) => i.line.id), ...d.related.map((x) => x.id)].filter((x): x is string => !!x))];
  const rows = new Map<string, PlacedRow>([...(await placedByIds(ctx.dbRead, p.orgId, ids)), ...[...found.values()].map((f) => f.row)].map((x) => [x.id, x]));
  const after = new Map((await placedByIds(ctx.dbRead, p.orgId, [...new Set([...rows.values()].flatMap((x) => x.superseded_by_id ?? []))])).map((x) => [x.id, x]));
  const where = new Map<string, string>();
  const put = (id: string | undefined, says: string): void => void (id && id !== d.id && !where.has(id) && where.set(id, says));
  put(d.supersedes?.id, REPLACES);
  for (const i of d.inherits) put(i.line.id, STANCE[i.stance]);
  for (const [token, part] of text) put(found.get(token)?.row.id, part);
  for (const x of d.related) put(x.id, RELATED);
  const at = (x: PlacedRow): string => recordUrl(seen.slugs.get(x.workspace_id) ?? '', refOf(x));
  const ties = new Map<string, Tie>();
  let hidden = 0;
  for (const [id, says] of where) {
    const x = rows.get(id);
    if (!x || !open.has(x.registry_id)) {
      hidden++;
      continue;
    }
    const n = x.superseded_by_id ? after.get(x.superseded_by_id) : undefined;
    ties.set(id, { ref: refOf(x), title: x.title, status: x.status, href: at(x), where: says, ...(n && open.has(n.registry_id) ? { next: { ref: refOf(n), href: at(n) } } : {}) });
  }
  const cited = new Map([...text.keys()].flatMap((token) => {
    const tie = ties.get(found.get(token)?.row.id ?? '');
    return tie ? [[token, tie] as const] : [];
  }));
  return { ties: [...ties.values()].sort(byWhere), hidden, cited };
}

/** The records this one's decision cites that people no longer follow. The record it replaced is named on purpose, and so is one whose place it took. */
export const staleIn = (d: Pick<Decision, 'status' | 'ref'>, ties: readonly Tie[]): Tie[] => (d.status === 'accepted' ? ties.filter((t) => inDecision(t.where) && GONE.has(t.status) && t.next?.ref !== d.ref) : []);

export interface ListTies {
  /** How many records cite each one, by id. */
  readonly cited: ReadonlyMap<string, number>;
  /** The records in force whose decision cites one that is not, by id. */
  readonly stale: ReadonlySet<string>;
}

/** The ties of a whole list, read in one trip. */
export async function listTies(ctx: AppContext, p: Principal, all: readonly Decision[]): Promise<ListTies> {
  if (!all.length) return { cited: new Map(), stale: new Set() };
  const seen = await reach(ctx, p);
  const ids = all.map((d) => d.id);
  const rows = await ctx.dbRead.query<{ source: string; target: string; decides: boolean; gone: boolean }>(
    `select l.source_id as source, l.target_id as target, bool_or(l.place_kind = 'body' and l.place_id = 'decision') as decides,
            bool_or(t.status = any($4::text[]) and t.superseded_by_id is distinct from s.id and s.supersedes_id is distinct from t.id) as gone
       from links l join decisions s on s.id = l.source_id join decisions t on t.id = l.target_id
      where l.org_id = $1 and l.rel = 'cites' and l.source_kind = 'record' and l.source_id <> l.target_id
        and s.registry_id = any($2::text[]) and t.registry_id = any($2::text[]) and (l.source_id = any($3::text[]) or l.target_id = any($3::text[]))
      group by 1, 2`,
    [p.orgId, seen.registries.map((g) => g.id), ids, [...GONE]],
  );
  const by = new Map(all.map((d) => [d.id, new Set([...d.refinedBy, ...d.departedBy].map((x) => x.id))]));
  const live = new Set(all.filter((d) => d.status === 'accepted').map((d) => d.id));
  const stale = new Set<string>();
  for (const r of rows) {
    by.get(r.target)?.add(r.source);
    if (r.decides && r.gone && live.has(r.source)) stale.add(r.source);
  }
  return { cited: new Map([...by].map(([id, xs]) => [id, xs.size])), stale };
}
