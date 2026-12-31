/**
 * Past forecasts, played again (VAN-3055). For each piece of work, and each
 * milestone, the hub forecasts it as of the moment work on it began, from
 * the events up to then and nothing later: the open plan as it stood, and
 * the flow measured so far, through the same simulation. It keeps the day
 * the 85 percent line fell on, and the same day for each item it waited
 * on. holds.ts judges those days.
 *
 * A piece of work with no parts and no waits rests on flow alone, so it is
 * played by itself. Anything else is played in the whole open plan of that
 * moment, since other work takes the lanes it waits for. The work stands
 * in the order its plan and place gave it, without the order the lineup
 * adds. The forecast job plays a few at a time.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { inService } from '../in-service.ts';
import type { KindDef } from '../tracking/kinds.ts';
import { parentOf } from '../tracking/link-shape.ts';
import { fold, type EventData, type ItemEvent, type ItemState } from '../tracking/state.ts';
import { waitsOnPerson, waitsOnProof } from '../tracking/worked.ts';
import { firstAt } from '../models/event-tallies.ts';
import { FLOW_WINDOW_DAYS, measureFlow, sizeWeight, type Flow, type ItemLog } from './flow.ts';
import { HOLD_DAYS } from './holds.ts';
import { NOT_WORK } from './not-work.ts';
import { flowLogs, OUTSIDE, scopeOf, statedCapacity, statedHours } from './plan.ts';
import { ownersOf, type Owners } from '../scopes/owning.ts';
import { simulate, type Plan, type PlanItem, type PlanMilestone } from './simulate.ts';
import { linesOf, stepRuns, stepTimesAt, type StepRun } from './steps.ts';

/** How forecasts are played now. Raise it when the simulation or this file changes what a forecast says: every kept one is played again. */
export const REPLAY_HOW = 2;
/** How far back work may have begun and still be played: a long piece of work whose line falls in the window began well before it. */
export const REPLAY_DAYS = HOLD_DAYS * 2;
/** How many forecasts one run plays; the rest wait for the next run, which it asks for. */
export const REPLAYS_A_RUN = 100;

const DAY = 86_400_000;

interface Due {
  readonly id: string;
  readonly at: Date;
}

/** The work and the milestones that began with no forecast played yet, newest first. */
async function due(db: Db, orgId: string, now: Date): Promise<Due[]> {
  const begun = (item: string): string => `(select min(e.at) from item_events e where e.item_id = ${item} and e.type in ('created', 'moved') and e.data ->> 'class' = 'in-progress')`;
  return db.query<Due>(
    `select x.id, x.at from (
       select i.id, case when coalesce(k.root, '') = 'milestone'
           then (select min(greatest(t.linked, t.began)) from (select ${begun('l.item_id')} as began, (select max(e.at) from item_events e where e.item_id = l.item_id and e.type = 'linked' and e.data ->> 'rel' = 'toward' and e.data ->> 'target' = i.id) as linked
                   from item_links l where l.rel = 'toward' and l.target = i.id) t where t.began is not null and t.linked is not null)
           else ${begun('i.id')} end as at
         from items i join item_kinds k on k.id = i.kind_id
        where i.org_id = $1 and (coalesce(k.root, '') = 'milestone' or coalesce(k.root, '') <> all($2::text[])) and i.updated_at > $3 and ${inService('i.workspace_id')}
          and not exists (select 1 from forecast_replays r where r.item_id = i.id and r.how = $4)) x
      where x.at > $3 and x.at <= $5 order by x.at desc limit $6`,
    [orgId, [...NOT_WORK], new Date(now.getTime() - REPLAY_DAYS * DAY), REPLAY_HOW, now, REPLAYS_A_RUN + 1],
  );
}

/** What of the past a run plays from, read once. */
interface Past {
  readonly logs: readonly ItemLog[];
  readonly first: number | undefined;
  readonly lines: ReadonlyMap<string, string>;
  readonly runs: readonly StepRun[];
  readonly capacity: ReadonlyMap<string, number>;
  /** Which scope owns each piece of work, by the tree as it is now. */
  readonly owners: Owners;
  readonly kinds: ReadonlyMap<string, { readonly address: string; readonly definition: KindDef; readonly root: string }>;
}

/** The flow as it was measured at a moment: the window up to it, from the moves made by then. */
function flowAt(past: Past, at: Date): Flow {
  const t = at.getTime();
  const days = past.first === undefined ? FLOW_WINDOW_DAYS : Math.min(FLOW_WINDOW_DAYS, Math.max(1, Math.ceil((t - past.first) / DAY)));
  const upTo = past.logs.map((l) => ({ ...l, events: l.events.filter((e) => Date.parse(e.at) <= t) })).filter((l) => l.events.length > 0);
  return measureFlow(upTo, at.toISOString(), days);
}

