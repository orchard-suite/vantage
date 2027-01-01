/**
 * A run's life (VAN-3080). A bridged run beats: one call for its whole
 * session, every few seconds, that keeps its seen time and its git facts.
 * A beating run unheard for long enough is lost, and the hub's pass ends
 * its claims as `lost`; a claim past its end from a run that never beat
 * ends as `lapsed`; a session that closes ends its claims as `exited`. A
 * lost run that beats again takes back each claim nobody took. A beat is
 * a row update on the run, never an item event: the history grows only
 * when a claim starts or ends. A claim that starts or ends works its item
 * out again in the same transaction, so an item nobody is on goes back to
 * where its work starts (VAN-3136).
 */
import { inHand } from '../sprout/chat-step.ts';
import { beatHosted, hostedRun, hostedTurnRuns, keepHostedRun } from '../sprout/hosted-run.ts';
import { SPROUT_AGENT } from '../sprout/agent.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { placeRun } from './spend-place.ts';
import { channelName, maybe } from '../db/db.ts';
import { badRequest, HttpError } from '../http.ts';
import { backgroundOf, HOSTED_RUN, runOf, type Principal } from '../auth/principal.ts';
import { agentLabels } from '../auth/agents.ts';
import type { Ai } from '../auth/agent-shown.ts';
import { inService } from '../in-service.ts';
import { clockOf } from '../day.ts';
import { append, beatClaims, HUB, PERSON_CHANNEL_PREFIX, stateById, type Actor } from './store.ts';
import { CLAIM_MINUTES, type Claim, type EventData, type ItemState, type ReleaseHow } from './state.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById, type KindDef } from './kinds.ts';
import { hubStart } from './hub-start.ts';
import { actorOf } from './write.ts';
import { noticeUnfinished } from './notify-items.ts';
import { moversOf } from './movers.ts';
import { newsFrom, TOLD_SQL, type RunNews, type ToldRow } from '../floor/news.ts';
import { itemTransaction } from './feed.ts';
import { ANSWER_WAITS, WAITS } from './facts.ts';
import { dependents, rework, tellReworked } from './worked.ts';
import type { Appended } from './notify-items.ts';
import { servedBy } from '../proving/org.ts';
import { keyed } from '../models/event-keys.ts';
import { namedKeys } from '@vantage/connectors';
import { drawsScreen } from './screens.ts';
import { closeAsks, dropGoneAsks } from './run-asks.ts';

import { LOST_SECONDS, RUN_GONE_SQL, type Seat } from './wake-shape.ts';
// Kept beside the time they use, which imports nothing, so a read that names a lost run loads without this module.
export { LOST_SECONDS, RUN_GONE_SQL };

/** How often the bridge beats. */
export const BEAT_SECONDS = 15;
/** How often the hub's pass looks for lost runs and lapsed claims while any can come (runsLive). */
export const PASS_SECONDS = 15;

/** Where the session stood when it last beat: its repository, branch, commit, and how many files were not committed. */
export interface GitFacts {
  readonly repository?: string | undefined;
  readonly branch?: string | undefined;
  readonly commit?: string | undefined;
  readonly uncommitted?: number | undefined;
}


/** Whether a claim holds now: before its end, and its run neither ended nor, when it beats, gone quiet. */
export async function claimHolds(db: Db, orgId: string, c: Claim): Promise<boolean> {
  if (Date.parse(c.until) <= Date.now()) return false;
  const gone = await maybe<{ gone: boolean }>(db, `select ${RUN_GONE_SQL} as gone from runs r where r.org_id = $1 and r.id = $2`, [orgId, c.run]);
  return !gone?.gone;
}

/** The most commits one report names. */
export const COMMITS_MAX = 20;

/** A commit as the session that made it tells it: its message, and the files it changed. */
export interface MadeCommit {
  readonly sha: string;
  readonly message: string;
  readonly files: readonly string[];
  /** Where it was made, and the space the repository's pointer names. */
  readonly repository?: string | undefined;
  readonly workspace?: string | undefined;
}

