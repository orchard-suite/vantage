/**
 * A conversation that runs on a host (ORC-0077). The hub keeps its words,
 * its person, and the line of messages that wait; the host runs the agent
 * and speaks the host contract (`docs/host-contract.md`). This is the hub's
 * side of that contract: it opens the conversation on its host, hands it
 * one message at a time, and writes what the host says happened into the
 * conversation, as the hub's own engine writes a turn it runs itself.
 *
 * Nothing here holds state in memory. Where a conversation stands on its
 * host is one row (`sprout_hosted`), every step locks it, and a command to
 * the host is a row (`sprout_host_commands`) that stays until the host
 * answers it. So any copy of the hub takes any frame, and a line to a
 * machine that drops, or a machine that sleeps, loses nothing: the
 * commands wait, and the host sends again what the hub missed.
 */
import { keepTurnThings, type EndedTurn } from './turn-things.ts';
import { pulseNow, sproutEvents } from '../day/pulse.ts';
import { fitTo, HOST_CONTRACT, isEvent, isHello, isReply, parseFromHost, type Command, type EventFrame, type Hello, type Reply } from '@vantage/host/contract';
import type { AppContext } from '../context.ts';
import { channelName, maybe, type Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import type { Answer, EventBody } from './contract.ts';
import { canAt, HOST_AWAY_MS, personOf, SHARED_HOST, sharedLine, type Line } from './hosts.ts';
import { recordTurn } from './usage.ts';
import { aboutText, openedFrom, untoldAbout } from './about.ts';
import { actsWaiting, untoldActs } from './act-store.ts';
import { titleFrom } from './instructions.ts';
import { quotesToPlainText } from './quotes.ts';
import { withPoints, type GoPoints } from '../go/acts.ts';
import { append, appendIn, finishMessage, RUNNING, waitingAsk, type Owner } from './store.ts';

/** Where a machine's line hears that a command waits for it. */
export const HOST_CHANNEL_PREFIX = 'vantage_sprout_host';
/** A host's line, as its channel names it: a person's machine, or the organization's shared host. */
export const hostLine = (key: Line): string => channelName(HOST_CHANNEL_PREFIX, key.userId === undefined ? `${key.orgId}_${SHARED_HOST}` : `${key.userId}_${key.machine}`);

/** The line a conversation's host holds. */
const lineOf = (at: Pick<Hosted, 'org_id' | 'user_id' | 'host'>): Line => (at.host === SHARED_HOST ? sharedLine(at.org_id) : { orgId: at.org_id, userId: at.user_id, machine: at.host });

/**
 * Which rows are a line's, as SQL from parameter `at` on: its person's on a
 * machine, or every person's on the shared host. Commands by default, or the
 * conversations of `c`, which name their host in `host`.
 */
const whose = (key: Line, at: number, c?: 'c'): string => `${c ? 'c.' : ''}${key.userId === undefined ? 'org_id' : 'user_id'} = $${at} and ${c ? 'c.host' : 'machine'} = $${at + 1}`;
const whoseArgs = (key: Line): [string, string] => [key.userId ?? key.orgId, key.machine];

/** Whether a conversation runs on the line. */
const onLine = (key: Line, at: Pick<Hosted, 'org_id' | 'user_id' | 'host'>): boolean => at.host === key.machine && at.org_id === key.orgId && (key.userId === undefined || at.user_id === key.userId);

/** A command before it has its id: the outbox row's number makes it. */
type Order = Command extends infer C ? (C extends Command ? Omit<C, 'id'> : never) : never;

/** A command's id on the wire, from its row. */
export const commandId = (row: number | string): string => `hc_${row}`;

interface Hosted {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly host: string;
  readonly title: string;
  readonly template: string | null;
  /** The fired job's run it is, whose turns its install's budget pays for (ORC-0077 point 1). */
  readonly job_run: string | null;
  /** Seconds since the ask that opens the conversation on its host, while the hub still times its start. */
  waited: number | null;
  state: 'closed' | 'opening' | 'open';
  /** The most conversations its person holds open on the shared host at once (ORC-0077 point 15). */
  readonly cap: number;
  session: string | null; n: number;
  turn: string | null; held: string | null;
  fresh: boolean;
}

interface Waiting {
  readonly id: string;
  readonly text: string;
  readonly fresh: boolean;
  readonly scheduled: boolean;
  readonly points: GoPoints | null;
  /** The turn it was steered into before, which let it go unread: the conversation shows it already. */
  readonly steered: string | null;
}

const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const QUEUED = "select q.id, q.text, q.points, q.fresh, q.scheduled, q.steered from sprout_queue q where q.conversation_id = $1 and q.state = 'queued' order by q.ahead nulls last, q.created_at limit 1 for update of q";

/** The conversation's place on its host, held until the transaction ends. Nothing when it runs in the hub, or is gone. */
async function lock(tx: Db, id: string, cap: number): Promise<Hosted | undefined> {
  return maybe<Hosted>(
    tx,
    `select c.id, c.org_id, c.user_id, c.host, c.title, c.template, c.job_run, extract(epoch from clock_timestamp() - h.asked_at)::float8 as waited, h.state, h.session, h.n, h.turn, h.held, h.fresh, $2::int as cap
       from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
      where h.conversation_id = $1 and c.host is not null for update of h`,
    [id, cap],
  );
}

/**
 * Whether the conversation must wait to open on the shared host: its person
 * holds as many open there as one may (ORC-0077 point 15). A quiet one holds
 * no sandbox and counts for nothing, and a job's is held to its install's
 * budget instead. The person's line is held until the transaction ends, so
 * two that open at once cannot both take the last place.
 */
async function full(tx: Db, at: Hosted): Promise<boolean> {
  if (at.host !== SHARED_HOST || at.job_run !== null) return false;
  await tx.query("select pg_advisory_xact_lock(hashtext('vantage.sprout.hosted'), hashtext($1))", [at.user_id]);
  const open = await maybe<{ n: number }>(
    tx,
    `select count(*)::int as n from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
      where c.org_id = $1 and c.user_id = $2 and c.host = '${SHARED_HOST}' and c.job_run is null and h.state <> 'closed' and c.id <> $3`,
    [at.org_id, at.user_id, at.id],
  );
  return Number(open?.n ?? 0) >= at.cap;
}

/** Says once, on the message that waits, that the person's other conversations on the shared host hold every place. */
async function tellFull(tx: Db, at: Hosted): Promise<void> {
  const m = await maybe<{ id: string }>(
    tx,
    "update sprout_queue set told_at = now() where id = (select id from sprout_queue where conversation_id = $1 and state in ('queued', 'taken') order by created_at limit 1) and told_at is null returning id",
    [at.id],
  );
  if (m) await appendIn(tx, at.id, [{ kind: 'queue.waiting', id: m.id, why: 'hosted' }]);
}

/** Keeps a change to where the conversation stands, on the row and on the copy in hand. */
async function keep(tx: Db, at: Hosted, change: Partial<Pick<Hosted, 'state' | 'session' | 'n' | 'turn' | 'held' | 'fresh'>>): Promise<void> {
  const keys = Object.keys(change) as (keyof typeof change)[];
  if (keys.length === 0) return;
  Object.assign(at, change);
  await tx.query(`update sprout_hosted set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where conversation_id = $1`, [at.id, ...keys.map((k) => change[k])]);
}

/** Puts a command on its way to the conversation's host, with only what the host named it can do. */
async function put(tx: Db, at: Pick<Hosted, 'id' | 'org_id' | 'user_id' | 'host'>, order: Order): Promise<void> {
  const fit = fitTo(order, await canAt(tx, { orgId: at.org_id, userId: at.user_id }, at.host));
  await tx.query('insert into sprout_host_commands (org_id, user_id, machine, conversation_id, command) values ($1, $2, $3, $4, $5)', [at.org_id, at.user_id, at.host, at.id, JSON.stringify(fit)]);
  await tx.notify(hostLine(lineOf(at)), at.id);
}

/** What the agent is handed for a message: the person's words, with what they quoted as plain text. */
const wordsOf = (text: string): string => quotesToPlainText(text);

/**
 * What the conversation is called on its host, among the ones its person
 * started there themself (ORC-0077 point 5): one sent from a thing carries
 * that thing's name, as an item's key and title, and any other says it
 * came from Vantage.
 */
export async function hostName(db: Db, at: Pick<Hosted, 'id' | 'title'>, text: string): Promise<string> {
  const from = await openedFrom(db, at.id);
  if (from) return from.title.slice(0, 200);
  return `Vantage: ${at.title || titleFrom(wordsOf(text)) || 'a conversation'}`.slice(0, 200);
}

/** What the agent is handed for a message: what the conversation was sent from goes once, before the person's first words, and how each card it left ended since (GRF-2014), as they go to Sprout's own; what a door handed in follows the words. */
async function wordsFor(db: Db, at: Pick<Hosted, 'id'>, m: Pick<Waiting, 'text' | 'points'>): Promise<string> {
  const [about, told] = [await untoldAbout(db, at.id), await untoldActs(db, at.id)];
  return [about ? aboutText(about) : '', told ?? '', withPoints(wordsOf(m.text), m.points)].filter((x) => x).join('\n\n');
}

/** Opens the conversation on its host: in the session the host kept, or a new one, and says it opens there until the host says it is open, not that its agent works. One its person has no place for waits, closed, until one of theirs goes quiet. */
async function open(tx: Db, at: Hosted, text: string): Promise<void> {
  if (await full(tx, at)) return tellFull(tx, at);
  const person = await personOf(tx, at.user_id);
  const name = await hostName(tx, at, text);
  // The shared host runs each conversation on the template it was started on; a machine runs the one agent it has.
  const on = at.host === SHARED_HOST && at.template ? { template: at.template } : {};
  await put(tx, at, at.session !== null ? { do: 'resume', conversation: at.id, person, name, session: at.session, ...on } : { do: 'start', conversation: at.id, person, name, ...on });
  await keep(tx, at, { state: 'opening', n: 0 });
  await appendIn(tx, at.id, [{ kind: 'opening', on: at.host }]);
  // The start is timed from the person's ask that waits for it, kept through a resume that becomes a start.
  await tx.query("update sprout_hosted set asked_at = coalesce(asked_at, (select min(q.created_at) from sprout_queue q where q.conversation_id = $1 and q.state in ('queued', 'taken')), now()) where conversation_id = $1", [at.id]);
}

/** The labels a start time is kept under: the kind of host, and the agent template that runs the conversation. */
const startOf = (key: Line, template: string | null): { host: 'machine' | 'shared'; template: string } => ({ host: key.userId === undefined ? 'shared' : 'machine', template: template ?? 'none' });

/** The start is timed no more: it reached the agent's first word, or never will. */
async function untime(tx: Db, at: Hosted): Promise<void> {
  if (at.waited === null) return;
  at.waited = null;
  await tx.query('update sprout_hosted set asked_at = null where conversation_id = $1', [at.id]);
}

/** Whether the conversation's host takes a steer: its hello never said it cannot, and it never refused one as a verb it lacks. */
async function steers(tx: Db, at: Hosted): Promise<boolean> {
  const r =
    at.host === SHARED_HOST
      ? await maybe<{ cannot: string[] }>(tx, 'select cannot from sprout_shared_hosts where org_id = $1', [at.org_id])
      : await maybe<{ cannot: string[] }>(tx, 'select cannot from sprout_hosts where org_id = $1 and user_id = $2 and machine = $3', [at.org_id, at.user_id, at.host]);
  return !(r?.cannot ?? []).includes('steer');
}

/**
 * A message of the person's waits while a turn runs: it goes into that
 * turn, the agent's own or one the hub sent, as an instruction the agent
 * reads between its steps, as on their own machine (ORC-0077 point 12).
 * One the hub scheduled, one that begins again, and one the agent let go
 * unread wait for the next turn.
 */
async function steer(tx: Db, at: Hosted, turn: string): Promise<void> {
  if (at.state !== 'open' || at.held !== null || !(await steers(tx, at))) return;
  const next = await maybe<Waiting>(tx, QUEUED, [at.id]);
  if (!next || next.scheduled || next.fresh || next.steered !== null) return;
  await tx.query("update sprout_queue set state = 'taken', turn = $2, steered = $2 where id = $1", [next.id, turn]);
  await appendIn(tx, at.id, [{ kind: 'sent', id: next.id, text: next.text, ...(next.points ? { points: next.points } : {}) }]);
  await put(tx, at, { do: 'steer', conversation: at.id, turn, message: next.id, words: await wordsFor(tx, at, next) });
}

/** A steer the agent never read waits again, for the next turn. */
async function unsteer(tx: Db, message: string): Promise<void> {
  await tx.query("update sprout_queue set state = 'queued', turn = null where id = $1 and state = 'taken' and steered is not null", [message]);
}

/** Sends the host what comes next: the oldest message that waits, into a turn when nothing of the conversation runs there, else into the turn that runs. */
async function step(tx: Db, at: Hosted): Promise<void> {
  if (at.turn !== null) return steer(tx, at, at.turn);
  if (at.state === 'opening') return;
  if (at.held !== null) {
    // A turn the hub took a message into, whose send the host has yet to take.
    const m = await maybe<Pick<Waiting, 'id' | 'text' | 'points'>>(tx, "select q.id, q.text, q.points from sprout_queue q where q.conversation_id = $1 and q.turn = $2 and q.state = 'taken'", [at.id, at.held]);
    const turn = at.held;
    if (m && at.state === 'closed') return open(tx, at, m.text);
    await keep(tx, at, { held: null });
    if (m) return put(tx, at, { do: 'send', conversation: at.id, turn, message: m.id, words: await wordsFor(tx, at, m) });
  }
  if (await maybe(tx, `select 1 as runs from sprout_queue q where q.conversation_id = $1 and ${RUNNING}`, [at.id])) return;
  const next = await maybe<Waiting>(tx, QUEUED, [at.id]);
  if (!next) return;
  if (next.fresh && at.session !== null) {
    // The person began again: the session ends, and this message opens one that knows nothing said before.
    if (at.state === 'open') await put(tx, at, { do: 'stop', conversation: at.id });
    await keep(tx, at, { state: 'closed', session: null });
  }
  if (at.state === 'closed') return open(tx, at, next.text);
  const turn = `trn_${randomId()}`;
  await tx.query("update sprout_queue set state = 'taken', turn = $2 where id = $1", [next.id, turn]);
  await appendIn(tx, at.id, [
    ...(next.steered !== null ? [] : [{ kind: 'sent' as const, id: next.id, text: next.text, ...(next.points ? { points: next.points } : {}), ...(next.scheduled ? { hub: true as const } : {}), ...(next.fresh || at.fresh ? { fresh: true as const } : {}) }]),
    ...(at.title ? [] : [{ kind: 'titled' as const, title: titleFrom(wordsOf(next.text) || next.points?.subject || '') }]),
    { kind: 'state', state: 'working' },
  ]);
  if (at.fresh) await keep(tx, at, { fresh: false });
  await put(tx, at, { do: 'send', conversation: at.id, turn, message: next.id, words: await wordsFor(tx, at, next) });
}

/** The host will not run the conversation: the message that waited is shown with why, and its turn ends failed. */
async function fail(tx: Db, at: Hosted, says: string): Promise<void> {
  const bodies: EventBody[] = [];
  let turn = at.held;
  let message: string | undefined;
  if (turn !== null) message = (await maybe<{ id: string }>(tx, 'select id from sprout_queue where conversation_id = $1 and turn = $2', [at.id, turn]))?.id;
  else {
    const next = await maybe<Waiting>(tx, QUEUED, [at.id]);
    if (!next) return;
    turn = `trn_${randomId()}`;
    message = next.id;
    await tx.query("update sprout_queue set state = 'taken', turn = $2 where id = $1", [next.id, turn]);
    bodies.push({ kind: 'sent', id: next.id, text: next.text, ...(next.points ? { points: next.points } : {}) });
  }
  bodies.push({ kind: 'turn.started', turn, model: '' }, { kind: 'turn.ended', turn, outcome: 'failed', model: '', tokens: NO_TOKENS, costUsd: 0, ms: 0, error: says }, { kind: 'state', state: 'failed' }, { kind: 'opening', on: null });
  await appendIn(tx, at.id, bodies);
  if (message !== undefined) await finishMessage(tx, message);
  await keep(tx, at, { held: null, turn: null });
}

/** A message of this conversation waits, or something of it ended: sends its host what comes next. Nothing for a conversation the hub runs. */
export async function advance(ctx: AppContext, conversationId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const at = await lock(tx, conversationId, ctx.config.SPROUT_HOSTED_PER_PERSON);
    if (at) await step(tx, at);
  });
  await tellAway(ctx, conversationId);
}

