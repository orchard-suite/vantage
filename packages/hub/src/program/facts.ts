/**
 * What the program read (VAN-0003) knows about one scope and every scope
 * under it, as the caller may see it: each part a page of rows and its
 * total, so the card and each part answer inside their size. Every query
 * reads the hub's own facts; nothing here is typed by a person.
 */
import { LEAD_DAYS } from '../web/room-words.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { agentLabels } from '../auth/agents.ts';
import { dayOf } from '../day.ts';
import { reachOf, visibleWhere, type Reach } from '../tracking/access.ts';
import { scopeSql } from '../tracking/owner.ts';
import { parseTicket, waitsText } from '../tracking/tickets.ts';
import { OPEN_WAIT, TICKET_UNREADABLE, WAIT_LINKS, WAIT_NAME } from '../tracking/sql-rules.ts';
import { rollupOf } from '../tracking/milestone.ts';
import { openRisks, untriagedRequests, type RequestRow, type RiskRow } from '../tracking/risk.ts';
import { openInsights, type InsightRow } from '../insights/insight.ts';
import { forecastOf } from '../forecast/plan.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import type { PathStep } from '../forecast/simulate.ts';
import { scopeName } from '../standards/model.ts';
import { acts } from '../models/agent-acts.ts';
import { ASKED, factWhere } from '../tracking/facts.ts';
import { clip } from '../tracking/notices.ts';
import { questionLine } from '../tracking/question-shape.ts';
import type { Question } from '../tracking/state.ts';
import { budgetOf, moneyOf, moneyText } from '../money/outcome.ts';
import { LINES_UP, type KindDef } from '../tracking/kinds.ts';
import { goalOf, programOf, streamsNext } from '../tracking/next.ts';

/** The most rows a part gathers; its total counts the rest. */
export const PART_ROWS = 20;
/** Work under way with no move for this many days is aging. */
export const AGING_DAYS = 14;
/** How far back a program reads what its agents' runs cost. */
export const SPEND_DAYS = 30;
/** The days the pulse counts what shipped, and the days it counts what was filed. */
export const PULSE_DAYS = 14;
export const FILED_DAYS = 7;
/**
 * When an item last moved: its state's start, or its last activity when that
 * came first, as on a mirrored item, whose state starts when the hub copied
 * it and whose activity is its tracker's own last change (VAN-3076).
 */
const MOVED = 'least(i.state_since, i.active_at)';

export interface Page<T> {
  readonly rows: readonly T[];
  readonly total: number;
}

export interface ItemLine {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  /** What the part says of it: a date, a wait, how long. */
  readonly note?: string;
  /** The slug of the space that holds it, for its link. */
  readonly workspace?: string;
}

export interface RoadmapHorizon {
  readonly horizon: string;
  /** Items by state, every one in the horizon. */
  readonly states: Readonly<Record<string, number>>;
  /** Its open items, in the order they are worked. */
  readonly open: readonly ItemLine[];
  readonly total: number;
}

export interface MilestoneLine extends ItemLine {
  readonly status: string;
  readonly date: string | null;
  readonly p50: string | null;
  readonly p85: string | null;
  readonly atRisk: boolean;
  readonly path: readonly PathStep[];
}

export interface AgentLoad {
  readonly agent: string;
  readonly items: readonly string[];
}

export interface Spend {
  readonly currency: string;
  readonly amount: number;
  readonly runs: number;
}

export interface Departure {
  /** `exceptions/<n>` or `standard/<scope>`. */
  readonly address: string;
  readonly line: string;
}

/** One initiative's line in the lineup (VAN-3164, VAN-3165): its initiative, its next item, and what it skipped and why. */
export interface NextLine {
  readonly stream: string;
  readonly running: boolean;
  readonly next?: ItemLine;
  readonly skipped: readonly ItemLine[];
}

