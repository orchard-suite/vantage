/**
 * The forecast as the hub keeps it (VAN-3030): flow read from the item
 * events, the open plan read from the items and their links, and the
 * Monte Carlo over both. A forecast is computed for the whole
 * organization and cached against the feed's last position and the day,
 * so any new event makes the next read compute it again. It is never
 * written to an item: an item's own dates stay what people set.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { NOT_WORK } from './not-work.ts';
import { dayOf } from '../day.ts';
import { HUB_VERSION } from '../version.ts';
import { parseTicket } from '../tracking/tickets.ts';
import { OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from '../tracking/sql-rules.ts';
import { FLOW_WINDOW_DAYS, measureFlow, type Flow, type FlowEvent, type ItemLog } from './flow.ts';
import { needKey } from './basis.ts';
import { simulate, type Forecast, type MilestoneForecast, type Plan, type PlanItem, type PlanLine, type PlanMilestone } from './simulate.ts';
import { laidOut } from '../tracking/next.ts';
import { sizeWeight } from './flow.ts';
import { waitsOnPerson, waitsOnProof } from '../tracking/worked.ts';
import { linesUp, type KindDef } from '../tracking/kinds.ts';
import { inService } from '../in-service.ts';
import { feedHead } from '../tracking/feed.ts';
import { BEGAN, CLASS_MOVES, EVENT_AT, inOrder } from './moves.ts';
import { linesOf, stepTimes } from './steps.ts';
import { eventOf, keyed } from '../models/event-keys.ts';
import { firstAt } from '../models/event-tallies.ts';
import { enqueue } from '../worker/jobs.ts';
import { epicsOf, growthAt } from './growth.ts';
import { withHolds } from './holds.ts';
import { playForecasts } from './replay.ts';
import { once } from '../load/loader.ts';
import { horizonSql } from '../tracking/item-facts.ts';
import { ownersOf, type Owners } from '../scopes/owning.ts';
import { entriesOf } from '../steering/rules.ts';
import { SIZE_DAYS, SIZE_SAMPLE } from '../tracking/size-scale.ts';
import { ITEM_TIME_SQL } from '../tracking/sizes.ts';

/** A wait on something outside the plan: a ticket in another tracker, a catalog run, or a record. */
export const OUTSIDE = /^(ticket|run|record):/;


const ROOT = "coalesce(k.root, '')";
const WORK = `${ROOT} <> all(array[${NOT_WORK.map((r) => `'${r}'`).join(', ')}])`;
const DAY = 86_400_000;

const ownerKeyOf = (kind: string | null, id: string | null): string | null => (kind && id ? `${kind}:${id}` : null);

/** The scope that owns a row's work, by id (VAN-3050). */
export const scopeOf = (owners: Owners, r: { readonly scope: string | null; readonly workspace_id: string; readonly owner_kind: string | null; readonly owner_id: string | null }): { scope?: string } => {
  const s = owners.of({ scope: r.scope, workspaceId: r.workspace_id, team: r.owner_kind === 'team' ? r.owner_id : null });
  return s ? { scope: s.id } : {};
};

/** One move or claim of an item that finished, with what flow reads of the item. */
interface Logged {
  readonly id: string;
  readonly key: string;
  readonly address: string;
  readonly scope: string | null;
  readonly workspace_id: string;
  readonly owner_kind: string | null;
  readonly owner_id: string | null;
  readonly size: string | null;
  readonly labels: unknown;
  readonly type: string;
  readonly at: Date;
  readonly class: FlowEvent['class'] | null;
  readonly agent: string | null;
  readonly copied: boolean;
}

