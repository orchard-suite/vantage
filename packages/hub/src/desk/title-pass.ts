/**
 * The one reader of the titles a hub holds (VAN-3150). While the title
 * judge is on, a copy that runs Sprout reads a few titles at a time: the
 * judge reads each by what it is and beside the first line under it, and
 * one that fails is written again by the hub's writer, judged again, and
 * changed as the hub's own act. The item's history keeps the old words.
 *
 * It always reads what was titled or opened anew these days, which covers
 * every door that asks no judge and a judge that did not answer in time.
 * While a Platform admin has the backlog on, it reads every title the hub
 * holds, once for each rule for titles, and turns the backlog off when
 * nothing is left.
 *
 * It reads a title that an agent or the hub wrote, one a proposal made, one
 * the hub cut short, and one this reader wrote before; the backlog reads an
 * import's too, and the admin's own when they ask for it. Another person's
 * title is never read, nor one in a space that mirrors another tracker,
 * nor a plan's, which is its name, nor a finding's, whose words are its
 * detector's. It runs on the hub's own model credential, so an estate's
 * titles never leave its own AI.
 */
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { agentLabels } from '../auth/agents.ts';
import { updateDecision } from '../decisions/write.ts';
import { titlesOf } from '../insights/named.ts';
import { recordMiss, type Writer } from '../tracking/card-misses.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { kindById } from '../tracking/kinds.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { writingSetting } from '../writing/settings.ts';
import { keysIn } from '../writing/title.ts';
import { jsonAsk, judgedRefusal, judgeTitles, knownNames, shapeOfKind, TITLE_RULE, titleJudgeSetting, writeTitleJudgeState, writerModel, writingModel, type JsonAsk, type TitleJudged, type TitleJudgeSetting, type TitleToJudge } from '../writing/title-judge.ts';
import { mendRounds } from '../writing/title-mend.ts';
import { MENDED_WHY, OPENED, keepRead } from '../writing/title-reads.ts';
import { noProving } from '../proving/org.ts';

/** How often a copy looks for titles to read. */
const EVERY_MS = 15_000;
/** Titles one batch reads. */
const BATCH = 20;
/** How long one copy holds an organization's titles before another may take them. */
const LEASE_MS = 5 * 60_000;
/** Turns the backlog gives a title before a copy leaves it as it is. */
const TRIES = 2;
const OPENING_MAX = 500;
/** Rounds the writer gets in one turn. */
const ROUNDS = 3;
/** Batches one turn works at once. */
const LANES = 4;
/** How far back a title or its opening counts as new, so a day with no reader loses none. */
const NEW_DAYS = 2;

interface Row {
  readonly what: 'item' | 'record';
  readonly id: string;
  readonly ref: string;
  readonly title: string;
  readonly where: string;
  readonly opening: string;
  /** The first line under the title, as `title_reads` keeps it. */
  readonly opened: string;
  /** The shipped kind the item's kind builds on; none for a record. */
  readonly root: string | null;
}

/** A title still to read, as the judge and the writer read it. */
type Waiting = Row & TitleToJudge;

/** Which titles a turn reads: the backlog's, by the setting that turned it on; with none, the new ones alone. */
export type Reach = Pick<TitleJudgeSetting, 'reach' | 'spaces' | 'mine' | 'by'>;

