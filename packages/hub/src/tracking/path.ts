/**
 * The `#path` part of an item (VAN-3182): every step to its done, read
 * from the lineup's lines (next.ts) and its waits, across every program
 * on the hub, each step timed by its size as the Schedule times it
 * (schedule.ts). It reads the facts and leaves the plan to path-plan.ts.
 * An item the reader may not see is named only as one they may not see,
 * and still counts.
 */
import { minutesText, timeText } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { personLabels } from '../auth/people.ts';
import { itemLink, titledLink } from '../text/links.ts';
import { reachOf, visibleWhere, type Found } from './access.ts';
import { ASKED, AT_A_GATE, DATE_WAIT, ON_STEP } from './facts.ts';
import { kindById, type KindDef } from './kinds.ts';
import { buildersLimit } from './fuse.ts';
import { comparePlace, laidOutAt, streamKinds, type Laid, type StreamPlace } from './next.ts';
import { handsOut } from './go.ts';
import { pathOf, type Path, type PathItem, type PathLine, type PathWait, type PersonStep } from './path-plan.ts';
import { timeOf } from './schedule.ts';
import { sizeTimesIn } from './sizes.ts';
import { startsAt } from './start-asks.ts';
import { OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';
import { selfDaysIn } from './turn-reads.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** The most items one path reads; a path past it says so. */
export const PATH_ITEMS = 2_000;
/** The most steps one lane names; it counts the rest. */
export const LANE_STEPS = 15;
/** The most lanes one answer names; it counts the rest. */
export const PATH_LANES = 12;

export const HIDDEN = 'an item you may not see';

interface Row {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: string;
  readonly parent_id: string | null;
  readonly kind_id: string;
  readonly root: string | null;
  readonly space: string;
  readonly workspace: string;
  readonly size: string | null;
  readonly day: string | null;
  readonly holders: string[];
  readonly owner_kind: 'user' | 'team' | null;
  readonly owner_id: string | null;
  readonly asked: boolean;
  readonly step: boolean;
  readonly gate: boolean;
  readonly visible: boolean;
  readonly waits: { target: string; name: string; item: boolean; held: boolean }[];
}

/** These items, every open item under them, and the open items any of those wait on, however far, with what each waits on and is not closed, and whether the reader may see it. */
async function rowsOf(ctx: AppContext, orgId: string, ids: readonly string[], vis: { readonly sql: string; readonly params: readonly unknown[] }): Promise<Row[]> {
  return ctx.dbRead.query<Row>(
    `with recursive t(id) as (select unnest($2::text[]) union select n.id from t cross join lateral (
         select c.id from items c where c.parent_id = t.id and c.class in ('not-started', 'in-progress')
         union all select w.id from item_links l join items w on w.id = l.target where l.item_id = t.id and l.rel = 'waits-on' and w.class not in ('done', 'parked')) n)
     select i.id, i.key, i.title, i.state, i.class, i.parent_id, i.kind_id, k.root, i.workspace_id as space, w.slug as workspace, i.labels ->> 'size' as size,
            case when ${DATE_WAIT} then i.labels ->> 'start' end as day, i.holders, i.owner_kind, i.owner_id, ${ASKED} as asked, ${ON_STEP} as step, ${AT_A_GATE} as gate, (${vis.sql}) as visible,
            (select coalesce(json_agg(json_build_object('target', l.target, 'name', ${WAIT_NAME}, 'item', exists (select 1 from items x where x.id = l.target), 'held', l.rel = 'held') order by l.target), '[]'::json)
               from ${WAIT_LINKS} l where l.item_id = i.id and ${OPEN_WAIT}) as waits
       from items i join workspaces w on w.id = i.workspace_id join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.id in (select id from t)`,
    [orgId, [...ids], ...vis.params],
  );
}

/** A decision that waits on a person: a record not ruled, or a clash not settled. */
const DECISION_WAIT = /^(record|conflict):/;

const waitOf = (w: Row['waits'][number]): PathWait =>
  w.item ? { kind: 'item', id: w.target } : DECISION_WAIT.test(w.target) ? { kind: 'record', name: w.name, ...(w.held ? { held: true as const } : {}) } : { kind: 'outside', name: w.name };

/** The path to an item's done, as the reader may see it. */
export async function pathFor(ctx: AppContext, p: Principal, f: Found): Promise<{ path: Path; items: ReadonlyMap<string, PathItem>; capped: boolean }> {
  const orgId = f.item.orgId;
  const kindIds = await streamKinds(ctx.dbRead, orgId);
  // Only the lines the path reaches are read, each when an item in it is first reached: never every line of every program.
  const streams: { readonly s: Laid; readonly place: StreamPlace | null }[] = [];
  const defs = new Map<string, KindDef | undefined>();
  const lineOf = new Map<string, Laid>();
  const placed = new Set<string>();
  const place = async (ids: readonly string[]): Promise<void> => {
    const fresh = ids.filter((id) => !placed.has(id) && !lineOf.has(id));
    if (!fresh.length) return;
    for (const id of fresh) placed.add(id);
    const got = await laidOutAt(ctx.dbRead, orgId, kindIds, fresh);
    for (const [k, v] of got.defs) defs.set(k, v);
    // Every item of a line read here has its place now, so none of them is asked about again.
    for (const n of got.nodes) placed.add(n.id);
    for (const s of got.streams) {
      if (s.leaves.some((n) => lineOf.has(n.id))) continue;
      streams.push({ s, place: s.top ? [got.horizon(s.top), s.top.rank, s.top.changed, s.top.key] : null });
      for (const n of s.leaves) lineOf.set(n.id, s);
    }
  };
  await place([f.item.id]);

  const [reach, may] = await Promise.all([reachOf(ctx, p), startsAt(ctx, p)]);
  const vis = visibleWhere(reach, 3);
  // Read outward from the item: each round reads whole chains of waits, and the next the other items of the lines they cross.
  // The item's own line is known already, so the first round reads it too.
  const rows = new Map<string, Row>();
  const asked = new Set<string>();
  let want = [f.item.id, ...(lineOf.get(f.item.id)?.leaves.map((n) => n.id).filter((id) => id !== f.item.id) ?? [])];
  let capped = false;
  while (want.length) {
    if (rows.size >= PATH_ITEMS) {
      capped = true;
      break;
    }
    for (const id of want) asked.add(id);
    const read = await rowsOf(ctx, orgId, want, vis);
    for (const r of read) rows.set(r.id, r);
    await place(read.map((r) => r.id));
    const next = new Set<string>();
    for (const r of rows.values()) {
      for (const w of r.waits) if (w.item) next.add(w.target);
      const line = lineOf.get(r.id);
      if (line) for (const n of line.leaves) next.add(n.id);
    }
    want = [...next].filter((id) => !rows.has(id) && !asked.has(id));
  }

  const holders = [...rows.values()].flatMap((r) => r.holders);
  const people = holders.length ? await personLabels(ctx.dbRead, holders) : new Map<string, string>();
  // Only a kind with a sized item on the path reads its sizes; an item with no size is drawn at the default.
  const kinds = await Promise.all([...new Set([...rows.values()].filter((r) => r.size).map((r) => r.kind_id))].map((id) => kindById(ctx.dbRead, id)));
  const sized = await sizeTimesIn(ctx, p, kinds.filter((k) => k !== undefined));

  const open = (r: Row): boolean => r.class === 'not-started' || r.class === 'in-progress';
  const kids = new Map<string, string[]>();
  for (const r of rows.values()) if (r.parent_id && open(r)) (kids.get(r.parent_id) ?? kids.set(r.parent_id, []).get(r.parent_id)!).push(r.id);
  const leavesOf = (id: string): string[] => (kids.get(id) ?? []).flatMap((c) => (kids.get(c)?.length ? leavesOf(c) : [c]));
  const items = new Map<string, PathItem>();
  for (const r of rows.values()) {
    const holder = r.holders.map((h) => people.get(h) ?? h).join(', ');
    items.set(r.id, {
      id: r.id,
      key: r.key,
      title: r.title,
      workspace: r.workspace,
      state: r.state,
      open: open(r),
      started: r.class === 'in-progress',
      ...(r.size ? { size: r.size } : {}),
      time: timeOf(sized.get(r.kind_id) ?? [], r.size ?? undefined),
      ...(holder ? { holder } : {}),
      ...(r.owner_kind && r.owner_id ? { owner: { kind: r.owner_kind, id: r.owner_id } } : {}),
      asked: r.asked,
      step: r.step,
      gate: r.gate,
      ...(r.day ? { day: r.day } : {}),
      waits: r.waits.map(waitOf),
      leaves: leavesOf(r.id),
      visible: r.visible,
      ...(handsOut(p, reach.roles.get(r.space), r.root) ? { takes: true as const, ...(may(r.space) ? {} : { asks: true as const }) } : {}),
    });
  }
  // The lines in the lineup's order: initiatives by their place, then work under no initiative, kind by kind.
  const looseAt = (s: Laid): number => kindIds.indexOf(s.kindId);
  const ordered = [...streams].sort((a, b) => (a.place && b.place ? comparePlace(a.place, b.place) : a.place ? -1 : b.place ? 1 : looseAt(a.s) - looseAt(b.s))).map((x) => x.s);
  const lines: PathLine[] = ordered
    .filter((s) => s.leaves.some((n) => rows.has(n.id)))
    .map((s) => ({
      id: s.top?.id ?? `loose:${s.kindId}`,
      ...(s.top ? { top: { key: s.top.key, title: s.top.title, workspace: s.top.workspace } } : { kind: defs.get(s.kindId)?.name ?? 'its kind' }),
      running: s.leaves.some((n) => n.class === 'in-progress' || n.holders.length > 0),
      leaves: s.leaves.map((n) => n.id),
    }));
  // A line runs as many at once as builders over the item's scope allow (VAN-3211); with no line and nothing started, the limit changes nothing, so it is not read.
  const builders = lines.length || [...items.values()].some((x) => x.started) ? await buildersLimit(ctx.dbRead, p.orgId, f.item.scope ?? (await workspaceById(ctx.dbRead, f.item.workspaceId))?.scope ?? null) : undefined;
  const later = f.item.class === 'not-started' && f.item.plan ? (await selfDaysIn(ctx.dbRead, [f.item.plan.id])).size > 0 : false;
  return { path: pathOf({ target: f.item.id, items, lines, ...(builders !== undefined ? { builders } : {}), ...(later ? { later } : {}) }), items, capped };
}

/** The `#path` part of an item. */
export async function pathPart(ctx: AppContext, p: Principal, f: Found): Promise<string> {
  const { path, items, capped } = await pathFor(ctx, p, f);
  const key = f.item.key;
  if (path.done) return `${key} path: it is ${f.item.state}; nothing stands before it`;
  const name = (id: string): string => {
    const it = items.get(id);
    if (!it || !it.visible) return HIDDEN;
    return titledLink(it.key, it.title, itemLink(ctx, it.workspace, it.key));
  };
  const lineName = (l: PathLine): string => (l.top ? titledLink(l.top.key, l.top.title, itemLink(ctx, l.top.workspace, l.top.key)) : looseName(l));
  const steps = path.lanes.reduce((n, l) => n + l.steps.length, 0);
  const out: string[] = [];
  out.push(
    `${key} path to done: ${steps} step${steps === 1 ? '' : 's'} in ${path.lanes.length} lane${path.lanes.length === 1 ? '' : 's'}${path.person.length ? `, after ${path.person.length} person step${path.person.length === 1 ? '' : 's'}` : ''}. Done ${minutesText(path.likely)} likely, ${minutesText(path.late)} late, in agent time once the lanes move; all the work ${minutesText(path.work)}.`,
  );
  if (path.unsized.length) out.push(`no size, drawn at a default time: ${path.unsized.map(name).join(', ')}`);
  if (path.person.length) out.push('person steps first, each one this item cannot finish without; no lane they hold moves until each is done:', ...path.person.map((s) => `  ${personLine(s, name, lineName)}`));
  out.push('lanes, side by side; each takes its steps in the lineup, as many at once as builders allow (guide#the-one-order):');
  for (const [i, l] of path.lanes.slice(0, PATH_LANES).entries()) {
    out.push(`  lane ${i + 1}: ${l.line ? `${lineName(l.line)}, ${l.line.running ? 'running' : 'runs nothing yet'}` : `${name(l.steps[0]!.id)}, in no epic's line`}`);
    // A line the item only crosses names the steps it needs; what runs ahead of them there is a count, never a list.
    const own = l.steps.some((s) => s.why === 'target' || s.why === 'part');
    const shown = own ? l.steps : l.steps.filter((s) => s.need);
    const ahead = l.steps.length - shown.length;
    for (const [j, s] of shown.slice(0, LANE_STEPS).entries()) {
      const it = items.get(s.id)!;
      const tag = s.why === 'target' ? '  <- this item' : s.why === 'part' ? `  part of ${key}` : s.why === 'started' ? '  started' : s.why === 'wait' ? `  ${s.by && items.get(s.by)?.visible ? items.get(s.by)!.key : key} waits on it` : '';
      out.push(`    ${j + 1}. ${name(s.id)}  ${it.state}  ${it.size ?? 'no size'}  ${timeText(it.time)}  ends ${minutesText(s.likely)} to ${minutesText(s.late)}${tag}`);
    }
    if (shown.length > LANE_STEPS) out.push(`    and ${shown.length - LANE_STEPS} more in this lane`);
    if (ahead) out.push(`    and ${ahead} other item${ahead === 1 ? '' : 's'} of this line run${ahead === 1 ? 's' : ''} first; ${ahead === 1 ? 'it delays' : 'they delay'} the step${shown.length === 1 ? '' : 's'} above and block${ahead === 1 ? 's' : ''} nothing`);
    if (own) for (const x of l.skipped.slice(0, 5)) out.push(`    passed over now: ${name(x.id)}: ${x.why}`);
  }
  if (path.lanes.length > PATH_LANES) out.push(`  and ${path.lanes.length - PATH_LANES} more lanes`);
  if (path.outside.length) out.push('outside the hub, with no known end:', ...path.outside.map((o) => `  ${o.name}, which ${name(o.for)} waits on`));
  if (path.chain.length > 1) out.push(`longest chain: ${path.chain.map((id) => items.get(id)?.visible ? items.get(id)!.key : HIDDEN).join(' -> ')}`);
  if (path.fast.length)
    out.push(
      'fast path past the person steps, none taken; each is the owner\'s act, through the chief of staff:',
      ...path.fast.map((a) => `  place ${name(a.id)} first in ${lineName(a.line)}: ${a.ahead} fewer step${a.ahead === 1 ? '' : 's'} before it`),
    );
  if (capped) out.push(`the path reached ${PATH_ITEMS} items and stops there; read a wait's own path with vantage_read <key>#path`);
  out.push('times are agent time from each size (vantage_outline <kind>#sizes); a forecast in days: vantage_read ' + key + '#forecast');
  return out.join('\n');
}

/** A line of work under no initiative, by the kind it belongs to. */
export const looseName = (l: PathLine): string => `the ${l.kind ?? 'items'} items under no epic`;

/** A person step in words; `text` makes a plain value safe where the words go (HTML on the page). */
export function personLine(s: PersonStep, name: (id: string) => string, lineName: (l: PathLine) => string, text: (v: string) => string = (v) => v): string {
  switch (s.kind) {
    case 'handout':
      return `hand out ${lineName(s.line)}: its line runs nothing yet, and anyone who may hand it to agents starts it (VAN-3211)`;
    case 'question':
      return s.step ? `do the open step on ${name(s.id)}` : `answer the open question on ${name(s.id)}`;
    case 'record':
      return s.held ? `rule ${text(s.name)}: it would change what ${name(s.for)} is built on, so it holds it` : `rule ${text(s.name)}: ${name(s.for)} waits on it`;
    case 'held':
      return `${name(s.id)} is held by ${text(s.by)}`;
    case 'day':
      return `${name(s.id)} waits for its start day, ${text(s.day)}`;
    case 'gate':
      return `approve ${name(s.id)}: it waits at a gate only a person passes`;
  }
}
