/**
 * The plans Orchestrate lists on its left (VAN-3211), one line each: what
 * runs and how far along it is, what is ready to start and when someone
 * last read it, the last few that finished, and what was put away. A
 * person's own page lists the plans they or their teams own, wherever
 * those are; any other lists the plans of the spaces it draws. Beside
 * them, every builder at work now, by the plan its work is in, and the
 * started work that needs the reader or waits.
 */
import { minutesText } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, reachOf, visibleWhere } from '../tracking/access.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { planName } from '../tracking/plans.ts';
import { planGroups } from '../tracking/plan-measures.ts';
import { likelyDay, planFit } from '../tracking/plan-fit.ts';
import { ASIDE } from '../tracking/zoom-read.ts';
import type { AtWork } from '../tracking/fuse.ts';
import { openWaits, type OpenWait } from '../tracking/facts.ts';
import { asks } from '../tracking/questions.ts';
import { headOf } from '../tracking/question-shape.ts';
import type { Question } from '../tracking/state.ts';
import { startedOn } from '../tracking/started.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { deskOf } from '../desk/held.ts';
import { ITEM_FORMS } from '../desk/queue.ts';
import { isAsk } from '../desk/words.ts';
import { timeSetting } from '../time/settings.ts';
import { dayOf, dayText, minuteText, nearDay } from '../day.ts';
import { YOUR_TURN } from './go-words.ts';
import { runHref } from '../floor/words.ts';
import { itemUrl } from './work-views.ts';
import { readingsOf } from '../sprout/plan-refresh.ts';
import { checkedSoFar, locksOf, type Lock } from '../tracking/lock.ts';
import { reviewOpen, type Review } from '../tracking/review-shape.ts';
import { openKeys } from '../tracking/plan-refresh.ts';
import { viewNamed } from './orchestrate-filter.ts';
import { highAt, highName, viewAt, type AtWorkNow, type AtWorkRow, type PlanGroup, type PlanLine, type Stopped } from './orchestrate-page-model.ts';
import { planRefresh } from './plan-refresh.ts';

/** The most open plans listed, and how many of the finished. */
const OPEN_PLANS = 60;
const FINISHED = 3;

