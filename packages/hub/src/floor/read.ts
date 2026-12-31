/**
 * The Floor, read (VAN-5017): every agent run the reader may see that is
 * at work now, stopped before it finished, or finished lately, each with
 * the item it works, what it did last, how long it has run, and what it
 * cost. A run is seen through its events on items the reader may see
 * (VAN-3074), so the Floor never shows a run the reader could not read.
 * A session is listed where it claimed an item (VAN-3169): one that
 * claimed nothing is a conversation, and no list holds it. A job is
 * listed where it acted. One run's own page reads the run whatever it
 * did, and its person's own session with it.
 * The Floor page, the Desk's Floor column, and an agent's page draw this.
 */
import type { AppContext } from '../context.ts';
import { spentByRun } from '../tracking/spend.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import { agentsShown } from '../auth/agents-shown.ts';
import { hubNamed, hubNamedSql, type Principal } from '../auth/principal.ts';
import { dayOf, instantOf } from '../day.ts';
import { blended, reachOf, visibleWhere } from '../tracking/access.ts';
import { scopeArgs, scopeSql, scopeTree, type ScopeTree } from '../tracking/owner.ts';
import { eventWhat } from '../tracking/event-text.ts';
import { RUN_GONE_SQL } from '../tracking/liveness.ts';
import { runName } from '../tracking/runs.ts';
import type { HandOut } from '../tracking/handout.ts';
import { eventOf, keyed, runOfEvent, RUN_OF, workKeys, WORKS_FOR } from '../models/event-keys.ts';
import type { StateClass } from '@vantage/model';
import type { EventData, Question, ReleaseHow } from '../tracking/state.ts';
import { ASKED, UNCLAIMED, WAITS } from '../tracking/facts.ts';
import { asks } from '../tracking/questions.ts';
import { moversOf } from '../tracking/movers.ts';
import { moverText } from '../tracking/mover.ts';
import { askStands } from '../tracking/run-asks.ts';

export { spendOf } from './words.ts';

/** Where a run stands: working now, stopped before it finished, or finished. */
export type FloorState = 'working' | 'stopped' | 'finished';

/** An item as a Floor card names it. */
export interface FloorItem {
  readonly key: string;
  /** The slug of the workspace that holds it, for its page. */
  readonly workspace: string;
  readonly title: string;
  readonly state: string;
  readonly class: StateClass;
}

/** How a run that did not finish ended: a person stopped it, its session exited, its beats stopped, or its claim lapsed. */
export interface FloorStop {
  readonly how: Exclude<ReleaseHow, 'finished' | 'released'>;
  readonly at: string;
  /** The person who stopped it. */
  readonly by?: string;
  /** A person stopped it and it still beats, so it can be resumed. */
  readonly resumable: boolean;
  /** Its item is held for its agent until then (VAN-3080). */
  readonly heldUntil?: string;
  /** Its item was handed back to agents since, then. */
  readonly handedBack?: string;
}