/** What the replay folds of an item: what makes, moves, links, orders, owns, and labels it. */
const FOLDED = ['created', 'moved', 'mirrored', 'changed', 'linked', 'unlinked', 'assigned', 'scoped', 'placed', 'planned', 'rekinded', 'restated', 'relabeled', 'relocated', 'split', 'merged', 'discarded', 'restored'];

/** The events of these items up to a moment, in the order they happened. */
async function eventsOf(db: Db, ids: readonly string[], until: Date): Promise<ItemEvent[]> {
  const rows = await db.query<{ position: string; id: string; item_id: string; at: Date; data: EventData; by: ItemEvent['by'] }>(
    'select e.position, e.id, e.item_id, e.at, e.data, e.actor_kind as by from item_events e where e.item_id = any($1::text[]) and e.type = any($2::text[]) and e.at <= $3 order by e.at, e.position',
    [ids, FOLDED, until],
  );
  return rows.map((r) => ({ position: Number(r.position), id: r.id, itemId: r.item_id, at: new Date(r.at).toISOString(), data: r.data, ...(r.by ? { by: r.by } : {}) }));
}

/** Items as they stand after some of their events, and when each first got under way. */
class Standing {
  readonly items = new Map<string, ItemState>();
  readonly began = new Map<string, string>();
  constructor(private readonly orgId: string) {}
  take(e: ItemEvent): void {
    const before = this.items.get(e.itemId);
    if ((e.data.type === 'created') === (before !== undefined)) return;
    const s = fold(before, e, this.orgId);
    this.items.set(e.itemId, s);
    if ((e.data.type === 'created' || e.data.type === 'moved') && s.class === 'in-progress' && !this.began.has(s.id)) this.began.set(s.id, e.at);
  }
}

const isOpen = (s: ItemState): boolean => !s.discarded && (s.class === 'not-started' || s.class === 'in-progress');

/** The open plan as it stood: the work in the order its horizon, place, and age gave it, and the milestones. */
function planAt(past: Past, stand: Standing, today: string): Plan {
  const kindOf = (s: ItemState) => past.kinds.get(s.kindId);
  const horizon = (s: ItemState): number => {
    const plan = s.plan ? stand.items.get(s.plan.id) : undefined;
    return plan?.class === 'in-progress' ? 0 : plan?.class === 'not-started' ? 1 : 2;
  };
  const open = [...stand.items.values()].filter(isOpen);
  const works = open
    .filter((s) => {
      const k = kindOf(s);
      return k && !(NOT_WORK as readonly string[]).includes(k.root) && !waitsOnProof(k.definition, s.state) && !waitsOnPerson(k.definition, s.state);
    })
    .map((s) => ({ s, near: horizon(s) }))
    .sort((a, b) => a.near - b.near || (a.s.rank === b.s.rank ? 0 : a.s.rank === null ? 1 : b.s.rank === null ? -1 : a.s.rank < b.s.rank ? -1 : 1) || a.s.createdAt.localeCompare(b.s.createdAt) || a.s.key.localeCompare(b.s.key))
    .map((x) => x.s);
  const parts = new Map<string, string[]>();
  for (const s of works) {
    const up = parentOf(s);
    if (up) (parts.get(up) ?? parts.set(up, []).get(up)!).push(s.id);
  }
  const items = works.map((s): PlanItem => {
    const k = kindOf(s)!;
    const size = typeof s.labels['size'] === 'string' ? s.labels['size'] : undefined;
    const weight = sizeWeight(k.definition.labels, size);
    const start = s.labels['start'];
    const step = past.lines.get(s.id);
    return {
      id: s.id,
      key: s.key,
      kind: k.address,
      owner: s.owner ? `${s.owner.kind}:${s.owner.id}` : null,
      ...scopeOf(past.owners, { scope: s.scope, workspace_id: s.workspaceId, owner_kind: s.owner?.kind ?? null, owner_id: s.owner?.id ?? null }),
      class: s.class as PlanItem['class'],
      ...(s.class === 'in-progress' && stand.began.has(s.id) ? { started: stand.began.get(s.id)! } : {}),
      waits: s.links.filter((l) => l.rel === 'waits-on' && !OUTSIDE.test(l.target)).map((l) => l.target),
      ...(s.class === 'not-started' && typeof start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(start) && start > today ? { starts: start } : {}),
      outside: [],
      parts: parts.get(s.id) ?? [],
      ...(step ? { step } : {}),
      ...(size ? { size, ...(weight ? { weight } : {}) } : {}),
    };
  });
  const toward = new Map<string, string[]>();
  for (const s of stand.items.values()) if (!s.discarded) for (const l of s.links) if (l.rel === 'toward') (toward.get(l.target) ?? toward.set(l.target, []).get(l.target)!).push(s.id);
  const milestones = open.filter((s) => kindOf(s)?.root === 'milestone').map((s): PlanMilestone => ({ id: s.id, key: s.key, date: null, toward: toward.get(s.id) ?? [] }));
  return { today, items, milestones };
}