/** Stop was pressed: the turn under way on the host is interrupted. `unless` spares the turn that works on that message. */
export async function interruptHosted(ctx: AppContext, conversationId: string, unless?: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const at = await lock(tx, conversationId, ctx.config.SPROUT_HOSTED_PER_PERSON);
    if (!at || at.state !== 'open') return;
    const taken = await maybe<{ id: string }>(tx, `select q.id from sprout_queue q where q.conversation_id = $1 and ${RUNNING}`, [conversationId]);
    if (at.turn === null && !taken) return;
    if (unless !== undefined && taken?.id === unless) return;
    await put(tx, at, { do: 'interrupt', conversation: conversationId });
  });
}

/** The person answered what the agent on the host waits on: the answer goes to the host, and the conversation works on. One no question waits on changes nothing. */
export async function answerHosted(ctx: AppContext, conversationId: string, ask: string, answer: Answer): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const at = await lock(tx, conversationId, ctx.config.SPROUT_HOSTED_PER_PERSON);
    if (!at || at.state !== 'open' || at.turn === null) return;
    const body = await waitingAsk(tx, conversationId, ask);
    if (!body || body.kind === 'secret') return;
    const { answers, allow, note } = answer;
    await put(tx, at, { do: 'answer', conversation: conversationId, call: ask, answer: { ...(answers ? { answers } : {}), ...(allow !== undefined ? { allow } : {}), ...(note ? { note } : {}) } });
    await appendIn(tx, conversationId, [{ kind: 'ask.answered', ask, answer }, { kind: 'state', state: 'working' }]);
  });
}