/** The logs of the work items that finished in the window, for flow. */
export async function flowLogs(db: Db, orgId: string, now: Date, days = FLOW_WINDOW_DAYS): Promise<ItemLog[]> {
  const owners = await ownersOf(db, orgId);
  const since = new Date(now.getTime() - days * DAY);
  const rows = await db.query<Logged>(
    `with fin as (select e.item_id as id from ${keyed('$1', "'done'")} d ${eventOf('d', 'e')} where d.at > $2 and ${EVENT_AT} > $2
       union select i.id from items i where i.org_id = $1 and i.class = 'done' and i.tracked_at is not null and i.state_since > $2)
     select i.id, i.key, k.address, i.scope, i.workspace_id, i.owner_kind, i.owner_id, i.labels ->> 'size' as size, k.definition -> 'labels' as labels, e.type, e.at, e.class, e.agent, e.copied
       from fin join items i on i.id = fin.id join item_kinds k on k.id = i.kind_id cross join lateral (
         select m.position, m.type, m.class, null as agent, m.at, m.copied from ${CLASS_MOVES('i')} m
         union all select e.position, e.type, null, e.data ->> 'agentId', e.at, false from item_events e where e.item_id = i.id and e.type = 'claimed') e
      where ${WORK} and ${inService('i.workspace_id')} order by i.id, e.position`,
    [orgId, since],
  );
  const by = new Map<string, Logged[]>();
  for (const r of rows) (by.get(r.id) ?? by.set(r.id, []).get(r.id)!).push(r);
  return [...by.values()].map((mine): ItemLog => {
    const r = mine[0]!;
    const weight = sizeWeight(r.labels, r.size);
    const events = inOrder(mine).map((e): FlowEvent => ({ at: e.at.toISOString(), type: e.type === 'claimed' ? 'claimed' : e.type === 'created' ? 'created' : 'moved', ...(e.class ? { class: e.class } : {}), ...(e.agent ? { agent: e.agent } : {}) }));
    return { id: r.id, key: r.key, kind: r.address, owner: ownerKeyOf(r.owner_kind, r.owner_id), ...scopeOf(owners, r), ...(r.size ? { size: r.size } : {}), ...(weight ? { weight } : {}), ...(mine.some((e) => e.copied) ? { copied: true } : {}), events };
  });
}

/**
 * How many days of flow there are to measure, up to the window: an
 * organization that began tracking work last week has a week of pace,
 * not ninety days with most of them empty.
 */
export async function flowDays(db: Db, orgId: string, now: Date, days = FLOW_WINDOW_DAYS): Promise<number> {
  const first = await maybe<{ at: Date | null }>(db, `select ${firstAt('$1')} as at`, [orgId]);
  if (!first?.at) return days;
  return Math.min(days, Math.max(1, Math.ceil((now.getTime() - new Date(first.at).getTime()) / DAY)));
}

/** Flow over the window that ends now, from when the organization began tracking work if that is later. */
export async function flowNow(db: Db, orgId: string, now = new Date(), days = FLOW_WINDOW_DAYS): Promise<Flow> {
  return measureFlow(await flowLogs(db, orgId, now, days), now.toISOString(), days, await flowDays(db, orgId, now, days));
}

/**
 * The open plan: every open work item in the order it is worked (horizon,
 * then place, then age), and every open milestone. An item that waits only
 * on its proof is finished work, not work a lane does, and is left out: an
 * item that waits on it may start now (VAN-3058).
 */