/** Everything an item waited on in a plan, by its own waits, its parts', and theirs in turn; for a milestone, those of the work toward it. */
function waitedOn(plan: Plan, id: string): Set<string> {
  const byId = new Map(plan.items.map((x) => [x.id, x]));
  const seen = new Set<string>();
  const out = new Set<string>();
  const go = (at: string): void => {
    if (seen.has(at)) return;
    seen.add(at);
    const x = byId.get(at);
    if (!x) return;
    for (const w of x.waits) if (byId.has(w)) (out.add(w), go(w));
    x.parts.forEach(go);
  };
  go(id);
  plan.milestones.find((m) => m.id === id)?.toward.forEach(go);
  return out;
}

/** Plays the forecasts not played yet, up to a run's worth. Answers whether more wait, and whether any it played has come due. */
export async function playForecasts(db: Db, orgId: string, now = new Date()): Promise<{ played: number; more: boolean; came: boolean }> {
  const found = await due(db, orgId, now);
  const want = found.slice(0, REPLAYS_A_RUN).map((d) => ({ id: d.id, at: new Date(d.at) })).reverse();
  if (!want.length) return { played: 0, more: false, came: false };
  const [from, until] = [want[0]!.at, want.at(-1)!.at];
  const lines = await linesOf(db, orgId);
  const first = (await maybe<{ at: Date | null }>(db, `select ${firstAt('$1')} as at`, [orgId]))?.at;
  const past: Past = {
    logs: await flowLogs(db, orgId, now, FLOW_WINDOW_DAYS + Math.ceil((now.getTime() - from.getTime()) / DAY)),
    first: first ? new Date(first).getTime() : undefined,
    lines,
    runs: await stepRuns(db, lines),
    capacity: await statedCapacity(db, orgId),
    owners: await ownersOf(db, orgId),
    kinds: new Map((await db.query<{ id: string; address: string; definition: KindDef; root: string | null }>('select id, address, definition, root from item_kinds where org_id = $1', [orgId])).map((k) => [k.id, { address: k.address, definition: k.definition, root: k.root ?? '' }])),
  };
  // Work with no wait and nothing under it by then reads its own events alone; the rest reads everything that was open.
  const ids = want.map((d) => d.id);
  const above = new Set((await db.query<{ target: string }>("select distinct target from item_links where rel in ('part-of', 'toward') and target = any($1::text[])", [ids])).map((r) => r.target));
  const own = new Map<string, ItemEvent[]>();
  for (const e of await eventsOf(db, ids, until)) (own.get(e.itemId) ?? own.set(e.itemId, []).get(e.itemId)!).push(e);
  const alone = new Map<string, Standing>();
  for (const d of want) {
    if (above.has(d.id)) continue;
    const s = new Standing(orgId);
    for (const e of own.get(d.id) ?? []) if (Date.parse(e.at) <= d.at.getTime()) s.take(e);
    if (!s.items.get(d.id)?.links.some((l) => l.rel === 'waits-on' && !OUTSIDE.test(l.target))) alone.set(d.id, s);
  }
  const whole = want.filter((d) => !alone.has(d.id));
  const events = whole.length
    ? await eventsOf(db, (await db.query<{ id: string }>("select id from items where org_id = $1 and created_at <= $2 and (class in ('not-started', 'in-progress') or updated_at >= $3)", [orgId, until, whole[0]!.at])).map((r) => r.id), until)
    : [];
  const all = new Standing(orgId);
  let next = 0;
  let came = false;
  const today = dayOf(now);
  for (const d of want) {
    const t = d.at.getTime();
    let stand = alone.get(d.id);
    if (!stand) {
      for (; next < events.length && Date.parse(events[next]!.at) <= t; next++) all.take(events[next]!);
      stand = all;
    }
    const plan = planAt(past, stand, dayOf(d.at));
    const steps = new Map([...stepTimesAt(past.runs, d.at)].map(([id, samples]) => [id, { key: id, samples }]));
    const fc = simulate(plan, flowAt(past, d.at), { capacity: past.capacity, ...(await statedHours(db, orgId, d.at)), steps });
    const p85 = (fc.items[d.id] ?? fc.milestones[d.id])?.p85 ?? null;
    const waits = Object.fromEntries([...waitedOn(plan, d.id)].flatMap((w) => (fc.items[w] ? [[w, fc.items[w]!.p85]] : [])));
    came ||= p85 !== null && p85 < today;
    await db.query(
      `insert into forecast_replays (item_id, org_id, made_at, p85, waits, how) select $1, $2, $3, $4, $5, $6 where exists (select 1 from item_rows where id = $1)
         on conflict (item_id) do update set made_at = excluded.made_at, p85 = excluded.p85, waits = excluded.waits, how = excluded.how`,
      [d.id, orgId, d.at, p85, JSON.stringify(waits), REPLAY_HOW],
    );
  }
  return { played: want.length, more: found.length > want.length, came };
}
