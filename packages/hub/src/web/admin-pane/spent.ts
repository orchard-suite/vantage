/**
 * One month's AI money, day by day, for each person and for what no person
 * stands for (VAN-5048), and how much of it went on each space, model, and
 * job. With a gateway, a person's own agents cost what the gateway counted;
 * without one, what they reported. What the hub itself pays for, a chat on
 * the shared host, a small helper, or a job, is counted here once, from the
 * hub's own rows, and is always known to it.
 */
import type { AppContext } from '../../context.ts';
import { addMonths, dayOf, monthKey, timeZone } from '../../day.ts';
import { people, spaces } from '../../shared/facts.ts';
import { installsByIds } from '../../jobs/install.ts';
import { jobRuns } from '../../jobs/meter.ts';
import { counted } from '../../money/ai-spend.ts';
import { personDays } from '../../money/days.ts';
import { gatewayRead, type GatewayRead } from '../../money/gateway.ts';
import { machinesRead } from '../../money/machines.ts';
import { pricesOf } from '../../revise/prices.ts';
import { appName, linesOf, machOf, monthDays, repOf } from '../money-days.ts';
import { appTitles, modelWord } from '../sprout-console/facts.ts';
import type { Apart, Cut, CutId } from './shape.ts';

export interface PersonMoney {
  readonly spend: readonly number[];
  readonly rep: readonly number[];
  readonly seen: readonly number[];
  /** What their computers sent Tally in the month, and what their agents reported here: counts of their own, never added to what was used (ORC-4016). */
  readonly sent?: number;
  readonly said?: number;
  readonly asked: readonly number[];
  readonly counted: number;
  readonly cuts: Readonly<Record<CutId, Cut>>;
}

export interface Spent {
  readonly days: readonly string[];
  readonly gateway: GatewayRead;
  readonly people: ReadonlyMap<string, PersonMoney>;
  readonly apart: readonly Apart[];
  /** Agents started this month that never asked for their instructions, and by how many people. */
  readonly unstacked: { readonly runs: number; readonly people: number };
  /** How many people ran agents, and how many of them sent no cost of any run. */
  readonly silent: { readonly people: number; readonly of: number };
  /** What computers sent Tally (VAN-5074): read, failed with why, or not read by this hub. */
  readonly computers: { readonly state: 'off' } | { readonly state: 'failed'; readonly error: string } | { readonly state: 'read'; readonly over?: { readonly day: string; readonly sent: number; readonly used: number } };
}

/** The gateway key the hub's own model runs on: its people are named one by one below, so the key is not counted again. */
const HUB_KEY = 'Sprout, this hub';
const NOT_KNOWN = 'Not known';
const NO_SPACE = 'No space';
/** A restricted area is never named to an admin (VAN-2039). */
const AREA = 'Restricted areas';

class Row {
  readonly spend: number[];
  readonly rep: number[];
  readonly seen: number[];
  readonly asked: number[];
  sent = 0;
  said = 0;
  counted = 0;
  readonly cuts: Record<CutId, Map<string, number>> = { space: new Map(), model: new Map(), job: new Map() };
  readonly #at: ReadonlyMap<string, number>;
  constructor(at: ReadonlyMap<string, number>) {
    this.#at = at;
    const none = (): number[] => Array.from({ length: at.size }, () => 0);
    [this.spend, this.rep, this.seen, this.asked] = [none(), none(), none(), none()];
  }
  /** What the hub paid that day: used, and known to it. */
  paid(day: string, usd: number): void {
    this.put(day, usd, usd);
  }
  put(day: string, used: number, told: number): void {
    const i = this.#at.get(day);
    if (i === undefined) return;
    this.spend[i]! += used;
    this.rep[i]! += told;
  }
  /** A day nobody reported, that their own computer sent Tally. */
  saw(day: string, usd: number): void {
    const i = this.#at.get(day);
    if (i !== undefined) this.seen[i]! += usd;
  }
  ask(day: string, n: number): void {
    const i = this.#at.get(day);
    if (i !== undefined) this.asked[i]! += n;
  }
  cut(id: CutId, name: string, usd: number): void {
    if (usd > 0) this.cuts[id].set(name, (this.cuts[id].get(name) ?? 0) + usd);
  }
  get used(): number {
    return this.spend.reduce((s, v) => s + v, 0);
  }
  /** The cuts, with what the gateway counted and no report explains as a part of its own. */
  shares(): Record<CutId, Cut> {
    const of = (id: CutId): Cut => {
      const all = [...this.cuts[id]];
      const rest = this.used - all.reduce((s, [, v]) => s + v, 0);
      return Object.fromEntries([...all, ...(rest >= 0.005 ? [[NOT_KNOWN, rest] as const] : [])].map(([k, v]) => [k, cents(v)] as const).filter(([, v]) => v > 0));
    };
    return { space: of('space'), model: of('model'), job: of('job') };
  }
}

