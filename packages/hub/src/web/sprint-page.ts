/**
 * A plan's work as Orchestrate draws it (VAN-3211): its facts (its day,
 * when it is likely done, and its work counted in the five groups) and
 * each row's group, with the one line and the one act it carries. A
 * builder's work stands where plan-measures.ts puts it, by the rule the
 * telemetry counts with; a person's own work stands by whom it waits on.
 * The likely day is measured (plan-fit.ts), never guessed, and says so
 * until it can be.
 */
import type { Starting } from '@vantage/layout';
import { startRow } from '@vantage/layout/groups';
import type { WorkGroup } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ItemState } from '../tracking/state.ts';
import type { Who } from '../auth/address.ts';
import { planGroups, type PlanStand } from '../tracking/plan-measures.ts';
import { likelyDay, workdays, type Fit } from '../tracking/plan-fit.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { planReview, type PlanReview, type ReviewWork } from '../tracking/plan-review.ts';
import { nextDates, nextName } from '../tracking/plan-run.ts';
import { carriedCounts, carriedText } from '../tracking/plans.ts';
import { itemUrl } from './work-views.ts';
import { deskOf } from '../desk/held.ts';
import { ITEM_FORMS } from '../desk/queue.ts';
import { isAsk } from '../desk/words.ts';
import { askTitle } from '../tracking/question-shape.ts';
import { questionFor } from '../tracking/questions.ts';
import type { Question } from '../tracking/state.ts';
import { startingOf, type ItemStart } from '../tracking/starting.ts';
import { NOT_BUILDERS } from '../tracking/go.ts';
import { timeSetting } from '../time/settings.ts';
import { calendarDay, dayOf, nearDay } from '../day.ts';
import { asksOf } from '../tracking/run-asks.ts';
import { runHref } from '../floor/words.ts';
import { inAppTitle, sofar } from './orchestrate-plans.ts';
import type { PlanRow, PlanState } from './plan-page.ts';

export type { WorkGroup };
export const WORK_GROUPS: readonly WorkGroup[] = ['you', 'building', 'ready', 'waiting', 'shipped'];

/** A row of the sprint, in its group, with its line and its act. */
export interface SprintRow extends PlanRow {
  readonly group: WorkGroup;
  /** Its size as written, S to XL: a row shows the size, and the measured hours go into the likely day once. */
  readonly tee?: string;
  /** The epic it is a part of, by name. */
  readonly epic?: string;
  readonly note?: string;
  /** Answer and Open go to the item's page; Start starts it (tracking/start.ts); Stop ends a start whose builder has not come. */
  readonly act?: 'answer' | 'open' | 'start' | 'stop';
  /** Where the reader answers what its agent asks them in the app it runs in: that agent's own page. */
  readonly answer?: string;
  /** Its builder is on its way, or its start waits or failed: its line says so, in the words every page uses. */
  readonly starting?: Starting;
  /** How often a sprint that ended moved it on unfinished, in words, when it did (VAN-3211, Carried work). */
  readonly carried?: string;
  /** The same, as a count. */
  readonly carries?: number;
  /** The work merged into it, by key: one fix does them all. */
  readonly holds?: readonly string[];
  /** It is outside the plan, and comes along when the plan starts: so, and where it is now. */
  readonly along?: string;
  /** Minutes its builder has been at it. */
  readonly spent?: number;
}

export interface SprintHead {
  /** Day 3 of 12, while it runs. */
  readonly day?: string;
  /** When it is likely done, as a phrase; none once it finished. */
  readonly likely?: string;
  readonly counts: Readonly<Record<WorkGroup, number>>;
  /** It runs with every open builder's item paused and nobody at work: its Stop. */
  readonly stopped?: true;
}

/** What a Stop stops and keeps, for the box that asks first. */
export interface SprintStop {
  readonly building: readonly string[];
  readonly open: number;
  readonly shipped: number;
  readonly asks: readonly string[];
}

/** A closed sprint's review as its face draws it (plan-review.ts). */
export interface SprintReview extends Omit<PlanReview, 'work' | 'lastShipped'> {
  /** The day it closed, as a person reads it, and whether the hub closed it when its end day passed. */
  readonly closed: string;
  readonly byHub?: true;
  /** The reader closed it. */
  readonly byYou?: true;
  readonly lastShipped?: string;
  readonly work: readonly { readonly key: string; readonly title: string; readonly url: string; readonly outcome: ReviewWork['outcome']; readonly added?: true; /** How often it was carried, counting this sprint, in words, when twice or more. */ readonly carried?: string; /** The day it shipped, for a sprint that never ran, whose work shipped outside it. */ readonly shipped?: string }[];
}

