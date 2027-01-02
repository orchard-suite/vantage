/**
 * The tracked items a record leaves owed: every item linked to it with
 * rel decision, as the reader may see them (VAN-3022). The record's page
 * and its outline list them; the link itself is the item's, kept in its
 * event history.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { kindById, stateOf, type KindRow } from '../tracking/kinds.ts';
import type { ItemState } from '../tracking/state.ts';
import { ITEM_GROUND } from '../tracking/sql-rules.ts';
import { keyed } from '../models/event-keys.ts';
import { citedOn } from '../tracking/align-read.ts';
import type { CitedLine } from '../tracking/align-shape.ts';

export interface RecordItem {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  /** The state's words in its kind's lifecycle. */
  readonly stateText: string;
  readonly class: ItemState['class'];
  readonly workspace: string;
}

interface Row {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: ItemState['class'];
  readonly kind_id: string;
  readonly slug: string;
  readonly labels: Readonly<Record<string, unknown>> | null;
}

async function shown<T extends Row, R>(ctx: AppContext, rows: readonly T[], more: (r: T) => R): Promise<(RecordItem & R)[]> {
  const kinds = new Map<string, KindRow | undefined>();
  const out: (RecordItem & R)[] = [];
  for (const r of rows) {
    if (!kinds.has(r.kind_id)) kinds.set(r.kind_id, await kindById(ctx.db, r.kind_id));
    const def = kinds.get(r.kind_id)?.definition;
    out.push({ key: r.key, title: r.title, state: r.state, stateText: (def && stateOf(def, r.state)?.text) ?? r.state, class: r.class, workspace: r.slug, ...more(r) });
  }
  return out;
}

/** The items linked to the record that the reader may see, by key. */
export async function itemsOfRecord(ctx: AppContext, p: Principal, decisionId: string): Promise<RecordItem[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<Row>(
    `select i.key, i.title, i.state, i.class, i.kind_id, w.slug, i.labels
       from item_links l join items i on i.id = l.item_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and l.rel = 'decision' and l.target = $2 and ${vis.sql}
      order by i.key`,
    [p.orgId, decisionId, ...vis.params],
  );
  return shown(ctx, rows, () => ({}));
}

/** One item built on a record, with the labels that place it in the product. */
export type GroundedItem = RecordItem & { readonly labels: Readonly<Record<string, unknown>> };

/** Every item that rests on the record (VAN-0025), as the reader may see them, open work first, and how many more they cannot open. */
export async function itemsOnRecord(ctx: AppContext, p: Principal, decisionId: string): Promise<{ readonly items: readonly GroundedItem[]; readonly hidden: number }> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<Row & { sees: boolean }>(
    `select i.key, i.title, i.state, i.class, i.kind_id, w.slug, i.labels, ${vis.sql} as sees
       from ${ITEM_GROUND} g join items i on i.id = g.item_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and g.record_id = $2
      order by (i.class in ('done', 'parked')), i.key`,
    [p.orgId, decisionId, ...vis.params],
  );
  const open = rows.filter((r) => r.sees);
  return { items: await shown(ctx, open, (r) => ({ labels: r.labels ?? {} })), hidden: rows.length - open.length };
}

/** One open item weighed against a record, with the line of it the work goes against. */
export type AgainstItem = RecordItem & { readonly quote: string };

/** The open items whose standing verdict says they go against a line one of these records decided (VAN-3151), as the reader may see them, each with that line. */
async function against(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<{ readonly row: Row; readonly line: CitedLine }[]> {
  if (!ids.length) return [];
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<Row & { id: string }>(
    `select i.id, i.key, i.title, i.state, i.class, i.kind_id, w.slug, i.labels
       from items i join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.class not in ('done', 'parked') and ${vis.sql}
        and i.id in (select k.item_id from ${keyed('$1', '$2::text[]', true)} k)
      order by i.key`,
    [p.orgId, ids.map((id) => `against:${id}`), ...vis.params],
  );
  const lines = await Promise.all(rows.map((r) => citedOn(ctx.dbRead, r.id)));
  return rows.flatMap((row, i) => (lines[i] && ids.includes(lines[i].record) ? [{ row, line: lines[i] }] : []));
}

/** The open items that go against a line this record decided, with the line. */
export async function itemsAgainst(ctx: AppContext, p: Principal, decisionId: string): Promise<AgainstItem[]> {
  const found = await against(ctx, p, [decisionId]);
  const quotes = new Map(found.map((x) => [x.row.key, x.line.quote]));
  return shown(ctx, found.map((x) => x.row), (r) => ({ quote: quotes.get(r.key)! }));
}

/** How many open items go against each of these records; one nothing goes against is left out. */
export async function againstCounts(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const { line } of await against(ctx, p, ids)) out.set(line.record, (out.get(line.record) ?? 0) + 1);
  return out;
}
