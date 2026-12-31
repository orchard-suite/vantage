/**
 * A conversation that runs on a host (ORC-0077). The hub keeps its words, its person, and the
 * line of messages that wait; the host runs the agent and speaks the host contract
 * (`docs/host-contract.md`). This is the hub's side of that contract: it opens the conversation on
 * its host, hands it one message at a time, and writes what the host says happened into the
 * conversation, as the hub's own engine writes a turn it runs itself.
 *
 * Nothing here holds state in memory. Where a conversation stands on its host is one row
 * (`sprout_hosted`), every step locks it, and a command to the host is a row
 * (`sprout_host_commands`) that stays until the host answers it. So any copy of the hub takes any
 * frame, and a line to a machine that drops, or a machine that sleeps, loses nothing: the commands
 * wait, and the host sends again what the hub missed.
 */
import { pulseNow, sproutEvents } from '../day/pulse.ts';
import { HOST_CONTRACT, isEvent, isHello, isNamed, isReply, isRoom, frameFromHost, type EventFrame, type Hello, type Reply, type ResumeFrom } from '@vantage/host/contract';
import type { AppContext } from '../context.ts';
import { keepable, maybe, type Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import type { Answer, EventBody } from './contract.ts';
import { canAt, cannotAt, holdsAt, personOf, SHARED_HOST, type Line } from './hosts.ts';
import { onLine, startOf, whose, whoseArgs, type Order } from './hosted-line.ts';
import { actsWaiting } from './act-store.ts';
import { hasSecret } from '../secrets.ts';
import { keepRoom } from './room/keep.ts';
import { appendIn, enqueue, finishMessage, RUNNING, waitingAsk, type Owner } from './store.ts';
import { answerWords, askOfCall, closedAsk } from './hosted-asks.ts';
import { isChatNews } from '../tracking/wake-words.ts';
import { HANDED, handed, handedOf, type Handed } from './hosted-words.ts';
import { firstTitle, nameOn, takeName } from './hosted-names.ts';
import { ENDED } from './takeover.ts';
import { recordHostedTurn, recordLostTurn, settleHostedTurn, type HostedEnd } from './hosted-turn.ts';
import { noteSkillUse } from './skills/uses.ts';
import { bodyOf, onlyShows } from './hosted-events.ts';
import { hostHere, tellAway } from './hosted-away.ts';
import { full, tellFull } from './hosted-full.ts';
import { keepPeak } from './watch/peaks.ts';
import { sessionStart } from './rewind.ts';
import { machineStack } from './opening-stack.ts';
import { goesOn } from './resume.ts';
import { lanesOf } from './hosted-lanes.ts';
import { recallBefore } from './hosted-recall.ts';
import { calledIn } from './persona-follow.ts';
import { keep, lock, put, type Hosted } from './hosted-row.ts';
import { addWords, endWords } from './hosted-marks.ts';
import { pickModel } from './model-pick.ts';
import { runRepository } from './run-repository.ts';
import { claimStarted } from '../tracking/liveness.ts';
import { rest } from '../tracking/rest.ts';
import { putAway } from './put-away.ts';
import { servedBy } from '../proving/org.ts';
import { NO_TOKENS, owedBy } from './hosted-lost.ts';
import { wakeCut } from './hosted-cut.ts';
import { heardNothing, noteContext } from './hosted-where.ts';
import { takeMade } from './made.ts';
import { noteSaved } from '../files/saved.ts';
import { keepPushed, readAfter, type Pushed } from './hosted-pushed.ts';

interface Waiting extends Handed {
  readonly fresh: boolean;
  readonly scheduled: boolean;
  /** The turn it was steered into before, which let it go unread: the conversation shows it already. */
  readonly steered: string | null;
}

/** A message as its conversation shows it once its turn takes it: the words, what a door handed in with them, and whether the hub wrote it. */
const sentOf = (m: Waiting) => ({ kind: 'sent' as const, id: m.id, text: m.text, ...(m.points ? { points: m.points } : {}), ...(m.scheduled ? { hub: true as const } : {}), ...(m.news ? { news: m.news } : {}) });

const QUEUED = `select ${HANDED}, q.fresh, q.scheduled, q.steered from sprout_queue q where q.conversation_id = $1 and q.state = 'queued' order by q.ahead nulls last, q.created_at limit 1 for update of q`;

/** What the hub puts on a command it sends: the context the words and the limits need. */
interface Sending {
  readonly ctx: AppContext;
  readonly tx: Db;
}

/** A message as the conversation's host is handed it (hosted-words.ts): the first of a session new to the conversation carries what was said before. */
async function handedTo(o: Sending, at: Hosted, m: Handed): ReturnType<typeof handed> {
  const fresh = at.recall;
  const past = fresh ? await recallBefore(o.tx, at.id, m.id, await calledIn({ ...o.ctx, db: o.tx }, at)) : undefined;
  if (fresh) {
    await keep(o.tx, at, { recall: false });
    await heardNothing(o.tx, at);
  }
  return handed(o.ctx, o.tx, at, m, at.host === SHARED_HOST, past, fresh);
}

/** What a conversation on its person's machine runs on, by the hub's own order (model-pick.ts), so work the hub sends there runs on the model the hub means and not on the machine's default, and the words it reads where they are not the machine's own (opening-stack.ts). The shared host reads its own back (shared-back.ts). */
async function onMachine({ ctx, tx }: Sending, at: Hosted): Promise<{ readonly model?: string; readonly effort?: string; readonly stack?: string }> {
  const [{ model, effort }, stack] = [await pickModel({ db: tx }, { orgId: at.org_id, userId: at.user_id }, { pick: at.model, effort: at.effort }), (await canAt(tx, { orgId: at.org_id, userId: at.user_id }, at.host)).includes('stack') ? await machineStack(ctx, tx, at) : undefined];
  return { ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(stack ? { stack } : {}) };
}

/** Opens the conversation on its host: in the session the host kept, or a new one (always, `anew`), and says it opens there until the host says it is open, not that its agent works. One its person has no place for waits, closed, until one of theirs goes quiet. */
async function open(o: Sending, at: Hosted, first: Parameters<typeof firstTitle>[0], anew = false): Promise<'start' | 'resume' | undefined> {
  const { tx } = o;
  if (await full(tx, at)) {
    await tellFull(tx, at);
    return undefined;
  }
  const person = await personOf(tx, at.user_id);
  const called = nameOn(at, first);
  // The shared host runs each conversation on the template it was started on; a machine runs the one agent it has.
  const repository = await runRepository(o.ctx, tx, at.id);
  const on = { ...(at.host === SHARED_HOST ? (at.template ? { template: at.template } : {}) : await onMachine(o, at)), ...(repository ? { repository } : {}) };
  const from = anew ? undefined : await resumeFrom(tx, at);
  // Gone back to before the first message: the session that follows knows nothing said.
  if (from && from.at === null && !from.fork) await keep(tx, at, { session: null });
  const session = from?.fork ? from.session : at.session;
  const goesOn = from && (from.at !== null || from.fork) ? { from: { at: from.at, ...(from.fork ? { fork: from.fork } : {}) } } : {};
  await put(tx, at, session !== null ? { do: 'resume', conversation: at.id, person, ...called, session, ...on, ...goesOn } : { do: 'start', conversation: at.id, person, ...called, ...on });
  await keep(tx, at, { state: 'opening', n: 0 });
  await appendIn(tx, at.id, [{ kind: 'opening', on: at.host }]);
  // The start is timed from the person's ask that waits for it, kept through a resume that becomes a start.
  await tx.query("update sprout_hosted set asked_at = coalesce(asked_at, (select min(q.created_at) from sprout_queue q where q.conversation_id = $1 and q.state in ('queued', 'taken')), now()) where conversation_id = $1", [at.id]);
  return session !== null ? 'resume' : 'start';
}

/**
 * Where the next session goes on from, when the person went back or forked
 * since its last turn began (rewind.ts): a point of the conversation's own
 * session, or of the one it was forked from. The hub keeps each point and
 * never reads it: it is the host's.
 */
async function resumeFrom(tx: Db, at: Hosted): Promise<(ResumeFrom & { readonly session: string | null }) | undefined> {
  const start = await sessionStart(tx, at.id);
  if (!start) return undefined;
  if (!start.fork) return { at: start.point, session: at.session };
  const source = await maybe<{ id: string; session: string | null }>(tx, 'select c.forked_from as id, h.session from sprout_conversations c left join sprout_hosted h on h.conversation_id = c.forked_from where c.id = $1', [at.id]);
  if (!source?.id || !source.session) return undefined;
  return { at: start.point, fork: source.id, session: source.session };
}

/** The start is timed no more: it reached the agent's first word, or never will. */
async function untime(tx: Db, at: Hosted): Promise<void> {
  if (at.waited === null) return;
  at.waited = null;
  await tx.query('update sprout_hosted set asked_at = null where conversation_id = $1', [at.id]);
}

/** Whether the conversation's host takes a steer: its hello never said it cannot, and it never refused one as a verb it lacks. */
async function steers(tx: Db, at: Hosted): Promise<boolean> {
  return !(await cannotAt(tx, at)).includes('steer');
}

/**
 * A message of the person's waits while a turn runs: it goes into that
 * turn, the agent's own or one the hub sent, as an instruction the agent
 * reads between its steps, as on their own machine (ORC-0077 point 12).
 * So does one from another of the person's chats (chat-send.ts), so work
 * under way hears it in time. Any other the hub scheduled, one that begins again, and one the agent let go
 * unread wait for the next turn.
 */
async function steer(o: Sending, at: Hosted, turn: string): Promise<void> {
  const { tx } = o;
  if (at.state !== 'open' || at.held !== null || !(await steers(tx, at))) return;
  const next = await maybe<Waiting>(tx, QUEUED, [at.id]);
  if (!next || (next.scheduled && !isChatNews(next.news)) || next.fresh || next.resumes || next.steered !== null) return;
  const from = await goesOn(tx, at.id, next);
  await tx.query("update sprout_queue set state = 'taken', turn = $2, steered = $2 where id = $1", [next.id, turn]);
  await appendIn(tx, at.id, [sentOf(next)]);
  await put(tx, at, { do: 'steer', conversation: at.id, turn, message: next.id, words: (await handedTo(o, at, { ...next, resumes: from })).words });
}

/** A steer the agent never read waits again, for the next turn. */
async function unsteer(tx: Db, message: string): Promise<void> {
  await tx.query("update sprout_queue set state = 'queued', turn = null where id = $1 and state = 'taken' and steered is not null", [message]);
}

/** Sends the host what comes next: the oldest message that waits, into a turn when nothing of the conversation runs there, else into the turn that runs. */
async function step(o: Sending, at: Hosted): Promise<void> {
  const { tx } = o;
  if (at.turn !== null) return steer(o, at, at.turn);
  if (at.state === 'opening') return;
  if (at.held !== null) {
    // A turn the hub took a message into, whose send the host has yet to take.
    const m = await handedOf(tx, at.id, at.held);
    const turn = at.held;
    if (m && at.state === 'closed') {
      await open(o, at, m);
      return;
    }
    await keep(tx, at, { held: null });
    if (m) return put(tx, at, { do: 'send', conversation: at.id, turn, message: m.id, ...(await handedTo(o, at, m)) });
  }
  if (await maybe(tx, `select 1 as runs from sprout_queue q where q.conversation_id = $1 and ${RUNNING}`, [at.id])) return;
  const next = await maybe<Waiting>(tx, QUEUED, [at.id]);
  if (!next) return;
  if (next.fresh && at.session !== null) {
    // The person began again: the session ends, and this message opens one that knows nothing said before.
    if (at.state === 'open') await put(tx, at, { do: 'stop', conversation: at.id });
    await keep(tx, at, { state: 'closed', session: null });
  } else if (at.state === 'open' && (await sessionStart(tx, at.id, true))) {
    // The person went back since the last turn: the open session ends, and the next goes on from the point gone back to.
    await put(tx, at, { do: 'stop', conversation: at.id });
    await keep(tx, at, { state: 'closed' });
  }
  if (at.state === 'closed') {
    // The shared host takes a conversation's commands in the order they come (docs/host-contract.md): the message goes right behind its open, not a round trip later.
    const opened = await open(o, at, next);
    if (opened === undefined || at.host !== SHARED_HOST) return;
    if (opened === 'start') await keep(tx, at, { recall: true });
  }
  const turn = `trn_${randomId()}`;
  // Told to keep going, it goes on with the turn a limit cut short; read before the message is said, which ends that wait.
  const from = await goesOn(tx, at.id, next);
  await tx.query("update sprout_queue set state = 'taken', turn = $2 where id = $1", [next.id, turn]);
  await appendIn(tx, at.id, [
    ...(next.steered !== null ? [] : [{ ...sentOf(next), ...(next.fresh ? { fresh: true as const } : {}), ...(next.page ? { page: next.page } : {}), ...(next.resumes ? { resumes: next.resumes } : {}), ...(next.attachments?.length ? { attachments: next.attachments } : {}) }]),
    ...(at.title ? [] : [{ kind: 'titled' as const, title: firstTitle(next) }]),
    { kind: 'state', state: 'working' },
  ]);
  await put(tx, at, { do: 'send', conversation: at.id, turn, message: next.id, ...(await handedTo(o, at, { ...next, resumes: from })) });
}

/** The conversation does not open: the message that waited is shown, and its turn ends failed with why, or stopped where its person stopped it. */
async function fail(tx: Db, at: Hosted, says?: string): Promise<void> {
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
    bodies.push(sentOf(next));
  }
  bodies.push({ kind: 'turn.started', turn, model: '' }, { kind: 'turn.ended', turn, ...(says === undefined ? { outcome: 'stopped' } : { outcome: 'failed', error: says }), model: '', tokens: NO_TOKENS, costUsd: 0, ms: 0 }, { kind: 'state', state: says === undefined ? 'done' : 'failed' }, { kind: 'opening', on: null });
  if (says !== undefined) await recordLostTurn(tx, at, turn, says, at.host === SHARED_HOST);
  await appendIn(tx, at.id, bodies);
  if (message !== undefined) await finishMessage(tx, message);
  await keep(tx, at, { held: null, turn: null });
}