export interface ProgramFacts {
  readonly today: string;
  /** The next item of each running initiative, from the lineup every reader asks. */
  readonly next: readonly NextLine[];
  /** The next item to hand out: the first initiative that runs nothing yet, or its item where it is under none, and the item it starts at. */
  readonly goal?: { readonly key: string; readonly title: string; readonly first: ItemLine };
  /** Open work no initiative reaches: under no open roadmap item and in no kind the lineup reads, so no next answer names it (VAN-5041). */
  readonly stray: Page<ItemLine>;
  readonly roadmap: readonly RoadmapHorizon[];
  readonly milestones: Page<MilestoneLine>;
  readonly waits: Page<ItemLine>;
  readonly overdue: Page<ItemLine>;
  readonly aging: Page<ItemLine>;
  /** Open work that took more than one run, the most first (VAN-0007): a size promises one sitting. */
  readonly overruns: Page<ItemLine>;
  /** Initiatives spent past their budget or forecast to pass it, to a reader of numbers about people in their workspace (VAN-0007, VAN-3094). */
  readonly budgets: Page<ItemLine>;
  /** Shipped work with no next turn, which nothing will move (VAN-3129). */
  readonly orphan: Page<ItemLine>;
  /** How long released work took to close, by kind, over the last CLOSING_DAYS (VAN-3129). */
  readonly closing: readonly ClosingLag[];
  /** Done on a person's word, waiting on proof it names that has not certified it (VAN-3079). */
  readonly unproven: Page<ItemLine>;
  readonly asks: Page<ItemLine>;
  readonly risks: Page<RiskRow>;
  readonly requests: Page<RequestRow>;
  readonly proposals: Page<ItemLine>;
  readonly insights: Page<InsightRow>;
  readonly departures: Page<Departure>;
  readonly agents: { readonly load: readonly AgentLoad[]; readonly delegated: number; readonly spend: readonly Spend[] };
  /** Work done in the last PULSE_DAYS, and filed in the last FILED_DAYS; roadmap items closed and insights acted on in the last PULSE_DAYS; the middle days from filed to shipped over the last LEAD_DAYS, when any shipped. */
  readonly pulse: { readonly shipped: number; readonly filed: number; readonly closed: number; readonly acted: number; readonly lead?: number };
}

const ROOT = "coalesce(k.root, '')";
const WORK = `${ROOT} <> all(array[${NOT_WORK.map((r) => `'${r}'`).join(', ')}])`;
const OPEN = "i.class in ('not-started', 'in-progress')";
const UNDER = 'with recursive under(id) as (select id from scopes where org_id = $1 and id = $2 union select s.id from scopes s join under u on s.parent = u.id where s.org_id = $1) select id from under';

interface Where {
  readonly reach: Reach;
  readonly sql: string;
  readonly params: readonly unknown[];
  /** The next free parameter. */
  readonly next: number;
}

/** The items in the scope's tree the caller may see, or with `own` only those the scope keeps itself, as SQL over `i`. */
async function inScope(ctx: AppContext, p: Principal, scope: string, own = false): Promise<Where> {
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 3);
  return { reach, sql: `i.org_id = $1 and ${scopeSql(1, 2, own)} and ${vis.sql}`, params: [p.orgId, scope, ...vis.params], next: 3 + vis.params.length };
}