/** Conversations their person is about to delete end on their hosts too: each open one is stopped there, and nothing else is sent for it. All of the person's when `ids` is absent. */
export async function endHosted(db: Db, owner: Owner, ids?: readonly string[]): Promise<void> {
  await db.transaction(async (tx) => {
    const rows = await tx.query<Pick<Hosted, 'id' | 'org_id' | 'user_id' | 'host' | 'state'>>(
      `select c.id, c.org_id, c.user_id, c.host, h.state from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
        where c.org_id = $1 and c.user_id = $2 and c.host is not null ${ids ? 'and c.id = any($3::text[])' : ''} order by c.id for update of h`,
      ids ? [owner.orgId, owner.userId, ids] : [owner.orgId, owner.userId],
    );
    for (const r of rows) {
      await tx.query('delete from sprout_host_commands where conversation_id = $1', [r.id]);
      if (r.state !== 'closed') await put(tx, r, { do: 'stop', conversation: r.id });
    }
  });
}

/** The host answered a command. An answer to one the hub no longer holds is a second answer to a command sent twice, and changes nothing. */
async function replied(ctx: AppContext, key: Line, r: Reply): Promise<void> {
  const row = /^hc_(\d+)$/.exec(r.re)?.[1];
  if (row === undefined) return;
  await ctx.db.transaction(async (tx) => {
    const sent = await maybe<{ conversation_id: string; command: Order }>(tx, `delete from sprout_host_commands where id = $1 and ${whose(key, 2)} returning conversation_id, command`, [row, ...whoseArgs(key)]);
    const at = sent ? await lock(tx, sent.conversation_id, ctx.config.SPROUT_HOSTED_PER_PERSON) : undefined;
    if (!sent || !at || !onLine(key, at)) return;
    const c = sent.command;
    if (c.do === 'start' || c.do === 'resume') {
      if (at.state !== 'opening') return;
      if (r.ok) {
        await keep(tx, at, { state: 'open', session: r.session ?? at.session, n: 0 });
        await appendIn(tx, at.id, [{ kind: 'opening', on: null }]);
        // The conversation's template is the agent that opened it: a later change of the machine's agent leaves it.
        if (key.userId === undefined) await tx.query('update sprout_conversation_rows c set template = s.agent from sprout_shared_hosts s where c.id = $1 and c.template is null and s.org_id = c.org_id', [at.id]);
        else await tx.query('update sprout_conversation_rows c set template = s.agent from sprout_hosts s where c.id = $1 and c.template is null and s.org_id = c.org_id and s.user_id = c.user_id and s.machine = c.host', [at.id]);
        if (at.waited !== null) {
          const template = (await maybe<{ template: string | null }>(tx, 'select template from sprout_conversation_rows where id = $1', [at.id]))?.template ?? null;
          ctx.metrics.sproutHostReady.record(Math.max(0, at.waited), startOf(key, template));
        }
        // Open there already, with events the hub never took: it asks for them.
        if ((r.at ?? 0) > 0) await put(tx, at, { do: 'stream', conversation: at.id, after: 0 });
        return step(tx, at);
      }
      if (c.do === 'resume' && r.why === 'no-session') {
        // The host let the session go: the conversation goes on in a new one, and says it knows nothing said before.
        await keep(tx, at, { state: 'closed', session: null, fresh: true });
        const text = (await maybe<{ text: string }>(tx, "select q.text from sprout_queue q where q.conversation_id = $1 and q.state in ('queued', 'taken') order by q.created_at limit 1", [at.id]))?.text ?? '';
        return open(tx, at, text);
      }
      await keep(tx, at, { state: 'closed' });
      await untime(tx, at);
      return fail(tx, at, r.says);
    }
    if (c.do === 'steer' && !r.ok) {
      // The turn ended first, or the host has no way to steer: the message waits for the next turn.
      await unsteer(tx, c.message);
      if (r.why === 'cannot' || r.why === 'bad-frame') {
        if (key.userId === undefined) await tx.query("update sprout_shared_hosts set cannot = array_append(cannot, 'steer') where org_id = $1 and not ('steer' = any(cannot))", [key.orgId]);
        else await tx.query("update sprout_hosts set cannot = array_append(cannot, 'steer') where org_id = $1 and user_id = $2 and machine = $3 and not ('steer' = any(cannot))", [key.orgId, key.userId, key.machine]);
      }
      return step(tx, at);
    }
    if (c.do === 'send' && !r.ok) {
      // A turn of the agent's own runs: the send goes again when that turn ends, which the host says after this answer.
      if (r.why === 'busy') return keep(tx, at, { held: c.turn });
      // The host closed the conversation: the send goes again once it is open.
      if (r.why === 'no-conversation') {
        await keep(tx, at, { held: c.turn, state: 'closed', turn: null });
        return step(tx, at);
      }
      await keep(tx, at, { held: c.turn });
      return fail(tx, at, r.says);
    }
    // The host let go of events the hub asked for again, or cannot send them again: the hub takes what comes next.
    if (c.do === 'stream' && (!r.ok || r.gap === true) && at.state === 'open') await keep(tx, at, { n: -1 });
    if (c.do === 'interrupt' && !r.ok) ctx.log.info('sprout.host.interrupt.refused', { conversationId: at.id, why: r.why });
    if (c.do === 'answer' && !r.ok) ctx.log.info('sprout.host.answer.refused', { conversationId: at.id, why: r.why });
  });
}

