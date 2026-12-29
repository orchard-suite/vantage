/**
 * The lineup of each kind whose items line up as epics, kept beside the
 * program read's cells (cells.ts, VAN-3123): each initiative as the lineup
 * answers it (tracking/next.ts), its place among every kind's initiatives,
 * and each item it names with the space and scope it sits in. A program
 * read lays out the kinds its scope reads in their order and names only
 * the items the reader may see in that scope, as the live read does.
 */
import type { Db } from '../db/db.ts';
import { comparePlace, streamsPlaced, type StreamNext, type StreamPlace } from '../tracking/next.ts';
import { topsOf, type ScopeSet } from '../tracking/scope-set.ts';

/** One kind's kept lineup. */
interface LineupData {
  readonly streams: readonly { readonly stream: StreamNext; readonly place: StreamPlace | null }[];
  /** Each key the lineup names, with its space and scope. */
  readonly keys: Readonly<Record<string, readonly [space: string, scope: string | null]>>;
}

/** Works out these kinds' lineups again; a kind that no longer lines up loses its row. */
export async function workLineups(tx: Db, kinds: readonly { readonly kind_id: string; readonly org_id: string }[]): Promise<void> {
  for (const { kind_id: kind, org_id: org } of [...new Map(kinds.map((k) => [k.kind_id, k])).values()].sort((a, b) => (a.kind_id < b.kind_id ? -1 : 1))) {
    await tx.query('delete from program_lineups where kind_id = $1', [kind]);
    if (!(await tx.query("select 1 as x from item_kinds where id = $1 and root = 'roadmap-item'", [kind])).length) continue;
    const streams = await streamsPlaced(tx, org, [kind]);
    const named = [...new Set(streams.flatMap(({ stream: s }) => [...(s.top ? [s.top.key] : []), ...s.free.map((x) => x.key), ...s.skipped.map((x) => x.key), ...(s.next ? [s.next.key] : []), ...(s.start ? [s.start.first.key, ...s.start.needs] : [])]))];
    const at = named.length ? await tx.query<{ key: string; workspace_id: string; scope: string | null }>('select key, workspace_id, scope from items where org_id = $1 and key = any($2::text[])', [org, named]) : [];
    const data: LineupData = { streams, keys: Object.fromEntries(at.map((r) => [r.key, [r.workspace_id, r.scope] as const])) };
    await tx.query('insert into program_lineups (kind_id, org_id, data) values ($1, $2, $3::jsonb)', [kind, org, JSON.stringify(data)]);
  }
}

/** Every kind of the organizations that lines up, for a rebuild. */
export const LINEUP_KINDS = "select id as kind_id, org_id from item_kinds where root = 'roadmap-item' order by id";

/**
 * Each scope read's lineup from the kept lineups of the kinds it reads, by
 * label, in the order the live lineup lays them out (initiatives by place,
 * then each kind's work under no initiative), with `seen` the keys the
 * reader may see in that scope: each in a space they may open, counted
 * under the label.
 */
export async function keptLineups(db: Db, set: ScopeSet, kinds: ReadonlyMap<string, readonly string[]>, spaces: ReadonlySet<string>): Promise<Map<string, { readonly streams: StreamNext[]; readonly seen: Set<string> }>> {
  const all = [...new Set([...kinds.values()].flat())];
  const rows = all.length ? await db.query<{ kind_id: string; data: LineupData }>('select kind_id, data from program_lineups where kind_id = any($1::text[])', [all]) : [];
  const byKind = new Map(rows.map((r) => [r.kind_id, r.data]));
  return new Map(
    set.scopes.map((label) => {
      const mine = [...(kinds.get(label) ?? [])].sort().flatMap((k) => (byKind.has(k) ? [byKind.get(k)!] : []));
      const placed = mine.flatMap((d) => d.streams.filter((s) => s.place)).sort((a, b) => comparePlace(a.place!, b.place!));
      const loose = mine.flatMap((d) => d.streams.filter((s) => !s.place));
      const seen = new Set<string>();
      for (const d of mine) for (const [key, [space, scope]] of Object.entries(d.keys)) if (spaces.has(space) && topsOf(set, scope, space).includes(label)) seen.add(key);
      return [label, { streams: [...placed, ...loose].map((s) => s.stream), seen }];
    }),
  );
}

/** Every kept initiative of an organization, first to last in the lineup. */
export async function keptStreams(db: Db, orgId: string): Promise<StreamNext[]> {
  const rows = await db.query<{ data: LineupData }>('select data from program_lineups where org_id = $1 order by kind_id', [orgId]);
  return rows.flatMap((r) => r.data.streams.filter((s) => s.place)).sort((a, b) => comparePlace(a.place!, b.place!)).map((s) => s.stream);
}