/** Keeps the commits a session says it made (VANW-1426). */
export const reportCommits = (ctx: AppContext, p: Principal & { readonly run: string }, shas: readonly string[], made: readonly MadeCommit[] = []): Promise<{ readonly kept: number }> => keepCommits(ctx.db, p, shas, made);

/** Keeps the commits a run made, and of each told whole, the items it names and the screens it changed (VAN-3135). */
export async function keepCommits(db: Db, at: { readonly orgId: string; readonly run: string }, shas: readonly string[], made: readonly MadeCommit[] = []): Promise<{ readonly kept: number }> {
  const kept = [...new Set(shas.map((s) => s.toLowerCase()))];
  if (!kept.length) return { kept: 0 };
  const told = new Map(made.map((m) => [m.sha.toLowerCase(), m]));
  const rows = kept.map((sha) => {
    const m = told.get(sha);
    const names = namedKeys({ message: m?.message ?? '' });
    return { sha, work: names.work, closes: names.closes, screens: (m?.files ?? []).filter(drawsScreen), title: m?.message.split('\n')[0]?.slice(0, 500) ?? null, features: names.features, repository: m?.repository ?? null, space: m?.workspace ?? null };
  });
  await db.query(
    `insert into run_commits (org_id, run_id, sha, work, closes, screens, title, features, repository, space)
     select $1, $2, r.sha, r.work, r.closes, r.screens, r.title, r.features, r.repository, r.space from jsonb_to_recordset($3::jsonb) as r(sha text, work text[], closes text[], screens text[], title text, features text[], repository text, space text)
     on conflict do nothing`,
    [at.orgId, at.run, JSON.stringify(rows)],
  );
  // An item one names may say what the run's spend was for.
  if (rows.some((r) => r.work.length)) await placeRun(db, at.orgId, at.run);
  return { kept: kept.length };
}

/**
 * The live run that said it made this commit (VANW-1426, amending
 * VAN-5035), when one did. A run whose folder only stands on the commit
 * made nothing: another session in the same checkout did. A conversation
 * on the shared host is live while a turn of it runs: one that rests holds
 * nothing (rest.ts).
 */
export async function runAtCommit(db: Db, orgId: string, sha: string): Promise<{ readonly run: string; readonly userId: string; readonly agentId: string | null } | undefined> {
  const row = await maybe<{ id: string; user_id: string; agent_id: string | null }>(
    db,
    `select r.id, r.user_id, r.agent_id from run_commits c join runs r on r.org_id = c.org_id and r.id = c.run_id
      where c.org_id = $1 and left(c.sha, 7) = left($2, 7) and $2 like c.sha || '%' and r.user_id is not null and not ${RUN_GONE_SQL}
        and (r.id not like '${HOSTED_RUN}%' or ${hostedTurnRuns('r.org_id', 'r.id')})
      order by c.at desc limit 1`,
    [orgId, sha.toLowerCase()],
  );
  return row ? { run: row.id, userId: row.user_id, agentId: row.agent_id } : undefined;
}

/** Whether a run beats: its bridge keeps it alive, so its claims end with it, not with their timer. */
export async function runBeats(db: Db, orgId: string, run: string): Promise<boolean> {
  return !!(await maybe<{ beats: boolean }>(db, 'select beats from runs where org_id = $1 and id = $2', [orgId, run]))?.beats;
}

/**
 * Appends the events `make` answers on one item, as `actor`, under its row
 * lock, then works it and what depends on it out again, keeping each move
 * in `told` for the caller to tell once its transaction commits; answers
 * the state after the events, or undefined when nothing changed.
 */
