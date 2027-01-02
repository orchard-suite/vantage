/**
 * The plans Orchestrate lists on its left (VAN-3211), one line each: what
 * runs and how far along it is, what is ready to start and when someone
 * last read it, the last few that finished, and what was put away. A
 * person's own page lists the plans they or their teams own, wherever
 * those are; any other lists the plans of the spaces it draws. Beside
 * them, every builder at work now, by the plan its work is in, and the
 * started work that needs the reader or waits.
 */
import { selfStartDay, type SelfStart } from '../tracking/plan-auto.ts';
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
import { askTitle } from '../tracking/question-shape.ts';
import type { ItemState, Question } from '../tracking/state.ts';
import { startedOn } from '../tracking/started.ts';
import { asksOf, type RunAskRow } from '../tracking/run-asks.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { deskOf } from '../desk/held.ts';
import { ITEM_FORMS, type DeskRow } from '../desk/queue.ts';
import { isAsk } from '../desk/words.ts';
import { timeSetting } from '../time/settings.ts';
import { dayName, dayOf, dayText, minuteText, nearDay } from '../day.ts';
import { seenEnds, type HeldEnd } from '../tracking/held-up.ts';
import { waitOnIt, YOUR_TURN } from './go-words.ts';
import { runHref } from '../floor/words.ts';
import { itemUrl } from './work-views.ts';
import { readingsOf } from '../sprout/plan-refresh.ts';
import { checkedSoFar, locksOf, type Lock } from '../tracking/lock.ts';
import { reviewOpen, type Review } from '../tracking/review-shape.ts';
import { openKeys } from '../tracking/plan-refresh.ts';
import { viewNamed } from './orchestrate-filter.ts';
import { highAt, highName, viewAt, type AtWorkNow, type AtWorkRow, type PlanGroup, type PlanLine, type Stopped, type WaitingPlan } from './orchestrate-page-model.ts';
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
  readonly auto: SelfStart | null;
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

/** What the reader's Inbox asks them: what needs them in a plan, by the one rule its own page groups by. */
const asksNow = async (ctx: AppContext, p: Principal): Promise<readonly DeskRow[]> => (await deskOf(ctx, p, (s) => s)).desk.rows.filter((r) => isAsk(r.lane));
const itemKeys = (rows: readonly DeskRow[]): string[] => rows.filter((r) => ITEM_FORMS.has(r.form)).map((r) => r.key);

