/**
 * Runs, read (VAN-3074). A run is one working session of one agent
 * (VAN-2009). Every item event an agent makes names its run, and the runs
 * table the append keeps says who it acted for, its agent, and its
 * order. Two answers come from here, and the text space and the Runs
 * tab both draw them, so a person and an agent read the same answer:
 * runs in a window of a day or a week, and one run whole. Runs read at
 * three zooms (VAN-3081): a scope or a workspace, every workspace the
 * caller may open (`~`), and the estate, for Platform admins and org readers.
 * Each reads everyone's runs or only the caller's own (`mine`). Every
 * read holds only events on items the caller may see.
 */
import { personLabels } from '../auth/people.ts';
import { scopeRows } from '../scopes/repo.ts';
import { TIME_SEEN, timeSeenBy } from './time-seen.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { dayOf, instantOf } from '../day.ts';
import { accessibleWorkspaces, memberWorkspaces, readerOf, readsEstate } from '../authz.ts';
import { reachOf, visibleWhere } from './access.ts';
import { scopeArgs, scopeSql, scopeTree, type ScopeTree } from './owner.ts';
import { ASKED, WAITS } from './facts.ts';
import { parseReleaseTarget } from './commit-target.ts';
import type { EventData, RunRecord } from './state.ts';
import type { HandOut } from './handout.ts';
import { RENEWALS_SQL, UNRENEWED_SQL, type Renewals } from './renewals.ts';
import { feedBound } from './feed.ts';
import { CLAIM_BEGAN } from './began.ts';
import { eventOf, keyed, runOfEvent } from '../models/event-keys.ts';

/** The most runs one read of a window lists; the answer names the call that reads on. */
export const RUNS_PAGE = 20;
/** The most events a run's whole read lists; the rest are read with `#events@<position>`. */
export const RUN_EVENTS = 60;
/** The most events one `#events` read takes. */
export const RUN_EVENTS_PAGE = 200;

const DAY_MS = 86_400_000;

/** What a window spans: one day or the seven days from one. */
export type Span = 'day' | 'week';