async function page(ctx: AppContext, w: Where, from: string, cond: string, order: string, select: string, extra: readonly unknown[] = []): Promise<{ rows: Record<string, unknown>[]; total: number }> {
  const where = `${w.sql} and ${cond}`;
  const params = [...w.params, ...extra];
  const total = Number((await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n from ${from} where ${where}`, params))[0]?.n ?? 0);
  const rows = total ? await ctx.dbRead.query<Record<string, unknown>>(`select ${select} from ${from} where ${where} order by ${order} limit ${PART_ROWS}`, params) : [];
  return { rows, total };
}

const line = (r: Record<string, unknown>, note?: string): ItemLine => ({ key: String(r['key']), title: String(r['title']), state: String(r['state']), ...(note ? { note } : {}), ...(typeof r['ws'] === 'string' ? { workspace: r['ws'] } : {}) });
/** Whole days from a time or a day to today. */
const days = (from: unknown, today: string): number => Math.max(0, Math.floor((Date.parse(`${today}T23:59:59Z`) - new Date(from as string | Date).getTime()) / 86_400_000));
const ITEMS = 'items i join item_kinds k on k.id = i.kind_id';
const BASIC = 'i.key, i.title, i.state, (select w.slug from workspaces w where w.id = i.workspace_id) as ws';
/** An item's state as its kind names it to people, for a note. */
const STATE_TEXT = "coalesce((select st ->> 'text' from item_kinds sk cross join jsonb_array_elements(sk.definition -> 'states') st where sk.id = i.kind_id and st ->> 'id' = i.state), i.state) as stext";

async function roadmap(ctx: AppContext, w: Where): Promise<RoadmapHorizon[]> {
  const counts = await ctx.dbRead.query<{ horizon: string | null; state: string; n: number }>(`select i.labels ->> 'horizon' as horizon, i.state, count(*)::int as n from ${ITEMS} where ${w.sql} and ${ROOT} = 'roadmap-item' group by 1, 2`, w.params);
  const open = await ctx.dbRead.query<{ horizon: string | null; key: string; title: string; state: string }>(
    `select * from (select i.labels ->> 'horizon' as horizon, ${BASIC}, row_number() over (partition by i.labels ->> 'horizon' order by i.rank nulls last, i.created_at, i.key) as n from ${ITEMS} where ${w.sql} and ${ROOT} = 'roadmap-item' and ${OPEN}) x where n <= ${PART_ROWS}`,
    w.params,
  );
  const order = ['now', 'next', 'later', ''];
  const horizons = [...new Set(counts.map((c) => c.horizon ?? ''))].sort((a, b) => (order.indexOf(a) < 0 ? 9 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 9 : order.indexOf(b)));
  return horizons.map((h) => {
    const mine = counts.filter((c) => (c.horizon ?? '') === h);
    return { horizon: h || 'none', states: Object.fromEntries(mine.map((c) => [c.state, Number(c.n)])), open: open.filter((o) => (o.horizon ?? '') === h).map((o) => line(o)), total: mine.reduce((s, c) => s + Number(c.n), 0) };
  });
}

async function milestones(ctx: AppContext, p: Principal, w: Where, today: string): Promise<Page<MilestoneLine>> {
  const r = await page(ctx, w, ITEMS, `${ROOT} = 'milestone' and ${OPEN}`, "i.labels ->> 'date' nulls last, i.key", `i.id, ${BASIC}, i.labels`);
  if (!r.rows.length) return { rows: [], total: r.total };
  const fc = await forecastOf(ctx.db, p.orgId);
  const out: MilestoneLine[] = [];
  for (const m of r.rows) {
    const f = fc.milestones[String(m['id'])];
    const roll = await rollupOf(ctx.db, { id: String(m['id']), labels: m['labels'] as Record<string, string> }, f?.p50 && f.p85 ? { p50: f.p50, p85: f.p85 } : undefined);
    out.push({ ...line(m), status: roll.status, date: roll.date, p50: f?.p50 ?? null, p85: f?.p85 ?? null, atRisk: roll.status === 'at risk' || !!f?.atRisk, path: f?.path ?? [] });
  }
  // A key on a path the caller may not see is named only as that.
  const keys = [...new Set(out.flatMap((m) => m.path.map((s) => s.key)))];
  const vis = visibleWhere(w.reach, 3);
  const seen = keys.length ? new Set((await ctx.dbRead.query<{ key: string }>(`select i.key from items i where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, keys, ...vis.params])).map((x) => x.key)) : new Set<string>();
  const rows = out.map((m) => ({ ...m, path: m.path.map((s) => (seen.has(s.key) ? s : { ...s, key: 'an item you may not see' })) }));
  return { rows: rows.sort((a, b) => Number(b.atRisk) - Number(a.atRisk) || (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.key.localeCompare(b.key)), total: r.total };
}

async function waits(ctx: AppContext, w: Where): Promise<Page<ItemLine>> {
  const held = `exists (select 1 from ${WAIT_LINKS} l where l.item_id = i.id and ${OPEN_WAIT})`;
  const on = `(select json_agg(json_build_object('on', ${WAIT_NAME}, 'unreadable', l.target like 'ticket:%' and ${TICKET_UNREADABLE}) order by l.target) from ${WAIT_LINKS} l where l.item_id = i.id and ${OPEN_WAIT})`;
  const r = await page(ctx, w, ITEMS, `${OPEN} and ${held}`, 'i.state_since, i.key', `${BASIC}, ${on} as on_`);
  const named = (t: string | null): string => (t === null ? 'an item' : t.startsWith('ticket:') ? (parseTicket(t)?.key ?? t) : t);
  const lineOf = (x: (typeof r.rows)[number]): ItemLine => {
    const on = (x['on_'] ?? []) as readonly WaitOn[];
    return line(x, waitsText(on.map((o) => ({ key: named(o.on), unreadable: o.unreadable }))));
  };
  return { rows: r.rows.map(lineOf), total: r.total };
}

