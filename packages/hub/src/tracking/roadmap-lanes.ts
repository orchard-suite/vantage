/**
 * A roadmap's lanes read by one field (VAN-3050): the scope that owns the
 * work, so a department sees its teams side by side, or any other field an
 * item has (VAN-3043). A lane is a value of the field, never a thing kept
 * apart: the items stay where they are, and one with no value sits in a
 * lane that says so, last. In lanes by scope, each team's load over time
 * comes with them.
 */
import type { LaneField, RoadmapData, RoadmapItem } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import { normalAddress } from '../auth/address.ts';
import { orgPeople } from '../auth/people.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { ownersOf } from '../scopes/owning.ts';
import { loadOf } from '../steering/load-weeks.ts';
import { visibleWhere, type Reach } from './access.ts';
import type { KindRow } from './kinds.ts';
import { columnsFor } from './query-read.ts';

/** The fields every item has. A field and a label of one name read as the field, as a query does. */
const FIELDS: readonly LaneField[] = [
  { id: 'scope', text: 'Team' },
  { id: 'owner', text: 'Owner' },
  { id: 'state', text: 'State' },
  { id: 'epic', text: 'Epic' },
  { id: 'plan', text: 'Plan' },
  { id: 'parent', text: 'Parent' },
  { id: 'kind', text: 'Work type' },
  { id: 'workspace', text: 'Space' },
];
const KEYED = ['epic', 'plan', 'parent'] as const;
type Keyed = (typeof KEYED)[number];

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What a reader is offered to read lanes by: every item's own fields, then each label with a choice of values. The timeline's own lanes are its epics and parents already, so those two are read only when a caller names them. */
export function laneFieldsOf(kinds: readonly KindRow[]): LaneField[] {
  const labels = new Map<string, string>();
  for (const k of kinds) for (const l of k.definition.labels) if (l.type === 'choice' && !l.several && !FIELDS.some((f) => f.id === l.name)) labels.set(l.name, labels.get(l.name) ?? l.title ?? capital(l.name));
  return [...FIELDS.filter((f) => f.id !== 'epic' && f.id !== 'parent' && (f.id !== 'kind' || kinds.length > 1)), ...[...labels].map(([id, text]) => ({ id, text }))];
}

/** The field a caller names, any label of the kinds drawn among them; refused with the ones there are. */
export function laneFieldNamed(kinds: readonly KindRow[], id: string): LaneField {
  const label = kinds.flatMap((k) => k.definition.labels).find((l) => l.name === id);
  const found = FIELDS.find((f) => f.id === id) ?? (label ? { id, text: label.title ?? capital(id) } : undefined);
  if (!found) throw badRequest(`no field ${id} to read lanes by; the fields are ${[...new Set([...FIELDS, ...laneFieldsOf(kinds)].map((f) => f.id))].join(', ')}, or any label of the items drawn`);
  return found;
}

interface Lane {
  readonly id: string;
  readonly text: string;
}

/** The lane for items the field says nothing of. */
const NONE: Readonly<Record<string, string>> = { scope: 'No team', owner: 'Nobody', epic: 'No epic', plan: 'No plan', parent: 'No parent' };

/** The roadmap with its lanes read by the field: each item in the lane of its value, and in lanes by scope each team's load. */
export async function lanedBy(ctx: AppContext, p: Principal, reach: Reach, kinds: readonly KindRow[], data: RoadmapData, field: LaneField): Promise<RoadmapData> {
  const none: Lane = { id: '', text: NONE[field.id] ?? `No ${field.text.toLowerCase()}` };
  const laneOf = await valueOf(ctx, p, reach, kinds, data, field);
  const lanes = new Map<string, Lane>();
  // A parent whose parts are drawn is left to them, so it asks for no lane of its own.
  const split = new Set(data.items.map((i) => i.parent));
  const items = data.items.map((i): RoadmapItem => {
    const lane = laneOf(i) ?? none;
    if (!split.has(i.key) && !lanes.has(lane.id)) lanes.set(lane.id, lane);
    return { ...i, lane: lane.id };
  });
  const order = orderOf(kinds, field);
  const place = (l: Lane): number => (l.id === '' ? Infinity : order.has(l.id) ? order.get(l.id)! : order.size);
  const sorted = [...lanes.values()].sort((a, b) => place(a) - place(b) || a.text.localeCompare(b.text, undefined, { numeric: true }));
  const load = field.id === 'scope' && sorted.length ? await loadOf(ctx, p, sorted.map((l) => l.id).filter((id) => id && !id.startsWith(SPACE)), items.map((i) => i.key)) : [];
  return { ...data, byHorizon: false, lanesBy: field, lanes: sorted, items, ...(load.length ? { load } : {}) };
}