const cents = (n: number): number => Math.round(n * 100) / 100;
/** A row of days, and nothing at all for a month with none, so a page of many people stays small. */
const line = (v: readonly number[]): readonly number[] => (v.some((n) => n >= 0.005) ? v.map(cents) : []);

type Usage = readonly { readonly model: string; readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number }[];

const COPY_MS = 60_000;
const kept = new WeakMap<AppContext['db'], Map<string, { readonly at: number; readonly spent: Promise<Spent> }>>();

/** The month's money, counted at most once a minute in a process: what people press on the page reads the same counts. */
export function spentIn(ctx: AppContext, orgId: string, month: Date, now = new Date()): Promise<Spent> {
  const copies = kept.get(ctx.db) ?? new Map<string, { readonly at: number; readonly spent: Promise<Spent> }>();
  kept.set(ctx.db, copies);
  const key = `${orgId} ${monthKey(month)}`;
  const hit = copies.get(key);
  if (hit && now.getTime() - hit.at < COPY_MS) return hit.spent;
  for (const [k, c] of copies) if (now.getTime() - c.at >= COPY_MS) copies.delete(k);
  const spent = count(ctx, orgId, month, now);
  copies.set(key, { at: now.getTime(), spent });
  spent.catch(() => copies.delete(key));
  return spent;
}