/** Each plan in view, as its line. */
export async function planLines(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], own: boolean, today: string, views: Promise<readonly SavedQuery[]> | readonly SavedQuery[] = []): Promise<readonly PlanLine[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 4);
  const n = 4 + vis.params.length;
  const which = own ? `((i.owner_kind = 'user' and i.owner_id = $2) or (i.owner_kind = 'team' and i.owner_id = any($3::text[])))` : 'i.workspace_id = any($3::text[])';
  const list = own ? [...(p.teamIds ?? [])] : [...new Set(places.flatMap((x) => x.workspaces))];
  const read = (part: string, limit: number): Promise<Row[]> =>
    ctx.dbRead.query<Row>(
      `select i.id, i.key, i.title, i.class, ${ASIDE} as aside, i.labels, i.auto, i.state_since as since, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, i.review, (i.owner_kind = 'user' and i.owner_id = $2) is true as yours, c.items, c.shipped, c.open,
              case when i.labels ? 'checked' and i.class = 'not-started' then (select max(e.at) from item_events e where e.item_id = i.id and e.type = 'changed' and e.data -> 'labels' ? 'checked') end as checked
         from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
         cross join lateral (select count(*) filter (where x.class <> 'parked')::int as items, count(*) filter (where x.class = 'done')::int as shipped, count(*) filter (where x.class not in ('done', 'parked'))::int as open from items x where x.plan_id = i.id) c
        where i.org_id = $1 and k.root = 'plan' and ${which} and ${part} and ${vis.sql} order by (i.review is not null and i.review -> 'ended' is null) desc, i.updated_at desc, i.key limit $${n}`,
      [p.orgId, p.userId, list, ...vis.params, limit],
    );
  const [open, done, desk, saved, ends, apps] = await Promise.all([read("i.class in ('not-started', 'in-progress')", OPEN_PLANS), read("i.class = 'done'", FINISHED), asksNow(ctx, p), views, seenEnds(ctx, p), asksOf(ctx.dbRead, p.orgId, p.userId)]);
  const asked = [...new Set([...itemKeys(desk), ...apps.map((a) => a.key)])];
  const holds = ends.filter((e) => asked.includes(e.item.key));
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
    // What holds its work up from outside it needs the reader for it too.
    const outside = group === 'running' ? holds.filter((e) => e.item.plan?.key !== r.key && e.behind.some((b) => b.plan?.key === r.key)).length : 0;
    const building = working + [...at].filter(([k, s]) => !you.has(k) && s === 'quiet').length;
    const end = text(r.labels['end']);
    const asks = group === 'finished' && r.yours && reviewOpen(r.review);
    const says = group === 'finished' ? reviewWords(r, today) ?? endedWords(r, moved[done.indexOf(r)]!, today) : checks.get(r.id) ?? (group === 'ready' ? readyWords(r, names, today) : undefined);
    const place = lane(r);
    return { key: r.key, title: r.title, href: itemUrl(r.workspace, r.key), group, items: r.items, shipped: r.shipped, open: r.open, building, working, you: you.size, ...(outside ? { outside } : {}), ...(says ? { says } : {}), ...(asks ? { asks: true as const } : {}), ...(place ? { lane: place } : {}), ...(end ? { by: end } : {}), yours: r.yours };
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
  const day0 = selfStartDay({ auto: r.auto, class: r.class as ItemState['class'], labels: r.labels as ItemState['labels'] });
  if (day0) return `${r.title === dayName(day0) ? 'Starts' : `Starts ${dayName(day0)},`} by itself, once it is checked that morning`;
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

/** Where a press puts work nobody started: into the reader's running plan that waits for most of it, the unstarted work between with it; else it starts on its own. Work set aside is the reader's to bring back first, on its page. */
function freeing(e: HeldEnd, p: Pick<Principal, 'userId'>): Pick<AtWorkRow, 'idle' | 'holds' | 'add' | 'start'> {
  const plans = new Map<string, { title: string; owner: string | null; behind: string[] }>();
  for (const b of e.behind) if (b.plan?.runs) (plans.get(b.plan.key) ?? plans.set(b.plan.key, { title: b.plan.title, owner: b.plan.owner, behind: [] }).get(b.plan.key)!).behind.push(b.key);
  const [first] = [...plans].sort((a, b) => b[1].behind.length - a[1].behind.length);
  const [one] = e.behind;
  const { aside, plan } = e.item;
  return {
    idle: { ...(plan && !plan.runs ? { plan: plan.title } : {}), ...(aside ? { aside: true as const } : {}) },
    holds: first ? first[1].title : e.behind.length === 1 ? `${one!.key} (${one!.title})` : `${e.behind.length} items someone started`,
    ...(aside ? {} : first && first[1].owner === p.userId ? { add: { plan: first[0], title: first[1].title, keys: [e.item.key, ...e.between.map((b) => b.key)], before: first[1].behind[0]! } } : { start: true as const }),
  };
}

/** A running plan's waiting work by what it is behind: each item once, under the first end that holds it. */
function behindOf(keys: readonly string[], ends: readonly HeldEnd[]): WaitingPlan['behind'] {
  const left = new Set(keys);
  const out = ends.flatMap((e) => {
    const n = e.behind.filter((b) => left.delete(b.key)).length;
    return n ? [{ key: e.item.key, href: itemUrl(e.item.workspace, e.item.key), n }] : [];
  });
  return out.length ? out : undefined;
}