export async function appendOn(tx: Db, orgId: string, itemId: string, actor: Actor, make: (s: ItemState, def: KindDef) => EventData[] | Promise<EventData[]>, answer: (s: ItemState) => string, told: Appended[]): Promise<{ before: ItemState; after: ItemState } | undefined> {
  const before = await stateById(tx, itemId, true);
  if (!before) return undefined;
  const kind = await kindById(tx, before.kindId);
  if (!kind) return undefined;
  const events = await make(before, kind.definition);
  if (!events.length) return undefined;
  const members = await membersOf(tx, orgId, kind.definition);
  let s = before;
  for (const data of events) s = await append(tx, { orgId, itemId, before: s, data, actor, key: undefined, answer: answer(s), named: (x) => namedBy(kind.definition, x, members) });
  await rework(tx, orgId, [itemId, ...(await dependents(tx, [itemId]))], told);
  return { before, after: s };
}

/** What a beat answers the bridge: the claims a lost run took back, those another run took while it was gone, and what people said and did to the run since its beat before (VAN-5017). */
export interface BeatAnswer extends Partial<RunNews> {
  readonly back: readonly string[];
  readonly taken: readonly { readonly item: string; readonly by: string }[];
}

/**
 * One beat of a run: keeps its seen time and its facts, renews its claims
 * once half of each has run, and, when the run was lost or exited, takes
 * back each claim nobody took since: a session whose process closes and
 * comes back beats under the same run. The first beat makes the run's row, so its first
 * claim already lasts while it beats; a run is listed only once it acts on
 * an item. A run id another person's run holds is left as it is.
 */
export async function beat(ctx: AppContext, p: Principal, facts: GitFacts | undefined, seat?: Seat, ai?: Ai): Promise<BeatAnswer> {
  if (!p.agent) throw new HttpError(403, 'only an agent beats; its run is the session its bridge keeps');
  const run = runOf(p);
  // One statement (VANW-6389): the run's row, whether it had ended, its kept news handed back and deleted, and whether a claim of its own is past half its time.
  const row = await maybe<{ was: string | null; sat: string | null; kept: number; renew: boolean; news: ToldRow[] }>(
    ctx.db,
    `with old as (select ended, coalesce(seat ->> 'thread', seat ->> 'session') as sat from runs where org_id = $1 and id = $2),
          kept as (insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, seen_at, told_at, beats, facts, seat, background, ai) values ($1, $2, $3, $5, now(), now(), 0, now(), now(), true, $4::jsonb, $6::jsonb, $7, $9)
                     on conflict (org_id, id) do update set seen_at = now(), told_at = now(), beats = true, facts = coalesce(excluded.facts, runs.facts), seat = coalesce(excluded.seat, runs.seat), agent_id = coalesce(runs.agent_id, excluded.agent_id),
                       background = coalesce(runs.background, excluded.background), ai = coalesce(excluded.ai, runs.ai), ended = null, ended_at = null
                     where runs.user_id is not distinct from excluded.user_id returning 1),
          told as (delete from run_news where org_id = $1 and run = $2 and exists (select 1 from kept) returning *)
     select (select ended from old) as was, (select sat from old) as sat, (select count(*)::int from kept) as kept,
            exists (select 1 from item_rows where org_id = $1 and claim_run = $2 and discarded is null and claim_user = $3 and claim_until > now() and claim_until < now() + make_interval(mins => $8)) as renew,
            ${TOLD_SQL('told')} as news`,
    [p.orgId, run, p.userId, facts ? JSON.stringify(facts) : null, p.agent.id, seat ? JSON.stringify(seat) : null, backgroundOf(p), CLAIM_MINUTES / 2, ai ?? null],
  );
  if (!row?.kept) return { back: [], taken: [] };
  const back: string[] = [];
  const taken: { item: string; by: string }[] = [];
  // Its own live claims, renewed in their rows once half of each has run, as a call on the item renews it; nothing is appended (VAN-3121).
  if (row.renew) await beatClaims(ctx.db, { orgId: p.orgId, userId: p.userId, run, minutes: CLAIM_MINUTES, within: CLAIM_MINUTES / 2 });
  // A beat proves the session lives: one lost, or one whose process closed and came back under the same run (a resumed session), is at work again.
  if (row.was) await takeBack(ctx, p, run, back, taken);
  // The session a host opened for a Start shows up: its run holds the item from now (VAN-5085).
  const sat = seat?.thread ?? seat?.session;
  if (sat && (sat !== row.sat || row.was)) await claimStarted(ctx, p.orgId, sat);
  const news = newsFrom(row.news);
  return { back, taken, ...(news.heard.length ? { heard: news.heard } : {}), ...(news.done.length ? { done: news.done } : {}), ...(news.stopped.length ? { stopped: news.stopped } : {}), ...(news.resumed ? { resumed: news.resumed } : {}), ...(news.reread ? { reread: news.reread } : {}) };
}