/** A message of this conversation waits, or something of it ended: sends its host what comes next. Nothing for a conversation the hub runs. */
export async function advance(ctx: AppContext, conversationId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const at = await lock(tx, conversationId, ctx.config.SPROUT_HOSTED_PER_PERSON);
    if (at) await step({ ctx, tx }, at);
  });
  await tellAway(ctx, conversationId);
}

/** Stop was pressed: the turn under way on the host is interrupted, and a conversation still opening there is opened no more. `unless` spares the turn that works on that message. */
export async function interruptHosted(ctx: AppContext, conversationId: string, unless?: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const at = await lock(tx, conversationId, ctx.config.SPROUT_HOSTED_PER_PERSON);
    if (!at || at.state === 'closed') return;
    const taken = await maybe<{ id: string; turn: string }>(tx, `select q.id, q.turn from sprout_queue q where q.conversation_id = $1 and ${RUNNING}`, [conversationId]);
    if (at.state === 'opening') {
      // Its host may never answer the open, so nothing waits on it: the message it opened for ends here, and the next opens it again.
      if (unless !== undefined && (taken ?? (await maybe<{ id: string }>(tx, QUEUED, [conversationId])))?.id === unless) return;
      await tx.query('delete from sprout_host_commands where conversation_id = $1', [conversationId]);
      await put(tx, at, { do: 'stop', conversation: conversationId });
      await keep(tx, at, { state: 'closed', held: taken?.turn ?? null });
      await untime(tx, at);
      await fail(tx, at);
      return step({ ctx, tx }, at);
    }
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
    const waits = await waitingAsk(tx, conversationId, ask);
    if (!waits) return;
    const { answers, allow, saved, note } = answer;
    // A host that cannot take an answer takes it as the next message once its question's turn is stopped (hosted-asks.ts); a secret's answer says only whether it was stored.
    if ((await cannotAt(tx, at)).includes('answer')) await enqueue(tx, conversationId, answerWords(waits, answer)).then(() => put(tx, at, { do: 'interrupt', conversation: conversationId }));
    else await put(tx, at, { do: 'answer', conversation: conversationId, call: ask, answer: { ...(answers ? { answers } : {}), ...(allow !== undefined ? { allow } : {}), ...(saved !== undefined ? { saved } : {}), ...(note ? { note } : {}) } });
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
        // A send that went behind the open was handed what was said before already.
        const behind = await maybe(tx, "select 1 as sent from sprout_host_commands where conversation_id = $1 and command ->> 'do' = 'send'", [at.id]);
        await keep(tx, at, { state: 'open', session: r.session ?? at.session, n: 0, ...(c.do === 'start' && !behind ? { recall: true } : {}) });
        await appendIn(tx, at.id, [{ kind: 'opening', on: null }]);
        // The conversation's template is the agent that opened it: a later change of the machine's agent leaves it.
        if (key.userId === undefined) await tx.query('update sprout_conversation_rows c set template = s.agent from sprout_shared_hosts s where c.id = $1 and c.template is null and s.org_id = $2', [at.id, key.orgId]);
        else await tx.query('update sprout_conversation_rows c set template = s.agent from sprout_hosts s where c.id = $1 and c.template is null and s.org_id = c.org_id and s.user_id = c.user_id and s.machine = c.host', [at.id]);
        if (at.waited !== null) {
          const template = (await maybe<{ template: string | null }>(tx, 'select template from sprout_conversation_rows where id = $1', [at.id]))?.template ?? null;
          ctx.metrics.sproutHostReady.record(Math.max(0, at.waited), startOf(key, template));
        }
        // Open there already, with events the hub never took: it asks for them.
        if ((r.at ?? 0) > 0) await put(tx, at, { do: 'stream', conversation: at.id, after: 0 });
        return step({ ctx, tx }, at);
      }
      if (c.do === 'resume' && r.why === 'no-session') {
        // The host let the session go, its own or the one it was to fork: the conversation goes on in a new one, told what was said before.
        await keep(tx, at, { state: 'closed', session: null });
        await open({ ctx, tx }, at, (await maybe<Handed>(tx, `select ${HANDED} from sprout_queue q where q.conversation_id = $1 and q.state in ('queued', 'taken') order by q.created_at limit 1`, [at.id])) ?? { text: '', points: null, attachments: null }, true);
        return;
      }
      await keep(tx, at, { state: 'closed' });
      await untime(tx, at);
      // A message sent behind the open fails with it.
      const behind = at.held === null ? await maybe<{ turn: string }>(tx, `select q.turn from sprout_queue q where q.conversation_id = $1 and ${RUNNING}`, [at.id]) : undefined;
      if (behind) await keep(tx, at, { held: behind.turn });
      return fail(tx, at, r.says);
    }
    if (c.do === 'steer' && !r.ok) {
      // The turn ended first, or the host has no way to steer: the message waits for the next turn.
      await unsteer(tx, c.message);
      if (r.why === 'cannot' || r.why === 'bad-frame') {
        if (key.userId === undefined) await tx.query("update sprout_shared_hosts set cannot = array_append(cannot, 'steer') where org_id = $1 and not ('steer' = any(cannot))", [key.orgId]);
        else await tx.query("update sprout_hosts set cannot = array_append(cannot, 'steer') where org_id = $1 and user_id = $2 and machine = $3 and not ('steer' = any(cannot))", [key.orgId, key.userId, key.machine]);
      }
      return step({ ctx, tx }, at);
    }
    if (c.do === 'send' && !r.ok) {
      // A turn of the agent's own runs: the send goes again when that turn ends, which the host says after this answer.
      if (r.why === 'busy') return keep(tx, at, { held: c.turn });
      // The host closed the conversation: the send goes again once it is open.
      if (r.why === 'no-conversation') {
        // Sent behind an open the hub made again: it goes once that one is open.
        if (at.state === 'opening') return keep(tx, at, { held: c.turn });
        await keep(tx, at, { held: c.turn, state: 'closed', turn: null });
        return step({ ctx, tx }, at);
      }
      await keep(tx, at, { held: c.turn });
      return fail(tx, at, r.says);
    }
    // The host let go of events the hub asked for again, or cannot send them again: the hub takes what comes next.
    if (c.do === 'stream' && (!r.ok || r.gap === true) && at.state === 'open') await keep(tx, at, { n: -1 });
    // It keeps the conversation in view still: the next look says so again.
    if (c.do === 'settle' && !r.ok) await keep(tx, at, { in_view: true });
    if (c.do === 'interrupt' && !r.ok) ctx.log.info('sprout.host.interrupt.refused', { conversationId: at.id, why: r.why });
    if (c.do === 'answer' && !r.ok) ctx.log.info('sprout.host.answer.refused', { conversationId: at.id, why: r.why });
  });
  if (r.ok && r.session) await claimStarted(ctx, key.orgId, r.session);
}

