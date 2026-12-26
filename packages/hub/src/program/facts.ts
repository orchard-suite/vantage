/**
 * What the program read (VAN-0003) knows about one scope and every scope
 * under it, as the caller may see it: each part a page of rows and its
 * total, so the card and each part answer inside their size. Every query
 * reads the hub's own facts; nothing here is typed by a person.
 *
 * Several scopes are read at once as one (scope-set.ts): each statement
 * answers for every scope, so a department and the scopes under it cost
 * what one scope costs, however many there are.
 */
import { LEAD_DAYS } from '../web/room-words.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { agentLabels } from '../auth/agents.ts';
import { dayOf } from '../day.ts';
import { visibleWhere } from '../tracking/access.ts';
import { ownLabel, pagesIn, setRead, setReadOf, SET_JOIN, type SetPage, type SetRead } from '../tracking/scope-set.ts';
import { AGING_DAYS, CLOSING_DAYS, FILED_DAYS, PULSE_DAYS, type Part } from '../tracking/item-parts.ts';
import { parseTicket, waitsText } from '../tracking/tickets.ts';
import { OPEN_WAIT, TICKET_UNREADABLE, WAIT_LINKS, WAIT_NAME } from '../tracking/sql-rules.ts';
import { rollupOf } from '../tracking/milestone.ts';
import { openRisksIn, untriagedRequestsIn, type RequestRow, type RiskRow } from '../tracking/risk.ts';
import { openInsightsIn, type InsightRow } from '../insights/insight.ts';
import { forecastOf } from '../forecast/plan.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import type { PathStep } from '../forecast/simulate.ts';
import { scopeName } from '../standards/model.ts';
import { acts } from '../models/agent-acts.ts';
import { ASKED, factWhere } from '../tracking/facts.ts';
import { clip } from '../tracking/notices.ts';
import { questionLine, questionShort } from '../tracking/question-shape.ts';
import type { Question } from '../tracking/state.ts';
import { budgetOf, moneyOf, moneyText } from '../money/outcome.ts';
import { LINES_UP, type KindDef } from '../tracking/kinds.ts';
import { CARRIED_BY, goalOf, programOf, streamsNext } from '../tracking/next.ts';

/** The most rows a part gathers; its total counts the rest. */
export const PART_ROWS = 20;
/** How far back a program reads what its agents' runs cost. */
export const SPEND_DAYS = 30;
export { AGING_DAYS, CLOSING_DAYS, FILED_DAYS, PULSE_DAYS };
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
  /** The question it asks, in a few words, where one waits. */
  readonly asks?: string;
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

/** One initiative's line in the lineup (VAN-3164, VAN-3165, VAN-3211): its initiative, each item free to start, and what it skipped and why. */
export interface NextLine {
  readonly stream: string;
  /** The initiative's key, which reads its whole frontier; none for work under no initiative. */
  readonly top?: string;
  readonly running: boolean;
  /** Every item free to start now, first to last; `note` says when an open order carries one. */
  readonly free: readonly ItemLine[];
  /** Free items the line does not name. */
  readonly freeMore: number;
  /** The first free item, for a reader that shows one. */
  readonly next?: ItemLine;
  readonly skipped: readonly ItemLine[];
}