export async function openPlan(db: Db, orgId: string, today = dayOf(), lines?: ReadonlyMap<string, string>): Promise<Plan> {
  // Each kind's definition is read once, not once an item.
  const kinds = new Map((await db.query<{ id: string; definition: KindDef }>(`select k.id, k.definition from item_kinds k where k.org_id = $1 and ${WORK}`, [orgId])).map((k) => [k.id, k.definition]));
  const owners = await ownersOf(db, orgId);
  const found = await db.query<{ id: string; key: string; address: string; scope: string | null; workspace_id: string; owner_kind: string | null; owner_id: string | null; class: PlanItem['class']; parent_id: string | null; started: Date | null; state: string; kind_id: string; size: string | null; start: string | null; copied: boolean }>(
    `select i.id, i.key, k.address, i.scope, i.workspace_id, i.owner_kind, i.owner_id, i.class, i.parent_id, i.state, i.kind_id, i.labels ->> 'size' as size, i.labels ->> 'start' as start,
            exists (select 1 from item_events m where m.item_id = i.id and m.type = 'created' and m.data ? 'imported') as copied,
            case when i.class = 'in-progress' then ${BEGAN('i')} end as started
       from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and i.class in ('not-started', 'in-progress') and ${WORK} and ${inService('i.workspace_id')}
      order by case ${horizonSql('i')} when 'now' then 0 when 'next' then 1 when 'later' then 2 else 3 end, i.rank nulls last, i.created_at, i.key`,
    [orgId],
  );
  const all = found.map((r) => ({ ...r, definition: kinds.get(r.kind_id)! }));
  // The kinds that line up as epics and their parts, already read above.
  const lineOf = await lineupOf(db, orgId, [...kinds].filter(([, d]) => linesUp(d)).map(([id]) => id));
  const rows = inLineup(
    all.filter((r) => !waitsOnProof(r.definition, r.state) && !waitsOnPerson(r.definition, r.state)),
    lineOf,
  );
  const ids = rows.map((r) => r.id);
  const links = ids.length ? await db.query<{ item_id: string; target: string; open: boolean; name: string }>(`select l.item_id, l.target, ${OPEN_WAIT} as open, ${WAIT_NAME} as name from ${WAIT_LINKS} l where l.item_id = any($1::text[])`, [ids]) : [];
  const parts = new Map<string, string[]>();
  for (const r of rows) if (r.parent_id) (parts.get(r.parent_id) ?? parts.set(r.parent_id, []).get(r.parent_id)!).push(r.id);
  const waits = new Map<string, typeof links>();
  for (const l of links) (waits.get(l.item_id) ?? waits.set(l.item_id, []).get(l.item_id)!).push(l);
  const items: PlanItem[] = rows.map((r) => {
    const mine = waits.get(r.id) ?? [];
    return {
      id: r.id,
      key: r.key,
      kind: r.address,
      owner: ownerKeyOf(r.owner_kind, r.owner_id),
      ...scopeOf(owners, r),
      ...(r.copied ? { copied: true } : {}),
      class: r.class,
      ...(r.class === 'in-progress' && r.started ? { started: new Date(r.started).toISOString() } : {}),
      waits: mine.filter((l) => !OUTSIDE.test(l.target)).map((l) => l.target),
      ...(r.class === 'not-started' && r.start && /^\d{4}-\d{2}-\d{2}$/.test(r.start) && r.start > today ? { starts: r.start } : {}),
      outside: mine.filter((l) => OUTSIDE.test(l.target) && l.open).map((l) => (l.target.startsWith('ticket:') ? (parseTicket(l.target)?.key ?? l.target) : l.name)),
      parts: parts.get(r.id) ?? [],
      ...(lines?.has(r.id) ? { step: lines.get(r.id)! } : {}),
      ...(lineOf.has(r.id) ? { line: lineOf.get(r.id)!.line } : {}),
      ...(r.size ? { size: r.size, ...(sizeWeight(r.definition.labels, r.size) ? { weight: sizeWeight(r.definition.labels, r.size)! } : {}) } : {}),
    };
  });
  const milestones = await openMilestones(db, orgId);
  return { today, items, milestones };
}

/** Each item in a line of the lineup (VAN-3165), with its line and its place in it, as the path reads them (VAN-3182). */
async function lineupOf(db: Db, orgId: string, kindIds: readonly string[]): Promise<Map<string, { line: PlanLine; at: number }>> {
  const { streams } = await laidOut(db, orgId, kindIds);
  const out = new Map<string, { line: PlanLine; at: number }>();
  for (const s of streams) {
    const line: PlanLine = { id: s.top?.id ?? `loose:${s.kindId}`, ...(s.top ? { key: s.top.key } : {}), running: s.leaves.some((n) => n.class === 'in-progress' || n.holders.length > 0) };
    s.leaves.forEach((n, at) => out.set(n.id, { line, at }));
  }
  return out;
}

/** The plan in the lineup's order: the items of each line take the places their line holds, first in the line first. */
function inLineup<T extends { readonly id: string }>(rows: readonly T[], lineOf: ReadonlyMap<string, { line: PlanLine; at: number }>): T[] {
  const out = [...rows];
  const held = new Map<string, number[]>();
  rows.forEach((r, i) => {
    const l = lineOf.get(r.id);
    if (l) (held.get(l.line.id) ?? held.set(l.line.id, []).get(l.line.id)!).push(i);
  });
  for (const places of held.values()) {
    const members = places.map((i) => rows[i]!).sort((a, b) => lineOf.get(a.id)!.at - lineOf.get(b.id)!.at);
    places.forEach((i, k) => (out[i] = members[k]!));
  }
  return out;
}

/**
 * How many items each owner's lane works at once, as the estate states
 * it, by `user:<id>` or `team:<id>`. A scope states hours a week
 * (`statedHours`), which is no count of items at once, so every such
 * lane is measured from its flow.
 */
export async function statedCapacity(_db: Db, _orgId: string): Promise<Map<string, number>> {
  return new Map();
}

/**
 * What a team with no history counts on (VAN-3050): the hours a week each
 * scope states, and the agent hours each kind's finished items of a size
 * took, where enough were measured. With no scope stating hours the second
 * is never read. A forecast played again asks as of its own moment, and
 * counts no work finished later.
 */