export interface Window {
  readonly span: Span;
  /** Only the caller's own runs, not everyone's. */
  readonly mine: boolean;
  /** The first day, YYYY-MM-DD, in the estate's time zone. */
  readonly day: string;
  readonly from: Date;
  readonly to: Date;
  /** Reads on past a full page: only runs that last acted before this instant. */
  readonly before?: Date;
}

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The window a part names: `day:2026-11-29`, `week:2026-11-23`, with `,before:<instant>` to read on and `mine` for the caller's own runs alone; today and everyone's when it names none. */
export function windowOf(part: string | undefined, now = new Date()): Window {
  let span: Span = 'day';
  let day = dayOf(now);
  let before: Date | undefined;
  let mine = false;
  for (const bit of (part ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = /^(day|week):(\d{4}-\d{2}-\d{2})$/.exec(bit);
    const b = /^before:(.+)$/.exec(bit);
    if (bit === 'mine' || bit === 'everyone') mine = bit === 'mine';
    else if (m && !Number.isNaN(Date.parse(`${m[2]}T00:00:00Z`))) {
      span = m[1] as Span;
      day = m[2]!;
    } else if (b && !Number.isNaN(Date.parse(b[1]!))) before = new Date(b[1]!);
    else throw badRequest(`${bit} is not a window of runs; name day:YYYY-MM-DD or week:YYYY-MM-DD, with ,before:<instant> to read on, and mine for your own runs alone`);
  }
  const from = instantOf(Date.parse(`${day}T00:00:00Z`));
  const to = instantOf(Date.parse(`${addDays(day, span === 'day' ? 1 : 7)}T00:00:00Z`));
  return { span, day, mine, from, to, ...(before ? { before } : {}) };
}

/** The window as a part again, for the calls an answer names: `mine,` first when it reads the caller's own runs. */
export const windowPart = (w: Pick<Window, 'span' | 'day' | 'mine'>): string => `${w.mine ? 'mine,' : ''}${w.span}:${w.day}`;

/** The windows before and after: the day or the week next to it, whose runs as this one. */
export function besideOf(w: Pick<Window, 'span' | 'day' | 'mine'>): { earlier: string; later: string } {
  const n = w.span === 'day' ? 1 : 7;
  return { earlier: windowPart({ ...w, day: addDays(w.day, -n) }), later: windowPart({ ...w, day: addDays(w.day, n) }) };
}

/** `runs/~`: every workspace the caller may open. */
export const MY_WORKSPACES = '~';
/** `runs/estate`: every workspace in the organization, for Platform admins and org readers (VAN-3081). */
export const ESTATE = 'estate';

/**
 * Where runs are read: a scope of the tree and every scope under it, one
 * workspace, the workspaces the caller may open (their library), or the
 * estate. The estate adds no condition past what the caller may see.
 */
export type Where =
  | { readonly kind: 'scope'; readonly id: string; readonly name: string; readonly tree: ScopeTree }
  | { readonly kind: 'workspace'; readonly id: string; readonly slug: string; readonly name: string }
  | { readonly kind: 'mine'; readonly id: typeof MY_WORKSPACES; readonly name: string; readonly workspaceIds: readonly string[] }
  | { readonly kind: 'estate'; readonly id: typeof ESTATE; readonly name: string };

/** The address a where answers at: `runs/<this>`. */
export const whereAddress = (w: Where): string => (w.kind === 'workspace' ? w.slug : w.id);

/** `~`, `estate`, a scope id, or a workspace slug, as the caller may read it. */
export async function whereOf(ctx: AppContext, p: Principal, text: string): Promise<Where> {
  if (text === MY_WORKSPACES) return { kind: 'mine', id: MY_WORKSPACES, name: 'your spaces', workspaceIds: (await memberWorkspaces(ctx.db, p)).map((w) => w.id) };
  if (text === ESTATE) {
    if (!readsEstate(p)) throw forbidden(`runs/${ESTATE} is for Platform admins and org readers; runs/${MY_WORKSPACES} reads every space you may open`);
    return { kind: 'estate', id: ESTATE, name: 'the estate' };
  }
  const ws = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.slug === text);
  if (ws) return { kind: 'workspace', id: ws.id, slug: ws.slug, name: ws.name };
  const s = (await scopeRows(ctx.db, p.orgId)).find((r) => r.id === text);
  if (s) return { kind: 'scope', id: s.id, name: s.name, tree: await scopeTree(ctx.db, p.orgId, s.id) };
  throw new HttpError(404, `${text} is neither a scope nor a space you can read; runs/<scope> takes a scope id (vantage_outline scopes) or a space slug, runs/${MY_WORKSPACES} reads every space you may open`);
}

/** The condition a where puts on items (aliased `i`), with the parameters it appends from `$n`. */
function whereSql(w: Where, org: number, n: number): { sql: string; params: unknown[] } {
  if (w.kind === 'workspace') return { sql: `i.workspace_id = $${n}`, params: [w.id] };
  if (w.kind === 'scope') return { sql: scopeSql(org, n), params: scopeArgs(w.tree) };
  if (w.kind === 'mine') return { sql: `i.workspace_id = any($${n}::text[])`, params: [[...w.workspaceIds]] };
  return { sql: 'true', params: [] };
}

/** Who a run acted for and through what: the person, the agent, its client, and the machine. */
export interface RunWho {
  readonly person: string;
  readonly agent: string | null;
  readonly client: string | null;
  readonly machine: string | null;
}

/** One item a run touched, as its lane draws it: from its first event in the run to its last. */
export interface RunBar {
  readonly key: string;
  readonly title: string;
  readonly from: string;
  readonly to: string;
  /** Where an item the run claimed stands with it now: the run holds it, it is done, another run holds it, it waits on a person or other work with nobody on it, or it is open work nobody holds. Absent on an item the run only touched. */
  readonly now?: 'held' | 'done' | 'taken' | 'waits' | 'left';
}

/** A release that carried an item the run worked. */
export interface RunRelease {
  readonly tag: string;
  readonly repository: string;
  readonly at: string;
  readonly key: string;
}

/** One run in a window: its lane. */
export interface RunLane extends RunWho {
  readonly id: string;
  readonly name: string;
  readonly started: string;
  readonly last: string;
  readonly events: number;
  readonly handout: HandOut | null;
  readonly bars: readonly RunBar[];
  readonly releases: readonly RunRelease[];
}

export interface RunsAnswer {
  readonly where: Where;
  readonly window: Window;
  readonly lanes: readonly RunLane[];
  /** The part that reads on past a full page; absent when the page holds every run. */
  readonly more?: string;
}