/**
 * The started work the reader may see, in three parts. First, every builder
 * at work, by the plan its work is in, longest at it first. Then what stops
 * until the reader acts, what frees the most started work first, then the
 * longest open question: in a running plan by the rule the plan's own page
 * groups by, else by whose move it is, and an item whose agent asks the
 * reader in the app it runs in is one of them. Work nobody started that started
 * work waits for is here too, wherever it sits (held-up.ts), and so is a
 * ruling of theirs that started work waits for. Last, what waits on
 * anything else: a walk-in (work a person started outside a running plan)
 * as a row, and a running plan's as a count by what it is behind, since the
 * plan's own page holds it. Only the first part takes places under the limit.
 */
export async function atWorkNow(ctx: AppContext, p: Principal, work: readonly AtWork[], spaces: readonly string[]): Promise<AtWorkNow> {
  const [reach, desk, ends, open] = await Promise.all([reachOf(ctx, p), asksNow(ctx, p), seenEnds(ctx, p), asksOf(ctx.dbRead, p.orgId, p.userId)]);
  // What the reader's own agents ask in the apps they run in: the oldest on each item.
  const apps = new Map([...open].reverse().map((a) => [a.key, a] as const));
  const asked = itemKeys(desk);
  const needs = new Set(asked);
  const holding = new Map(ends.filter((e) => needs.has(e.item.key) || apps.has(e.item.key)).map((e) => [e.item.key, e] as const));
  const vis = visibleWhere(reach, 6);
  const rows = await ctx.dbRead.query<{ key: string; title: string; workspace: string; type: string | null; size: string | null; plan: string | null; plan_title: string | null; runs: boolean; at: Date | null; busy: boolean; questions: readonly Question[]; after: OpenWait[] | null }>(
    `select i.key, i.title, w.slug as workspace, i.labels ->> 'type' as type, i.labels ->> 'size' as size, pl.key as plan, pl.title as plan_title, coalesce(pl.class = 'in-progress', false) as runs, i.key = any($2::text[]) as busy, i.questions,
            case when i.key = any($2::text[]) then (select max(e.at) from item_events e where e.item_id = i.id and e.type = 'claimed') end as at,
            case when i.key <> all($2::text[]) and pl.class is distinct from 'in-progress' and not coalesce((i.go ->> 'paused')::boolean, false) and jsonb_array_length(i.questions) = 0 then ${openWaits(vis.sql)} end as after
       from items i join workspaces w on w.id = i.workspace_id left join items pl on pl.id = i.plan_id
      where i.org_id = $1 and ${vis.sql} and i.class in ('not-started', 'in-progress')
        and (i.key = any($2::text[]) or (i.go is not null and i.workspace_id = any($3::text[])) or (pl.class = 'in-progress' and i.key = any($4::text[])) or i.key = any($5::text[]))
      order by at nulls last, i.go ->> 'at' desc, i.key`,
    [p.orgId, work.map((x) => x.key), [...new Set(spaces)], asked, [...holding.keys(), ...apps.keys()], ...vis.params],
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
  const still = rows.filter((x) => !x.busy && (started.has(x.key) || needs.has(x.key) || apps.has(x.key)));
  // A ruling the reader makes is one ask, on the first started item that waits for it.
  const rulings = new Map<string, DeskRow>();
  for (const d of desk) {
    const held = d.holds?.length && !ITEM_FORMS.has(d.form) ? still.find((r) => started.has(r.key) && !needs.has(r.key) && d.holds!.includes(r.key)) : undefined;
    if (held && !rulings.has(held.key)) rulings.set(held.key, d);
  }
  const who = { userId: p.userId, teamIds: p.teamIds ?? [] };
  const you = still
    .filter((r) => holding.has(r.key) || rulings.has(r.key) || apps.has(r.key) || (r.runs ? needs.has(r.key) : !r.after?.length && started.get(r.key)?.yours))
    .map((r) => {
      const q = r.questions.filter((x) => asks(x, who)).sort((a, b) => a.at.localeCompare(b.at))[0];
      const ruling = rulings.get(r.key);
      const app = q ? undefined : apps.get(r.key);
      return { r, q, ruling, app, end: holding.get(r.key), at: q?.at ?? app?.asked_at.toISOString() ?? ruling?.at };
    })
    .sort((a, b) => (b.end?.behind.length ?? 0) - (a.end?.behind.length ?? 0) || Number(!a.at) - Number(!b.at) || (a.at ?? '').localeCompare(b.at ?? ''));
  const mine = new Set(you.map((x) => x.r.key));
  // A question of a run the hub keeps opens in that agent's panel.
  const asking = you.flatMap(({ q }) => (q?.run ? [q.run] : []));
  const kept = new Set((asking.length ? await ctx.dbRead.query<{ id: string }>('select id from runs where org_id = $1 and agent_id is not null and id = any($2::text[])', [p.orgId, asking]) : []).map((r) => r.id));
  const rest = still.filter((r) => !mine.has(r.key));
  const loose = rest.filter((r) => !r.runs).sort((a, b) => Number(started.get(a.key)!.tone !== 'warn' || !!a.after?.length) - Number(started.get(b.key)!.tone !== 'warn' || !!b.after?.length));
  const plans = new Map<string, { key: string; title: string; keys: string[] }>();
  for (const r of rest) if (r.runs) (plans.get(r.plan!) ?? plans.set(r.plan!, { key: r.plan!, title: r.plan_title!, keys: [] }).get(r.plan!)!).keys.push(r.key);
  const stands = (x: (typeof you)[number]): string => (x.end ? waitOnIt(x.end.behind.length) : x.at ? `since ${sinceText(x.at)}` : x.r.runs ? YOUR_TURN : started.get(x.r.key)!.turn);
  const asksIn = ({ q, app, ruling }: (typeof you)[number]): string | undefined => (q ? askTitle(q) : app ? inAppTitle(app) : ruling?.title);
  return {
    at: [...groups.values()].sort((a, b) => Number(!a.plan) - Number(!b.plan) || b.rows.length - a.rows.length),
    you: shown(
      you.map((x) => {
        const { next: _next, ...bare } = row(x.r, stands(x));
        const says = asksIn(x);
        const panel = x.q?.run && kept.has(x.q.run) ? runHref(x.q.run) : x.app ? runHref(x.app.run) : x.ruling?.href;
        return { ...bare, ...(says ? { asks: says } : {}), ...(panel ? { run: panel } : {}), ...(x.app ? { waits: `Its agent is open in ${x.app.app === 't3' ? 'T3 Code' : 'a terminal'}${x.app.machine ? ` on ${x.app.machine}` : ''}, and waits` } : {}), ...(x.r.runs ? { plan: x.r.plan_title! } : {}), ...(x.end ? { frees: x.end.behind.length } : {}), ...(x.end?.stands === 'unstarted' ? freeing(x.end, p) : {}) };
      }),
    ),
    waiting: {
      ...shown(loose.map((r) => row(r, r.after?.length ? startsAfter(r.after) : started.get(r.key)!.turn))),
      plans: [...plans.values()].map(({ keys, ...x }) => {
        const behind = behindOf(keys, [...you.flatMap((y) => (y.end ? [y.end] : [])), ...ends.filter((e) => !mine.has(e.item.key))]);
        return { ...x, n: keys.length, ...(behind ? { behind } : {}) };
      }),
    },
  };
}

/** What an agent asks in its app, in a few words: its question, its plan, or the secret it needs by its label. */
export function inAppTitle({ body }: Pick<RunAskRow, 'body'>): string {
  if ('questions' in body) return askTitle({ text: body.questions[0]!.text });
  return 'plan' in body ? 'Is its plan right?' : `a secret, ${body.label}`;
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