/** The titles still to read, oldest first, leaving out those this copy gave up on. */
async function waiting(db: Db, orgId: string, skip: readonly string[], limit: number, backlog?: Reach): Promise<Row[]> {
  // A read stands while the title, its opening, and the rule are what they were. The backlog tries again what no rewrite passed; the reader of new titles does not.
  // A title is new when it was set these days, or when its opening changed since it was read.
  const unread = (body: string): string => `s.disabled_at is null and not exists (select 1 from workspace_mirrors m where m.workspace_id = s.id)
    and not exists (select 1 from title_reads r where r.target_id = t.id and r.title = t.title and r.rule = $4 and r.opening = ${OPENED(body)}${backlog ? ' and r.pass' : ''})
    and ($5::text[] is null or s.slug = any($5)) and not (t.id = any($2))${backlog ? '' : ` and t.updated_at > now() - make_interval(days => ${NEW_DAYS})
    and (w.at > now() - make_interval(days => ${NEW_DAYS}) or exists (select 1 from title_reads r where r.target_id = t.id and r.title = t.title and r.rule = $4))`}`;
  const params = [orgId, skip, limit, TITLE_RULE, backlog?.spaces ?? null];
  const mended = `exists (select 1 from title_reads r where r.target_id = t.id and r.title = t.title and r.why = '${MENDED_WHY}')`;
  const items = await db.query<Row>(
    `select 'item' as what, t.id, t.key as ref, t.title, k.name || ', in the program ' || s.name as "where", left(coalesce(b.text, ''), ${OPENING_MAX}) as opening, ${OPENED('b.text')} as opened, k.root
       from items t join workspaces s on s.id = t.workspace_id join item_kinds k on k.id = t.kind_id left join item_bodies b on b.id = t.body_id
       join lateral (select e.actor_kind, e.actor_id, e.proposal, e.at from item_events e where e.item_id = t.id and (e.type = 'created' or (e.type = 'changed' and e.data ? 'title')) order by e.position desc limit 1) w on true
      where t.org_id = $1 and k.root is distinct from 'plan' and k.root is distinct from 'insight'
        and (w.actor_kind in ('agent', 'system') or w.proposal is not null or t.title ~ '(…|\\.\\.\\.)$' or ${mended}${backlog ? " or w.actor_kind = 'import' or w.actor_id = $6" : ''})
        and ${backlog?.reach === 'all' ? '' : "t.class in ('not-started', 'in-progress') and "}${unread('b.text')}
      order by t.created_at limit $3`,
    backlog ? [...params, backlog.mine ? (backlog.by ?? null) : null] : params,
  );
  if (items.length >= limit) return items;
  const records = await db.query<Row>(
    `select 'record' as what, t.id, g.prefix || '-' || lpad(t.number::text, 4, '0') as ref, t.title, 'a decision of the program ' || s.name as "where", left(coalesce(t.context, ''), ${OPENING_MAX}) as opening, ${OPENED('t.context')} as opened, null as root
       from decisions t join decision_registries g on g.id = t.registry_id join workspaces s on s.id = g.workspace_id
       join lateral (select v.agent, v.surface, v.created_at as at from decision_revisions v where v.decision_id = t.id order by v.created_at desc limit 1) w on true
      where t.org_id = $1 and t.status = 'proposed' and (w.agent is not null or w.surface = 'mcp') and ${unread('t.context')} order by t.created_at limit $3`,
    [orgId, skip, limit - items.length, TITLE_RULE, backlog?.spaces ?? null],
  );
  return [...items, ...records];
}

/** The rows as the judge reads them: each with what it is, and the titles of the things it names by key. */
async function readable(ctx: AppContext, orgId: string, rows: readonly Row[]): Promise<Waiting[]> {
  const keys = (r: Row): string[] => keysIn(`${r.title}\n${r.opening}`);
  const names = await titlesOf(ctx.dbRead, orgId, [...new Set(rows.flatMap(keys))]);
  return rows.map((r) => ({
    ...r,
    shape: r.what === 'record' ? 'record' : shapeOfKind(r.root ? { base: r.root } : {}),
    named: keys(r).flatMap((key) => (names.has(key) && key !== r.ref ? [{ key, title: names.get(key)!.title }] : [])),
  }));
}

/** How far the backlog is: titles reworded by the rule of today, and titles still to read. */
export async function backlogCounts(ctx: AppContext, orgId: string, s: Reach): Promise<{ readonly reworded: number; readonly left: number }> {
  const [r] = await ctx.dbRead.query<{ n: number }>('select count(*)::int as n from title_reads where org_id = $1 and why = $2 and rule = $3', [orgId, MENDED_WHY, TITLE_RULE]);
  return { reworded: r?.n ?? 0, left: (await waiting(ctx.dbRead, orgId, [], 100_000, s)).length };
}

/** Takes the organization's titles for this copy, or answers false when another copy holds them. */
async function lease(ctx: AppContext, orgId: string, me: string): Promise<boolean> {
  const now = Date.now();
  const rows = await ctx.db.query(
    `update orgs set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{title-backlog-lease}', $2::jsonb)
      where id = $1 and (coalesce(settings #>> '{title-backlog-lease,by}', '') = $3 or coalesce((settings #>> '{title-backlog-lease,until}')::bigint, 0) < $4) returning id`,
    [orgId, JSON.stringify({ by: me, until: now + LEASE_MS }), me, now],
  );
  return rows.length > 0;
}

