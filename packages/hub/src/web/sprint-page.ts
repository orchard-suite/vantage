/**
 * A sprint as its zoom of Orchestrate draws it (VAN-3211): its header's
 * facts (its day, its forecast, and its work counted in the five groups)
 * and each row's group, with the one line and the one act it carries. A
 * builder's work stands where plan-measures.ts puts it, by the rule the
 * telemetry counts with; a person's own work stands by whom it waits on.
 * The forecast warns and never stops anyone: its likely day and its
 * questions are measured (plan-fit.ts), never guessed, and say so until
 * they can be.
 */
import { minutesText, type Starting } from '@vantage/layout';
import { startRow } from '@vantage/layout/groups';
import type { WorkGroup } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ItemState } from '../tracking/state.ts';
import type { Who } from '../auth/address.ts';
import { planGroups, type PlanStand } from '../tracking/plan-measures.ts';
import { likelyDay, questionsLikely, workdays, type Fit } from '../tracking/plan-fit.ts';
import { planReview, type PlanReview, type ReviewWork } from '../tracking/plan-review.ts';
import { nextDates, nextName } from '../tracking/plan-run.ts';
import { itemUrl } from './work-views.ts';
import { deskOf } from '../desk/held.ts';
import { ITEM_FORMS } from '../desk/queue.ts';
import { isAsk } from '../desk/words.ts';
import { questionFor } from '../tracking/questions.ts';
import type { Question } from '../tracking/state.ts';
import { listOf } from '../tracking/order-lists.ts';
import { startingOf, type ItemStart } from '../tracking/starting.ts';
import { NOT_BUILDERS } from '../tracking/order-items.ts';
import { OPEN_ORDER } from '../tracking/order-measures.ts';
import { timeSetting } from '../time/settings.ts';
import { calendarDay, dayOf } from '../day.ts';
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
  /** Its builder is on its way, or its start waits or failed: its line says so, in the words every page uses. */
  readonly starting?: Starting;
}

export interface SprintHead {
  /** Day 3 of 12, while it runs. */
  readonly day?: string;
  /** Its likely day, its longest line of waits, and the questions it likely asks, each a phrase. */
  readonly forecast: readonly string[];
  readonly counts: Readonly<Record<WorkGroup, number>>;
  /** It runs with every open builder's item paused and nobody at work: its Stop. */
  readonly stopped?: true;
}

/** What a Stop or a Swap of the sprint stops and keeps, for the sheet that asks first. */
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
  readonly work: readonly { readonly key: string; readonly title: string; readonly url: string; readonly outcome: ReviewWork['outcome']; readonly added?: true; /** The day it shipped, for a sprint that never ran, whose work shipped outside it. */ readonly shipped?: string }[];
}

export interface SprintFacts {
  readonly head: SprintHead;
  readonly rows: readonly SprintRow[];
  readonly stop?: SprintStop;
  /** The drafts of its list a Swap may start in its place. */
  readonly swaps: readonly { readonly key: string; readonly title: string }[];
  readonly review?: SprintReview;
  /** A draft whose work shipped while it never ran: how many of how many, and what Close it does to what is left. */
  readonly shippedAsDraft?: { readonly shipped: number; readonly of: number; readonly left: string };
  /** The put that makes the next sprint like it: its list, its next name, its dates, its cadence, and its goal. */
  readonly like?: { readonly kind: string; readonly title: string; readonly labels: Readonly<Record<string, string>> };
}

/** A plan's row as this read needs it: the page's row with what the hub keeps beside it. */
export interface SprintSource {
  readonly row: PlanRow;
  readonly root: string | null;
  readonly class: string;
  readonly ownerUser: string | null;
  readonly size?: string;
}

/** A label's text, trimmed; none when it is empty or no text. */
const label = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const nameOf = (w: Who | undefined): string | undefined => (w === undefined ? undefined : typeof w === 'string' ? w : w.name);
const STAND_GROUP: Readonly<Record<PlanStand, WorkGroup>> = { working: 'building', asked: 'waiting', held_outside: 'waiting', held_plan: 'waiting', free: 'ready', quiet: 'building' };