interface RunRow {
  readonly id: string;
  readonly user_id: string | null;
  readonly agent_id: string | null;
  readonly started_at: Date;
  readonly last_at: Date;
  readonly events: number;
  readonly handout: HandOut | null;
}

const iso = (d: Date | string): string => new Date(d).toISOString();
const short = (run: string): string => run.replace(/^(user|agent):/, '').slice(0, 8);

/** A run's name: what its order calls it, else the first words it was handed, else what its person first asked of its session (given only to that person), else its agent and its id. */
export function runName(id: string, h: HandOut | null, agent: string | null, title?: string | null): string {
  if (h?.name) return h.name;
  if (h?.words) {
    const first = h.words.split('\n')[0]!.trim();
    return first.length > 48 ? `${first.slice(0, 47)}…` : first;
  }
  if (title) return title;
  return `${agent ?? 'run'} ${short(id)}`;
}

/** Who each run acted for, by run. */
async function whoOf(ctx: AppContext, rows: readonly Pick<RunRow, 'user_id' | 'agent_id'>[]): Promise<{ person: (id: string | null) => string; agent: (id: string | null) => Omit<RunWho, 'person'> }> {
  const users = [...new Set(rows.flatMap((r) => (r.user_id ? [r.user_id] : [])))];
  const agents = [...new Set(rows.flatMap((r) => (r.agent_id ? [r.agent_id] : [])))];
  const people = [...(await personLabels(ctx.db, users))].map(([id, label]) => ({ id, label }));
  const found = agents.length ? await ctx.db.query<{ id: string; name: string; client: string; host: string | null }>('select id, name, client, host from agents where id = any($1::text[])', [agents]) : [];
  const byPerson = new Map(people.map((r) => [r.id, r.label]));
  const byAgent = new Map(found.map((r) => [r.id, r]));
  return {
    person: (id) => (id ? (byPerson.get(id) ?? 'a person') : 'a person'),
    agent: (id) => {
      const a = id ? byAgent.get(id) : undefined;
      return a ? { agent: a.name, client: a.client, machine: a.host } : { agent: id ? 'an agent' : null, client: null, machine: null };
    },
  };
}

/** The releases that carried the given items, from their proof links. */
async function releasesOf(ctx: AppContext, keys: readonly string[], orgId: string): Promise<Map<string, RunRelease[]>> {
  if (!keys.length) return new Map();
  const rows = await ctx.dbRead.query<{ key: string; target: string }>("select i.key, l.target from item_links l join items i on i.id = l.item_id where i.org_id = $1 and i.key = any($2::text[]) and l.rel = 'proof' and l.target like 'release:%'", [orgId, [...keys]]);
  const out = new Map<string, RunRelease[]>();
  for (const r of rows) {
    const rel = parseReleaseTarget(r.target);
    if (!rel) continue;
    const list = out.get(r.key) ?? out.set(r.key, []).get(r.key)!;
    if (!list.some((x) => x.tag === rel.tag && x.repository === rel.repository)) list.push({ tag: rel.tag, repository: rel.repository, at: iso(rel.at), key: r.key });
  }
  for (const list of out.values()) list.sort((a, b) => a.at.localeCompare(b.at));
  return out;
}