export interface TitleTurn {
  readonly read: number;
  readonly mended: number;
  readonly done: boolean;
}

/** What a copy remembers of a title it could not mend: its tries, and why the last rewrite was not taken. */
export type Tried = Map<string, { tries: number; refused?: string }>;

/**
 * One turn over one organization's titles: the new ones first, then the
 * backlog's while it is on. Picks up to `lanes` batches that share no
 * title and works them at once, since a turn waits mostly on the model,
 * and turns the backlog off when nothing is left.
 */
export async function titleTurn(ctx: AppContext, orgId: string, s: TitleJudgeSetting, ask: JsonAsk, tried: Tried, lanes = 1): Promise<TitleTurn> {
  const given = [...tried].filter(([, m]) => m.tries >= TRIES).map(([id]) => id);
  const batches: Waiting[][] = [];
  const fill = async (backlog?: Reach): Promise<void> => {
    while (batches.length < lanes) {
      const batch = await waiting(ctx.db, orgId, [...given, ...batches.flat().map((w) => w.id)], BATCH, backlog);
      if (!batch.length) return;
      batches.push(await readable(ctx, orgId, batch));
    }
  };
  await fill();
  if (s.backlog) await fill(s);
  if (!batches.length) {
    if (s.backlog) {
      await writeTitleJudgeState(ctx, orgId, { ...s, backlog: false });
      ctx.log.info('title.backlog.done', { org: orgId, left: given.length });
    }
    return { read: 0, mended: 0, done: true };
  }
  const known = await knownNames(ctx, orgId);
  const worked = await Promise.allSettled(batches.map((b) => workBatch(ctx, orgId, s, ask, tried, known, b)));
  for (const r of worked) if (r.status === 'rejected') ctx.log.error('title.pass.failed', { error: r.reason });
  const done = worked.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  return { read: done.reduce((n, t) => n + t.read, 0), mended: done.reduce((n, t) => n + t.mended, 0), done: false };
}

/** Reads one batch and mends what fails. */
async function workBatch(ctx: AppContext, orgId: string, s: TitleJudgeSetting, ask: JsonAsk, tried: Tried, known: readonly string[], batch: readonly Waiting[]): Promise<{ read: number; mended: number }> {
  const model = writingModel(ctx);
  const judged = await judgeTitles(ask, model, known, batch);
  // A try counts once the judge answered: a judge that failed is no read.
  for (const w of batch) tried.set(w.id, { ...tried.get(w.id), tries: (tried.get(w.id)?.tries ?? 0) + 1 });
  const failed = batch.map((w, i) => ({ w, j: judged[i]!, refused: tried.get(w.id)?.refused })).filter((x) => !x.j.pass);
  for (const [i, w] of batch.entries()) await keepVerdict(ctx, orgId, w, judged[i]!);
  if (!failed.length) return { read: batch.length, mended: 0 };
  const { taken, refusals } = await mendRounds(ask, { judge: model, writer: writerModel(ctx) }, known, await writingSetting(ctx.db, orgId), failed, ROUNDS, (error) => ctx.log.warn('title.pass.rejudge', { error }));
  let mended = 0;
  for (const [i, { w }] of failed.entries()) {
    const title = taken.get(i);
    try {
      if (title && title !== w.title && (await retitle(ctx, orgId, s, w, title))) mended++;
      else if (!title) {
        tried.set(w.id, { tries: tried.get(w.id)!.tries, refused: refusals.get(i) ?? '' });
        ctx.log.info('title.pass.kept', { ref: w.ref, tries: tried.get(w.id)!.tries, refused: refusals.get(i) });
      }
    } catch (err) {
      ctx.log.warn('title.pass.keep', { ref: w.ref, error: (err as Error).message });
    }
  }
  ctx.log.info('title.pass.turn', { org: orgId, read: batch.length, failed: failed.length, mended });
  return { read: batch.length, mended };
}

/** Keeps the judge's verdict on a title. The first time an agent's own words fail is a miss against that agent. */
async function keepVerdict(ctx: AppContext, orgId: string, w: Waiting, j: TitleJudged): Promise<void> {
  const fresh = await keepRead(ctx.db, { orgId, id: w.id, title: w.title, opened: w.opened, pass: j.pass, why: j.pass ? `passed: ${j.means}` : judgedRefusal(j) });
  if (j.pass || !fresh) return;
  const writer = await agentWho(ctx, orgId, w);
  if (writer) await recordMiss(ctx.db, ctx.log, { orgId, miss: 'cold-title', writer, ...(w.what === 'item' ? { itemId: w.id } : {}) });
}