/** One thing an item waits on, as the waits query answers it. */
interface WaitOn {
  readonly on: string | null;
  readonly unreadable: boolean;
}

async function late(ctx: AppContext, w: Where, today: string): Promise<{ overdue: Page<ItemLine>; aging: Page<ItemLine> }> {
  const due = "coalesce(i.labels ->> 'due', i.labels ->> 'end')";
  const n = w.next;
  const overdue = await page(ctx, w, ITEMS, `${OPEN} and ${WORK} and ${due} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${due} < $${n}`, `${due}, i.key`, `${BASIC}, ${due} as due`, [today]);
  const aging = await page(ctx, w, ITEMS, `i.class = 'in-progress' and ${WORK} and ${MOVED} < $${n}::date - ${AGING_DAYS}`, `${MOVED}, i.key`, `${BASIC}, ${STATE_TEXT}, ${MOVED} as moved`, [today]);
  return {
    overdue: { rows: overdue.rows.map((r) => line(r, `due ${String(r['due'])}, ${days(r['due'], today)} days late`)), total: overdue.total },
    aging: { rows: aging.rows.map((r) => line(r, `${days(r['moved'], today)} days in ${String(r['stext'])}`)), total: aging.total },
  };
}

async function overruns(ctx: AppContext, w: Where): Promise<Page<ItemLine>> {
  const r = await page(ctx, w, ITEMS, `${OPEN} and ${WORK} and i.runs > 1`, 'i.runs desc, i.key', `${BASIC}, i.runs, i.labels ->> 'size' as size`);
  return { rows: r.rows.map((x) => line(x, `${Number(x['runs'])} runs${x['size'] ? `, sized ${String(x['size'])}` : ', no size'}`)), total: r.total };
}

/** The most budgeted initiatives one read prices. */
const BUDGETED_MAX = 200;

async function overBudget(ctx: AppContext, p: Principal, w: Where): Promise<Page<ItemLine>> {
  const rows = await ctx.dbRead.query<{ id: string; workspace_id: string; key: string; title: string; state: string; definition: KindDef }>(
    `select i.id, i.workspace_id, ${BASIC}, k.definition from ${ITEMS} join outcome_budgets b on b.item_id = i.id where ${w.sql} and ${ROOT} = 'roadmap-item' and i.class <> 'parked' order by i.key limit ${BUDGETED_MAX}`,
    w.params,
  );
  const over: ItemLine[] = [];
  for (const r of rows) {
    const v = await moneyOf(ctx, p, { id: r.id, orgId: p.orgId, workspaceId: r.workspace_id }, r.definition);
    const cap = v ? budgetOf(v) : null;
    if (!v?.over || cap === null) continue;
    over.push(line(r, `spent ${moneyText(v.spent, v.currency)} of ${moneyText(cap, v.currency)}${v.finish ? `, ${moneyText(v.finish.spent, v.currency)} forecast by ${v.finish.day}` : ''}`));
  }
  return { rows: over.slice(0, PART_ROWS), total: over.length };
}

async function orphan(ctx: AppContext, w: Where, today: string): Promise<Page<ItemLine>> {
  const r = await page(ctx, w, ITEMS, factWhere('orphan'), 'i.state_since, i.key', `${BASIC}, ${STATE_TEXT}, i.state_since`);
  return { rows: r.rows.map((x) => line(x, `released, nobody has a turn, ${days(x['state_since'], today)} days in ${String(x['stext'])}`)), total: r.total };
}

/** The days a closing lag is measured over. */
export const CLOSING_DAYS = 90;

/** How long one kind's released work took to close: from the release that carried its last commit to when its done move was made. A move proof makes carries the proof's own time, so the lag reads when the hub recorded it. */
export interface ClosingLag {
  readonly kind: string;
  readonly items: number;
  /** The middle lag, in days. */
  readonly median: number;
  /** The longest, in days. */
  readonly worst: number;
}

/** The release time a release proof link carries: `release:<repository>@<tag>@<time>@<commit>`. */
const RELEASED_AT = "(regexp_match(l.target, '^release:[^@]+@[^@]+@([^@]+)@'))[1]::timestamptz";