/** The runs that acted in a scope in a window, newest first, each with the items it touched and the releases that carried them. */
export async function runsIn(ctx: AppContext, p: Principal, where: Where, window: Window): Promise<RunsAnswer> {
  const reach = await reachOf(ctx, p);
  const until = window.before && window.before < window.to ? window.before : window.to;
  const vis = visibleWhere(reach, 6);
  const at = whereSql(where, 1, 6 + vis.params.length);
  const runs = await ctx.dbRead.query<RunRow>(
    `select r.id, r.user_id, r.agent_id, r.started_at, r.last_at, r.events, r.handout from runs r
      where r.org_id = $1 and (not $5::boolean or r.user_id = $2) and r.last_at >= $3
        and (select max(e.at) from ${keyed('$1', "'run:' || r.id")} k ${eventOf('k', 'e')} join items i on i.id = e.item_id
              where k.at >= $3 and k.at < $4 and e.actor_id is not distinct from r.user_id and ${at.sql} and ${vis.sql}) < $${6 + vis.params.length + at.params.length}
      order by r.last_at desc limit ${RUNS_PAGE + 1}`,
    [p.orgId, p.userId, window.from, window.to, window.mine, ...vis.params, ...at.params, until],
  );
  const page = runs.slice(0, RUNS_PAGE);
  const barVis = visibleWhere(reach, 5);
  const barAt = whereSql(where, 1, 5 + barVis.params.length);
  const bars = page.length
    ? await ctx.dbRead.query<{ run: string; key: string; title: string; first: Date; last: Date; closed: boolean; holder: string | null; waits: boolean; claimed: boolean }>(
        `select er.run, i.key, i.title, min(e.at) as first, max(e.at) as last, i.class in ('done', 'parked') as closed, case when i.claim_until > now() then i.claim_run end as holder, (${ASKED} or ${WAITS}) as waits, bool_or(e.type = 'claimed') as claimed
           from ${keyed('$1', '$2::text[]', true)} k ${eventOf('k', 'e')} ${runOfEvent('e', 'er')} join items i on i.id = e.item_id
          where k.at >= $3 and k.at < $4 and ${barAt.sql} and ${barVis.sql}
          group by er.run, i.id, i.key, i.title, i.class, i.claim_until, i.claim_run, i.questions, i.labels, i.began, i.go order by min(e.at)`,
        [p.orgId, page.map((r) => `run:${r.id}`), window.from, window.to, ...barVis.params, ...barAt.params],
      )
    : [];
  const releases = await releasesOf(ctx, [...new Set(bars.map((b) => b.key))], p.orgId);
  const who = await whoOf(ctx, page);
  const lanes = page.map((r): RunLane => {
    const mine = bars.filter((b) => b.run === r.id);
    const a = who.agent(r.agent_id);
    return {
      id: r.id,
      name: runName(r.id, r.handout, a.agent),
      person: who.person(r.user_id),
      ...a,
      started: iso(r.started_at),
      last: iso(r.last_at),
      events: Number(r.events),
      handout: r.handout,
      bars: mine.map((b) => ({ key: b.key, title: b.title, from: iso(b.first), to: iso(b.last), ...(b.claimed ? { now: b.closed ? ('done' as const) : b.holder === r.id ? ('held' as const) : b.holder ? ('taken' as const) : b.waits ? ('waits' as const) : ('left' as const) } : {}) })),
      releases: mine.flatMap((b) => (releases.get(b.key) ?? []).filter((x) => x.at >= iso(window.from) && x.at < iso(window.to))),
    };
  });
  const last = page[page.length - 1];
  return { where, window, lanes, ...(runs.length > RUNS_PAGE && last ? { more: `${windowPart(window)},before:${iso(last.last_at)}` } : {}) };
}

/** One item a run worked: its size, how long from the run's first claim to shipped, the releases that carried it, and what its run record names as proof. */
export interface RunItem {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: string;
  readonly size: string | null;
  readonly claimed: string;
  readonly shipped: string | null;
  /** How long it took, from when its work began to when it shipped, or to when the run said the work was over (VAN-3169); null until it ships. */
  readonly tookMs: number | null;
  readonly releases: readonly string[];
  readonly proof: readonly string[];
  readonly summary: string | null;
}

/** One event of a run, renewals folded into the claim they kept. */
export interface RunEvent {
  readonly position: number;
  readonly at: string;
  readonly key: string;
  readonly type: EventData['type'];
  readonly data: EventData;
  readonly renewals: Renewals | null;
}

/** A run next to another, by id, name, and when it started. */
export interface Beside {
  readonly id: string;
  readonly name: string;
  readonly started: string;
}

export interface RunWhole extends RunWho {
  readonly id: string;
  readonly name: string;
  readonly started: string;
  readonly last: string;
  readonly handout: (HandOut & { readonly byName: string }) | null;
  readonly items: readonly RunItem[];
  readonly filed: readonly { readonly key: string; readonly title: string }[];
  readonly events: readonly RunEvent[];
  /** How many events, renewals folded, the run made on items the caller may see. */
  readonly total: number;
  /** The position the next `#events@` read starts after, when the read left events out. */
  readonly next?: number;
  /** The place of the first event shown among all of the run's, from 1, so a later page numbers its steps where they stand. */
  readonly first: number;
  /** The runs the caller may see that started just before and just after it, by id and name. */
  readonly before: Beside | null;
  readonly after: Beside | null;
}