export interface FloorRun {
  readonly id: string;
  readonly name: string;
  readonly agent: { readonly id: string; readonly name: string; readonly host: string | null; readonly client: string; /** How a page draws it. */ readonly shown: AgentShown };
  readonly person: { readonly id: string | null; readonly name: string };
  readonly state: FloorState;
  /** It beats now: a bridged session that is alive. */
  readonly live: boolean;
  /** The item it claims now; else, stopped, the item it left unfinished; else an open item it handed on; else the last item it acted on. */
  readonly item: FloorItem | null;
  /** It claims that item now. */
  readonly claimed: boolean;
  /** How many items it touched. */
  readonly items: number;
  /** Its last act, in a few words, the item it was on, and when. */
  readonly last: { readonly what: string; readonly key: string; readonly workspace: string; readonly at: string } | null;
  readonly started: string;
  /** When the hub last heard from it: a beat or an act. */
  readonly heard: string;
  /** When its session closed, or, still open, when the turn that finished its work ended. */
  readonly ended: string | null;
  readonly stop: FloorStop | null;
  /** What its finishes say it cost, summed; null when none named a cost. */
  readonly spend: { readonly amount: number; readonly currency: string } | null;
  /** A question it asked is still open, on the item it claims or one it let go of to wait, or in the app it runs in, and whose answer it needs. */
  readonly asks: { readonly owner: string | null } | null;
  /** What its last finish said it did. */
  readonly summary: string | null;
  /** A person resumed it after a stop, and it has not claimed again yet. */
  readonly resumed: boolean;
  /** Its turn ended with work still in its hands, so it waits for its person to write, since then (VANW-1354). A session that finished its work waits on nobody, however long it stays open. */
  readonly waits: string | null;
  /** No person started it: a job's or a routine's run, or one under a standing delegation. Null for a session a person opened. */
  readonly job: 'routine' | 'delegation' | null;
  /** It finished, and the item it let go is still open: who moves that item next, in a few words ("the hub"). */
  readonly next?: { readonly key: string; readonly who: string };
  /** Every item it let go unfinished that nobody took since, newest first: how and when it let go, and who moves the item next. */
  readonly left: readonly FloorLeft[];
}

/** An item a run let go before it finished, as its page names it. */
export interface FloorLeft extends FloorItem {
  readonly how: FloorStop['how'];
  readonly at: string;
  /** Whose move the item is now and what they do, as its card says it; null when the hub cannot say. */
  readonly next: string | null;
}

export interface FloorFilter {
  /** Only runs acting for this person. */
  readonly person?: string | undefined;
  /** Only this agent's runs. */
  readonly agent?: string | undefined;
  /** Only runs on items under this scope. */
  readonly scope?: string | undefined;
  /** Only runs on items in this workspace. */
  readonly workspace?: string | undefined;
  /** Only runs that acted on this item, by its id. */
  readonly item?: string | undefined;
  /** Runs that acted since then; runs at work now are always in. */
  readonly since?: Date | undefined;
  /** Only runs that started before then, for a day that is over. */
  readonly before?: Date | undefined;
  /** Also the runs that claimed nothing (VAN-3169): any run that acted on an item the reader may see, and the reader's own sessions. One run's own page asks; a list never does. */
  readonly conversations?: boolean | undefined;
  /** Only these runs, by id. */
  readonly runs?: readonly string[] | undefined;
  readonly limit?: number | undefined;
}

/** The start of today in the estate's time zone. */
export const startOfToday = (): Date => instantOf(Date.parse(`${dayOf()}T00:00:00Z`));

const DAY = 86_400_000;
/** How far back the Floor looks for runs that stopped or finished. */
export const FLOOR_DAYS = 3;
/** The most runs one read answers. */
export const FLOOR_MOST = 400;
const SLUG = '(select w.slug from workspaces w where w.id = i.workspace_id) as workspace';
const iso = (d: Date | string): string => new Date(d).toISOString();

interface RunRow {
  readonly id: string;
  readonly user_id: string | null;
  readonly agent_id: string;
  readonly started_at: Date;
  readonly last_at: Date;
  readonly heard: Date;
  readonly beats: boolean;
  readonly gone: boolean;
  readonly ended_at: Date | null;
  readonly handout: HandOut | null;
  readonly resumed_at: Date | null;
  readonly turn: 'agent' | 'person' | null;
  readonly turn_at: Date | null;
  readonly title: string | null;
  readonly background: string | null;
}

/** The reach a Floor read sees through: the whole Floor reads as its person's own; estate reach opens a scope, a space, or an item it names (VAN-3132). */
export async function floorReach(ctx: AppContext, p: Principal, f: FloorFilter) {
  const wide = await reachOf(ctx, p);
  return f.scope || f.workspace || f.item ? wide : blended(wide);
}