/** Events of one conversation, in the order the host sent them. One the hub took already is passed over; a gap asks the host for what was missed. */
async function happened(ctx: AppContext, key: Line, conversationId: string, frames: readonly EventFrame[]): Promise<void> {
  const ended: EndedTurn[] = [];
  await ctx.db.transaction(async (tx) => {
    ended.length = 0;
    const at = await lock(tx, conversationId, ctx.config.SPROUT_HOSTED_PER_PERSON);
    if (!at || !onLine(key, at)) return;
    let bodies: EventBody[] = [];
    const done: string[] = [];
    const flush = async (): Promise<void> => {
      await appendIn(tx, at.id, bodies);
      // The shared host runs no hooks of the person's: the hub counts its conversations' pulse itself. A person's own machine counts its own.
      if (key.userId === undefined) await pulseNow(ctx, { orgId: at.org_id, userId: at.user_id }, { conversation: at.id }, sproutEvents(bodies), tx);
      for (const turn of done.splice(0)) await tx.query("update sprout_queue set state = 'done' where conversation_id = $1 and turn = $2", [at.id, turn]);
      bodies = [];
    };
    let place = at.n;
    for (const f of frames) {
      // Events count only while the conversation is open: one that comes after the hub stopped it is of a session the hub let go.
      if (at.state !== 'open') break;
      if (place >= 0 && f.n <= place) continue;
      if (place >= 0 && f.n > place + 1) {
        if (!(await maybe(tx, "select 1 as asked from sprout_host_commands where conversation_id = $1 and command ->> 'do' = 'stream'", [at.id]))) await put(tx, at, { do: 'stream', conversation: at.id, after: place });
        break;
      }
      place = f.n;
      const e = f.event;
      if (e.kind === 'text' && at.waited !== null) {
        ctx.metrics.sproutHostFirstWord.record(Math.max(0, at.waited), startOf(key, at.template));
        await untime(tx, at);
      }
      switch (e.kind) {
        case 'turn.started':
          at.turn = e.turn;
          // A turn the agent began itself has no message of the person's: the conversation says it works.
          bodies.push({ kind: 'turn.started', turn: e.turn, model: e.model }, ...(e.message === '' ? [{ kind: 'state' as const, state: 'working' as const }] : []));
          break;
        case 'text':
        case 'thinking': {
          const last = bodies.at(-1);
          if (last && last.kind === e.kind && last.turn === e.turn && last.block === e.block) bodies[bodies.length - 1] = { ...last, delta: last.delta + e.delta };
          else bodies.push({ kind: e.kind, turn: e.turn, block: e.block, delta: e.delta });
          break;
        }
        case 'tool.started':
          bodies.push({ kind: 'tool.started', turn: e.turn, call: e.call, name: e.name, input: e.input, ...(e.parent !== undefined ? { parent: e.parent } : {}) });
          break;
        case 'tool.ended':
          bodies.push({ kind: 'tool.ended', call: e.call, output: e.output, error: e.error });
          break;
        case 'todos':
          bodies.push({ kind: 'todos', turn: e.turn, todos: e.todos });
          break;
        case 'asked':
          // The question shows as the card Sprout's own questions show as, and the person's answer goes back to the host.
          bodies.push({ kind: 'ask', ask: e.call, turn: e.turn, body: e.ask }, { kind: 'state', state: 'waiting' });
          break;
        case 'turn.ended':
          at.turn = null;
          done.push(e.turn);
          ended.push({ userId: at.user_id, conversationId: at.id, turn: e.turn });
          await untime(tx, at);
          // A turn on the shared host is kept: a person's spends the hub's model allowance, as a turn in the hub does, and a job's is its run's, which the Jobs room meters against its install's budget. One on a person's machine spends their own sign-in.
          if (key.userId === undefined) {
            const message = (await maybe<{ id: string }>(tx, 'select id from sprout_queue where conversation_id = $1 and turn = $2 and steered is null', [at.id, e.turn]))?.id;
            await recordTurn(tx, { orgId: at.org_id, userId: at.user_id, conversationId: at.id, model: e.model, outcome: e.outcome, tokens: e.tokens, costUsd: e.costUsd, ...(message ? { message } : {}) });
          }
          // A message the hub took still waits to go when a turn of the agent's own ends: the conversation works on.
          bodies.push({ kind: 'turn.ended', turn: e.turn, outcome: e.outcome, model: e.model, tokens: e.tokens, costUsd: e.costUsd, ms: e.ms, ...(e.error !== undefined ? { error: e.error } : {}) }, { kind: 'state', state: at.held !== null && at.held !== e.turn ? 'working' : e.outcome === 'failed' ? 'failed' : (await actsWaiting(tx, at.id)) > 0 ? 'waiting' : 'done' });
          await flush();
          await keep(tx, at, { n: place, turn: null });
          await step(tx, at);
          break;
        case 'steered':
          if (!e.taken) await unsteer(tx, e.message);
          break;
        case 'session.ended':
          await flush();
          await keep(tx, at, { state: 'closed', n: 0, turn: null });
          place = 0;
          await step(tx, at);
          break;
      }
    }
    await flush();
    if (at.state === 'open') await keep(tx, at, { n: place, turn: at.turn });
  });
  // What each ended turn rests on is kept once its end is: outside the host's transaction, so a slow resolve never holds the line.
  for (const t of ended) await keepTurnThings(ctx, t);
}