export async function statedHours(db: Db, orgId: string, at = new Date()): Promise<{ hours: Map<string, number>; needs: Map<string, number> }> {
  const hours = new Map([...(await entriesOf(db, orgId))].flatMap(([id, s]) => (s.rules.hours ? [[id, s.rules.hours] as const] : [])));
  if (!hours.size) return { hours, needs: new Map() };
  const rows = await db.query<{ address: string; size: string; seconds: number }>(
    `select k.address, i.labels ->> 'size' as size, percentile_cont(0.5) within group (order by r.seconds) as seconds
       from items i join item_kinds k on k.id = i.kind_id cross join lateral (${ITEM_TIME_SQL('i')}) r
      where i.org_id = $1 and i.labels ? 'size' and i.class = 'done' and i.state_since > $4::timestamptz - make_interval(days => $2) and i.state_since <= $4 and r.measured and r.seconds is not null
      group by 1, 2 having count(*) >= $3`,
    [orgId, SIZE_DAYS, SIZE_SAMPLE, at],
  );
  return { hours, needs: new Map(rows.map((r) => [needKey(r.address, r.size), Number(r.seconds) / 3600])) };
}

interface Kept {
  readonly position: number;
  readonly day: string;
  readonly version: string;
}

/** The forecast this process holds for each organization, and when it was made: the job makes one again at the same position once it judged more past ones. */
const memo = new WeakMap<Db, Map<string, Kept & { readonly made: string; readonly forecast: Forecast }>>();
/** The feed position each organization's refresh was last asked for, so a burst of reads asks once. */
const asked = new WeakMap<Db, Map<string, string>>();

/** Stores a forecast made at `at`, and answers when; a slower run that started earlier never replaces a newer one. */
async function store(db: Db, orgId: string, at: Kept, forecast: Forecast): Promise<string> {
  const rows = await db.query<{ made: string }>(
    `insert into forecasts (org_id, position, day, version, body, computed_at) values ($1, $2, $3, $4, $5, now())
       on conflict (org_id) do update set position = excluded.position, day = excluded.day, version = excluded.version, body = excluded.body, computed_at = now()
       where forecasts.version is distinct from excluded.version or excluded.position > forecasts.position or (excluded.position = forecasts.position and excluded.day >= forecasts.day)
       returning computed_at::text as made`,
    [orgId, at.position, at.day, at.version, JSON.stringify(forecast)],
  );
  return rows[0]?.made ?? '';
}

/**
 * The forecast job's whole work: computes the organization's forecast at the
 * feed's head and keeps it, then plays past forecasts not played yet
 * (VAN-3055). It asks for itself again while more wait, or when one it
 * played came due already, so the rate beside each forecast counts it.
 */
export async function keepForecast(db: Db, orgId: string, now = new Date(), version = HUB_VERSION): Promise<{ position: number }> {
  const at = { position: await feedHead(db, orgId), day: dayOf(now), version };
  await store(db, orgId, at, await withHolds(db, orgId, await computeForecast(db, orgId, now), now));
  const { more, came } = await playForecasts(db, orgId, now);
  if (more || came) await enqueue(db, { orgId, kind: 'forecast', payload: {}, dedupeKey: `forecast:${orgId}` });
  return { position: at.position };
}

/**
 * The organization's forecast: the one the forecast job keeps (VAN-3030).
 * A request never computes it while one this release made is kept: it
 * computes the whole open plan and its flow, seconds on a busy hub, and
 * every event would make the next request do it again. A kept forecast an
 * event or a new day left behind is served as it stands, and the job is
 * asked to make the next one, once for each feed position. Only a hub with
 * none kept by this release computes it here, since a release may change
 * how forecasts are made.
 */
export function forecastOf(db: Db, orgId: string, now = new Date(), version = HUB_VERSION): Promise<Forecast> {
  // Asked once a request: a page and the parts it draws each ask for it.
  return once(`forecast\n${orgId}\n${dayOf(now)}\n${version}`, ['forecasts', 'items', 'item_links', 'item_events'], () => readForecast(db, orgId, now, version));
}