async function count(ctx: AppContext, orgId: string, month: Date, now: Date): Promise<Spent> {
  const db = ctx.dbRead;
  const until = addMonths(month, 1);
  const key = monthKey(month);
  const { shown } = monthDays(key, dayOf(now));
  const span = [orgId, `${key}-01`, shown.at(-1)!] as const;
  const zone = timeZone();
  const [folk, places, title, gateway, machines, days, kept, counts, helpers, runs, jobs] = await Promise.all([
    people(db, orgId),
    spaces(db, orgId),
    appTitles(db, orgId),
    gatewayRead(ctx, key, now.getTime()),
    machinesRead(ctx, key, now.getTime()),
    personDays(db, orgId, month, until, zone),
    db.query<{ person: string; day: string; turns: number }>("select user_id as person, to_char(day, 'YYYY-MM-DD') as day, turns from sprout_person_days where org_id = $1 and day between $2::date and $3::date", span),
    db.query<{ person: string; day: string; what: 'model' | 'chief' | 'hub'; key: string; total: number }>("select user_id as person, to_char(day, 'YYYY-MM-DD') as day, what, key, total from sprout_person_counts where org_id = $1 and day between $2::date and $3::date and what in ('model', 'chief', 'hub')", span),
    db.query<{ person: string; day: string | null; model: string; usd: number }>(
      `select user_id as person, case when kind = 'sprout' then null else to_char(created_at at time zone $4, 'YYYY-MM-DD') end as day, case when kind = 'sprout' then '' else model end as model, sum(cost_usd)::float8 as usd
         from ai_use where org_id = $1 and created_at >= $2 and created_at < $3 group by 1, 2, 3`,
      [orgId, month, until, zone],
    ),
    db.query<{ person: string; space: string | null; kind: string | null; usd: number; usage: Usage | null }>(
      `select r.user_id as person, x.workspace_id as space, x.kind, sum(x.spent)::float8 as usd, (array_agg(x.usage order by x.at desc) filter (where x.usage is not null))[1] as usage
         from run_spend x join runs r on r.org_id = x.org_id and r.id = x.run
        where x.org_id = $1 and x.at >= $2 and x.at < $3 and r.agent_id is not null and r.user_id is not null and ${counted('x')}
        group by r.user_id, x.workspace_id, x.kind, x.run`,
      [orgId, month, until],
    ),
    jobRuns(ctx, orgId, now),
  ]);
  const members = [...folk.byId.values()].map((u) => ({ id: u.id, name: u.displayName ?? u.email ?? u.subject, ...(u.email ? { email: u.email.toLowerCase() } : {}) }));
  const placeOf = (id: string | null | undefined): string => {
    const w = id ? places.byId.get(id) : undefined;
    return !w ? NO_SPACE : w.kind === 'area' ? AREA : w.name;
  };
  const at = new Map(shown.map((d, i) => [d, i]));
  const rows = new Map<string, Row>();
  const apart = new Map<string, Row>();
  const get = (map: Map<string, Row>, id: string): Row => {
    let r = map.get(id);
    if (!r) map.set(id, (r = new Row(at)));
    return r;
  };
  const read = gateway.state === 'read';
  const three = read && machines.state === 'read';
  const lines = linesOf({ members, gateway, days }, read ? gateway.keys.filter((k) => k.person || appName(k.key) !== HUB_KEY) : [], three ? machines.value : []);
  for (const l of lines) {
    const r = l.app ? get(apart, l.name) : l.id ? get(rows, l.id) : get(apart, 'People with no account here');
    if (!read) for (const [d, v] of l.rep) r.paid(d, v);
    // A day with any report is a day the hub was told of, as the counts in Money say it.
    else
      for (const [d, v] of l.used) {
        const told = !l.app && (l.rep.get(d) ?? 0) > 0;
        r.put(d, v, told ? v : 0);
        if (!told && (l.mach.get(d) ?? 0) > 0) r.saw(d, v);
      }
    r.sent += machOf(l);
    r.said += repOf(l);
  }
  for (const k of kept) get(rows, k.person).ask(k.day, k.turns);
  const chief = new Map<string, number>();
  for (const c of counts) if (c.what === 'chief') chief.set(`${c.person} ${c.day}`, c.total);
  for (const c of counts) {
    const r = get(rows, c.person);
    if (c.what === 'model') r.cut('model', modelWord(c.key), c.total);
    if (c.what !== 'hub') continue;
    const given = Math.min(c.total, chief.get(`${c.person} ${c.day}`) ?? 0);
    r.paid(c.day, c.total);
    r.cut('space', NO_SPACE, c.total);
    r.cut('job', 'Daily chief', given);
    r.cut('job', 'Asked in chat', c.total - given);
  }
  for (const h of helpers) {
    const r = get(rows, h.person);
    r.counted += h.usd;
    if (h.day === null) continue;
    r.paid(h.day, h.usd);
    r.cut('space', NO_SPACE, h.usd);
    r.cut('model', modelWord(h.model), h.usd);
    r.cut('job', 'Small helpers', h.usd);
  }
  const prices = pricesOf(ctx.config);
  for (const x of runs) {
    const r = get(rows, x.person);
    r.cut('space', placeOf(x.space), x.usd);
    r.cut('job', x.kind === 'building' ? 'Building' : x.kind === 'chat' ? 'Asked in chat' : 'Their own agents', x.usd);
    const priced = (x.usage ?? []).map((u) => ({ name: modelWord(u.model), usd: prices.cost(u.model, u) }));
    const all = priced.reduce((s, u) => s + u.usd, 0);
    if (all > 0) for (const u of priced) r.cut('model', u.name, (x.usd * u.usd) / all);
  }
  const ran = jobs.rows.flatMap((j) => (j.cost && at.has(dayOf(new Date(j.at))) ? [{ ...j, cost: j.cost }] : []));
  const installs = new Map((await installsByIds(db, orgId, [...new Set(ran.map((j) => j.install))])).map((i) => [i.id, i]));
  for (const j of ran) {
    const install = installs.get(j.install);
    const who = j.person ? folk.byAddress.get(j.person) : undefined;
    const r = who ? get(rows, who) : get(apart, 'Jobs of spaces');
    r.paid(dayOf(new Date(j.at)), j.cost);
    r.cut('space', placeOf(install?.workspaceId), j.cost);
    r.cut('job', install ? title(install.template) : 'A removed job', j.cost);
    if (j.model) r.cut('model', modelWord(j.model), j.cost);
  }
  const loose = days.filter((d) => d.unstacked > 0);
  const ranBy = new Map<string, boolean>();
  for (const d of days) if (d.runs) ranBy.set(d.person, (ranBy.get(d.person) ?? false) || d.priced > 0);
  // A day the computers sent more than the gateway counted is a finding, never a sum (ORC-4016).
  const over = three
    ? shown
        .map((day) => ({ day, sent: cents(lines.reduce((s, l) => s + (l.mach.get(day) ?? 0), 0)), used: cents(lines.reduce((s, l) => s + (l.used.get(day) ?? 0), 0)) }))
        .filter((x) => x.sent - x.used >= 1)
        .sort((a, b) => b.sent - b.used - (a.sent - a.used))[0]
    : undefined;
  return {
    days: shown,
    gateway,
    people: new Map([...rows].map(([id, r]) => [id, { spend: line(r.spend), rep: line(r.rep), seen: line(r.seen), ...(three ? { sent: cents(r.sent), said: cents(r.said) } : {}), asked: r.asked.some(Boolean) ? r.asked : [], counted: cents(r.counted), cuts: r.shares() }])),
    apart: [...apart].map(([name, r]) => ({ name, spend: line(r.spend), rep: line(r.rep), seen: line(r.seen), cuts: r.shares() })).filter((r) => r.spend.length).sort((a, b) => sum(b.spend) - sum(a.spend)),
    unstacked: { runs: loose.reduce((s, d) => s + d.unstacked, 0), people: new Set(loose.map((d) => d.person)).size },
    silent: { people: [...ranBy.values()].filter((priced) => !priced).length, of: ranBy.size },
    computers: machines.state === 'read' ? { state: 'read', ...(over ? { over } : {}) } : machines.state === 'failed' ? { state: 'failed', error: machines.error } : { state: 'off' },
  };
}

export const sum = (v: readonly number[]): number => v.reduce((s, n) => s + n, 0);