/** The most items in one line of waits among the open rows, each counted once: a row that waits on nothing is a line of one. */
export function longestLine(rows: readonly PlanRow[]): number {
  const open = new Map(rows.filter((r) => !r.done).map((r) => [r.key, r]));
  const memo = new Map<string, number>();
  const depth = (key: string, seen: Set<string>): number => {
    const known = memo.get(key);
    if (known !== undefined) return known;
    if (seen.has(key)) return 0;
    seen.add(key);
    const on = (open.get(key)?.waits ?? []).filter((w) => !w.outside && open.has(w.name));
    const d = 1 + Math.max(0, ...on.map((w) => depth(w.name, seen)));
    seen.delete(key);
    memo.set(key, d);
    return d;
  };
  return Math.max(0, ...[...open.keys()].map((k) => depth(k, new Set())));
}

/** The sprint's header facts, its rows by group, and, once closed, its review. */
export async function sprintFacts(ctx: AppContext, p: Principal, plan: ItemState, kind: string, state: PlanState, src: readonly SprintSource[], fit: Fit, today: string): Promise<SprintFacts> {
  const stands = state === 'closed' ? new Map<string, PlanStand>() : await planGroups(ctx.dbRead, plan.id);
  const [order] = state === 'running'
    ? await ctx.dbRead.query<{ labels: Record<string, string> }>(
        `select o.labels from items o join item_kinds k on k.id = o.kind_id join item_links l on l.item_id = o.id where l.target = $1 and l.rel = 'waits-on' and ${OPEN_ORDER} order by o.created_at desc limit 1`,
        [plan.id],
      )
    : [];
  const paused = order ? listOf(order.labels, 'paused') : new Set<string>();
  const keys = src.map((s) => s.row.key);
  // Needs you is the reader's own move, by the one fold that says who moves next: the same the Inbox and Orchestrate read.
  const mine = state === 'closed' ? undefined : await deskOf(ctx, p, (s) => s);
  const yours = new Map((mine?.desk.rows ?? []).flatMap((r) => (isAsk(r.lane) && ITEM_FORMS.has(r.form) ? [[r.key, r] as const] : [])));
  const extra = await ctx.dbRead.query<{ id: string; key: string; questions: Question[]; claimed: string | null; epic: string | null }>(
    `select i.id, i.key, i.questions, (select e.title from items e where e.id = i.parent_id) as epic,
            (select max(e.at)::text from item_events e where e.type = 'claimed' and e.item_id = i.id) as claimed
       from items i where i.org_id = $1 and i.key = any($2::text[])`,
    [p.orgId, keys],
  );
  const by = new Map(extra.map((x) => [x.key, x]));
  const begun = state === 'running' ? await startingOf(ctx, ctx.dbRead, p.orgId, extra.map((x) => x.id)) : new Map<string, ItemStart>();
  const starts = new Map(extra.flatMap((x) => (begun.has(x.id) ? [[x.key, begun.get(x.id)!] as const] : [])));
  const frees = new Map<string, string[]>();
  for (const s of src) for (const w of s.row.waits ?? []) if (!w.outside) frees.set(w.name, [...(frees.get(w.name) ?? []), s.row.title]);
  const now = Date.now();
  let builder = 0;
  const rows: SprintRow[] = [];
  for (const s of src) {
    const x = by.get(s.row.key);
    const r: PlanRow & Pick<SprintRow, 'tee' | 'epic'> = { ...s.row, ...(s.size ? { tee: s.size } : {}), ...(x?.epic ? { epic: x.epic } : {}) };
    const own = (NOT_BUILDERS as readonly string[]).includes(s.root ?? '');
    const waits = (r.waits ?? []).map((w) => w.title ?? w.name);
    const freed = frees.get(r.key) ?? [];
    const freeLine = freed.length ? `Frees ${freed[0]}${freed.length > 1 ? ` and ${freed.length - 1} more` : ''}` : undefined;
    if (s.class === 'parked') continue;
    if (s.class === 'done') {
      rows.push({ ...r, group: 'shipped' });
      continue;
    }
    const start = own ? undefined : starts.get(s.row.key)?.starting;
    if (start) {
      rows.push({ ...r, ...startRow(start, waits.length > 0), starting: start });
      continue;
    }
    const stand = own ? undefined : stands.get(r.key);
    const asked = (x?.questions ?? []).length > 0;
    const group: WorkGroup = yours.has(r.key)
      ? 'you'
      : own
        ? r.starts === 'waits' || asked ? 'waiting' : s.class === 'in-progress' ? 'building' : 'ready'
        : stand ? STAND_GROUP[stand] : 'ready';
    if (group === 'you') {
      const why = mine?.mine.waiting.why[r.key] ?? [];
      const q = x && why.includes('answer its question') ? questionFor(x, p) : undefined;
      const note = q ? `Asks: ${q.text}` : yours.get(r.key)!.lane === 'approve' ? 'Waits on your approval' : why.length ? `Your move: ${why.join(', ')}` : 'Your move';
      rows.push({ ...r, group, note, act: q ? 'answer' : 'open' });
    } else if (group === 'building') {
      if (own) rows.push({ ...r, group, note: `${nameOf(r.owner) ?? 'Someone'} has it`, act: 'open' });
      else {
        builder++;
        const since = x?.claimed ? Math.max(1, (now - Date.parse(x.claimed)) / 60_000) : undefined;
        rows.push({ ...r, group, note: stand === 'quiet' ? `Builder ${builder} · quiet, nobody at it now` : `Builder ${builder}${since ? ` · on it ${minutesText(since)}` : ''}`, act: 'open' });
      }
    } else if (group === 'waiting') {
      const note = waits.length ? `Waits on ${waits.slice(0, 3).join(', ')}${waits.length > 3 ? ` and ${waits.length - 3} more` : ''}` : asked ? 'Waits on an answer from someone else' : 'Waits on its start day';
      rows.push({ ...r, group, note });
    } else {
      const isPaused = paused.has(r.key);
      const note = isPaused ? 'Paused: starts when you start it' : own ? (r.owner ? `${nameOf(r.owner)}'s` : 'Nobody has it') : freeLine;
      rows.push({ ...r, group, ...(note ? { note } : {}), ...(state === 'running' && (!own || isPaused) ? { act: 'start' as const } : {}) });
    }
  }
  const counts = Object.fromEntries(WORK_GROUPS.map((g) => [g, rows.filter((r) => r.group === g).length])) as Record<WorkGroup, number>;
  const setting = await timeSetting(ctx.dbRead, p.orgId);
  const start = label(plan.labels['start']);
  const end = label(plan.labels['end']);
  const day = state === 'running' && start && end && start <= today ? `Day ${Math.max(1, workdays(setting, start, today).length)} of ${workdays(setting, start, end).length}` : undefined;
  const forecast: string[] = [];
  if (state !== 'closed') {
    const likely = likelyDay(setting, fit, state === 'draft' && start && start > today ? start : today);
    const when = state === 'draft' ? (start && start > today ? ` if started ${calendarDay(start, today)}` : ' if started today') : '';
    forecast.push(likely ? `Likely done ${calendarDay(likely, today)}${when}` : fit.unsized + fit.unmeasured ? 'No likely day yet: its sizes are not measured' : 'No likely day yet: the builders’ pace is not measured');
    const line = longestLine(src.map((s) => s.row));
    forecast.push(line > 1 ? `its longest line of waits is ${line} items` : 'nothing in it waits on other work in it');
    const builders = src.filter((s) => s.class !== 'done' && s.class !== 'parked' && !(NOT_BUILDERS as readonly string[]).includes(s.root ?? '')).length;
    const q = await questionsLikely(ctx, p.orgId, builders);
    if (q !== undefined) forecast.push(q ? `likely to ask you ${q}${state === 'running' ? ' more' : ''} ${q === 1 ? 'question' : 'questions'}` : 'no questions likely');
  }
  const open = rows.filter((r) => r.group !== 'shipped');
  const pausable = open.filter((r) => r.act === 'start' || r.act === 'stop' || r.group === 'building');
  const stopped = state === 'running' && counts.building === 0 && pausable.length > 0 && pausable.every((r) => paused.has(r.key));
  const swaps = state === 'closed' ? [] : await ctx.dbRead.query<{ key: string; title: string }>(
    `select i.key, i.title from items i where i.kind_id = $1 and i.workspace_id = $2 and i.id <> $3 and i.class = 'not-started' order by i.labels ->> 'start' nulls last, i.created_at limit 6`,
    [plan.kindId, plan.workspaceId, plan.id],
  );
  const read = state === 'closed' ? await planReview(ctx.dbRead, plan.id) : undefined;
  const review = read ? await reviewOf(ctx, p, plan, read, today) : undefined;
  const asDraft = state === 'draft' && counts.shipped ? { shipped: counts.shipped, of: rows.length, left: leftWords(rows, src) } : undefined;
  const goal = label(plan.labels['goal']);
  const cadence = label(plan.labels['cadence']);
  const like = state === 'closed' ? { kind, title: nextName(plan.title), labels: { ...nextDates(plan.labels, today), ...(cadence ? { cadence } : {}), ...(goal ? { goal } : {}) } } : undefined;
  return {
    head: { ...(day ? { day } : {}), forecast, counts, ...(stopped ? { stopped: true as const } : {}) },
    rows,
    ...(state === 'running'
      ? { stop: { building: rows.filter((r) => r.group === 'building').map((r) => r.title), open: open.length, shipped: counts.shipped, asks: rows.filter((r) => r.act === 'answer').map((r) => r.title) } }
      : {}),
    swaps,
    ...(review ? { review } : {}),
    ...(asDraft ? { shippedAsDraft: asDraft } : {}),
    ...(like ? { like } : {}),
  };
}