/** The conditions on a run `r` that the filter names and the reader may see, its values pushed onto `params` after `$1` (the org) and `$2` (since). */
function runMatch(f: FloorFilter, reach: Awaited<ReturnType<typeof floorReach>>, params: unknown[], reader: string, tree?: ScopeTree): string {
  const at = (v: unknown): string => `$${params.push(v)}`;
  const vis = visibleWhere(reach, params.length + 1);
  params.push(...vis.params);
  const where = [vis.sql, ...(tree ? [scopeSql(1, params.push(...scopeArgs(tree)) - 1)] : []), ...(f.workspace ? [`i.workspace_id = ${at(f.workspace)}`] : []), ...(f.item ? [`i.id = ${at(f.item)}`] : [])].join(' and ');
  const acted = (more = ''): string => `exists (select 1 from ${keyed('$1', workKeys('r.id'), true)} k ${eventOf('k', 'e')} join items i on i.id = e.item_id where ${where}${more})`;
  // A session is a run on a list once it claimed an item there, or the hub claimed one for it; a job no person started is listed where it acted.
  const listed = f.conversations ? `(${acted()}${f.scope || f.workspace || f.item ? '' : ` or r.user_id = ${at(reader)}`})` : acted(" and (r.background is not null or e.type = 'claimed')");
  // A connection that opened and did nothing is no run of anyone's yet.
  return `r.org_id = $1 and r.agent_id is not null and not (r.events = 0 and ${hubNamedSql('r')})
        and ${listed}
        ${f.person ? `and r.user_id = ${at(f.person)}` : ''} ${f.agent ? `and r.agent_id = ${at(f.agent)}` : ''} ${f.before ? `and r.started_at < ${at(f.before)}` : ''} ${f.runs ? `and r.id = any(${at(f.runs)}::text[])` : ''}`;
}

/** The most days back the Floor's calendar marks, and the most runs it reads to mark them. */
export const FLOOR_HISTORY_DAYS = 400;
const HISTORY_RUNS = 5000;

/** The estate's days on which a run the reader may see was at work, oldest first: each day from its start to when it was last heard. */
export async function floorDays(ctx: AppContext, p: Principal, f: FloorFilter = {}): Promise<string[]> {
  const params: unknown[] = [p.orgId, new Date(Date.now() - FLOOR_HISTORY_DAYS * DAY)];
  const match = runMatch(f, await floorReach(ctx, p, f), params, p.userId, f.scope ? await scopeTree(ctx.db, p.orgId, f.scope) : undefined);
  const rows = await ctx.dbRead.query<{ started_at: Date; heard: Date }>(
    `select r.started_at, greatest(r.seen_at, r.last_at) as heard from runs r where ${match} and greatest(r.seen_at, r.last_at) >= $2 order by r.started_at desc limit ${HISTORY_RUNS}`,
    params,
  );
  const days = new Set<string>();
  for (const r of rows) {
    // A run open for days marks each of them, up to two weeks.
    for (let d = dayOf(r.started_at), last = dayOf(r.heard), n = 0; d <= last && n < 14; d = nextDay(d), n++) days.add(d);
  }
  return [...days].sort();
}

/** The calendar day after a YYYY-MM-DD. */
export const nextDay = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10);

/** A run whose session answers now. These come first, by their last act: a beat is no act, and it would shuffle them every few seconds. */
const LIVE = `(r.beats and not ${RUN_GONE_SQL})`;

/** The session's turn ended with no act since: it sits at its prompt. */
const AT_REST = "(r.turn = 'person' and r.turn_at >= r.last_at)";

/** Of the items these runs were handed, each still open that nobody holds and nothing holds back: work a run at rest has yet to do. */
async function handedStill(ctx: AppContext, orgId: string, runs: readonly RunRow[]): Promise<Set<string>> {
  const keys = [...new Set(runs.flatMap((r) => (r.turn === 'person' && !r.gone ? (r.handout?.items ?? []) : [])))];
  if (!keys.length) return new Set();
  return new Set((await ctx.dbRead.query<{ key: string }>(`select i.key from items i where i.org_id = $1 and i.key = any($2::text[]) and i.class not in ('done', 'parked') and ${UNCLAIMED} and not ${ASKED} and not ${WAITS}`, [orgId, keys])).map((x) => x.key));
}

