/**
 * Started work at two heights (VAN-3211, VAN-5049 point 17). A space and
 * a person read the same gos, one row per started item: whose move it is,
 * and the newest line its log holds. The item's own page holds the whole
 * go. No second log is kept.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { FIND_LIMIT, find, type Row } from '../tracking/read.ts';
import type { FindQuery } from '../tracking/where.ts';
import { GO_OPEN, MOVES, type GoMove } from '../tracking/go.ts';
import { itemHref } from './item-href.ts';

/** How many started items a space or a person lists: every open one up to this, and the newest that closed. */
export const STARTED_SHOWN = 20;
const CLOSED_SHOWN = 5;

/** One started item as a space or a person reads it. */
export interface StartedRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** Whose move it is while it is open; none before the check's first pass. */
  readonly move: GoMove | null;
  readonly class: Row['class'];
  /** The newest line of its log, and when it was written. */
  readonly line: { readonly text: string; readonly at: string } | null;
}

/** The started items a reader sees, newest log first among the open, then the newest closed. */
export interface StartedView {
  readonly rows: readonly StartedRow[];
  /** How many open started items wait on each move. */
  readonly moves: Readonly<Record<GoMove, number>>;
}

/** Where to read started work from: what the reader started, or what was started in a space. */
export type StartedOf = { readonly person: true } | { readonly workspace: string };

/** The started work of a person, or of a space, as rows the reader may see. */
export async function startedView(ctx: AppContext, p: Principal, of: StartedOf): Promise<StartedView> {
  if ('workspace' in of) return (await startedOf(ctx, p, [of.workspace])).get(of.workspace)!;
  const ids = await ctx.dbRead.query<Picked>(`${PICK} and g.go ->> 'by' = $2 ${NEWEST}`, [p.orgId, p.userId]);
  return (await viewsOf(ctx, p, new Map([['', trim(ids)]]))).get('')!;
}

interface Picked {
  readonly ws: string;
  readonly id: string;
  readonly key: string;
  readonly open: boolean;
}

/** Each started item, open or closed, newest go first; the caller narrows it by a space or a person. */
const PICK = `select g.workspace_id as ws, g.id, g.key, ${GO_OPEN} as open from items g where g.org_id = $1 and g.go is not null`;
const NEWEST = `order by g.go ->> 'at' desc`;

/** Every open item of a list, up to the most a read holds, and its newest closed ones. */
const trim = (l: readonly Picked[]): Picked[] => [...l.filter((r) => r.open).slice(0, FIND_LIMIT), ...l.filter((r) => !r.open).slice(0, CLOSED_SHOWN)];

/** The started work of several spaces, each as its own view, read together. */
export async function startedOf(ctx: AppContext, p: Principal, workspaces: readonly string[]): Promise<Map<string, StartedView>> {
  const ws = [...new Set(workspaces)];
  const rows = ws.length ? await ctx.dbRead.query<Picked>(`${PICK} and g.workspace_id = any($2::text[]) ${NEWEST}`, [p.orgId, ws]) : [];
  const of = new Map(workspaces.map((w) => [w, trim(rows.filter((r) => r.ws === w))]));
  return viewsOf(ctx, p, of);
}

/** The items of these ids the reader may see, a read's worth at a time. */
async function seeable(ctx: AppContext, p: Principal, ids: readonly string[], q: FindQuery): Promise<{ rows: Row[] }> {
  const all = [...new Set(ids)];
  const parts = await Promise.all(Array.from({ length: Math.ceil(all.length / FIND_LIMIT) }, (_, i) => find(ctx, p, { ...q, ids: all.slice(i * FIND_LIMIT, (i + 1) * FIND_LIMIT), limit: FIND_LIMIT })));
  return { rows: parts.flatMap((x) => x.rows) };
}

/** Each list's items as a view the reader may see, with each one's move and newest line, read once for them all. */
async function viewsOf(ctx: AppContext, p: Principal, lists: ReadonlyMap<string, readonly Picked[]>): Promise<Map<string, StartedView>> {
  const all = [...lists.values()].flat();
  const open = all.filter((r) => r.open).map((r) => r.id);
  const closed = all.filter((r) => !r.open).map((r) => r.id);
  const [o, c] = await Promise.all([seeable(ctx, p, open, { open: true }), seeable(ctx, p, closed, { classes: ['done', 'parked'] })]);
  const seen = [...o.rows, ...c.rows];
  const facts = seen.length
    ? await ctx.dbRead.query<{ key: string; move: GoMove | null; line: string | null; at: Date | null }>(
        `select g.key, g.go ->> 'move' as move, t.data ->> 'news' as line, t.at
           from items g left join lateral (select e.data, e.at from item_events e where e.item_id = g.id and e.type = 'told' order by e.position desc limit 1) t on true
          where g.org_id = $1 and g.key = any($2::text[])`,
        [p.orgId, seen.map((r) => r.key)],
      )
    : [];
  const by = new Map(facts.map((f) => [f.key, f]));
  const row = (r: Row, live: boolean): StartedRow => {
    const f = by.get(r.key);
    return { key: r.key, title: r.title, href: itemHref(r.workspace, r.key), move: live ? (f?.move ?? null) : null, class: r.class, line: f?.line && f.at ? { text: f.line, at: f.at.toISOString() } : null };
  };
  const at = (s: StartedRow): number => (s.line ? Date.parse(s.line.at) : 0);
  return new Map(
    [...lists].map(([w, l]) => {
      const keys = new Set(l.map((x) => x.key));
      const live = o.rows.filter((r) => keys.has(r.key)).map((r) => row(r, true)).sort((a, b) => at(b) - at(a)).slice(0, STARTED_SHOWN);
      const done = c.rows.filter((r) => keys.has(r.key)).map((r) => row(r, false)).sort((a, b) => at(b) - at(a)).slice(0, CLOSED_SHOWN);
      const moves = Object.fromEntries(MOVES.map((m) => [m, 0])) as Record<GoMove, number>;
      for (const s of live) if (s.move) moves[s.move]++;
      return [w, { rows: [...live, ...done], moves }];
    }),
  );
}