/** The agent that wrote a title's present words, or none when anyone else did. */
async function agentWho(ctx: AppContext, orgId: string, w: Row): Promise<Writer | undefined> {
  if (w.what === 'item') {
    const [by] = await ctx.db.query<{ kind: string; agent: string | null }>("select actor_kind as kind, agent_id as agent from item_events where org_id = $1 and item_id = $2 and (type = 'created' or (type = 'changed' and data ? 'title')) order by position desc limit 1", [orgId, w.id]);
    return by?.kind === 'agent' ? { kind: 'agent', name: (by.agent && (await agentLabels(ctx.db, [by.agent])).get(by.agent)) || 'an agent' } : undefined;
  }
  const [rev] = await ctx.db.query<{ agent: string | null }>('select agent from decision_revisions where org_id = $1 and decision_id = $2 order by created_at desc limit 1', [orgId, w.id]);
  return { kind: 'agent', name: rev?.agent ?? 'an agent' };
}

/** Puts the new title in place of the one that was read, unless someone changed it since: on an item as the hub's own act, on a record as the admin who set the judge. Answers whether it did. */
async function retitle(ctx: AppContext, orgId: string, s: TitleJudgeSetting, w: Waiting, title: string): Promise<boolean> {
  if (w.what === 'record') {
    const p = s.by ? await personPrincipal(ctx.db, s.by) : undefined;
    if (!p) return false;
    await updateDecision(ctx, p, w.ref, { title, minor: true });
  } else if (!(await retitleItem(ctx.db, orgId, w.id, w.title, title))) return false;
  await keepRead(ctx.db, { orgId, id: w.id, title, opened: w.opened, pass: true, why: MENDED_WHY });
  return true;
}

/** The hub's own change of an item's title, from the words it read. It tells nobody, and the item's history shows both titles. */
export async function retitleItem(db: Db, orgId: string, id: string, was: string, title: string): Promise<boolean> {
  return itemTransaction(db, async (tx) => {
    const s = await stateById(tx, id, true);
    const kind = s && s.title === was ? await kindById(tx, s.kindId) : undefined;
    if (!s || !kind) return false;
    const members = await membersOf(tx, orgId, kind.definition);
    await append(tx, { orgId, itemId: id, before: s, data: { type: 'changed', title }, actor: HUB, key: undefined, answer: `${s.key} has a plainer title`, named: (x) => namedBy(kind.definition, x, members) });
    return true;
  });
}

export interface TitlePass {
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** Reads each organization's titles while its judge is on, one turn at a time. */
export function titlePass(ctx: AppContext, me = `copy-${process.pid}-${randomId().slice(0, 6)}`): TitlePass {
  let timer: ReturnType<typeof setInterval> | undefined;
  let busy: Promise<unknown> | undefined;
  const tried = new Map<string, Tried>();
  const pass = async (): Promise<void> => {
    const ask = jsonAsk(ctx);
    if (!ask) return;
    const orgs = await ctx.db.query<{ id: string }>(`select id from orgs where ${noProving('id')} and coalesce((settings #>> '{title-judge,on}')::boolean, false)`);
    for (const { id } of orgs) {
      if (!(await lease(ctx, id, me))) continue;
      if (!tried.has(id)) tried.set(id, new Map());
      const s = await titleJudgeSetting(ctx, id);
      const turn = await titleTurn(ctx, id, s, ask, tried.get(id)!, LANES);
      // A title given up on is tried again when a backlog starts, never forever by a copy that lives long.
      if (turn.done) tried.delete(id);
    }
  };
  const tick = (): void => {
    if (busy) return;
    busy = ctx.load
      .loop('title pass', pass, { apart: true })
      .catch((err: unknown) => ctx.log.error('title.pass.failed', { error: err }))
      .finally(() => (busy = undefined));
  };
  return {
    async start() {
      timer = setInterval(tick, EVERY_MS);
    },
    async stop() {
      if (timer) clearInterval(timer);
      await busy;
      // A copy that stops lets go of what it held, so the next copy takes it at once.
      await ctx.db.query("update orgs set settings = settings - 'title-backlog-lease' where settings #>> '{title-backlog-lease,by}' = $1", [me]).catch(() => undefined);
    },
  };
}