/** What closing a draft does to what it holds that is not done: work started by hand stays in progress outside any sprint, and the rest goes on to the next draft. */
function leftWords(rows: readonly SprintRow[], src: readonly SprintSource[]): string {
  const cls = new Map(src.map((x) => [x.row.key, x.class]));
  const open = rows.filter((r) => r.group !== 'shipped');
  const going = open.filter((r) => cls.get(r.key) === 'in-progress').map((r) => r.key);
  const rest = open.length - going.length;
  if (!open.length) return 'Close it: nothing in it is left open.';
  const parts = [
    ...(going.length ? [`${going.length > 2 ? `its ${going.length} items in progress stay` : `${going.join(' and ')} ${going.length === 1 ? 'stays' : 'stay'}`} in progress outside any sprint`] : []),
    ...(rest ? [`${rest === 1 ? 'the one not started goes' : `the ${rest} not started go`} to the next draft`] : []),
  ];
  return `Close it, and ${parts.join(', and ')}.`;
}

/** The review's work by key, title, and address, with the day it closed and who closed it. */
async function reviewOf(ctx: AppContext, p: Principal, plan: ItemState, r: PlanReview, today: string): Promise<SprintReview> {
  const items = await ctx.dbRead.query<{ id: string; key: string; title: string; workspace: string; since: string }>(
    `select i.id, i.key, i.title, w.slug as workspace, to_json(i.state_since) #>> '{}' as since from items i join workspaces w on w.id = i.workspace_id where i.id = any($1::text[])`,
    [r.work.map((w) => w.id)],
  );
  const by = new Map(items.map((i) => [i.id, i]));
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
      return i ? [{ key: i.key, title: i.title, url: itemUrl(i.workspace, i.key), outcome: w.outcome, ...(w.added ? { added: true as const } : {}), ...(r.never && w.outcome === 'shipped' ? { shipped: calendarDay(dayOf(i.since), today) } : {}) }] : [];
    }),
  };
}