/** The runs the reader may see that match, newest first, each read whole for its card. */
export async function floorRuns(ctx: AppContext, p: Principal, f: FloorFilter = {}): Promise<FloorRun[]> {
  const params: unknown[] = [p.orgId, f.since ?? new Date(Date.now() - FLOOR_DAYS * DAY)];
  const reach = await floorReach(ctx, p, f);
  const match = runMatch(f, reach, params, p.userId, f.scope ? await scopeTree(ctx.db, p.orgId, f.scope) : undefined);
  const runs = await ctx.dbRead.query<RunRow>(
    `select r.id, r.user_id, r.agent_id, r.started_at, r.last_at, greatest(r.seen_at, r.last_at) as heard, r.beats, ${RUN_GONE_SQL} as gone, r.ended_at, r.handout, r.resumed_at, r.turn, r.turn_at, r.title, r.background
       from runs r where ${match}
        and (r.last_at >= $2 or greatest(r.seen_at, r.last_at) >= $2 or exists (select 1 from items c where c.org_id = $1 and c.claim_run = r.id and c.claim_until > now()))
      order by ${LIVE} desc, case when ${LIVE} then r.last_at else greatest(r.seen_at, r.last_at) end desc, r.id limit ${Math.min(Math.max(1, f.limit ?? 100), FLOOR_MOST)}`,
    params,
  );
  if (!runs.length) return [];
  const ids = runs.map((r) => r.id);
  const seen = visibleWhere(reach, 3);
  const q = <T extends object>(sql: string): Promise<T[]> => ctx.dbRead.query<T>(sql, [p.orgId, ids, ...seen.params]);
  // The events of these runs, found by their keys and read by position.
  const ofRuns = `${keyed('$1', workKeys('$2', true), true)} k ${eventOf('k', 'e')} ${runOfEvent('e', 'er', WORKS_FOR('e'))} join items i on i.id = e.item_id`;
  const [claims, lasts, spends, counts, rawEnds, people, agents, installs, pending, handedOpen, inApp] = await Promise.all([
    q<FloorItem & { run: string; owner_id: string | null; asked: boolean }>(
      `select i.claim_run as run, i.key, ${SLUG}, i.title, i.state, i.class, i.owner_id,
              coalesce((select (m.data ->> 'question')::boolean and m.data ->> 'to' = i.state from item_events m where m.item_id = i.id and m.type = 'moved' order by m.position desc limit 1), false) as asked
         from items i where i.org_id = $1 and i.claim_run = any($2::text[]) and i.claim_until > now() and ${seen.sql} order by i.updated_at desc`,
    ),
    q<FloorItem & { run: string; data: EventData; at: Date }>(`select distinct on (er.run) er.run, i.key, ${SLUG}, i.title, i.state, i.class, e.data, e.at from ${ofRuns} where e.type <> 'renewed' and ${seen.sql} order by er.run, e.position desc`),
    q<{ run: string; amount: number; currency: string; summary: string | null }>(
      `select er.run, coalesce(sum((e.data -> 'run' -> 'cost' ->> 'amount')::double precision), 0) as amount, coalesce(min(e.data -> 'run' -> 'cost' ->> 'currency'), '') as currency, (array_agg(e.data -> 'run' ->> 'summary' order by e.position desc))[1] as summary
         from ${ofRuns} where e.type = 'ran' and ${seen.sql} group by er.run`,
    ),
    q<{ run: string; n: number }>(`select er.run, count(distinct e.item_id)::int as n from ${ofRuns} where ${seen.sql} group by er.run`),
    q<FloorItem & { run: string; item_id: string; how: FloorStop['how']; at: Date; by: string | null; taken: boolean; handed: Date | null; resume_agent: string | null; resume_until: Date | null }>(
      `select x.* from (select (select ${RUN_OF('c', "c.data ->> 'run'")} from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position < e.position order by c.position desc limit 1) as run,
              e.item_id, e.data ->> 'how' as how, e.at, case when e.data ->> 'how' = 'stopped' then (select coalesce(u.display_name, u.email, u.subject) from users u where u.id = e.actor_id) end as by, i.key, ${SLUG}, i.title, i.state, i.class,
              exists (select 1 from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position > e.position) as taken,
              (select max(d.at) from item_events d where d.item_id = e.item_id and d.type = 'delegated' and d.position > e.position and d.data -> 'to' is not null and d.data -> 'to' <> 'null'::jsonb) as handed, i.resume_agent, i.resume_until
         from (select distinct k.item_id from ${keyed('$1', workKeys('$2', true), true)} k) t
              cross join lateral (select * from item_events r where r.item_id = t.item_id and r.type = 'released' and r.data ->> 'how' in ('stopped', 'exited', 'lost', 'lapsed')) e
              join items i on i.id = e.item_id
        where ${seen.sql}) x
        where x.run = any($2::text[]) order by x.at desc`,
    ),
    ctx.dbRead.query<{ id: string; name: string }>("select id, coalesce(display_name, email, subject, 'a person') as name from users where id = any($1::text[])", [[...new Set(runs.flatMap((r) => (r.user_id ? [r.user_id] : [])))]]),
    ctx.dbRead.query<{ id: string; name: string; host: string | null; client: string }>('select id, name, host, client from agents where id = any($1::text[])', [[...new Set(runs.map((r) => r.agent_id))]]),
    ctx.dbRead.query<{ id: string; template: string }>('select id, template from job_installs where org_id = $1 and id = any($2::text[])', [p.orgId, [...new Set(runs.flatMap((r) => (r.background?.startsWith('routine:') ? [r.background.slice(8)] : [])))]]),
    // What a run waits for once it let go: an answer to its question, or a thing the hub sees end.
    q<FloorItem & { questions: readonly Question[]; waiter: string | null }>(
      `select i.key, ${SLUG}, i.title, i.state, i.class, i.questions, i.waiter ->> 'run' as waiter
         from (select distinct k.item_id from ${keyed('$1', workKeys('$2', true), true)} k) t join items i on i.id = t.item_id
        where i.class not in ('done', 'parked') and (${ASKED} or i.waiter ->> 'run' = any($2::text[])) and ${seen.sql} order by i.updated_at desc`,
    ),
    handedStill(ctx, p.orgId, runs),
    // What it asks its person in the app it runs in, with the work it held as it asked where the reader may see that.
    q<FloorItem & { run: string; asked_at: Date; key: string | null }>(
      `select a.run, a.asked_at, i.* from run_asks a left join lateral (select i.key, ${SLUG}, i.title, i.state, i.class from items i where i.id = a.item_id and ${seen.sql}) i on true
        where a.org_id = $1 and a.run = any($2::text[]) and ${askStands('a')} order by a.asked_at`,
    ),
  ]);
  // An end leaves work behind while its item is open, nobody took it since, and its turn is not one the hub or a person carries on (VANW-1410): a run that let go there finished its part. A person's stop always stands.
  const open = rawEnds.filter((e) => !e.taken && e.class !== 'done' && e.class !== 'parked');
  const movers = new Map((await moversOf(ctx, p.orgId, [...new Set(open.map((e) => e.item_id))])).map((m) => [m.item.id, m]));
  const leftWork = (e: (typeof open)[number]): boolean => e.how === 'stopped' || !movers.get(e.item_id)?.handed;
  const ends = open.filter(leftWork);
  const handedOn = open.filter((e) => !leftWork(e));
  const routine = new Map(installs.map((x) => [`routine:${x.id}`, x.template]));
  const name = new Map(people.map((x) => [x.id, x.name]));
  const agent = new Map(agents.map((x) => [x.id, x]));
  // A run that reports its spend (VAN-3065) says it in one shape for every runtime; its finishes' costs stand for one that never reported.
  const [reported, shown] = await Promise.all([spentByRun(ctx.dbRead, p.orgId, ids), agentsShown(ctx.dbRead, p.orgId, runs.map((r) => ({ run: r.id, agent: r.agent_id, user: r.user_id })))]);
  return runs.map((r): FloorRun => {
    const a = agent.get(r.agent_id) ?? { id: r.agent_id, name: 'an agent', host: null, client: 'unknown' };
    const claim = claims.find((c) => c.run === r.id);
    const last = lasts.find((l) => l.run === r.id);
    const spend = spends.find((s) => s.run === r.id);
    // The newest end that left work unfinished for an agent. Calls that named no session are no conversation, so they never stop: their items stand on their own pages.
    const loose = hubNamed(r.id);
    const end = loose ? undefined : ends.find((e) => e.run === r.id);
    // Its question keeps it waiting after it let go of the item, or closed: the answer sends it back. A person's stop still stands.
    const asking = loose ? undefined : pending.find((i) => i.questions.some((x) => x.run === r.id) && (!end || (end.key === i.key && end.how !== 'stopped')));
    const asked = asking?.questions.find((x) => x.run === r.id);
    // Its question in the app it runs in keeps it waiting too, while that session or its sleeping computer stands.
    const told = inApp.find((x) => x.run === r.id);
    const toldOn = inApp.find((x) => x.run === r.id && x.key);
    const resumed = !!(end && end.how === 'stopped' && r.resumed_at && r.resumed_at > end.at);
    const stop: FloorStop | null =
      !claim && !asking && !told && end && !resumed
        ? { how: end.how, at: iso(end.at), ...(end.by ? { by: end.by } : {}), resumable: end.how === 'stopped' && !r.gone, ...(end.resume_agent === r.agent_id && end.resume_until && end.resume_until > new Date() ? { heldUntil: iso(end.resume_until) } : {}), ...(end.handed ? { handedBack: iso(end.handed) } : {}) }
        : null;
    const live = r.beats && !r.gone;
    const handed = handedOn.find((e) => e.run === r.id);
    const rests = live && r.turn === 'person' && !!r.turn_at && r.turn_at >= r.last_at;
    const inHand = !!(claim || asking || told || (end && resumed) || r.handout?.items?.some((k) => handedOpen.has(k)));
    // An open session is done once its turn ended with nothing in hand and nothing it waits for.
    const over = rests && !inHand && !pending.some((i) => i.waiter === r.id);
    const state: FloorState = claim || asking || told || (live && !stop && !over) ? 'working' : stop ? 'stopped' : 'finished';
    // A card's title is the item its line is about: the claim, the stop, or the last act.
    const item = claim ?? asking ?? toldOn ?? (stop && end ? end : (handed ?? last));
    return {
      id: r.id,
      // What a person first asked of a session names it for them alone; a job is named for its routine, else for its agent.
      name: r.background ? (routine.get(r.background) ?? a.name) : runName(r.id, r.handout, a.name, r.user_id === p.userId ? r.title : null),
      agent: { id: a.id, name: a.name, host: a.host, client: a.client, shown: shown({ run: r.id, agent: r.agent_id, user: r.user_id }) },
      person: { id: r.user_id, name: (r.user_id && name.get(r.user_id)) || 'a person' },
      state,
      live,
      item: item ? { key: item.key, workspace: item.workspace, title: item.title, state: item.state, class: item.class } : null,
      claimed: !!claim,
      items: counts.find((c) => c.run === r.id)?.n ?? 0,
      last: last ? { what: eventWhat(last.data), key: last.key, workspace: last.workspace, at: iso(last.at) } : null,
      started: iso(r.started_at),
      heard: iso(r.heard),
      ended: r.ended_at ? iso(r.ended_at) : over && state === 'finished' ? iso(r.turn_at!) : null,
      stop,
      spend: reported.has(r.id) ? { amount: reported.get(r.id)!, currency: 'USD' } : spend && spend.currency ? { amount: Number(spend.amount), currency: spend.currency } : null,
      asks: asked ? { owner: asks(asked, p) ? p.userId : (asked.to.find((o) => o.kind === 'user')?.id ?? null) } : told ? { owner: r.user_id } : claim?.asked ? { owner: claim.owner_id } : null,
      summary: spend?.summary ?? null,
      resumed,
      waits: asked ? asked.at : told ? iso(told.asked_at) : rests && inHand && state === 'working' ? iso(r.turn_at!) : null,
      job: r.background ? (r.background.startsWith('delegation:') ? 'delegation' : 'routine') : null,
      ...(state === 'finished' && handed ? { next: { key: handed.key, who: moverText(movers.get(handed.item_id)!.mover) } } : {}),
      left: ends.filter((e, n, all) => !loose && e.run === r.id && all.findIndex((x) => x.run === r.id && x.item_id === e.item_id) === n).map((e) => {
        const m = movers.get(e.item_id);
        return { key: e.key, workspace: e.workspace, title: e.title, state: e.state, class: e.class, how: e.how, at: iso(e.at), next: m ? m.turn.text : null };
      }),
    };
  });
}