async function readForecast(db: Db, orgId: string, now: Date, version: string): Promise<Forecast> {
  const day = dayOf(now);
  const mine = memo.get(db) ?? memo.set(db, new Map()).get(db)!;
  const hit = mine.get(orgId);
  // One read: the kept forecast's mark, its body only when this process holds another, and the feed's newest event, which says whether it is behind.
  const kept = await maybe<{ position: string; day: string; version: string | null; made: string; body: Forecast | null; head: string | null }>(
    db,
    `select f.position, f.day, f.version, f.computed_at::text as made, case when (f.position, f.day, f.version, f.computed_at::text) is distinct from ($2::bigint, $3::text, $4::text, $5::text) then f.body end as body,
            (select max(e.position) from item_events e where e.org_id = $1)::text as head
       from forecasts f where f.org_id = $1`,
    [orgId, hit?.position ?? null, hit?.day ?? null, hit?.version ?? null, hit?.made ?? null],
  );
  if (kept?.version !== version) {
    const at = { position: await feedHead(db, orgId), day, version };
    const forecast = await withHolds(db, orgId, await computeForecast(db, orgId, now), now);
    mine.set(orgId, { ...at, made: await store(db, orgId, at, forecast), forecast });
    return forecast;
  }
  const at = { position: Number(kept.position), day: kept.day, version };
  // The body holds every open item, so it is read only when this process holds another.
  const forecast = kept.body ?? hit!.forecast;
  mine.set(orgId, { ...at, made: kept.made, forecast });
  const head = Number(kept.head ?? 0);
  if (at.position >= head && at.day === day) return forecast;
  await askRefresh(db, orgId, `${head}/${day}`);
  return withMilestonesNow(db, orgId, forecast);
}

/** The organization's open milestones, each with its own date and the items toward it. */
async function openMilestones(db: Db, orgId: string): Promise<PlanMilestone[]> {
  const ms = await db.query<{ id: string; key: string; date: string | null; toward: string[] | null }>(
    `select i.id, i.key, i.labels ->> 'date' as date, (select array_agg(l.item_id order by l.item_id) from item_links l where l.rel = 'toward' and l.target = i.id) as toward
       from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.class in ('not-started', 'in-progress') and ${ROOT} = 'milestone' and ${inService('i.workspace_id')} order by i.key`,
    [orgId],
  );
  return ms.map((m) => ({ id: m.id, key: m.key, date: m.date && /^\d{4}-\d{2}-\d{2}$/.test(m.date) ? m.date : null, toward: m.toward ?? [] }));
}

/**
 * A kept forecast with each milestone as it stands now: its own date, the risk
 * judged against that date, and only the open ones. A milestone the kept
 * forecast never saw has its date and no range until the job runs.
 */
async function withMilestonesNow(db: Db, orgId: string, forecast: Forecast): Promise<Forecast> {
  const milestones: Record<string, MilestoneForecast> = {};
  for (const m of await openMilestones(db, orgId)) {
    const kept = forecast.milestones[m.id];
    const p85 = kept?.p85 ?? null;
    milestones[m.id] = { key: m.key, date: m.date, p50: kept?.p50 ?? null, p85, atRisk: !!(p85 && m.date && p85 > m.date), unforecast: kept?.unforecast ?? [], path: kept?.path ?? [], slack: kept?.slack ?? [], ...(kept?.like === undefined ? {} : { like: kept.like }) };
  }
  return { ...forecast, milestones };
}

/** Asks the forecast job to make the organization's next forecast, once for each mark this process sees. */
async function askRefresh(db: Db, orgId: string, mark: string): Promise<void> {
  const mine = asked.get(db) ?? asked.set(db, new Map()).get(db)!;
  if (mine.get(orgId) === mark) return;
  mine.set(orgId, mark);
  await enqueue(db, { orgId, kind: 'forecast', payload: {}, dedupeKey: `forecast:${orgId}` });
}

/** A forecast computed now, from flow and the open plan; a plan given is forecast in its place, as a proposal would leave it. */
export async function computeForecast(db: Db, orgId: string, now = new Date(), plan?: Plan): Promise<Forecast> {
  const lines = await linesOf(db, orgId);
  const times = await stepTimes(db, lines, now);
  const keys = times.size ? new Map((await db.query<{ id: string; key: string }>('select id, key from items where id = any($1::text[])', [[...times.keys()]])).map((r) => [r.id, r.key])) : new Map<string, string>();
  const steps = new Map([...times].map(([id, samples]) => [id, { key: keys.get(id) ?? id, samples }]));
  return simulate(plan ?? (await openPlan(db, orgId, dayOf(now), lines)), await flowNow(db, orgId, now), { capacity: await statedCapacity(db, orgId), ...(await statedHours(db, orgId, now)), steps, growth: growthAt(await epicsOf(db, orgId, await ownersOf(db, orgId)), now.getTime()) });
}