export interface SprintFacts {
  readonly head: SprintHead;
  readonly rows: readonly SprintRow[];
  readonly stop?: SprintStop;
  readonly review?: SprintReview;
  /** The put that makes one like it: its list, its next name, its goal, where its work came from, and its next dates and cadence where it has them. */
  readonly like: { readonly kind: string; readonly title: string; readonly labels: Readonly<Record<string, string>> };
}

/** A plan's row as this read needs it: the page's row with what the hub keeps beside it. */
export interface SprintSource {
  readonly row: PlanRow;
  readonly root: string | null;
  readonly class: string;
  readonly ownerUser: string | null;
  readonly size?: string;
}

/** The requests each item answers, by the item's key, each by the id it came with, else its key: the requests its proof closes and the ones it came from (VAN-3155). */
async function askedIn(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<Map<string, string[]>> {
  if (!keys.length) return new Map();
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<{ key: string; asks: string[] }>(
    `select b.key, array_agg(distinct coalesce(i.ref, i.key)) as asks
       from items b join lateral (select l.target as id from item_links l where l.item_id = b.id and l.rel = 'came-from'
                                  union select l.item_id from item_links l where l.target = b.id and l.rel = 'proof') x on true
       join items i on i.id = x.id join item_kinds k on k.id = i.kind_id
      where b.org_id = $1 and b.key = any($2::text[]) and k.root = 'request' and ${vis.sql} group by 1`,
    [p.orgId, [...keys], ...vis.params],
  );
  return new Map(rows.map((r) => [r.key, r.asks.sort((x, y) => x.localeCompare(y, 'en', { numeric: true }))]));
}

/** A few names, and how many more there are. */
const some = (names: readonly string[], shown: number): string => `${names.slice(0, shown).join(', ')}${names.length > shown ? ` and ${names.length - shown} more` : ''}`;

/** A label's text, trimmed; none when it is empty or no text. */
const label = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const nameOf = (w: Who | undefined): string | undefined => (w === undefined ? undefined : typeof w === 'string' ? w : w.name);
const STAND_GROUP: Readonly<Record<PlanStand, WorkGroup>> = { working: 'building', asked: 'waiting', held_outside: 'waiting', held_plan: 'waiting', free: 'ready', quiet: 'building' };

/** The sprint's header facts, its rows by group, and, once closed, its review. */
export async function sprintFacts(ctx: AppContext, p: Principal, plan: ItemState, kind: string, state: PlanState, src: readonly SprintSource[], fit: Fit, today: string): Promise<SprintFacts> {
  const stands = state === 'closed' ? new Map<string, PlanStand>() : await planGroups(ctx.dbRead, plan.id);
  const keys = src.map((s) => s.row.key);
  // An item its person paused keeps its go, held: it starts again only when started again.
  const paused = new Set(
    state === 'running' ? (await ctx.dbRead.query<{ key: string }>(`select key from items where org_id = $1 and key = any($2::text[]) and coalesce((go ->> 'paused')::boolean, false)`, [p.orgId, keys])).map((r) => r.key) : [],
  );
  // Needs you is the reader's own move, by the one fold that says who moves next: the same the Inbox and Orchestrate read.
  const mine = state === 'closed' ? undefined : await deskOf(ctx, p, (s) => s);
  const yours = new Map((mine?.desk.rows ?? []).flatMap((r) => (isAsk(r.lane) && ITEM_FORMS.has(r.form) ? [[r.key, r] as const] : [])));
  // An agent of the reader's that asks them in its own app needs them too (run-asks.ts).
  const [extra, asks, inApps] = await Promise.all([ctx.dbRead.query<{ id: string; key: string; questions: Question[]; claimed: string | null; epic: string | null; since: Date; word: string | null; holds: string[] | null }>(
    `select i.id, i.key, i.questions, (select e.title from items e where e.id = i.parent_id) as epic, i.state_since as since,
            (select s ->> 'text' from jsonb_array_elements(k.definition -> 'states') s where s ->> 'id' = i.state) as word,
            (select array_agg(d.key order by d.key) from item_links l join items d on d.id = l.item_id where l.target = i.id and l.rel = 'duplicates') as holds,
            (select max(e.at)::text from item_events e where e.type = 'claimed' and e.item_id = i.id) as claimed
       from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.key = any($2::text[])`,
    [p.orgId, keys],
  ), askedIn(ctx, p, keys), state === 'running' ? asksOf(ctx.dbRead, p.orgId, p.userId) : []]);
  const apps = new Map([...inApps].reverse().map((a) => [a.key, a] as const));
  const by = new Map(extra.map((x) => [x.key, x]));
  const carries = await carriedCounts(ctx.dbRead, extra.map((x) => x.id));
  const carriedOf = (key: string): Pick<SprintRow, 'carried' | 'carries'> => {
    const n = carries.get(by.get(key)?.id ?? '');
    return n ? { carried: carriedText(n), carries: n } : {};
  };
  const begun = state === 'running' ? await startingOf(ctx, ctx.dbRead, p.orgId, extra.map((x) => x.id)) : new Map<string, ItemStart>();
  const starts = new Map(extra.flatMap((x) => (begun.has(x.id) ? [[x.key, begun.get(x.id)!] as const] : [])));
  const now = Date.now();
  const rows: SprintRow[] = [];
  for (const s of src) {
    const x = by.get(s.row.key);
    const r: PlanRow & Pick<SprintRow, 'tee' | 'epic' | 'carried' | 'carries' | 'holds'> = { ...s.row, ...(s.size ? { tee: s.size } : {}), ...(x?.epic ? { epic: x.epic } : {}), ...(x?.holds ? { holds: x.holds } : {}), ...carriedOf(s.row.key) };
    const own = (NOT_BUILDERS as readonly string[]).includes(s.root ?? '');
    const waits = (r.waits ?? []).map((w) => w.name);
    const asked = asks.get(r.key) ?? [];
    if (s.class === 'parked') continue;
    if (s.class === 'done') {
      rows.push({ ...r, group: 'shipped', ...(x ? { note: `${(x.word ?? 'done').toLowerCase()} ${nearDay(dayOf(x.since), today)}` } : {}) });
      continue;
    }
    const start = own ? undefined : starts.get(s.row.key)?.starting;
    // A start that waits for the reader's own yes is theirs to answer.
    if (start?.step === 'asked' && yours.has(r.key)) {
      rows.push({ ...r, group: 'you', note: 'Its start waits for your yes', act: 'answer' });
      continue;
    }
    if (start) {
      rows.push({ ...r, ...startRow(start, waits.length > 0), starting: start });
      continue;
    }
    const stand = own ? undefined : stands.get(r.key);
    const asking = (x?.questions ?? []).length > 0 || stand === 'asked';
    const app = apps.get(r.key);
    const group: WorkGroup = yours.has(r.key) || app
      ? 'you'
      : own
        ? r.starts === 'waits' || asking ? 'waiting' : s.class === 'in-progress' ? 'building' : 'ready'
        : stand ? STAND_GROUP[stand] : 'ready';
    if (group === 'you') {
      const why = mine?.mine.waiting.why[r.key] ?? [];
      const q = x && why.includes('answer its question') ? questionFor(x, p) : undefined;
      const note = q ? `${q.step ? 'Your step' : 'Question'}: ${askTitle(q)}` : app ? `Asks: ${inAppTitle(app)}` : yours.get(r.key)!.lane === 'approve' ? 'Waits on your approval' : why.length ? `Your move: ${why.join(', ')}` : 'Your move';
      rows.push({ ...r, group, note, act: q || app ? 'answer' : 'open', ...(app && !q ? { answer: runHref(app.run) } : {}) });
    } else if (group === 'building') {
      if (own) rows.push({ ...r, group, note: `${nameOf(r.owner) ?? 'Someone'} has it`, act: 'open' });
      else {
        const since = x?.claimed ? Math.max(1, (now - Date.parse(x.claimed)) / 60_000) : undefined;
        rows.push({ ...r, group, note: stand === 'quiet' ? 'started, nobody on it now' : since ? `${sofar(since)} so far` : 'just started', ...(since && stand !== 'quiet' ? { spent: since } : {}), act: 'open' });
      }
    } else if (group === 'waiting') {
      const note = waits.length ? `waits on ${some(waits, 2)}` : asking ? 'waits on an answer from someone else' : 'waits on its start day';
      rows.push({ ...r, group, note });
    } else {
      const isPaused = paused.has(r.key);
      const right = r.no ? 'in a space you only read' : r.yes && r.starts !== 'working' ? `needs a yes from ${r.yes}` : undefined;
      const note = isPaused ? 'paused until you start it' : right ? right : own ? (r.owner ? `${nameOf(r.owner)}'s` : 'nobody has it') : asked.length ? `asked in ${some(asked, 1)}` : undefined;
      rows.push({ ...r, group, ...(note ? { note } : {}), ...(state === 'running' && (!own || isPaused) ? { act: 'start' as const } : {}) });
    }
  }
  const counts = Object.fromEntries(WORK_GROUPS.map((g) => [g, rows.filter((r) => r.group === g).length])) as Record<WorkGroup, number>;
  const setting = await timeSetting(ctx.dbRead, p.orgId);
  const start = label(plan.labels['start']);
  const end = label(plan.labels['end']);
  const day = state === 'running' && start && end && start <= today ? `Day ${Math.max(1, workdays(setting, start, today).length)} of ${workdays(setting, start, end).length}` : undefined;
  const from = state !== 'running' && start && start > today ? start : today;
  const ends = state === 'closed' ? undefined : likelyDay(setting, fit, from);
  const likely = state === 'closed' ? undefined : ends ? `Likely done ${calendarDay(ends, today)}${state === 'running' ? '' : from === today ? ' if started today' : ` if started ${calendarDay(from, today)}`}` : fit.unsized + fit.unmeasured ? 'No likely day yet: its sizes are not measured' : 'No likely day yet: the pace of the builders is not measured';
  const open = rows.filter((r) => r.group !== 'shipped');
  const pausable = open.filter((r) => r.act === 'start' || r.act === 'stop' || r.group === 'building');
  const stopped = state === 'running' && counts.building === 0 && pausable.length > 0 && pausable.every((r) => paused.has(r.key));
  const read = state === 'closed' ? await planReview(ctx.dbRead, plan.id) : undefined;
  const review = read ? await reviewOf(ctx, p, plan, read, today) : undefined;
  const goal = label(plan.labels['goal']);
  const cadence = label(plan.labels['cadence']);
  const source = label(plan.labels['from']);
  const like = { kind, title: nextName(plan.title), labels: { ...(start || end ? nextDates(plan.labels, today) : {}), ...(cadence ? { cadence } : {}), ...(goal ? { goal } : {}), ...(source ? { from: source } : {}) } };
  return {
    head: { ...(day ? { day } : {}), ...(likely ? { likely } : {}), counts, ...(stopped ? { stopped: true as const } : {}) },
    rows,
    ...(state === 'running'
      ? { stop: { building: rows.filter((r) => r.group === 'building').map((r) => r.title), open: open.length, shipped: counts.shipped, asks: rows.filter((r) => r.act === 'answer').map((r) => r.title) } }
      : {}),
    ...(review ? { review } : {}),
    like,
  };
}

/** The review's work by key, title, and address, with the day it closed and who closed it. */
async function reviewOf(ctx: AppContext, p: Principal, plan: ItemState, r: PlanReview, today: string): Promise<SprintReview> {
  const items = await ctx.dbRead.query<{ id: string; key: string; title: string; workspace: string; since: string }>(
    `select i.id, i.key, i.title, w.slug as workspace, to_json(i.state_since) #>> '{}' as since from items i join workspaces w on w.id = i.workspace_id where i.id = any($1::text[])`,
    [r.work.map((w) => w.id)],
  );
  const by = new Map(items.map((i) => [i.id, i]));
  const carries = await carriedCounts(ctx.dbRead, items.map((i) => i.id));
  const [closed] = await ctx.dbRead.query<{ at: string; hub: boolean; by: string | null }>(
    `select to_json(at) #>> '{}' as at, actor_kind = 'system' as hub, actor_id as by from item_events where item_id = $1 and type = 'moved' order by position desc limit 1`,
    [plan.id],
  );
  const { work, lastShipped, ...rest } = r;
  return {
    ...rest,
    closed: calendarDay(dayOf(closed?.at ?? plan.stateSince), today),
    ...(closed?.hub ? { byHub: true as const } : closed?.by === p.userId ? { byYou: true as const } : {}),
    ...(lastShipped ? { lastShipped: calendarDay(dayOf(lastShipped), today) } : {}),
    work: work.flatMap((w) => {
      const i = by.get(w.id);
      return i ? [{ key: i.key, title: i.title, url: itemUrl(i.workspace, i.key), outcome: w.outcome, ...(w.added ? { added: true as const } : {}), ...(w.outcome === 'moved' && (carries.get(w.id) ?? 0) >= 2 ? { carried: carriedText(carries.get(w.id)!) } : {}), ...(r.never && w.outcome === 'shipped' ? { shipped: calendarDay(dayOf(i.since), today) } : {}) }] : [];
    }),
  };
}