/** Whether a run by this id holds anything the caller may read. */
export async function isRun(ctx: AppContext, p: Principal, id: string): Promise<boolean> {
  return !!(await maybe(ctx.dbRead, 'select 1 as x from runs where org_id = $1 and id = $2', [p.orgId, id]));
}

/** One run whole, or its events after a position when `after` is given, or its last page of events when `tail`. */
export async function runWhole(ctx: AppContext, p: Principal, id: string, opts: { after?: number; tail?: boolean; within?: Where; mine?: boolean } = {}): Promise<RunWhole> {
  const run = await maybe<RunRow & { title: string | null; heard: Date }>(ctx.dbRead, 'select id, user_id, agent_id, started_at, last_at, events, handout, title, greatest(seen_at, last_at) as heard from runs where org_id = $1 and id = $2', [p.orgId, id]);
  if (!run) throw new HttpError(404, `no run ${id}; runs/<scope> lists the runs in a scope`);
  // A session is its person's to read before it touches an item (VAN-3167), by what they first asked of it.
  const own = run.user_id !== null && run.user_id === p.userId;
  const vis = visibleWhere(await reachOf(ctx, p), 5);
  const limit = opts.after !== undefined || opts.tail ? RUN_EVENTS_PAGE : RUN_EVENTS;
  // The run's own events: those it wrote as its own person, found by its key and read by position.
  const ofRun = `${keyed('$1', "'run:' || $2::text")} k ${eventOf('k', 'e')} join items i on i.id = e.item_id`;
  const its = `e.actor_id is not distinct from $3 and ${TIME_SEEN('e', 4)}`;
  const seen = await timeSeenBy(ctx.dbRead, readerOf(p));
  // A page stops before the oldest write still open, so the next page never skips an event that commits late (VAN-3120).
  const bound = await feedBound(ctx.db);
  const events = await ctx.dbRead.query<{ position: string; at: Date; key: string; type: EventData['type']; data: EventData; renewals: Renewals | null }>(
    `select e.position, e.at, i.key, e.type, e.data, ${RENEWALS_SQL('e')} as renewals from ${ofRun}
      where ${its} and ${UNRENEWED_SQL('e')} and ${vis.sql}${opts.after !== undefined ? ` and e.position > ${Number(opts.after)}` : ''} and e.position <= ${bound} order by e.position${opts.tail ? ' desc' : ''} limit ${limit + 1}`,
    [p.orgId, id, run.user_id, seen, ...vis.params],
  );
  // The last page is read newest first, then put back in order; it always reaches the end.
  const read = opts.tail ? events.slice(0, limit).reverse() : events;
  const counted = await maybe<{ n: string | number; before: string | number }>(
    ctx.dbRead,
    `select count(*) as n, count(*) filter (where e.position <= $${5 + vis.params.length}) as before from ${ofRun} where ${its} and ${UNRENEWED_SQL('e')} and ${vis.sql}`,
    [p.orgId, id, run.user_id, seen, ...vis.params, opts.after ?? 0],
  );
  if (!Number(counted?.n ?? 0) && !run.handout && !own) throw new HttpError(404, `no run ${id} you can see; runs/<scope> lists the runs in a scope`);
  const worked = await ctx.dbRead.query<{ id: string; key: string; title: string; state: string; class: string; size: string | null; first: Date; claimed: Date | null; ran: RunRecord | null; only_created: boolean }>(
    `select i.id, i.key, i.title, i.state, i.class, i.labels->>'size' as size, min(e.at) as first, min(${CLAIM_BEGAN('e')}) filter (where e.type = 'claimed') as claimed,
            (array_agg(e.data->'run' order by e.position desc) filter (where e.type = 'ran'))[1] as ran, bool_and(e.type = 'created') as only_created
       from ${ofRun} where ${its} and ${vis.sql}
      group by i.id, i.key, i.title, i.state, i.class, i.labels->>'size' order by min(e.position)`,
    [p.orgId, id, run.user_id, seen, ...vis.params],
  );
  const filed = await ctx.dbRead.query<{ key: string; title: string }>(`select i.key, i.title from ${ofRun} where ${its} and e.type = 'created' and ${vis.sql} order by e.position`, [p.orgId, id, run.user_id, seen, ...vis.params]);
  const items = worked.filter((w) => !w.only_created);
  // Shipped is the item's first move into a done state after the run first took it, by anyone: the run itself, or the hub on its proof.
  const shipped = items.length
    ? await ctx.dbRead.query<{ item_id: string; at: Date }>(
        `select distinct on (s.item_id) s.item_id, coalesce(least((s.data->>'proven')::timestamptz, s.at), s.at) as at from item_events s
          where s.item_id = any($1::text[]) and s.type in ('moved', 'restated') and s.data->>'class' = 'done' and s.at >= $2 order by s.item_id, s.position`,
        [items.map((w) => w.id), run.started_at],
      )
    : [];
  const releases = await releasesOf(ctx, items.map((w) => w.key), p.orgId);
  const who = await whoOf(ctx, [run, ...(run.handout ? [{ user_id: run.handout.by, agent_id: null }] : [])]);
  const a = who.agent(run.agent_id);
  const beside = await besideRuns(ctx, p, run, opts.within, opts.mine === true);
  const page = read.slice(0, limit);
  const last = page[page.length - 1];
  const total = Number(counted?.n ?? 0);
  return {
    id: run.id,
    name: runName(run.id, run.handout, a.agent, own ? run.title : null),
    person: who.person(run.user_id),
    ...a,
    started: iso(run.started_at),
    // A session that wrote nothing was last heard when its beats stopped.
    last: iso(run.events ? run.last_at : run.heard),
    handout: run.handout ? { ...run.handout, byName: who.person(run.handout.by) } : null,
    items: items.map((w) => {
      const done = shipped.find((s) => s.item_id === w.id);
      return {
        key: w.key,
        title: w.title,
        state: w.state,
        class: w.class,
        size: w.size,
        claimed: iso(w.claimed ?? w.first),
        shipped: done ? iso(done.at) : null,
        tookMs: done ? Math.max(0, Math.min(done.at.getTime(), w.ran?.ended ? Date.parse(w.ran.ended) : Infinity) - (w.claimed ?? w.first).getTime()) : null,
        releases: (releases.get(w.key) ?? []).map((r) => r.tag),
        proof: w.ran?.proof ?? [],
        summary: w.ran?.summary ?? null,
      };
    }),
    filed,
    events: page.map((e) => ({ position: Number(e.position), at: iso(e.at), key: e.key, type: e.type, data: e.data, renewals: e.renewals })),
    total,
    first: opts.tail ? Math.max(1, total - page.length + 1) : Number(counted?.before ?? 0) + 1,
    ...(!opts.tail && events.length > limit && last ? { next: Number(last.position) } : {}),
    ...beside,
  };
}