export interface ProgramFacts {
  readonly today: string;
  /** The free items of each running initiative, from the lineup every reader asks. */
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

type Where = SetRead;
/** Each scope's answer. */
type Each<T> = Map<string, T>;

/** Each scope's page of `part`'s candidates that meet `cond`. */
const page = (ctx: AppContext, w: Where, part: Part, cond: string, order: string, select: string, extra: readonly unknown[] = [], head?: string): Promise<Each<SetPage<Record<string, unknown>>>> =>
  pagesIn<Record<string, unknown>>(ctx.dbRead, w, { part, cond, order, select, limit: PART_ROWS, extra, ...(head ? { head } : {}) });

/** Each scope's page, its rows made lines. */
const lines = (pages: Each<SetPage<Record<string, unknown>>>, of: (r: Record<string, unknown>) => ItemLine): Each<Page<ItemLine>> => new Map([...pages].map(([s, pg]) => [s, { rows: pg.rows.map(of), total: pg.total }]));

/** Each scope's rows of a statement that answers a `top` on each. */
async function eachOf<R extends { top: string }>(ctx: AppContext, w: Where, sql: string, extra: readonly unknown[] = []): Promise<Each<R[]>> {
  const out: Each<R[]> = new Map(w.set.scopes.map((s) => [s, []]));
  for (const r of await ctx.dbRead.query<R>(sql, [...w.params, ...extra])) out.get(r.top)?.push(r);
  return out;
}

const line = (r: Record<string, unknown>, note?: string): ItemLine => ({ key: String(r['key']), title: String(r['title']), state: String(r['state']), ...(note ? { note } : {}), ...(typeof r['ws'] === 'string' ? { workspace: r['ws'] } : {}) });
/** Whole days from a time or a day to today. */
const days = (from: unknown, today: string): number => Math.max(0, Math.floor((Date.parse(`${today}T23:59:59Z`) - new Date(from as string | Date).getTime()) / 86_400_000));
const BASIC = 'i.key, i.title, i.state, (select w.slug from workspaces w where w.id = i.workspace_id) as ws';
/** An item's state as its kind names it to people, for a note. */
const STATE_TEXT = "coalesce((select st ->> 'text' from item_kinds sk cross join jsonb_array_elements(sk.definition -> 'states') st where sk.id = i.kind_id and st ->> 'id' = i.state), i.state) as stext";

async function roadmap(ctx: AppContext, w: Where): Promise<Each<RoadmapHorizon[]>> {
  const [counts, open] = await Promise.all([
    eachOf<{ top: string; horizon: string | null; state: string; n: number }>(ctx, w, `select tops.top, i.labels ->> 'horizon' as horizon, i.state, count(*)::int as n from ${w.items('roadmap')} and ${ROOT} = 'roadmap-item' group by 1, 2, 3`),
    eachOf<{ top: string; horizon: string | null; key: string; title: string; state: string }>(
      ctx,
      w,
      `select * from (select tops.top, i.labels ->> 'horizon' as horizon, ${BASIC}, row_number() over (partition by tops.top, i.labels ->> 'horizon' order by i.rank nulls last, i.created_at, i.key) as n from ${w.items('roadmap')} and ${ROOT} = 'roadmap-item' and ${OPEN}) x where n <= ${PART_ROWS} order by top, n`,
    ),
  ]);
  const order = ['now', 'next', 'later', ''];
  const at = (h: string): number => (order.indexOf(h) < 0 ? 9 : order.indexOf(h));
  return new Map(
    w.set.scopes.map((s) => {
      const c = counts.get(s)!;
      const horizons = [...new Set(c.map((x) => x.horizon ?? ''))].sort((a, b) => at(a) - at(b));
      return [
        s,
        horizons.map((h) => {
          const mine = c.filter((x) => (x.horizon ?? '') === h);
          return { horizon: h || 'none', states: Object.fromEntries(mine.map((x) => [x.state, Number(x.n)])), open: open.get(s)!.filter((o) => (o.horizon ?? '') === h).map((o) => line(o)), total: mine.reduce((n, x) => n + Number(x.n), 0) };
        }),
      ];
    }),
  );
}

async function milestones(ctx: AppContext, p: Principal, w: Where): Promise<Each<Page<MilestoneLine>>> {
  const pages = await page(ctx, w, 'milestone', `${ROOT} = 'milestone' and ${OPEN}`, "i.labels ->> 'date' nulls last, i.key", `i.id, ${BASIC}, i.labels`);
  const all = new Map([...pages.values()].flatMap((pg) => pg.rows).map((m) => [String(m['id']), m]));
  if (!all.size) return new Map([...pages].map(([s, pg]) => [s, { rows: [], total: pg.total }]));
  // A milestone under several scopes read at once is rolled up once.
  const fc = await forecastOf(ctx.db, p.orgId);
  const rolled = new Map<string, MilestoneLine>();
  for (const [id, m] of all) {
    const f = fc.milestones[id];
    const roll = await rollupOf(ctx.db, { id, labels: m['labels'] as Record<string, string> }, f?.p50 && f.p85 ? { p50: f.p50, p85: f.p85 } : undefined);
    rolled.set(id, { ...line(m), status: roll.status, date: roll.date, p50: f?.p50 ?? null, p85: f?.p85 ?? null, atRisk: roll.status === 'at risk' || !!f?.atRisk, path: f?.path ?? [] });
  }
  // A key on a path the caller may not see is named only as that.
  const keys = [...new Set([...rolled.values()].flatMap((m) => m.path.map((s) => s.key)))];
  const vis = visibleWhere(w.reach, 3);
  const seen = keys.length ? new Set((await ctx.dbRead.query<{ key: string }>(`select i.key from items i where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, keys, ...vis.params])).map((x) => x.key)) : new Set<string>();
  const shown = (m: MilestoneLine): MilestoneLine => ({ ...m, path: m.path.map((s) => (seen.has(s.key) ? s : { ...s, key: 'an item you may not see' })) });
  const sorted = (rows: MilestoneLine[]): MilestoneLine[] => rows.sort((a, b) => Number(b.atRisk) - Number(a.atRisk) || (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.key.localeCompare(b.key));
  return new Map([...pages].map(([s, pg]) => [s, { rows: sorted(pg.rows.map((m) => shown(rolled.get(String(m['id']))!))), total: pg.total }]));
}

async function waits(ctx: AppContext, w: Where): Promise<Each<Page<ItemLine>>> {
  const held = `exists (select 1 from ${WAIT_LINKS} l where l.item_id = i.id and ${OPEN_WAIT})`;
  const on = `(select json_agg(json_build_object('on', ${WAIT_NAME}, 'unreadable', l.target like 'ticket:%' and ${TICKET_UNREADABLE}) order by l.target) from ${WAIT_LINKS} l where l.item_id = i.id and ${OPEN_WAIT})`;
  const pages = await page(ctx, w, 'waits', `${OPEN} and ${held}`, 'i.state_since, i.key', `${BASIC}, ${on} as on_`);
  const named = (t: string | null): string => (t === null ? 'an item' : t.startsWith('ticket:') ? (parseTicket(t)?.key ?? t) : t);
  return lines(pages, (x) => line(x, waitsText(((x['on_'] ?? []) as readonly WaitOn[]).map((o) => ({ key: named(o.on), unreadable: o.unreadable })))));
}

/** One thing an item waits on, as the waits query answers it. */
interface WaitOn {
  readonly on: string | null;
  readonly unreadable: boolean;
}

async function late(ctx: AppContext, w: Where, today: string): Promise<{ overdue: Each<Page<ItemLine>>; aging: Each<Page<ItemLine>> }> {
  const due = "coalesce(i.labels ->> 'due', i.labels ->> 'end')";
  const n = w.next;
  const [overdue, aging] = await Promise.all([
    page(ctx, w, 'dated', `${OPEN} and ${WORK} and ${due} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${due} < $${n}`, `${due}, i.key`, `${BASIC}, ${due} as due`, [today]),
    page(ctx, w, 'aging', `i.class = 'in-progress' and ${WORK} and ${MOVED} < $${n}::date - ${AGING_DAYS}`, `${MOVED}, i.key`, `${BASIC}, ${STATE_TEXT}, ${MOVED} as moved`, [today]),
  ]);
  return {
    overdue: lines(overdue, (r) => line(r, `due ${String(r['due'])}, ${days(r['due'], today)} days late`)),
    aging: lines(aging, (r) => line(r, `${days(r['moved'], today)} days in ${String(r['stext'])}`)),
  };
}

async function overruns(ctx: AppContext, w: Where): Promise<Each<Page<ItemLine>>> {
  const pages = await page(ctx, w, 'overrun', `${OPEN} and ${WORK} and i.runs > 1`, 'i.runs desc, i.key', `${BASIC}, i.runs, i.labels ->> 'size' as size`);
  return lines(pages, (x) => line(x, `${Number(x['runs'])} runs${x['size'] ? `, sized ${String(x['size'])}` : ', no size'}`));
}

/** The most budgeted initiatives one read prices for each scope. */
const BUDGETED_MAX = 200;

async function overBudget(ctx: AppContext, p: Principal, w: Where): Promise<Each<Page<ItemLine>>> {
  type Budgeted = { top: string; id: string; workspace_id: string; key: string; title: string; state: string; definition: KindDef };
  const rows = await eachOf<Budgeted>(
    ctx,
    w,
    `select * from (select tops.top, i.id, i.workspace_id, ${BASIC}, k.definition, row_number() over (partition by tops.top order by i.key) as n from ${w.items('roadmap')} and exists (select 1 from outcome_budgets b where b.item_id = i.id) and ${ROOT} = 'roadmap-item' and i.class <> 'parked') x where n <= ${BUDGETED_MAX} order by top, key`,
  );
  // An initiative under several scopes read at once is priced once.
  const priced = new Map<string, Promise<ItemLine | undefined>>();
  const price = (r: Budgeted): Promise<ItemLine | undefined> => {
    const at = priced.get(r.id);
    if (at) return at;
    const made = (async () => {
      const v = await moneyOf(ctx, p, { id: r.id, orgId: p.orgId, workspaceId: r.workspace_id }, r.definition);
      const cap = v ? budgetOf(v) : null;
      if (!v?.over || cap === null) return undefined;
      return line(r, `spent ${moneyText(v.spent, v.currency)} of ${moneyText(cap, v.currency)}${v.finish ? `, ${moneyText(v.finish.spent, v.currency)} forecast by ${v.finish.day}` : ''}`);
    })();
    priced.set(r.id, made);
    return made;
  };
  const out: Each<Page<ItemLine>> = new Map();
  for (const [s, mine] of rows) {
    const over: ItemLine[] = [];
    for (const r of mine) {
      const l = await price(r);
      if (l) over.push(l);
    }
    out.set(s, { rows: over.slice(0, PART_ROWS), total: over.length });
  }
  return out;
}

async function orphan(ctx: AppContext, w: Where, today: string): Promise<Each<Page<ItemLine>>> {
  const pages = await page(ctx, w, 'orphan', factWhere('orphan'), 'i.state_since, i.key', `${BASIC}, ${STATE_TEXT}, i.state_since`);
  return lines(pages, (x) => line(x, `released, nobody has a turn, ${days(x['state_since'], today)} days in ${String(x['stext'])}`));
}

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

async function closing(ctx: AppContext, w: Where): Promise<Each<ClosingLag[]>> {
  const rows = await eachOf<{ top: string; kind: string; items: number; median: number; worst: number }>(
    ctx,
    w,
    `select x.top, x.address as kind, count(*)::int as items, percentile_cont(0.5) within group (order by x.lag)::float as median, max(x.lag)::float as worst
       from (select i.top, i.address, greatest(0, extract(epoch from d.at - max(${RELEASED_AT})) / 86400) as lag
               from (select tops.top, i.id, k.address from ${w.items('closing')} and i.class = 'done') i
               join item_links l on l.item_id = i.id and l.rel = 'proof' and l.target like 'release:%'
               cross join lateral (select max(e.at) as at from item_events e where e.item_id = i.id and e.type = 'moved' and e.data ->> 'class' = 'done') d
              where d.at > now() - make_interval(days => ${CLOSING_DAYS})
              group by i.top, i.id, i.address, d.at) x
      group by x.top, x.address order by x.top, x.address`,
  );
  return new Map([...rows].map(([s, r]) => [s, r.map((x) => ({ kind: x.kind, items: x.items, median: Math.round(x.median * 10) / 10, worst: Math.round(x.worst * 10) / 10 }))]));
}

async function unproven(ctx: AppContext, w: Where, today: string): Promise<Each<Page<ItemLine>>> {
  const pages = await page(ctx, w, 'unproven', factWhere('unproven'), 'i.state_since, i.key', `${BASIC}, i.state_since, i.grade`);
  return lines(pages, (x) => line(x, `done, ${String(x['grade'])}, awaits proof for ${days(x['state_since'], today)} days`));
}

async function asks(ctx: AppContext, w: Where, today: string): Promise<Each<Page<ItemLine>>> {
  const question = ASKED;
  // The states a review holds, read once for every kind, never once an item.
  const review = "(i.kind_id, i.state) in (select rk.id, m ->> 'from' from item_kinds rk cross join jsonb_array_elements(rk.definition -> 'moves') m where rk.org_id = $1 and (coalesce((m ->> 'approval')::boolean, false) or coalesce((m ->> 'independent')::boolean, false)))";
  const pages = await page(ctx, w, 'asks', `${ROOT} not in ('proposal', 'request') and i.class <> 'done' and (${question} or ${review})`, 'i.state_since, i.key', `${BASIC}, i.state_since, ${question} as question, (i.questions -> 0 ->> 'at')::timestamptz as asked_at, i.questions -> 0 as asked`);
  // The oldest open question is said whole, so a reader tells its person what is asked without opening the item.
  return lines(pages, (x) => ({ ...line(x, `${x['question'] ? 'a question' : 'a review'} waiting ${days(x['question'] ? x['asked_at'] : x['state_since'], today)} days${x['question'] && x['asked'] ? `: ${clip(questionLine(x['asked'] as Question), 240)}` : ''}`), ...(x['question'] && x['asked'] ? { asks: clip(questionShort(x['asked'] as Question), 160) } : {}) }));
}

async function proposals(ctx: AppContext, w: Where, today: string): Promise<Each<Page<ItemLine>>> {
  const pages = await page(ctx, w, 'proposal', `${ROOT} = 'proposal' and i.class = 'not-started'`, 'i.created_at, i.key', `${BASIC}, i.created_at`);
  return lines(pages, (x) => line(x, `waiting ${days(x['created_at'], today)} days`));
}

/** Each scope's departures from its standard: refused editions and granted exceptions anywhere in its tree, read once for the organization. */
async function departures(ctx: AppContext, w: Where, today: string): Promise<Each<Page<Departure>>> {
  const [granted, refused] = await Promise.all([
    ctx.dbRead.query<{ number: number; line: string; ends: string; reason: string; scope: string }>("select e.number, e.line, e.ends::text as ends, e.reason, e.scope from standard_exceptions e where e.org_id = $1 and e.state = 'granted' and e.ends >= $2::date order by e.ends, e.number", [w.orgId, today]),
    ctx.dbRead.query<{ scope: string; version: number; problems: string[] }>("select e.scope, e.version, e.problems from standard_editions e where e.org_id = $1 and e.state = 'refused' and e.version = (select max(x.version) from standard_editions x where x.org_id = e.org_id and x.scope = e.scope)", [w.orgId]),
  ]);
  // A binding's key names its scope, or its scope and program as `scope+program`.
  const under = (tree: ReadonlySet<string>, key: string): boolean => tree.has(key) || key.split('+').slice(0, 2).some((x) => tree.has(x));
  return new Map(
    w.set.scopes.map((s) => {
      const tree = w.set.trees.get(s) ?? new Set<string>();
      const rows: Departure[] = [
        ...refused.filter((r) => under(tree, r.scope)).flatMap((r) => (r.problems ?? []).filter((x) => x.includes('departs from')).map((x) => ({ address: `standard/${scopeName(r.scope)}`, line: `edition ${r.version} refused: ${x}` }))),
        ...granted.filter((g) => under(tree, g.scope)).map((g) => ({ address: `exceptions/${g.number}`, line: `excepted from ${g.line} at ${scopeName(g.scope)} until ${g.ends}: ${g.reason}` })),
      ];
      return [s, { rows: rows.slice(0, PART_ROWS), total: rows.length }];
    }),
  );
}

async function agents(ctx: AppContext, w: Where): Promise<Each<ProgramFacts['agents']>> {
  const [live, delegated, spend] = await Promise.all([
    eachOf<{ top: string; agent: string; keys: string[] }>(ctx, w, `select * from (select tops.top, i.claim_agent as agent, array_agg(i.key order by i.key) as keys, row_number() over (partition by tops.top order by count(*) desc, i.claim_agent) as n from ${w.items('claimed')} and ${OPEN} and i.claim_agent is not null and i.claim_until > now() group by 1, 2) x where n <= ${PART_ROWS} order by top, n`),
    eachOf<{ top: string; n: number }>(ctx, w, `select tops.top, count(*)::int as n from ${w.items('delegated')} and ${OPEN} and i.delegated_by is not null group by 1`),
    eachOf<{ top: string; currency: string; amount: string; runs: number }>(
      ctx,
      w,
      `select tops.top, a.currency, sum(a.amount)::text as amount, count(*)::int as runs
         from ${acts('$1')} a join items i on i.id = a.item_id ${SET_JOIN} join item_kinds k on k.id = i.kind_id where ${w.sql} and a.type = 'ran' and a.priced and a.at > now() - make_interval(days => ${SPEND_DAYS}) group by 1, 2 order by 1, 2`,
    ),
  ]);
  const names = await agentLabels(ctx.db, [...new Set([...live.values()].flat().map((l) => l.agent))]);
  return new Map(
    w.set.scopes.map((s) => [
      s,
      { load: live.get(s)!.map((l) => ({ agent: names.get(l.agent) ?? 'an agent', items: l.keys })), delegated: Number(delegated.get(s)![0]?.n ?? 0), spend: spend.get(s)!.map((x) => ({ currency: x.currency, amount: Number(x.amount), runs: Number(x.runs) })) },
    ]),
  );
}

async function pulse(ctx: AppContext, w: Where): Promise<Each<ProgramFacts['pulse']>> {
  const done = `i.class = 'done' and i.state_since > now() - make_interval(days => ${PULSE_DAYS})`;
  // Every count is of items that moved or were filed within its days, so only those are read, by the indexes on when.
  const recent = `(i.state_since > now() - make_interval(days => ${Math.max(PULSE_DAYS, LEAD_DAYS)}) or i.created_at > now() - make_interval(days => ${FILED_DAYS}))`;
  const rows = await eachOf<{ top: string; shipped: number; filed: number; closed: number; acted: number; lead: number | null }>(
    ctx,
    w,
    `select tops.top, (percentile_cont(0.5) within group (order by extract(epoch from i.state_since - i.created_at)) filter (where i.class = 'done' and i.state_since > now() - make_interval(days => ${LEAD_DAYS}) and ${WORK}))::float as lead, count(*) filter (where ${done} and ${WORK})::int as shipped, count(*) filter (where i.created_at > now() - make_interval(days => ${FILED_DAYS}) and ${WORK})::int as filed, count(*) filter (where ${done} and ${LINES_UP})::int as closed, count(*) filter (where ${done} and ${ROOT} = 'insight')::int as acted from ${w.items('recent')} and ${recent} group by 1`,
  );
  return new Map(
    [...rows].map(([s, [r]]) => {
      const lead = r?.lead;
      return [s, { shipped: Number(r?.shipped ?? 0), filed: Number(r?.filed ?? 0), closed: Number(r?.closed ?? 0), acted: Number(r?.acted ?? 0), ...(lead != null ? { lead: Math.round((lead / 86_400) * 10) / 10 } : {}) }];
    }),
  );
}

/** The lineup's answer for each scope's roadmaps: each running initiative's free items. The lineup is laid out once for every scope's kinds; items the reader may not see in a scope are left out. */
async function nextUp(ctx: AppContext, w: Where): Promise<Each<Pick<ProgramFacts, 'next' | 'goal'>>> {
  const kinds = await eachOf<{ top: string; id: string }>(ctx, w, `select distinct tops.top, i.kind_id as id from ${w.items('roadmap')} and ${LINES_UP}`);
  const all = await streamsNext(ctx.dbRead, w.orgId, [...new Set([...kinds.values()].flat().map((k) => k.id))]);
  const answers = new Map(
    w.set.scopes.map((s) => {
      const mine = new Set(kinds.get(s)!.map((k) => k.id));
      const streams = all.filter((x) => mine.has(x.kindId));
      return [s, { streams: programOf(streams), goal: goalOf(streams) }];
    }),
  );
  const keys = [...new Set([...answers.values()].flatMap(({ streams, goal }) => [...streams.flatMap((s) => [...(s.top ? [s.top.key] : []), ...s.free.map((x) => x.key), ...s.skipped.map((x) => x.key)]), ...(goal ? [goal.goal.key, goal.first.key] : [])]))];
  const found = keys.length ? await eachOf<{ top: string; key: string }>(ctx, w, `select tops.top, i.key from ${w.items()} and i.key = any($${w.next}::text[])`, [keys]) : undefined;
  return new Map(
    [...answers].map(([s, { streams, goal }]) => {
      const seen = new Set((found?.get(s) ?? []).map((r) => r.key));
      const shown = goal && seen.has(goal.goal.key) && seen.has(goal.first.key) ? { goal: { key: goal.goal.key, title: goal.goal.title, first: { key: goal.first.key, title: goal.first.title, state: goal.first.state, workspace: goal.first.workspace } } } : {};
      const next = streams
        .filter((x) => !x.top || seen.has(x.top.key))
        .map((x) => ({
          stream: x.top ? `${x.top.key} ${x.top.title}` : 'work under no epic',
          ...(x.top ? { top: x.top.key } : {}),
          running: x.running,
          free: x.free.filter((k) => seen.has(k.key)).map((k) => ({ key: k.key, title: k.title, state: k.state, workspace: k.workspace, ...(k.carried ? { note: CARRIED_BY[k.carried] } : {}) })),
          freeMore: x.freeMore,
          ...(x.next && seen.has(x.next.key) ? { next: { key: x.next.key, title: x.next.title, state: x.next.state, workspace: x.next.workspace } } : {}),
          skipped: x.skipped.filter((k) => seen.has(k.key)).map((k) => ({ key: k.key, title: k.title, state: k.state, note: k.why, workspace: k.workspace })),
        }));
      return [s, { next, ...shown }];
    }),
  );
}

/** Every open item in an initiative of the organization, as `stream`: each open top of a kind that lines up as epics, and every open part under one, as `next.ts` lays them out. `$1` is the organization. */
const IN_STREAM = `with recursive stream(id) as (
    select x.id from items x join item_kinds xk on xk.id = x.kind_id where x.org_id = $1 and xk.root = 'roadmap-item' and x.parent_id is null and x.class in ('not-started', 'in-progress')
    union all select c.id from items c join stream t on c.parent_id = t.id where c.class in ('not-started', 'in-progress'))`;

/** Open work in each scope that no initiative reaches, oldest first, each with what it sits under. */
async function stray(ctx: AppContext, w: Where): Promise<Each<Page<ItemLine>>> {
  const under = "(select u.key || ' ' || u.title || case when u.class in ('done', 'parked') then ', which is closed' else '' end from items u where u.id = i.parent_id)";
  // The part is kept exactly, from the items above each one; until it is kept, the stream is walked.
  const pages = w.kept
    ? await page(ctx, w, 'stray', `${OPEN} and ${WORK}`, 'i.created_at, i.key', `${BASIC}, ${under} as under`)
    : await page(ctx, w, 'stray', `${OPEN} and ${WORK} and not exists (select 1 from stream s where s.id = i.id)`, 'i.created_at, i.key', `${BASIC}, ${under} as under`, [], IN_STREAM);
  return lines(pages, (x) => line(x, x['under'] ? `under ${String(x['under'])}` : 'under no epic'));
}

/** The scopes whose tree holds a roadmap item the caller may see: something there lines up what comes next. */
export async function linesUpOf(ctx: AppContext, p: Principal, scopes: readonly string[]): Promise<Set<string>> {
  if (!scopes.length) return new Set();
  const w = await setRead(ctx, p, scopes);
  return new Set((await ctx.dbRead.query<{ top: string }>(`select distinct tops.top from ${w.items('roadmap')} and ${ROOT} = 'roadmap-item'`, w.params)).map((r) => r.top));
}

/** What a program holds past an order's own items: the next item to hand out, and the open work no initiative reaches. An order that closes says both (VAN-5049 point 15). */
export async function programAhead(ctx: AppContext, p: Principal, scope: string): Promise<Pick<ProgramFacts, 'goal' | 'stray'>> {
  const w = await setRead(ctx, p, [scope]);
  const [up, loose] = await Promise.all([nextUp(ctx, w), stray(ctx, w)]);
  const goal = up.get(scope)!.goal;
  return { ...(goal ? { goal } : {}), stray: loose.get(scope)! };
}

/**
 * Everything the program read says of one scope and the scopes under it.
 * With `own`, only of the work the scope keeps itself: a scope under it
 * that a space keeps answers for its own, though its standard's
 * departures are still read for the whole tree.
 */
export async function programFacts(ctx: AppContext, p: Principal, scope: string, now = new Date(), own = false): Promise<ProgramFacts> {
  return (await programFactsOf(ctx, p, [scope], now, own)).get(scope)!;
}

/** The program read of several scopes at once, in the statements of one: each scope's facts, as `programFacts` reads it. */
export async function programFactsOf(ctx: AppContext, p: Principal, scopes: readonly string[], now = new Date(), own = false): Promise<Map<string, ProgramFacts>> {
  if (!scopes.length) return new Map();
  return factsIn(ctx, p, await setRead(ctx, p, scopes, own), now);
}

/** Each scope's facts read whole, and each one's own work, in one pass: `whole` and `own` by scope. */
export async function programFactsBoth(ctx: AppContext, p: Principal, whole: readonly string[], own: readonly string[], now = new Date()): Promise<{ whole: Map<string, ProgramFacts>; own: Map<string, ProgramFacts> }> {
  if (!whole.length && !own.length) return { whole: new Map(), own: new Map() };
  const all = await factsIn(ctx, p, await setReadOf(ctx, p, [...whole.map((scope) => ({ label: scope, scope, own: false })), ...own.map((scope) => ({ label: ownLabel(scope), scope, own: true }))]), now);
  return { whole: new Map(whole.map((s) => [s, all.get(s)!])), own: new Map(own.map((s) => [s, all.get(ownLabel(s))!])) };
}

/** Every part of the facts of a set's reads, by label. */
async function factsIn(ctx: AppContext, p: Principal, w: Where, now: Date): Promise<Map<string, ProgramFacts>> {
  const today = dayOf(now);
  const [up, loose, road, ms, wait, lateWork, over, money, shipped, closed, uncertified, ask, props, risks, requests, insights, dep, load, beat] = await Promise.all([
    nextUp(ctx, w),
    stray(ctx, w),
    roadmap(ctx, w),
    milestones(ctx, p, w),
    waits(ctx, w),
    late(ctx, w, today),
    overruns(ctx, w),
    overBudget(ctx, p, w),
    orphan(ctx, w, today),
    closing(ctx, w),
    unproven(ctx, w, today),
    asks(ctx, w, today),
    proposals(ctx, w, today),
    openRisksIn(ctx, w, PART_ROWS),
    untriagedRequestsIn(ctx, w, PART_ROWS),
    openInsightsIn(ctx, w, PART_ROWS),
    departures(ctx, w, today),
    agents(ctx, w),
    pulse(ctx, w),
  ]);
  return new Map(
    w.set.scopes.map((s) => [
      s,
      { today, ...up.get(s)!, stray: loose.get(s)!, roadmap: road.get(s)!, milestones: ms.get(s)!, waits: wait.get(s)!, overdue: lateWork.overdue.get(s)!, aging: lateWork.aging.get(s)!, overruns: over.get(s)!, budgets: money.get(s)!, orphan: shipped.get(s)!, closing: closed.get(s)!, unproven: uncertified.get(s)!, asks: ask.get(s)!, proposals: props.get(s)!, risks: risks.get(s)!, requests: requests.get(s)!, insights: insights.get(s)!, departures: dep.get(s)!, agents: load.get(s)!, pulse: beat.get(s)! },
    ]),
  );
}