/** Events of one conversation, in the order the host sent them. One the hub took already is passed over; a gap asks the host for what was missed. */
async function happened(ctx: AppContext, key: Line, conversationId: string, frames: readonly EventFrame[]): Promise<void> {
  const ended: HostedEnd[] = [];
  const pushed: Pushed[] = [];
  let began: string | undefined;
  let rests: { readonly why?: string } | undefined;
  const calls: { readonly conv: { readonly id: string; readonly org_id: string; readonly user_id: string }; readonly e: EventBody }[] = [];
  await ctx.db.transaction(async (tx) => {
    ended.length = calls.length = pushed.length = 0;
    began = rests = undefined;
    const at = await lock(tx, conversationId, ctx.config.SPROUT_HOSTED_PER_PERSON);
    if (!at || !onLine(key, at)) return;
    const o: Sending = { ctx, tx };
    let bodies: EventBody[] = [];
    const done: string[] = [];
    const flush = async (): Promise<void> => {
      await appendIn(tx, at.id, bodies);
      for (const e of bodies) if (e.kind === 'tool.started') calls.push({ conv: at, e });
      // The shared host runs no hooks of the person's: the hub counts its conversations' pulse itself. A person's own machine counts its own.
      if (key.userId === undefined) await pulseNow(ctx, { orgId: at.org_id, userId: at.user_id }, { conversation: at.id }, sproutEvents(bodies), tx);
      for (const turn of done.splice(0)) await tx.query("update sprout_queue set state = 'done' where conversation_id = $1 and turn = $2", [at.id, turn]);
      bodies = [];
    };
    let place = at.n;
    const open = at.marks;
    let relays: boolean | undefined;
    for (const f of frames) {
      // Events count only while the conversation is open: one that comes after the hub stopped it is of a session the hub let go.
      if (at.state !== 'open') break;
      if (place >= 0 && f.n <= place) continue;
      // A gap, or pieces merged into one frame that begin among those the hub took, ask the host for what follows.
      if (place >= 0 && (f.from ?? f.n) !== place + 1) {
        if (!(await maybe(tx, "select 1 as asked from sprout_host_commands where conversation_id = $1 and command ->> 'do' = 'stream'", [at.id]))) await put(tx, at, { do: 'stream', conversation: at.id, after: place });
        break;
      }
      place = f.n;
      // A session that is gone ends what it left without an end first.
      const gone = f.event.kind === 'session.ended' ? f.event : undefined;
      for (const e of gone ? [...(await owedBy(tx, at, gone)), gone] : [f.event]) {
        // An event this hub does not know keeps its place, and shows nothing.
        if (e.kind === 'passed') continue;
        endWords(bodies, at, e);
        if (e.kind === 'text' && at.waited !== null) {
          ctx.metrics.sproutHostFirstWord.record(Math.max(0, at.waited), startOf(key, at.template));
          await untime(tx, at);
        }
        if (onlyShows(e)) {
          // What the hub noted it wrote while the step ran is the step's, however its answer came back (made.ts).
          const made = e.kind === 'tool.ended' ? [...(await takeMade(tx, at.id)), ...(await noteSaved(ctx, tx, at, e, (call) => bodies.flatMap((b) => (b.kind === 'tool.started' && b.call === call ? [b.name] : []))[0]))] : [];
          bodies.push(bodyOf(at.id, e, made));
          if (key.userId === undefined) await noteContext(tx, at, e, flush);
          if (e.kind === 'limits' && e.used !== undefined) await keepPeak(tx, at.org_id, 'model-limit', Math.round(e.used * 100));
          // A host that cannot relay a question leaves it in its own window: its card is drawn from the call, and closes when the call ends (hosted-asks.ts).
          const asks = askOfCall(e);
          if ((asks.length || e.kind === 'tool.ended') && !(relays ??= !(await cannotAt(tx, at)).includes('answer'))) bodies.push(...asks, ...(await closedAsk(tx, at.id, e, bodies)));
          continue;
        }
        switch (e.kind) {
          case 'turn.started':
            await takeMade(tx, at.id);
            at.turn = e.turn;
            began = at.session ?? undefined;
            rests = undefined;
            // A turn the agent began itself has no message of the person's: the conversation says it works.
            bodies.push({ kind: 'turn.started', turn: e.turn, model: e.model }, ...(e.message === '' ? [{ kind: 'state' as const, state: 'working' as const }] : []));
            break;
          case 'text':
            addWords(bodies, at, e);
            break;
          case 'thinking': {
            const last = bodies.at(-1);
            if (last && last.kind === e.kind && last.turn === e.turn && last.block === e.block) bodies[bodies.length - 1] = { ...last, delta: last.delta + e.delta };
            else bodies.push({ kind: e.kind, turn: e.turn, block: e.block, delta: e.delta });
            break;
          }
          case 'asked':
            // The question shows as the card Sprout's own questions show as, and the person's answer goes back to the host; a secret's card says whether it replaces one stored under its name.
            bodies.push({ kind: 'ask', ask: e.call, turn: e.turn, body: e.ask.kind === 'secret' ? { ...e.ask, replaces: await hasSecret(tx, at.org_id, e.ask.name) } : e.ask }, { kind: 'state', state: 'waiting' });
            break;
          case 'turn.ended':
            // What the turn did is kept first: its end is counted from it.
            await flush();
            at.turn = null;
            done.push(e.turn);
            // Its builder rests, unless work it left goes on, its host cannot say so, or its person stopped the turn to speak: its session's end says so then.
            if (!e.running && e.outcome !== 'stopped' && (await holdsAt(tx, at))) rests = e.outcome === 'failed' && e.error ? { why: e.error } : {};
            await untime(tx, at);
            {
              // A chat's turn counts on its person's allowance wherever it ran, a builder's on what agents may spend, and a job's is its run's, which the Jobs room meters against its install's budget.
              const end = await recordHostedTurn(ctx, tx, at, e, key.userId === undefined);
              ended.push(end);
              // A limit cut its builder's turn, which no person did: it rests, and its item says which limit. One that spent the budget its person gave it says nothing here: the check asks them whether it goes on.
              if (end.limit && !e.running && (await holdsAt(tx, at))) rests = end.limit === 'budget' ? {} : { why: `Its turn ${ENDED[end.limit]}` };
              // A message the hub took still waits to go when a turn of the agent's own ends: the conversation works on.
              bodies.push(
                { kind: 'turn.ended', turn: e.turn, outcome: e.outcome, model: e.model, tokens: e.tokens, costUsd: e.costUsd, ms: e.ms, ...(e.error !== undefined ? { error: e.error } : {}), ...(end.limit ? { limit: end.limit } : {}), ...(end.resetsAt ? { resetsAt: end.resetsAt } : {}), ...(e.resumable ? { resumable: true as const } : {}), ...(e.point ? { point: e.point } : {}) },
                { kind: 'state', state: at.held !== null && at.held !== e.turn ? 'working' : e.outcome === 'failed' ? 'failed' : (await actsWaiting(tx, at.id)) > 0 ? 'waiting' : 'done' },
              );
            }
            await flush();
            await keep(tx, at, { n: place, turn: null });
            if (!gone) await step(o, at);
            break;
          case 'pushed':
            // A person's machine reports its own commits, through the plugin's hooks.
            if (key.userId === undefined) pushed.push(await keepPushed(tx, at, e));
            break;
          case 'steered':
            if (!e.taken) await unsteer(tx, e.message);
            break;
          case 'session.ended':
            await flush();
            await keep(tx, at, { state: 'closed', n: 0, turn: null });
            if (e.why !== 'stopped') await wakeCut(tx, at);
            place = 0;
            rests = e.error ? { why: e.error } : (rests ?? {});
            await step(o, at);
            break;
        }
      }
    }
    await flush();
    if (at.state === 'open') await keep(tx, at, { n: place, turn: at.turn });
    if (at.marks !== open) await keep(tx, at, { marks: at.marks });
  });
  // What each ended turn keeps is kept once its end is: outside the host's transaction, so a slow resolve never holds the line. So is each skill a call used.
  for (const c of calls) noteSkillUse(ctx, c.conv, c.e);
  for (const t of ended) await settleHostedTurn(ctx, t);
  // Its item follows its builder: held while a turn runs, let go of when it rests.
  if (began !== undefined) await claimStarted(ctx, key.orgId, began);
  await readAfter(ctx, conversationId, pushed);
  // Its item may have closed, asked, or begun to wait while the turn still ran, so the hub looks whether it is through with it here too.
  if (rests) await rest(ctx, conversationId, rests.why).then(() => putAway(ctx, key.orgId, { conversation: conversationId }));
}