interface Row {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly class: string;
  readonly aside: boolean;
  readonly labels: Record<string, unknown>;
  readonly since: Date;
  readonly workspace: string;
  readonly workspace_id: string;
  readonly scope: string | null;
  readonly yours: boolean;
  readonly review: Review | null;
  readonly items: number;
  readonly shipped: number;
  readonly open: number;
  /** When its work was last read against what is true; read for one that has not started. */
  readonly checked: Date | null;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** The items the reader's Inbox holds an ask on: what needs them in a plan, by the one rule its own page groups by. */
const askKeys = async (ctx: AppContext, p: Principal): Promise<string[]> => (await deskOf(ctx, p, (s) => s)).desk.rows.filter((r) => isAsk(r.lane) && ITEM_FORMS.has(r.form)).map((r) => r.key);

/** Each plan in view, as its line. */
export async function planLines(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], own: boolean, today: string, views: Promise<readonly SavedQuery[]> | readonly SavedQuery[] = []): Promise<readonly PlanLine[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 4);
  const n = 4 + vis.params.length;
  const which = own ? `((i.owner_kind = 'user' and i.owner_id = $2) or (i.owner_kind = 'team' and i.owner_id = any($3::text[])))` : 'i.workspace_id = any($3::text[])';
  const list = own ? [...(p.teamIds ?? [])] : [...new Set(places.flatMap((x) => x.workspaces))];
  const read = (part: string, limit: number): Promise<Row[]> =>
    ctx.dbRead.query<Row>(
      `select i.id, i.key, i.title, i.class, ${ASIDE} as aside, i.labels, i.state_since as since, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, i.review, (i.owner_kind = 'user' and i.owner_id = $2) is true as yours, c.items, c.shipped, c.open,
              case when i.labels ? 'checked' and i.class = 'not-started' then (select max(e.at) from item_events e where e.item_id = i.id and e.type = 'changed' and e.data -> 'labels' ? 'checked') end as checked
         from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
         cross join lateral (select count(*) filter (where x.class <> 'parked')::int as items, count(*) filter (where x.class = 'done')::int as shipped, count(*) filter (where x.class not in ('done', 'parked'))::int as open from items x where x.plan_id = i.id) c
        where i.org_id = $1 and k.root = 'plan' and ${which} and ${part} and ${vis.sql} order by (i.review is not null and i.review -> 'ended' is null) desc, i.updated_at desc, i.key limit $${n}`,
      [p.orgId, p.userId, list, ...vis.params, limit],
    );
  const [open, done, asked, saved] = await Promise.all([read("i.class in ('not-started', 'in-progress')", OPEN_PLANS), read("i.class = 'done'", FINISHED), askKeys(ctx, p), views]);
  const running = open.filter((r) => r.class === 'in-progress');
  const drafts = open.filter((r) => !r.aside);
  const [mine, stands, checks] = await Promise.all([
    running.length && asked.length ? ctx.dbRead.query<{ key: string; plan: string }>("select key, plan_id as plan from items where org_id = $1 and key = any($2::text[]) and plan_id = any($3::text[]) and class not in ('done', 'parked')", [p.orgId, asked, running.map((r) => r.id)]) : [],
    Promise.all(running.map((r) => planGroups(ctx.dbRead, r.id))),
    checkWords(ctx, p, drafts),
  ]);
  const moved = await Promise.all(done.map((r) => movedOn(ctx, p, r)));
  const names = new Map([...saved.map((q) => [viewAt(q.slug), q.name] as const), ...places.map((x) => [`view:${highAt(x.id)}`, highName(x.name)] as const)]);
  const lane = (r: Row): string | undefined => places.find((x) => x.workspaces.includes(r.workspace_id) && (!x.holds || x.holds(r.workspace_id, r.scope)))?.id;
  const line = (r: Row): PlanLine => {
    const group: PlanGroup = r.class === 'in-progress' ? 'running' : r.class === 'done' ? 'finished' : r.aside ? 'aside' : 'ready';
    const at = group === 'running' ? stands[running.indexOf(r)]! : new Map<string, string>();
    const working = [...at.values()].filter((s) => s === 'working').length;
    // A builder at an item counts as at work, as At work now counts it, even while the item asks something too.
    const you = new Set(mine.filter((x) => x.plan === r.id && at.get(x.key) !== 'working').map((x) => x.key));
    const building = working + [...at].filter(([k, s]) => !you.has(k) && s === 'quiet').length;
    const end = text(r.labels['end']);
    const asks = group === 'finished' && r.yours && reviewOpen(r.review);
    const says = group === 'finished' ? reviewWords(r, today) ?? endedWords(r, moved[done.indexOf(r)]!, today) : checks.get(r.id) ?? (group === 'ready' ? readyWords(r, names, today) : undefined);
    const place = lane(r);
    return { key: r.key, title: r.title, href: itemUrl(r.workspace, r.key), group, items: r.items, shipped: r.shipped, open: r.open, building, working, you: you.size, ...(says ? { says } : {}), ...(asks ? { asks: true as const } : {}), ...(place ? { lane: place } : {}), ...(end ? { by: end } : {}), yours: r.yours };
  };
  return [...open, ...done].map(line);
}

/** Where the check of each plan stands, in a line: under way, with a question, or done with changes that wait on their person; none for a plan nobody has read again. */
async function checkWords(ctx: AppContext, p: Principal, plans: readonly Pick<Row, 'id' | 'key'>[]): Promise<Map<string, string>> {
  const ids = plans.map((r) => r.id);
  const [readings, locks] = await Promise.all([readingsOf(ctx.dbRead, p.orgId, ids), locksOf(ctx.dbRead, p.orgId, ids)]);
  const words = async (r: Pick<Row, 'id' | 'key'>): Promise<string | undefined> => {
    const lock = locks.get(r.id);
    if (lock) return lockedLine(await checkedSoFar(ctx.dbRead, lock), lock);
    if (!readings.has(r.id)) return undefined;
    const at = await planRefresh(ctx, p, r, await openKeys(ctx, p, r.id));
    if (at?.state === 'asks') return 'Its check needs an answer';
    return at?.state === 'ready' ? `${at.rows.length} change${at.rows.length === 1 ? '' : 's'} to look at` : undefined;
  };
  const found = await Promise.all(plans.map(async (r) => [r.id, await words(r)] as const));
  return new Map(found.flatMap(([id, w]) => (w ? [[id, w] as const] : [])));
}