/** The runs just before and just after one, by when they started (read from the run's own row, so a start kept to the microsecond never places a run beside itself), that hold events the caller may see, within a scope when one is given, and the caller's own alone when `mine`. */
async function besideRuns(ctx: AppContext, p: Principal, run: RunRow, within: Where | undefined, mine: boolean): Promise<Pick<RunWhole, 'before' | 'after'>> {
  const vis = visibleWhere(await reachOf(ctx, p), 4);
  const at = within ? whereSql(within, 1, 4 + vis.params.length) : { sql: 'true', params: [] };
  const seen = `exists (select 1 from ${keyed('r.org_id', "'run:' || r.id")} k ${eventOf('k', 'e')} join items i on i.id = e.item_id where ${vis.sql} and ${at.sql})`;
  const near = async (cmp: '<' | '>', order: 'desc' | 'asc'): Promise<Beside | null> => {
    const r = await maybe<RunRow>(ctx.dbRead, `select r.id, r.user_id, r.agent_id, r.started_at, r.last_at, r.events, r.handout from runs r where r.org_id = $1 and (r.started_at, r.id) ${cmp} ((select x.started_at from runs x where x.org_id = $1 and x.id = $2), $3) and ${seen}${mine ? ` and r.user_id = $${4 + vis.params.length + at.params.length}` : ''} order by r.started_at ${order}, r.id ${order} limit 1`, [p.orgId, run.id, run.id, ...vis.params, ...at.params, ...(mine ? [p.userId] : [])]);
    if (!r) return null;
    const a = (await whoOf(ctx, [r])).agent(r.agent_id);
    return { id: r.id, name: runName(r.id, r.handout, a.agent), started: iso(r.started_at) };
  };
  return { before: await near('<', 'desc'), after: await near('>', 'asc') };
}