/**
 * A host's process started: it holds no conversation open, whatever the hub
 * thought, but those its hello says it holds. A turn that was under way
 * anywhere else there is lost and ends failed; a message whose send the old
 * process never took goes to the new one; and every command still on its
 * way to those was the old process's, so it goes, but that the hub is
 * through with one, or what one is called, which any process of the host takes. A conversation it holds
 * keeps its turn, the work left running in it, and its commands, which go to it again (GRF-1005), and the
 * hub asks for what was said there since. One it holds that the hub let go of meanwhile is stopped.
 */
async function greeted(ctx: AppContext, key: Line, hello: Hello): Promise<void> {
  if (key.userId === undefined) {
    if (hello.person !== '') throw new HttpError(403, 'the shared host runs every person\'s conversations, and this one says it runs for one person');
  } else if (hello.person.toLowerCase() !== (await personOf(ctx.db, key.userId)).toLowerCase()) throw new HttpError(403, 'a host runs only for the person who signed it in, and this one says it runs for someone else');
  const { ids, kept } = await ctx.db.transaction(async (tx) => {
    const [cannot, can] = [[...(hello.cannot ?? [])], [...(hello.can ?? [])]];
    if (key.userId === undefined) await tx.query('insert into sprout_shared_hosts (org_id, agent, cannot, can) values ($1, $2, $3, $4) on conflict (org_id) do update set agent = excluded.agent, cannot = excluded.cannot, can = excluded.can', [key.orgId, hello.agent, cannot, can]);
    else await tx.query('update sprout_hosts set agent = $4, cannot = $5, can = $6, behind = null where org_id = $1 and user_id = $2 and machine = $3', [key.orgId, key.userId, key.machine, hello.agent, cannot, can]);
    const holds = [...(hello.holds ?? [])];
    const held = await tx.query<{ id: string }>(
      `select h.conversation_id as id from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
        where ${whose(key, 1, 'c')} and h.state <> 'closed' and c.id = any($3::text[])`,
      [...whoseArgs(key), holds],
    );
    const kept = held.map((r) => r.id);
    const olds = (at: number): string => `command ->> 'do' not in ('settle', 'rename') and not (command ->> 'do' = 'stop' and conversation_id = any($${at}::text[]))`;
    await tx.query(`delete from sprout_host_commands where ${whose(key, 1)} and not (conversation_id = any($3::text[])) and ${olds(4)}`, [...whoseArgs(key), kept, holds]);
    const rows = await tx.query<{ id: string }>(
      `select h.conversation_id as id from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
        where ${whose(key, 1, 'c')} and not (c.id = any($3::text[]))
          and (h.state <> 'closed' or h.turn is not null or exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken')))
        order by c.id for update of h`,
      [...whoseArgs(key), kept],
    );
    // A message sent since the first delete queued a start of its own; with the rows held, none can come after this one.
    await tx.query(`delete from sprout_host_commands where conversation_id = any($1::text[]) and ${olds(2)}`, [rows.map((r) => r.id), holds]);
    const asked = (what: string): string => `exists (select 1 from sprout_host_commands q where q.conversation_id = c.id and q.command ->> 'do' = '${what}')`;
    const through = await tx.query<Pick<Hosted, 'id' | 'org_id' | 'user_id' | 'host'>>(`select c.id, c.org_id, c.user_id, c.host from sprout_conversation_rows c where ${whose(key, 1, 'c')} and c.id = any($3::text[]) and not (c.id = any($4::text[])) and not ${asked('stop')}`, [...whoseArgs(key), holds, kept]);
    for (const c of through) await put(tx, c, { do: 'stop', conversation: c.id });
    const behind = await tx.query<Pick<Hosted, 'id' | 'org_id' | 'user_id' | 'host' | 'n'>>(`select c.id, c.org_id, c.user_id, c.host, h.n from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id where c.id = any($1::text[]) and h.state = 'open' and h.n >= 0 and not ${asked('stream')}`, [kept]);
    for (const c of behind) await put(tx, c, { do: 'stream', conversation: c.id, after: c.n });
    for (const { id } of rows) {
      const at = await lock(tx, id, ctx.config.SPROUT_HOSTED_PER_PERSON);
      if (!at) continue;
      const taken = await maybe<{ id: string; turn: string }>(tx, `select q.id, q.turn from sprout_queue q where q.conversation_id = $1 and ${RUNNING}`, [id]);
      if (at.turn !== null) {
        await tx.query("update sprout_queue set state = 'queued', turn = null where conversation_id = $1 and turn = $2 and state = 'taken' and steered is not null", [id, at.turn]);
        const says = key.userId === undefined ? 'The shared host started again before this turn ended.' : `The runner on ${key.machine} started again before this turn ended.`;
        await recordLostTurn(tx, at, at.turn, says, key.userId === undefined);
        const mine = taken?.turn === at.turn;
        await appendIn(tx, id, [{ kind: 'turn.ended', turn: at.turn, outcome: 'failed', model: '', tokens: NO_TOKENS, costUsd: 0, ms: 0, error: says }, { kind: 'state', state: 'failed' }]);
        if (mine && taken) await finishMessage(tx, taken.id);
        await keep(tx, at, { state: 'closed', n: 0, turn: null, held: mine ? null : (taken?.turn ?? null) });
      } else await keep(tx, at, { state: 'closed', n: 0, held: taken?.turn ?? null });
      await wakeCut(tx, at);
    }
    return { ids: rows.map((r) => r.id), kept };
  });
  ctx.log.info('sprout.host.hello', { ...(key.userId === undefined ? { orgId: key.orgId } : { userId: key.userId }), machine: key.machine, agent: hello.agent, contract: hello.hello, ...(hello.hello === HOST_CONTRACT ? {} : { speaks: HOST_CONTRACT }), can: hello.can ?? [], conversations: ids.length, held: kept.length });
  // A builder the restart cut off lets go of its item, unless a message took it up again.
  for (const id of ids) await advance(ctx, id).then(() => rest(ctx, id, `${key.userId === undefined ? 'the shared host' : `the runner on ${key.machine}`} started again while it worked`, 'restarted'));
}