/**
 * A host's process started: it holds no conversation open, whatever the hub
 * thought, but those its hello says it holds. A turn that was under way
 * anywhere else there is lost and ends failed; a message whose send the old
 * process never took goes to the new one; and every command still on its
 * way to those was the old process's, so it goes. A conversation it holds
 * keeps its turn and its commands, which go to it again (GRF-1005).
 */
async function greeted(ctx: AppContext, key: Line, hello: Hello): Promise<void> {
  if (key.userId === undefined) {
    if (hello.person !== '') throw new HttpError(403, 'the shared host runs every person\'s conversations, and this one says it runs for one person');
  } else if (hello.person.toLowerCase() !== (await personOf(ctx.db, key.userId)).toLowerCase()) throw new HttpError(403, 'a host runs only for the person who signed it in, and this one says it runs for someone else');
  const { ids, kept } = await ctx.db.transaction(async (tx) => {
    const [cannot, can] = [[...(hello.cannot ?? [])], [...(hello.can ?? [])]];
    if (key.userId === undefined) await tx.query('insert into sprout_shared_hosts (org_id, agent, cannot, can) values ($1, $2, $3, $4) on conflict (org_id) do update set agent = excluded.agent, cannot = excluded.cannot, can = excluded.can', [key.orgId, hello.agent, cannot, can]);
    else await tx.query('update sprout_hosts set agent = $4, cannot = $5, can = $6 where org_id = $1 and user_id = $2 and machine = $3', [key.orgId, key.userId, key.machine, hello.agent, cannot, can]);
    const holds = [...(hello.holds ?? [])];
    const held = await tx.query<{ id: string }>(
      `select h.conversation_id as id from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
        where ${whose(key, 1, 'c')} and h.state <> 'closed' and c.id = any($3::text[])`,
      [...whoseArgs(key), holds],
    );
    const kept = held.map((r) => r.id);
    await tx.query(`delete from sprout_host_commands where ${whose(key, 1)} and not (conversation_id = any($3::text[]))`, [...whoseArgs(key), kept]);
    const rows = await tx.query<{ id: string }>(
      `select h.conversation_id as id from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
        where ${whose(key, 1, 'c')} and not (c.id = any($3::text[]))
          and (h.state <> 'closed' or h.turn is not null or exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken')))
        order by c.id for update of h`,
      [...whoseArgs(key), kept],
    );
    for (const { id } of rows) {
      const at = await lock(tx, id, ctx.config.SPROUT_HOSTED_PER_PERSON);
      if (!at) continue;
      const taken = await maybe<{ id: string; turn: string }>(tx, `select q.id, q.turn from sprout_queue q where q.conversation_id = $1 and ${RUNNING}`, [id]);
      if (at.turn !== null) {
        await tx.query("update sprout_queue set state = 'queued', turn = null where conversation_id = $1 and turn = $2 and state = 'taken' and steered is not null", [id, at.turn]);
        const mine = taken?.turn === at.turn;
        await appendIn(tx, id, [{ kind: 'turn.ended', turn: at.turn, outcome: 'failed', model: '', tokens: NO_TOKENS, costUsd: 0, ms: 0, error: key.userId === undefined ? 'The shared host started again before this turn ended.' : `The runner on ${key.machine} started again before this turn ended.` }, { kind: 'state', state: 'failed' }]);
        if (mine && taken) await finishMessage(tx, taken.id);
        await keep(tx, at, { state: 'closed', n: 0, turn: null, held: mine ? null : (taken?.turn ?? null) });
      } else await keep(tx, at, { state: 'closed', n: 0, held: taken?.turn ?? null });
    }
    return { ids: rows.map((r) => r.id), kept };
  });
  ctx.log.info('sprout.host.hello', { ...(key.userId === undefined ? { orgId: key.orgId } : { userId: key.userId }), machine: key.machine, agent: hello.agent, contract: hello.hello, ...(hello.hello === HOST_CONTRACT ? {} : { speaks: HOST_CONTRACT }), can: hello.can ?? [], conversations: ids.length, held: kept.length });
  for (const id of ids) await advance(ctx, id);
}