async function closing(ctx: AppContext, w: Where): Promise<ClosingLag[]> {
  const rows = await ctx.dbRead.query<{ kind: string; items: number; median: number; worst: number }>(
    `select x.address as kind, count(*)::int as items, percentile_cont(0.5) within group (order by x.lag)::float as median, max(x.lag)::float as worst
       from (select k.address, greatest(0, extract(epoch from d.at - max(${RELEASED_AT})) / 86400) as lag
               from ${ITEMS} join item_links l on l.item_id = i.id and l.rel = 'proof' and l.target like 'release:%'
               cross join lateral (select max(e.at) as at from item_events e where e.item_id = i.id and e.type = 'moved' and e.data ->> 'class' = 'done') d
              where ${w.sql} and i.class = 'done' and d.at > now() - make_interval(days => ${CLOSING_DAYS})
              group by i.id, k.address, d.at) x
      group by x.address order by x.address`,
    w.params,
  );
  return rows.map((r) => ({ kind: r.kind, items: r.items, median: Math.round(r.median * 10) / 10, worst: Math.round(r.worst * 10) / 10 }));
}

async function unproven(ctx: AppContext, w: Where, today: string): Promise<Page<ItemLine>> {
  const r = await page(ctx, w, ITEMS, factWhere('unproven'), 'i.state_since, i.key', `${BASIC}, i.state_since, i.grade`);
  return { rows: r.rows.map((x) => line(x, `done, ${String(x['grade'])}, awaits proof for ${days(x['state_since'], today)} days`)), total: r.total };
}

async function asks(ctx: AppContext, w: Where, today: string): Promise<Page<ItemLine>> {
  const question = ASKED;
  const review = "exists (select 1 from jsonb_array_elements(k.definition -> 'moves') m where m ->> 'from' = i.state and (coalesce((m ->> 'approval')::boolean, false) or coalesce((m ->> 'independent')::boolean, false)))";
  const r = await page(ctx, w, ITEMS, `${ROOT} not in ('proposal', 'request') and i.class <> 'done' and (${question} or ${review})`, 'i.state_since, i.key', `${BASIC}, i.state_since, ${question} as question, (i.questions -> 0 ->> 'at')::timestamptz as asked_at, i.questions -> 0 as asked`);
  // The oldest open question is said whole, so a reader tells its person what is asked without opening the item.
  return { rows: r.rows.map((x) => line(x, `${x['question'] ? 'a question' : 'a review'} waiting ${days(x['question'] ? x['asked_at'] : x['state_since'], today)} days${x['question'] && x['asked'] ? `: ${clip(questionLine(x['asked'] as Question), 240)}` : ''}`)), total: r.total };
}

async function proposals(ctx: AppContext, w: Where, today: string): Promise<Page<ItemLine>> {
  const r = await page(ctx, w, ITEMS, `${ROOT} = 'proposal' and i.class = 'not-started'`, 'i.created_at, i.key', `${BASIC}, i.created_at`);
  return { rows: r.rows.map((x) => line(x, `waiting ${days(x['created_at'], today)} days`)), total: r.total };
}

async function departures(ctx: AppContext, orgId: string, scope: string, today: string): Promise<Page<Departure>> {
  const underKey = `(e.scope in (${UNDER}) or split_part(e.scope, '+', 1) in (${UNDER}) or split_part(e.scope, '+', 2) in (${UNDER}))`;
  const granted = await ctx.dbRead.query<{ number: number; line: string; ends: string; reason: string; scope: string }>(`select e.number, e.line, e.ends::text as ends, e.reason, e.scope from standard_exceptions e where e.org_id = $1 and e.state = 'granted' and e.ends >= $3::date and ${underKey} order by e.ends, e.number`, [orgId, scope, today]);
  const refused = await ctx.dbRead.query<{ scope: string; version: number; problems: string[] }>(
    `select e.scope, e.version, e.problems from standard_editions e where e.org_id = $1 and e.state = 'refused' and ${underKey} and e.version = (select max(x.version) from standard_editions x where x.org_id = e.org_id and x.scope = e.scope)`,
    [orgId, scope],
  );
  const rows: Departure[] = [
    ...refused.flatMap((r) => (r.problems ?? []).filter((x) => x.includes('departs from')).map((x) => ({ address: `standard/${scopeName(r.scope)}`, line: `edition ${r.version} refused: ${x}` }))),
    ...granted.map((g) => ({ address: `exceptions/${g.number}`, line: `excepted from ${g.line} at ${scopeName(g.scope)} until ${g.ends}: ${g.reason}` })),
  ];
  return { rows: rows.slice(0, PART_ROWS), total: rows.length };
}