/** A locked plan in a line: how far its check is, or that an agent works out its waits. */
const lockedLine = (so: { readonly read: number; readonly of: number } | undefined, l: Lock): string => (so ? `Locked, ${so.read} of ${so.of} checked` : l.why === 'plan' ? 'Locked while an agent works out its waits' : 'Locked');

/** The work a finished plan handed on, which its own count no longer holds, and the plan it went to. */
async function movedOn(ctx: AppContext, p: Principal, r: Row): Promise<{ readonly n: number; readonly to: string | null }> {
  const [m] = await ctx.dbRead.query<{ n: number; to: string | null }>(
    `select count(*)::int as n, min(o.title) as "to" from items i join items o on o.id = i.plan_id
      where i.org_id = $1 and i.plan_id <> $2 and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'planned' and e.data ->> 'was' = $3)`,
    [p.orgId, r.id, planName(r)],
  );
  return m ?? { n: 0, to: null };
}

/** Where a finished plan's review is (VAN-3211); none for a plan that asks for none. */
function reviewWords(r: Row, today: string): string | undefined {
  if (!r.review) return undefined;
  const { ended } = r.review;
  if (!ended) return r.yours ? 'In review: waits on you' : 'In review';
  return `${r.shipped} shipped, ${ended.how === 'finished' ? 'reviewed' : 'review skipped'} ${nearDay(dayOf(ended.at), today)}`;
}

/** What a finished plan did: all of it shipped, or how much, and where the rest went. */
function endedWords(r: Row, moved: { readonly n: number; readonly to: string | null }, today: string): string {
  const day = nearDay(dayOf(r.since), today);
  if (!r.items && !moved.n) return `Ended ${day} with nothing in it`;
  if (!moved.n) return r.shipped === r.items ? `All ${r.items} shipped by ${day}` : `${r.shipped} of ${r.items} shipped by ${day}`;
  return `${r.shipped} shipped by ${day}, ${moved.n} moved to ${moved.to}`;
}

/** A plan checked within the hour reads as just now. */
const JUST_MS = 3_600_000;
/** The day a plan was last read against what is true, as a person says it: `at` is the moment its label was set. */
export const checkedWords = (day: string, at: Date | null | undefined, today: string): string => (day === today && at && Date.now() - new Date(at).getTime() < JUST_MS ? 'just now' : nearDay(day, today));

/** Where a plan came from, and when its work was last read. */
function readyWords(r: Row, saved: ReadonlyMap<string, string>, today: string): string {
  if (!r.items) return 'Nothing in it yet';
  const [, kind, what = ''] = /^(view|epic|query):([\s\S]+)$/.exec(text(r.labels['from']) ?? '') ?? [];
  const view = kind === 'view' ? (viewNamed(what)?.name ?? saved.get(`view:${what}`) ?? what) : undefined;
  // A plan named for its view says it once.
  const from = view !== undefined ? (r.title.startsWith(view) ? undefined : `From the view ${view}`) : kind === 'epic' ? 'A whole epic' : kind === 'query' ? 'From a filter' : undefined;
  const day = text(r.labels['checked']);
  const checked = day ? checkedWords(day, r.checked, today) : undefined;
  if (from) return `${from}. ${checked ? `Checked ${checked}` : 'Never checked'}`;
  return checked ? `${checked === 'today' || checked === 'just now' ? 'Checked' : 'Last checked'} ${checked}` : 'Never checked';
}