/** The machine's line carried something: it is here, and each conversation that said it waits on the machine says it no longer does. */
export async function hostHere(ctx: AppContext, key: Line): Promise<void> {
  if (key.userId === undefined) await ctx.db.query('insert into sprout_shared_hosts (org_id, seen_at) values ($1, now()) on conflict (org_id) do update set seen_at = now()', [key.orgId]);
  else await ctx.db.query('update sprout_hosts set seen_at = now() where org_id = $1 and user_id = $2 and machine = $3', [key.orgId, key.userId, key.machine]);
  const back = await ctx.db.query<{ id: string }>(
    `update sprout_hosted h set away = false from sprout_conversations c where c.id = h.conversation_id and ${whose(key, 1, 'c')} and h.away returning c.id`,
    whoseArgs(key),
  );
  for (const b of back) await append(ctx.db, b.id, [{ kind: 'host', machine: key.machine, waits: false }]);
}

/**
 * Says, on each conversation with work for a machine the hub has not heard
 * from, that it waits on the machine: once, until the machine is back. With
 * `only`, looks at that one conversation. Answers how many it told.
 */
export async function tellAway(ctx: AppContext, only?: string): Promise<number> {
  const rows = await ctx.db.query<{ id: string; machine: string }>(
    `update sprout_hosted h set away = true
       from sprout_conversations c
      where c.id = h.conversation_id and c.host is not null and not h.away ${only === undefined ? '' : 'and c.id = $2'}
        and (h.turn is not null or exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken')))
        and not exists (select 1 from sprout_hosts s where s.user_id = c.user_id and s.machine = c.host and s.seen_at >= now() - make_interval(secs => $1::double precision / 1000))
        and not exists (select 1 from sprout_shared_hosts g where c.host = '${SHARED_HOST}' and g.org_id = c.org_id and g.seen_at >= now() - make_interval(secs => $1::double precision / 1000))
      returning c.id, c.host as machine`,
    only === undefined ? [HOST_AWAY_MS] : [HOST_AWAY_MS, only],
  );
  for (const r of rows) await append(ctx.db, r.id, [{ kind: 'host', machine: r.machine, waits: true }]);
  return rows.length;
}