/**
 * Claims the item a host conversation was started on (works `start`) for
 * the run its session opened, when nobody holds it (VAN-5085, VAN-3136).
 * The builder never claims what its person handed it, so without this its
 * item would stand as nobody's until its first commit. It claims only while
 * a turn of the conversation runs: one that rests holds nothing (rest.ts),
 * and an item that waits has nothing to work. Called as a turn starts, and
 * when the session first beats or beats again after its process ended,
 * whichever comes last, so the order of the two never matters. On the
 * shared host nothing beats: the conversation is its own run
 * (hosted-run.ts), made here as its turn starts. `home` is
 * the organization whose host runs it, which serves its proving spaces too.
 */
export async function claimStarted(ctx: AppContext, home: string, session: string): Promise<void> {
  const c = await maybe<{ id: string; org_id: string; item_id: string; user_id: string; shared: boolean; run: string | null; agent_id: string | null }>(
    ctx.db,
    `select c.id, c.org_id, c.item_id, c.user_id, c.host = '${SHARED_HOST}' as shared, r.id as run, r.agent_id
       from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
       join items i on i.id = c.item_id
       left join runs r on r.org_id = c.org_id and r.user_id = c.user_id and coalesce(r.seat ->> 'thread', r.seat ->> 'session') = h.session and not ${RUN_GONE_SQL}
      where h.session = $2 and h.turn is not null and not ${WAITS} and ${servedBy('c.org_id', '$1')} and c.works = 'start' and c.item_id is not null and ${inHand()} and c.state <> 'failed'
      order by r.started_at desc nulls last limit 1`,
    [home, session],
  );
  if (!c) return;
  if (!c.run && c.shared) await keepHostedRun(ctx.db, c);
  const run = c.run ?? (c.shared ? hostedRun(c.id) : undefined);
  // A machine whose session has not beaten yet claims as it first beats.
  if (!run) return ctx.log.info('run.start-unheard', { conversationId: c.id });
  const r = { ...c, run, agent_id: c.run ? c.agent_id : SPROUT_AGENT.id };
  const orgId = r.org_id;
  const told: Appended[] = [];
  const claimed = await itemTransaction(ctx.db, async (tx) => {
    const s = await stateById(tx, r.item_id, true);
    if (!s || s.class === 'done' || s.class === 'parked' || s.holders.length) return false;
    if (s.claim && (await claimHolds(tx, orgId, s.claim))) return false;
    const until = new Date(Date.now() + CLAIM_MINUTES * 60_000).toISOString();
    return !!(await appendOn(tx, orgId, s.id, HUB, async (x, def) => [{ type: 'claimed', userId: r.user_id, until, agentId: r.agent_id, run: r.run }, ...(await hubStart(tx, def, x))], (x) => `${x.key} is claimed for the run its Start opened`, told));
  });
  await tellReworked(ctx, told);
  if (claimed) await tellPerson(ctx.db, r.user_id);
  ctx.log.info('run.start-claimed', { run: r.run, claimed });
}