/** A run at work now, as a schedule's lane names its builder. */
export type LiveRun = Pick<FloorRun, 'id' | 'name' | 'heard'> & {
  readonly waits: boolean;
  /** The item it claims now, by key. */
  readonly claimed?: string;
  readonly handout: HandOut | null;
};

/** The Floor's runs at work among these, as `liveOn` answers them, with what each was handed. */
export const asLive = (r: FloorRun, handout: HandOut | null): LiveRun => ({ id: r.id, name: r.name, heard: r.heard, waits: r.waits !== null, ...(r.claimed && r.item ? { claimed: r.item.key } : {}), handout });

/**
 * The runs at work now on a few items: those named, and those handed one
 * of these keys, each as the Floor says it, in one statement. Only a run
 * that claims nothing, and is at rest or may have let one of its items go,
 * is read whole, since whether it is done or stopped is the Floor's to say.
 */
export async function liveOn(ctx: AppContext, p: Principal, keys: readonly string[], ids: readonly string[]): Promise<LiveRun[]> {
  const reach = await floorReach(ctx, p, {});
  const params: unknown[] = [p.orgId, [...new Set(ids)], [...keys]];
  const match = runMatch({}, reach, params, p.userId);
  const seen = visibleWhere(reach, params.length + 1);
  const rows = await ctx.dbRead.query<{ id: string; user_id: string | null; heard: Date; handout: HandOut | null; waits: boolean | null; title: string | null; background: string | null; agent: string | null; routine: string | null; claimed: string | null; let_go: boolean }>(
    `select r.id, r.user_id, greatest(r.seen_at, r.last_at) as heard, r.handout, ${AT_REST} as waits, r.title, r.background, a.name as agent,
            (select ji.template from job_installs ji where ji.org_id = $1 and r.background = 'routine:' || ji.id) as routine, c.key as claimed,
            c.key is null and (${AT_REST} or exists (select 1 from ${keyed('$1', workKeys('r.id'), true)} k join items i on i.id = k.item_id
              join item_events e on e.item_id = i.id and e.type = 'released' and e.data ->> 'how' in ('stopped', 'exited', 'lost', 'lapsed')
              where i.class not in ('done', 'parked') and not exists (select 1 from item_events t where t.item_id = i.id and t.type = 'claimed' and t.position > e.position))) as let_go
       from runs r left join agents a on a.id = r.agent_id
            left join lateral (select i.key from items i where i.org_id = $1 and i.claim_run = r.id and i.claim_until > now() and ${seen.sql} order by i.updated_at desc limit 1) c on true
      where r.beats and not ${RUN_GONE_SQL} and (r.id = any($2::text[]) or (jsonb_typeof(r.handout -> 'items') = 'array' and exists (select 1 from jsonb_array_elements_text(r.handout -> 'items') h where upper(h) = any($3::text[]))))
        and ${match}
      order by greatest(r.seen_at, r.last_at) desc`,
    [...params, ...seen.params],
  );
  const unsure = rows.filter((r) => r.let_go).map((r) => r.id);
  const whole = new Map(unsure.length ? (await floorRuns(ctx, p, { runs: unsure })).map((r) => [r.id, r]) : []);
  return rows.flatMap((r): LiveRun[] => {
    if (r.let_go) {
      const f = whole.get(r.id);
      return f?.state === 'working' && f.live ? [asLive(f, r.handout)] : [];
    }
    const agent = r.agent ?? 'an agent';
    return [{ id: r.id, name: r.background ? (r.routine ?? agent) : runName(r.id, r.handout, agent, r.user_id === p.userId ? r.title : null), heard: iso(r.heard), waits: r.waits === true, ...(r.claimed ? { claimed: r.claimed } : {}), handout: r.handout }];
  });
}