/** The plans some work is in, by name; with `days`, the day each open one ends or is likely done. */
export async function plansNamed(ctx: AppContext, p: Principal, keys: readonly string[], days: boolean): Promise<Record<string, { readonly title: string; readonly by?: string }>> {
  if (!keys.length) return {};
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<{ key: string; title: string; open: boolean; end: string | null }>(`select i.key, i.title, i.class not in ('done', 'parked') as open, i.labels ->> 'end' as "end" from items i where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, [...keys], ...vis.params]);
  const today = dayOf();
  const setting = days ? await timeSetting(ctx.dbRead, p.orgId) : undefined;
  const by = async (r: (typeof rows)[number]): Promise<string | undefined> => {
    if (!setting || !r.open) return undefined;
    if (r.end) return r.end;
    return likelyDay(setting, await planFit(ctx, p, (await findItem(ctx, p, r.key)).item, today), today);
  };
  return Object.fromEntries(await Promise.all(rows.map(async (r) => {
    const day = await by(r);
    return [r.key, { title: r.title, ...(day ? { by: day } : {}) }] as const;
  })));
}

/** The most items that need the reader, and the most that wait, listed at once. */
const STOPPED_SHOWN = 30;

/** What started work begins after, naming only what the reader may see: it starts by itself once the last of it ends. */
function startsAfter(waits: readonly OpenWait[]): string {
  const [first] = waits.filter((w) => w.seen);
  if (!first) return 'starts after other work';
  return waits.length === 1 ? `starts after ${first.name}` : `starts after ${first.name} and ${waits.length - 1} more`;
}

/**
 * The started work the reader may see, in three parts. First, every builder
 * at work, by the plan its work is in, longest at it first. Then what stops
 * until the reader acts, the longest open question first: in a running plan
 * by the rule the plan's own page groups by, else by whose move it is. Last,
 * what waits on anything else: a walk-in (work a person started outside a
 * running plan) as a row, and a running plan's as a count, since the plan's
 * own page holds it. Only the first part takes places under the limit.
 */
export async function atWorkNow(ctx: AppContext, p: Principal, work: readonly AtWork[], spaces: readonly string[]): Promise<AtWorkNow> {
  const [reach, asked] = await Promise.all([reachOf(ctx, p), askKeys(ctx, p)]);
  const vis = visibleWhere(reach, 5);
  const rows = await ctx.dbRead.query<{ key: string; title: string; workspace: string; type: string | null; size: string | null; plan: string | null; plan_title: string | null; runs: boolean; at: Date | null; busy: boolean; questions: readonly Question[]; after: OpenWait[] | null }>(
    `select i.key, i.title, w.slug as workspace, i.labels ->> 'type' as type, i.labels ->> 'size' as size, pl.key as plan, pl.title as plan_title, coalesce(pl.class = 'in-progress', false) as runs, i.key = any($2::text[]) as busy, i.questions,
            case when i.key = any($2::text[]) then (select max(e.at) from item_events e where e.item_id = i.id and e.type = 'claimed') end as at,
            case when i.key <> all($2::text[]) and pl.class is distinct from 'in-progress' and not coalesce((i.go ->> 'past')::boolean, false) and not coalesce((i.go ->> 'paused')::boolean, false) and jsonb_array_length(i.questions) = 0 then ${openWaits(vis.sql)} end as after
       from items i join workspaces w on w.id = i.workspace_id left join items pl on pl.id = i.plan_id
      where i.org_id = $1 and ${vis.sql} and i.class in ('not-started', 'in-progress')
        and (i.key = any($2::text[]) or (i.go is not null and i.workspace_id = any($3::text[])) or (pl.class = 'in-progress' and i.key = any($4::text[])))
      order by at nulls last, i.go ->> 'at' desc, i.key`,
    [p.orgId, work.map((x) => x.key), [...new Set(spaces)], asked, ...vis.params],
  );
  const started = await startedOn(ctx, p, rows.map((r) => r.key));
  type Read = (typeof rows)[number];
  const row = (r: Read, says: string): AtWorkRow => {
    const s = started.get(r.key);
    return { key: r.key, title: r.title, href: itemUrl(r.workspace, r.key), ...(s ? { by: s.by } : {}), says, ...(r.after?.length ? { next: true as const } : {}), ...(r.type ? { type: r.type } : {}), ...(r.size ? { size: r.size } : {}) };
  };
  const groups = new Map<string, { plan?: { key: string; title: string }; rows: AtWorkRow[] }>();
  for (const r of rows.filter((x) => x.busy)) {
    const g = groups.get(r.plan ?? '') ?? groups.set(r.plan ?? '', { ...(r.plan && r.plan_title ? { plan: { key: r.plan, title: r.plan_title } } : {}), rows: [] }).get(r.plan ?? '')!;
    const minutes = r.at ? Math.max(1, Math.round((Date.now() - new Date(r.at).getTime()) / 60_000)) : undefined;
    g.rows.push(row(r, minutes === undefined ? 'just started' : `${sofar(minutes)} so far`));
  }
  const needs = new Set(asked);
  const still = rows.filter((x) => !x.busy && (started.has(x.key) || needs.has(x.key)));
  const who = { userId: p.userId, teamIds: p.teamIds ?? [] };
  const you = still
    .filter((r) => (r.runs ? needs.has(r.key) : !r.after?.length && started.get(r.key)?.yours))
    .map((r) => ({ r, q: r.questions.filter((q) => asks(q, who)).sort((a, b) => a.at.localeCompare(b.at))[0] }))
    .sort((a, b) => Number(!a.q) - Number(!b.q) || (a.q?.at ?? '').localeCompare(b.q?.at ?? ''));
  const mine = new Set(you.map((x) => x.r.key));
  // A question of a run the hub keeps opens in that agent's panel.
  const asking = you.flatMap(({ q }) => (q?.run ? [q.run] : []));
  const kept = new Set((asking.length ? await ctx.dbRead.query<{ id: string }>('select id from runs where org_id = $1 and agent_id is not null and id = any($2::text[])', [p.orgId, asking]) : []).map((r) => r.id));
  const rest = still.filter((r) => !mine.has(r.key));
  const loose = rest.filter((r) => !r.runs).sort((a, b) => Number(started.get(a.key)!.tone !== 'warn' || !!a.after?.length) - Number(started.get(b.key)!.tone !== 'warn' || !!b.after?.length));
  const plans = new Map<string, { key: string; title: string; n: number }>();
  for (const r of rest) if (r.runs) plans.set(r.plan!, { key: r.plan!, title: r.plan_title!, n: (plans.get(r.plan!)?.n ?? 0) + 1 });
  return {
    at: [...groups.values()].sort((a, b) => Number(!a.plan) - Number(!b.plan) || b.rows.length - a.rows.length),
    you: shown(you.map(({ r, q }) => ({ ...row(r, q ? `since ${sinceText(q.at)}` : r.runs ? YOUR_TURN : started.get(r.key)!.turn), ...(q ? { asks: q.header ?? headOf(q.text) } : {}), ...(q?.run && kept.has(q.run) ? { run: runHref(q.run) } : {}), ...(r.runs ? { plan: r.plan_title! } : {}) }))),
    waiting: { ...shown(loose.map((r) => row(r, r.after?.length ? startsAfter(r.after) : started.get(r.key)!.turn))), plans: [...plans.values()] },
  };
}

const shown = (rows: readonly AtWorkRow[]): Stopped => ({ rows: rows.slice(0, STOPPED_SHOWN), ...(rows.length > STOPPED_SHOWN ? { more: rows.length - STOPPED_SHOWN } : {}) });

/** The moment a wait began: its time today, with its weekday inside a week, else with its date. */
export function sinceText(at: string, today: string = dayOf()): string {
  const day = dayOf(at);
  const ago = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  if (ago === 0) return minuteText(at);
  return `${ago > 1 && ago < 7 ? dayText(day, today).split(',')[0] : nearDay(day, today)}, ${minuteText(at)}`;
}

/** Minutes someone has been at a thing: 31 min, then 1 h 04 m. */
export const sofar = (minutes: number): string => (minutes < 60 ? `${Math.round(minutes)} min` : minutesText(minutes));