/** A lost or exited run beats again: each claim its end let go of is its own again, unless another run took it, or the item still waits: the run is its waiter then, and its wake resumes it once the wait ends (ORC-1021). */
async function takeBack(ctx: AppContext, p: Principal, run: string, back: string[], taken: { item: string; by: string }[]): Promise<void> {
  const actor = actorOf(p);
  const until = (): string => new Date(Date.now() + CLAIM_MINUTES * 60_000).toISOString();
  const told: Appended[] = [];
  const lost = await ctx.db.query<{ id: string; key: string }>(
    `select distinct i.id, i.key from (select distinct k.item_id from ${keyed('$1', "'claim-run:' || $2::text")} k) claimed
        cross join lateral (select * from item_events r where r.item_id = claimed.item_id and r.type = 'released' and r.data ->> 'how' in ('lost', 'exited') and r.data ->> 'userId' = $3 offset 0) e
        join items i on i.id = e.item_id
      where exists (select 1 from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.data ->> 'run' = $2 and c.position < e.position)
        and not exists (select 1 from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position > e.position and c.data ->> 'run' = $2)
        and e.at > now() - interval '1 day' and not ${WAITS}`,
    [p.orgId, run, p.userId],
  );
  for (const r of lost) {
    await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, r.id, true);
      if (!s || s.class === 'done' || s.class === 'parked') return;
      if (s.claim && (await claimHolds(tx, p.orgId, s.claim))) {
        if (s.claim.run !== run) taken.push({ item: s.key, by: await holderLabel(tx, s.claim) });
        return;
      }
      await appendOn(tx, p.orgId, r.id, actor, async (x, def) => [{ type: 'claimed', userId: p.userId, until: until(), agentId: p.agent?.id ?? null, run, back: true }, ...(x.began ? await hubStart(tx, def, x) : [])], (x) => `${x.key} is claimed by you again, as your run beats again`, told);
      back.push(s.key);
    });
  }
  await tellReworked(ctx, told);
  await tellPerson(ctx.db, p.userId);
  ctx.log.info('run.back', { run, back: back.length, taken: taken.length });
}

/**
 * Whether a stop sends the session back to its pieces (VAN-3131). It does
 * once for each place the pieces stand: a session sent back that acted on
 * none of them has nothing it can do from where it runs, so its next stop
 * ends the turn, and it names them to its person.
 */
export async function sendsBack(ctx: AppContext, p: Principal, run: string, mark: string): Promise<boolean> {
  return !!(await maybe(ctx.db, 'update runs set sent_back = $4, sent_back_at = now() where org_id = $1 and id = $2 and user_id = $3 and sent_back is distinct from $4 returning id', [p.orgId, run, p.userId, mark]));
}

/** The longest title a run keeps. */
export const TITLE_MAX = 120;
/** A line a harness wrote about the message, never the person's words: one wholly inside square brackets. */
const HARNESS_NOTE = /^\[[^\]]*\]$/;

/**
 * Names one of the person's own runs (VAN-3167): the first line of the
 * first prompt that is what was asked, cut short. A harness that sends a
 * task puts a note of its own first; such a line is never the name
 * (VAN-3169). The first name holds; a run the person does not hold is
 * left as it is. Only its person is shown it.
 */