/** When a run was last at it: a finished one at its end, though its session still sits open and beats. */
export const endOf = (r: Pick<FloorRun, 'state' | 'ended' | 'heard'>): string => (r.state === 'finished' && r.ended ? r.ended : r.heard);

/** The Floor's runs in their three groups: at work, stopped before they finished, and finished today. */
export function floorGroups(runs: readonly FloorRun[], today = startOfToday()): { working: FloorRun[]; stopped: FloorRun[]; finished: FloorRun[] } {
  return {
    working: runs.filter((r) => r.state === 'working'),
    stopped: runs.filter((r) => r.state === 'stopped'),
    finished: runs.filter((r) => r.state === 'finished' && Date.parse(endOf(r)) >= today.getTime()),
  };
}

/** How a count of runs is split (VAN-5072): by the day it started, by the job or agent that ran, or by how it ended. */
export type RunCount = 'day' | 'job' | 'state';

const COUNT_BY: Readonly<Record<RunCount, (zone: string) => string>> = {
  day: (zone) => `to_char(date_trunc('day', r.started_at at time zone ${zone}), 'YYYY-MM-DD')`,
  job: () => "coalesce((select ji.template from job_installs ji where ji.org_id = r.org_id and ji.id = substr(r.background, 9) and r.background like 'routine:%'), (select a.name from agents a where a.id = r.agent_id), 'an agent')",
  // Working as the Floor says it: it holds a claim, its question is open, or its session still beats and is not at rest with nothing in hand; a run that said no end and holds nothing finished its part.
  state: () => `case when exists (select 1 from items c where c.org_id = r.org_id and c.claim_run = r.id and c.claim_until > now()) or exists (select 1 from ${keyed('r.org_id', "'run:' || r.id")} k join items i on i.id = k.item_id where ${ASKED} and i.questions @> jsonb_build_array(jsonb_build_object('run', r.id))) then 'working' when r.ended is not null then r.ended when r.beats and not ${RUN_GONE_SQL} and (not coalesce(${AT_REST}, false) or exists (select 1 from ${keyed('r.org_id', "'run:' || r.id")} k join items i on i.id = k.item_id where i.class not in ('done', 'parked') and i.waiter ->> 'run' = r.id)) then 'working' else 'finished' end`,
};

/** How many runs the reader may see started since then, split one way: the Floor's own reach, so a dashboard counts what the Floor would list. */
export async function floorCounts(ctx: AppContext, p: Principal, since: Date, zone: string, by: RunCount): Promise<{ readonly key: string; readonly n: number }[]> {
  const params: unknown[] = [p.orgId, since];
  const match = runMatch({}, await floorReach(ctx, p, {}), params, p.userId);
  // Only a split by day reads the zone: a parameter no clause names has no type to bind.
  const key = COUNT_BY[by](by === 'day' ? `$${params.push(zone)}` : '');
  return ctx.dbRead.query<{ key: string; n: number }>(`select ${key} as key, count(*)::int as n from runs r where ${match} and r.started_at >= $2 group by 1 order by 1`, params);
}