/** What a machine's line carried up: each line one frame of the contract, in the order the host wrote them. A line that is no frame is passed over. */
export async function hostSaid(ctx: AppContext, key: Line, lines: readonly string[]): Promise<void> {
  await hostHere(ctx, key);
  const frames = lines.flatMap((line) => {
    const f = parseFromHost(line);
    if (!f) ctx.log.warn('sprout.host.frame.unread', { ...(key.userId === undefined ? { orgId: key.orgId } : { userId: key.userId }), machine: key.machine, bytes: line.length });
    return f ? [f] : [];
  });
  for (let i = 0; i < frames.length; ) {
    const f = frames[i]!;
    if (isHello(f)) await greeted(ctx, key, f);
    else if (isReply(f)) await replied(ctx, key, f);
    if (!isEvent(f)) {
      i++;
      continue;
    }
    // The events of one conversation that came together are written together.
    let j = i;
    const run: EventFrame[] = [];
    for (; j < frames.length; j++) {
      const g = frames[j]!;
      if (!isEvent(g) || g.conversation !== f.conversation) break;
      run.push(g);
    }
    await happened(ctx, key, f.conversation, run);
    i = j;
  }
  if (key.userId === undefined) await letIn(ctx, key.orgId);
}

/** Each conversation that waited for a place on the shared host tries again, oldest first: one of its person's may have gone quiet. */
async function letIn(ctx: AppContext, orgId: string): Promise<void> {
  const waiting = await ctx.db.query<{ id: string }>(
    `select c.id from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
       join lateral (select min(q.created_at) as since from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken') and q.told_at is not null) w on w.since is not null
      where c.org_id = $1 and c.host = '${SHARED_HOST}' and h.state = 'closed' and h.turn is null
      order by w.since limit 50`,
    [orgId],
  );
  for (const { id } of waiting) await advance(ctx, id);
}

/** The commands on their way to a machine after one, oldest first, each as the frame its line carries. */
export async function commandsAfter(db: Db, key: Line, after: number): Promise<{ readonly row: number; readonly frame: string }[]> {
  const rows = await db.query<{ id: string | number; command: Order }>(`select id, command from sprout_host_commands where ${whose(key, 1)} and id > $3 order by id limit 500`, [...whoseArgs(key), after]);
  return rows.map((r) => ({ row: Number(r.id), frame: JSON.stringify({ ...r.command, id: commandId(r.id) }) }));
}