export async function nameRun(ctx: AppContext, p: Principal, run: string, title: string): Promise<{ readonly title: string | null }> {
  const line = title.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).find((l) => l && !HARNESS_NOTE.test(l)) ?? '';
  if (!line) return { title: null };
  const cut = line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1).trimEnd()}…` : line;
  await ctx.db.query('update runs set title = $4 where org_id = $1 and id = $2 and user_id = $3 and title is null', [p.orgId, run, p.userId, cut]);
  const row = await maybe<{ title: string | null }>(ctx.db, 'select title from runs where org_id = $1 and id = $2 and user_id = $3', [p.orgId, run, p.userId]);
  return { title: row?.title ?? null };
}

/** How far past the hub's own clock a session's clock may say it opened. */
const OPENED_SKEW_MS = 60_000;

/**
 * When a session opened, as its transcript tells it (VAN-3169). The hub
 * starts a run when it first hears of it, and a session may have been
 * open before that: one resumed in a new process, or one that began while
 * the hub could not be reached. Its start moves back to when it opened,
 * never forward. A run the person does not hold is left as it is.
 */
export async function openRun(ctx: AppContext, p: Principal, run: string, at: string, now = Date.now()): Promise<{ readonly started: string | null }> {
  if (Date.parse(at) > now + OPENED_SKEW_MS) throw badRequest('a session opened no later than now');
  const row = await maybe<{ started_at: Date }>(ctx.db, 'update runs set started_at = least(started_at, $4::timestamptz) where org_id = $1 and id = $2 and user_id = $3 returning started_at', [p.orgId, run, p.userId, at]);
  return { started: row ? row.started_at.toISOString() : null };
}

/** Ends a run as its session closes: each claim it holds ends as `exited`, and its person and the owner hear of work left open. */
export async function endRun(ctx: AppContext, p: Principal): Promise<{ released: readonly string[] }> {
  if (!p.agent) throw new HttpError(403, 'only an agent ends its run');
  const run = runOf(p);
  const ended = await ctx.db.query<{ id: string }>("update runs set ended = 'exited', ended_at = now() where org_id = $1 and id = $2 and user_id = $3 and ended is null returning id", [p.orgId, run, p.userId]);
  const asked = await closeAsks(ctx.db, p.orgId, run);
  const released = await endClaims(ctx, p.orgId, `claim_run = $2 and claim_user = $3 and claim_until > now()`, [run, p.userId], actorOf(p), 'exited');
  if (ended.length || released.length || asked) await tellPerson(ctx.db, p.userId);
  ctx.log.info('run.ended', { run, how: 'exited', released: released.length });
  return { released };
}

/**
 * Whether the runs pass can find anything the clock alone ends: a run that
 * beats, a claim, a waiter, a wake no listener picked up, or an answer
 * that waits to start its item. With none,
 * only a write starts one, and the worker rests until it hears of it.
 */
export async function runsLive(db: Db): Promise<{ live: boolean; answers: boolean }> {
  const row = await db.query<{ live: boolean; answers: boolean }>(
    `select exists (select 1 from runs where beats and ended is null) or exists (select 1 from items where claim_user is not null)
         or exists (select 1 from items where waiter is not null) or exists (select 1 from wake_outcomes where picked_at is null and outcome is null) or exists (select 1 from run_asks) as live,
         exists (select 1 from items i where ${ANSWER_WAITS}) as answers`,
  );
  const answers = row[0]?.answers === true;
  return { live: answers || row[0]?.live === true, answers };
}

/**
 * The hub's pass: marks each beating run gone quiet as lost, ends its
 * claims as `lost`, and ends each claim past its end as `lapsed`, telling
 * the people each one names as it does. Safe on every worker at once: each
 * claim is read again under its row lock before it ends.
 */
export async function runsPass(ctx: AppContext): Promise<{ lost: number; lapsed: number }> {
  // What works on the shared host sends no beat of its own.
  await beatHosted(ctx.db, CLAIM_MINUTES);
  const gone = await ctx.db.query<{ org_id: string; id: string; user_id: string | null }>(
    `update runs r set ended = 'lost', ended_at = now() where r.ended is null and r.beats and greatest(r.seen_at, r.last_at) < now() - make_interval(secs => ${LOST_SECONDS}) returning r.org_id, r.id, r.user_id`,
  );
  let lost = 0;
  let lapsed = 0;
  for (const g of gone) {
    lost += (await endClaims(ctx, g.org_id, 'claim_run = $2 and claim_until > now()', [g.id], HUB, 'lost')).length;
    if (g.user_id) await tellPerson(ctx.db, g.user_id);
  }
  await dropGoneAsks(ctx.db);
  const orgs = await ctx.db.query<{ org_id: string }>(`select distinct org_id from items where claim_user is not null and claim_until <= now() and ${inService('items.workspace_id')}`);
  for (const o of orgs) lapsed += (await endClaims(ctx, o.org_id, `claim_user is not null and claim_until <= now() and ${inService('items.workspace_id')}`, [], HUB, 'lapsed')).length;
  if (gone.length || lapsed) ctx.log.info('run.pass', { lost, lapsed, runs: gone.length });
  return { lost, lapsed };
}

/** Ends the claims `where` finds in one organization as `how`, one item at a time, and tells of each unfinished one; answers the keys it ended. */
async function endClaims(ctx: AppContext, orgId: string, where: string, params: unknown[], actor: Actor, how: 'exited' | 'lost' | 'lapsed'): Promise<string[]> {
  const rows = await ctx.db.query<{ id: string }>(`select id from items where org_id = $1 and ${where} order by key limit 500`, [orgId, ...params]);
  const out: string[] = [];
  const told: Appended[] = [];
  for (const { id } of rows) {
    const done = await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, id, true);
      const c = s?.claim;
      if (!s || !c) return undefined;
      // Read again under the lock: a lapse is a claim past its end; a loss or an exit is a claim its run no longer keeps.
      const ends = how === 'lapsed' ? Date.parse(c.until) <= Date.now() : !(await claimHolds(tx, orgId, c)) || how === 'exited';
      if (!ends) return undefined;
      const r = await appendOn(tx, orgId, id, actor, () => [{ type: 'released', userId: c.userId, how }], (x) => `${x.key} is released: its run ${how === 'exited' ? 'exited' : how === 'lost' ? 'stopped answering' : 'lapsed'}`, told);
      return r ? { s: r.before, c } : undefined;
    });
    if (!done) continue;
    out.push(done.s.key);
    // A run that let go of its item at a turn the hub or a person carries on finished its part (VANW-1410). Read from the primary, which holds the release just written.
    if (done.s.class !== 'done' && done.s.class !== 'parked' && !(await moversOf({ ...ctx, dbRead: ctx.db }, orgId, [done.s.id])).some((m) => m.handed)) await noticeUnfinished(ctx, done.s, done.c, how, new Date().toISOString());
  }
  await tellReworked(ctx, told);
  return out;
}

/** Tells a person's open pages that a run of theirs started, ended, or came back. */
export async function tellPerson(db: Db, userId: string): Promise<void> {
  await db.notify(channelName(PERSON_CHANNEL_PREFIX, userId), '{"runs":true}');
}

/** Who holds a claim, as "<agent> for <person>". */
export async function holderLabel(db: Db, c: Claim): Promise<string> {
  const person = (await maybe<{ label: string }>(db, 'select coalesce(email, display_name, subject) as label from users where id = $1', [c.userId]))?.label ?? 'a person';
  const agent = c.agentId ? (await agentLabels(db, [c.agentId])).get(c.agentId) : undefined;
  return agent ? `${agent} for ${person}` : person;
}

/** Who holds a live claim, as a refusal names it to the caller: another person, or another run of the caller's own. */
export async function holderText(db: Db, p: Principal, c: Claim): Promise<string> {
  if (c.userId !== p.userId) return 'another person';
  const agent = c.agentId ? (await agentLabels(db, [c.agentId])).get(c.agentId) : undefined;
  return `another run of yours${agent ? ` (${agent})` : ''}`;
}

/** When a live claim frees, as a refusal says it: a beating run's goes with its run, any other's at its end. */
export async function freesText(db: Db, orgId: string, c: Claim): Promise<string> {
  return (await runBeats(db, orgId, c.run)) ? `within a minute of its run going quiet` : `when the claim runs out at ${clockOf(c.until)}`;
}

/** How a release ends the claim the caller names: a person ending an agent's run stops it; anyone else lets go. */
export function releaseHow(c: Claim | null, p: Principal, userId: string): ReleaseHow | undefined {
  if (!c || c.userId !== userId) return undefined;
  return c.agentId && !p.agent ? 'stopped' : 'released';
}