/** What a machine's line carried up: each line one frame of the contract, in the order the host wrote them. A line that is no frame is passed over. */
export async function hostSaid(ctx: AppContext, key: Line, lines: readonly string[]): Promise<void> {
  const frames = lines.flatMap((line) => {
    const f = frameFromHost(keepable(line));
    if (!f) ctx.log.warn('sprout.host.frame.unread', { ...(key.userId === undefined ? { orgId: key.orgId } : { userId: key.userId }), machine: key.machine, bytes: line.length });
    return f ? [f] : [];
  });
  const { hellos, lanes } = await lanesOf(ctx.db, frames);
  for (const f of hellos) await greeted(ctx, key, f);
  const room = key.userId === undefined ? frames.findLast(isRoom)?.room : undefined;
  if (room) await keepRoom(ctx.db, key.orgId, room);
  // Each conversation goes on beside the others, in its own order (hosted-lanes.ts).
  const went = await Promise.allSettled(lanes.map(async (parts) => { for (const p of parts) await ('reply' in p ? replied(ctx, key, p.reply) : happened(ctx, key, p.events[0]!.conversation, p.events)); }));
  for (const w of went) if (w.status === 'rejected') throw w.reason;
  for (const f of frames.filter(isNamed)) await takeName(ctx, key, f);
  // Here means heard: a machine whose words the hub could not keep sends them again, and reads as away until they are kept.
  await hostHere(ctx, key);
  if (key.userId === undefined) await letIn(ctx, key.orgId);
}

/** Each conversation that waited for a place on the shared host tries again, oldest first: one of its person's may have gone quiet. */
async function letIn(ctx: AppContext, orgId: string): Promise<void> {
  const waiting = await ctx.db.query<{ id: string }>(
    `select c.id from (select q.conversation_id, min(q.created_at) as since from sprout_queue q where q.state in ('queued', 'taken') and q.told_at is not null group by 1) w
       join sprout_hosted h on h.conversation_id = w.conversation_id join sprout_conversations c on c.id = h.conversation_id
      where ${servedBy('c.org_id', '$1')} and c.host = '${SHARED_HOST}' and h.state = 'closed' and h.turn is null
      order by w.since limit 50`,
    [orgId],
  );
  for (const { id } of waiting) await advance(ctx, id);
}