async function agents(ctx: AppContext, w: Where): Promise<ProgramFacts['agents']> {
  const live = await ctx.dbRead.query<{ agent: string; keys: string[] }>(`select i.claim_agent as agent, array_agg(i.key order by i.key) as keys from ${ITEMS} where ${w.sql} and ${OPEN} and i.claim_agent is not null and i.claim_until > now() group by 1 order by count(*) desc, 1 limit ${PART_ROWS}`, w.params);
  const delegated = Number((await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n from ${ITEMS} where ${w.sql} and ${OPEN} and i.delegated_by is not null`, w.params))[0]?.n ?? 0);
  const spend = await ctx.dbRead.query<{ currency: string; amount: string; runs: number }>(
    `select a.currency, sum(a.amount)::text as amount, count(*)::int as runs
       from ${acts('$1')} a join items i on i.id = a.item_id join item_kinds k on k.id = i.kind_id where ${w.sql} and a.type = 'ran' and a.priced and a.at > now() - make_interval(days => ${SPEND_DAYS}) group by 1 order by 1`,
    w.params,
  );
  const names = await agentLabels(ctx.db, live.map((l) => l.agent));
  return { load: live.map((l) => ({ agent: names.get(l.agent) ?? 'an agent', items: l.keys })), delegated, spend: spend.map((s) => ({ currency: s.currency, amount: Number(s.amount), runs: Number(s.runs) })) };
}

async function pulse(ctx: AppContext, w: Where): Promise<ProgramFacts['pulse']> {
  const done = `i.class = 'done' and i.state_since > now() - make_interval(days => ${PULSE_DAYS})`;
  const r = await ctx.dbRead.query<{ shipped: number; filed: number; closed: number; acted: number; lead: number | null }>(
    `select (percentile_cont(0.5) within group (order by extract(epoch from i.state_since - i.created_at)) filter (where i.class = 'done' and i.state_since > now() - make_interval(days => ${LEAD_DAYS}) and ${WORK}))::float as lead, count(*) filter (where ${done} and ${WORK})::int as shipped, count(*) filter (where i.created_at > now() - make_interval(days => ${FILED_DAYS}) and ${WORK})::int as filed, count(*) filter (where ${done} and ${LINES_UP})::int as closed, count(*) filter (where ${done} and ${ROOT} = 'insight')::int as acted from ${ITEMS} where ${w.sql}`,
    w.params,
  );
  const lead = r[0]?.lead;
  return { shipped: Number(r[0]?.shipped ?? 0), filed: Number(r[0]?.filed ?? 0), closed: Number(r[0]?.closed ?? 0), acted: Number(r[0]?.acted ?? 0), ...(lead != null ? { lead: Math.round((lead / 86_400) * 10) / 10 } : {}) };
}

/** The lineup's answer for the scope's roadmaps: each running initiative's next item. Items the reader may not see are left out. */
async function nextUp(ctx: AppContext, w: Where): Promise<Pick<ProgramFacts, 'next' | 'goal'>> {
  const kinds = (await ctx.dbRead.query<{ id: string }>(`select distinct i.kind_id as id from ${ITEMS} where ${w.sql} and ${LINES_UP}`, w.params)).map((r) => r.id);
  const all = await streamsNext(ctx.dbRead, w.params[0] as string, kinds);
  const streams = programOf(all);
  const goal = goalOf(all);
  const keys = [...streams.flatMap((s) => [...(s.top ? [s.top.key] : []), ...(s.next ? [s.next.key] : []), ...s.skipped.map((x) => x.key)]), ...(goal ? [goal.goal.key, goal.first.key] : [])];
  const seen = new Set(keys.length ? (await ctx.dbRead.query<{ key: string }>(`select i.key from ${ITEMS} where ${w.sql} and i.key = any($${w.next}::text[])`, [...w.params, keys])).map((r) => r.key) : []);
  const shown = goal && seen.has(goal.goal.key) && seen.has(goal.first.key) ? { goal: { key: goal.goal.key, title: goal.goal.title, first: { key: goal.first.key, title: goal.first.title, state: goal.first.state, workspace: goal.first.workspace } } } : {};
  const next = streams
    .filter((s) => !s.top || seen.has(s.top.key))
    .map((s) => ({
      stream: s.top ? `${s.top.key} ${s.top.title}` : 'work under no epic',
      running: s.running,
      ...(s.next && seen.has(s.next.key) ? { next: { key: s.next.key, title: s.next.title, state: s.next.state, workspace: s.next.workspace } } : {}),
      skipped: s.skipped.filter((x) => seen.has(x.key)).map((x) => ({ key: x.key, title: x.title, state: x.state, note: x.why, workspace: x.workspace })),
    }));
  return { next, ...shown };
}

/** Every open item in an initiative of the organization: each open top of a kind that lines up as epics, and every open part under one, as `next.ts` lays them out. `$1` is the organization. */
const IN_STREAM = `with recursive t(id) as (
    select x.id from items x join item_kinds xk on xk.id = x.kind_id where x.org_id = $1 and xk.root = 'roadmap-item' and x.parent_id is null and x.class in ('not-started', 'in-progress')
    union all select c.id from items c join t on c.parent_id = t.id where c.class in ('not-started', 'in-progress'))
  select id from t`;

/** Open work in the scope that no initiative reaches, oldest first, each with what it sits under. */
async function stray(ctx: AppContext, w: Where): Promise<Page<ItemLine>> {
  const under = "(select u.key || ' ' || u.title || case when u.class in ('done', 'parked') then ', which is closed' else '' end from items u where u.id = i.parent_id)";
  const r = await page(ctx, w, ITEMS, `${OPEN} and ${WORK} and i.id not in (${IN_STREAM})`, 'i.created_at, i.key', `${BASIC}, ${under} as under`);
  return { rows: r.rows.map((x) => line(x, x['under'] ? `under ${String(x['under'])}` : 'under no epic')), total: r.total };
}

/** Whether the scope's tree holds a roadmap item the caller may see: something there lines up what comes next. */
export async function linesUpIn(ctx: AppContext, p: Principal, scope: string): Promise<boolean> {
  const w = await inScope(ctx, p, scope);
  return (await ctx.dbRead.query(`select 1 from ${ITEMS} where ${w.sql} and ${ROOT} = 'roadmap-item' limit 1`, w.params)).length > 0;
}

/** What a program holds past an order's own items: the next item to hand out, and the open work no initiative reaches. An order that closes says both (VAN-5049 point 15). */
export async function programAhead(ctx: AppContext, p: Principal, scope: string): Promise<Pick<ProgramFacts, 'goal' | 'stray'>> {
  const w = await inScope(ctx, p, scope);
  const [up, loose] = await Promise.all([nextUp(ctx, w), stray(ctx, w)]);
  return { ...(up.goal ? { goal: up.goal } : {}), stray: loose };
}

/**
 * Everything the program read says of one scope and the scopes under it.
 * With `own`, only of the work the scope keeps itself: a scope under it
 * that a space keeps answers for its own, though its standard's
 * departures are still read for the whole tree.
 */
export async function programFacts(ctx: AppContext, p: Principal, scope: string, now = new Date(), own = false): Promise<ProgramFacts> {
  const today = dayOf(now);
  const w = await inScope(ctx, p, scope, own);
  const [up, loose, road, ms, wait, lateWork, over, money, shipped, closed, uncertified, ask, props, risks, requests, insights, dep, load, beat] = await Promise.all([
    nextUp(ctx, w),
    stray(ctx, w),
    roadmap(ctx, w),
    milestones(ctx, p, w, today),
    waits(ctx, w),
    late(ctx, w, today),
    overruns(ctx, w),
    overBudget(ctx, p, w),
    orphan(ctx, w, today),
    closing(ctx, w),
    unproven(ctx, w, today),
    asks(ctx, w, today),
    proposals(ctx, w, today),
    openRisks(ctx, p, scope, PART_ROWS, own),
    untriagedRequests(ctx, p, scope, PART_ROWS, own),
    openInsights(ctx, p, scope, PART_ROWS, own),
    departures(ctx, p.orgId, scope, today),
    agents(ctx, w),
    pulse(ctx, w),
  ]);
  return { today, ...up, stray: loose, roadmap: road, milestones: ms, waits: wait, overdue: lateWork.overdue, aging: lateWork.aging, overruns: over, budgets: money, orphan: shipped, closing: closed, unproven: uncertified, asks: ask, proposals: props, risks, requests, insights, departures: dep, agents: load, pulse: beat };
}