/** A space stands in for a team where no scope owns its work. */
const SPACE = 'space:';

/** The order a field's own values have: a lifecycle's states, a label's choices. Any other field's lanes go by name. */
function orderOf(kinds: readonly KindRow[], field: LaneField): ReadonlyMap<string, number> {
  const values = field.id === 'state' ? kinds.flatMap((k) => k.definition.states.map((s) => s.id)) : FIELDS.some((f) => f.id === field.id) ? [] : kinds.flatMap((k) => k.definition.labels.find((l) => l.name === field.id)?.choices ?? []);
  return new Map([...new Set(values)].map((v, i) => [v, i]));
}

/** How each item says its value of the field. */
async function valueOf(ctx: AppContext, p: Principal, reach: Reach, kinds: readonly KindRow[], data: RoadmapData, field: LaneField): Promise<(i: RoadmapItem) => Lane | undefined> {
  if (field.id === 'owner') {
    const { names } = await orgPeople(ctx.dbRead, p.orgId);
    return (i) => (i.owner ? { id: i.owner, text: names.get(normalAddress(i.owner) ?? '') ?? i.owner } : undefined);
  }
  if (field.id === 'state') return (i) => ({ id: i.state, text: i.stateText });
  const keys = data.items.map((i) => i.key);
  const keyed = KEYED.find((k): k is Keyed => k === field.id);
  if (keyed) {
    const columns = await columnsFor(ctx, p, keys, [keyed]);
    const at = (key: string): string | undefined => {
      const v = columns.get(key)?.[keyed];
      return v && v !== 'none' ? v : undefined;
    };
    const titles = await titlesOf(ctx, p, reach, keys.flatMap((k) => at(k) ?? []));
    return (i) => {
      const key = at(i.key);
      return key ? { id: key, text: titles.get(key) ?? key } : undefined;
    };
  }
  const [rows, owners] = await Promise.all([
    ctx.dbRead.query<{ key: string; kind_id: string; scope: string | null; workspace_id: string; slug: string; space: string; team: string | null; label: string | null }>(
      `select i.key, i.kind_id, i.scope, i.workspace_id, w.slug, w.name as space, case when i.owner_kind = 'team' then i.owner_id end as team, nullif(i.labels ->> $3::text, '') as label
         from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[])`,
      [p.orgId, keys, field.id],
    ),
    field.id === 'scope' ? ownersOf(ctx.dbRead, p.orgId) : undefined,
  ]);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return (i) => {
    const r = byKey.get(i.key);
    if (!r) return undefined;
    if (owners) {
      const owner = owners.of({ scope: r.scope, workspaceId: r.workspace_id, team: r.team });
      return owner ? { id: owner.id, text: owner.name } : { id: `${SPACE}${r.slug}`, text: r.space };
    }
    if (field.id === 'workspace') return { id: r.slug, text: r.space };
    if (field.id === 'kind') {
      const k = kinds.find((x) => x.id === r.kind_id);
      return k ? { id: k.address, text: k.name } : undefined;
    }
    return r.label ? { id: r.label, text: capital(r.label) } : undefined;
  };
}

/** The titles of these items, for the ones the reader may see. */
async function titlesOf(ctx: AppContext, p: Principal, reach: Reach, keys: readonly string[]): Promise<ReadonlyMap<string, string>> {
  if (!keys.length) return new Map();
  const vis = visibleWhere(reach, 3);
  const rows = await ctx.dbRead.query<{ key: string; title: string }>(`select i.key, i.title from items i where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, [...new Set(keys)], ...vis.params]);
  return new Map(rows.map((r) => [r.key, r.title]));
}
