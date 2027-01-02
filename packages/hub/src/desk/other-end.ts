/**
 * Who is on the other end of a card, and what an act on it will cause
 * (VAN-5039). Every word comes from what the hub holds: the item's claim
 * and its last release, the run a runtime reported on it, the routines in
 * force and the delegations that give their agents the item, and whether
 * the item is in its owner's agents' queue. Nothing here decides; it says
 * what the hub will do when the act lands, so a card never promises work
 * that will not happen.
 */
import { askersMoving } from '../tracking/asker-shape.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { agentLabels } from '../auth/agents.ts';
import { saysAgent } from '../auth/agents-shown.ts';
import type { Found } from '../tracking/access.ts';
import { classOf, stateOf, type KindDef } from '../tracking/kinds.ts';
import { checkMove, mayMake, shapedMoves, type Caller, type Members } from '../tracking/gate.ts';
import type { Ground } from '../tracking/ground.ts';
import type { ItemState, ReleaseHow } from '../tracking/state.ts';
import { liveRoutines, type Routine } from '../tracking/routine.ts';
import { covering, inForce, standingById } from '../tracking/standing.ts';
import { asAgentPerson, matching } from '../tracking/routine-fire.ts';
import { runHref } from '../floor/words.ts';
import type { Asker } from './queue.ts';
import { aheadLine, aheadOf, becomes } from './ahead.ts';
import { chatThatAsked } from '../sprout/answer-back.ts';
import { answerStarts } from '../tracking/answer-starts.ts';
import { isOwner } from '../tracking/owner.ts';
import { freesOnClose } from '../tracking/facts.ts';
import { START_LIVE } from '../tracking/go.ts';
import { workerOf } from '../tracking/mover.ts';
import { buildersHref } from '../floor/words.ts';

/** Where the work on the other end is now. */
export type Where = 'running' | 'waiting' | 'stopped' | 'ended' | 'person' | 'nobody';

/** Who is on the other end of a card, in one line, and the run to open when one holds it. */
export interface OtherEnd {
  readonly where: Where;
  readonly line: string;
  readonly run?: string;
}

/** Where an act's words go: the run that holds the item, a run a routine starts, the queue of agents for their next session, or nobody. */
export type Reach = 'run' | 'routine' | 'queue' | 'nobody';

/** What an act will cause, said before it is pressed and after it lands. */
export interface Outcome {
  readonly reach: Reach;
  /** Before the press: what it will do. */
  readonly before: string;
  /** After it lands: what it did. */
  readonly after: string;
  /** The run it reaches, or the routine that starts one. */
  readonly href?: string;
}

/** A move the reader may expect and may not make, and the gate's reason. */
export interface Closed {
  readonly label: string;
  readonly why: string;
}

/** What an act does to the item: a move to a state, a note, letting go of it, or handing it to an agent. */
export type ActEffect = { readonly type: 'moved'; readonly to: string } | { readonly type: 'noted' } | { readonly type: 'answered' } | { readonly type: 'released' } | { readonly type: 'delegated'; readonly agentId: string };

const live = (s: ItemState, now: number): boolean => !!s.claim && Date.parse(s.claim.until) > now;

/** How the item's last claim ended, when it ended. */
async function lastRelease(db: Db, itemId: string): Promise<ReleaseHow | undefined> {
  const r = await maybe<{ how: ReleaseHow | null }>(db, "select data->>'how' as how from item_events where item_id = $1 and type = 'released' order by position desc limit 1", [itemId]);
  return r?.how ?? undefined;
}

/** Who holds the item now, as a name: the agent its claim names, or the person. */
async function holderName(db: Db, s: ItemState, reader: string, people: (ids: readonly string[]) => Promise<Map<string, string>>): Promise<string> {
  const c = s.claim!;
  if (c.agentId) return saysAgent(db, s.orgId, { agent: c.agentId, run: c.run, user: c.userId }, reader);
  return (await people([c.userId])).get(c.userId) ?? 'a person';
}

/**
 * Who is on the other end: a run that holds the item and works it, or
 * waits on this card; an agent that asked and let go, or whose session
 * ended; a person who asked; or nobody.
 */
export async function otherEndOf(ctx: AppContext, f: Found, asker: Asker | null, people: (ids: readonly string[]) => Promise<Map<string, string>>, now = Date.now()): Promise<OtherEnd> {
  const s = f.item;
  const waits = s.questions.length > 0;
  // Who works it now is the fold's (ORC-4026), so the card and the item's mover never disagree.
  const worker = workerOf(s, live(s, now) ? s.updatedAt : undefined);
  if (worker && s.claim && live(s, now)) {
    const who = await holderName(ctx.dbRead, s, f.caller.userId, people);
    if (worker.kind === 'person') return { where: 'person', line: `${who} is on this.` };
    const run = worker.who.startsWith('user:') ? {} : { run: runHref(worker.who) };
    return waits ? { where: 'waiting', line: `${who} is on this, and waits for your answer.`, ...run } : { where: 'running', line: `${who} is working on this now.`, ...run };
  }
  if (worker?.kind === 'run' && s.live) return { where: 'running', line: 'An agent is working on this now.', run: runHref(worker.who) };
  if (asker?.kind === 'agent') {
    const how = await lastRelease(ctx.dbRead, s.id);
    const ended = how === 'exited' || how === 'lost' || how === 'lapsed';
    return ended ? { where: 'ended', line: `${asker.name} asked this, then stopped. No agent is on it now.` } : { where: 'stopped', line: `${asker.name} asked this, then stopped.` };
  }
  if (asker?.kind === 'person') return { where: 'person', line: `${asker.name} asked this. No agent is on it now.` };
  return { where: 'nobody', line: 'Nobody is working on this.' };
}

/** Whether a routine's trigger names the event this act makes, on this item. */
function names(r: Routine, kind: string, e: ActEffect): boolean {
  const t = r.trigger;
  if (t.on === 'moved') return e.type === 'moved' && t.kind === kind && t.to === e.to;
  if (t.on === 'event') return t.events.includes(e.type);
  return t.on === 'delegated' && e.type === 'delegated';
}

/** The routine in force that would start a run on this item for this act, and its agent's name. */
async function routineFor(ctx: AppContext, f: Found, e: ActEffect): Promise<{ readonly r: Routine; readonly agent: string } | undefined> {
  const s = f.item;
  for (const r of await liveRoutines(ctx.dbRead, s.orgId)) {
    if (r.stamp || !names(r, f.kind.address, e)) continue;
    const st = await standingById(ctx.dbRead, r.delegationId);
    if (!st || !inForce(st)) continue;
    // A new item's hand-off is read only against routines that fire on a hand-off to their own agent; a query cannot be read on an item not made yet.
    if (e.type === 'delegated' && (r.trigger.on !== 'delegated' || e.agentId !== st.agentId)) continue;
    const given = await covering(ctx.dbRead, st.agentId, { orgId: s.orgId, kindId: s.kindId, scope: s.scope, workspaceId: s.workspaceId });
    if (!given.some((d) => d.id === st.id)) continue;
    const agent = (await agentLabels(ctx.dbRead, [st.agentId])).get(st.agentId) ?? 'its agent';
    if (r.trigger.on === 'event' && !(await matching(ctx, await asAgentPerson(ctx.dbRead, st, agent), r.trigger.query, [s.id])).has(s.key)) continue;
    return { r, agent };
  }
  return undefined;
}

/** Whether the item, once the act lands, sits in the queue of agents for their next session. */
function queued(f: Found, e: ActEffect): boolean {
  const s = f.item;
  if (s.delegate) return true;
  const to = e.type === 'moved' ? e.to : s.state;
  return classOf(f.kind.definition, to) === 'in-progress' && !s.heldBack && s.owner !== null;
}

/**
 * What one act will cause. The words name the act's own thing, a note or
 * an answer, so a card reads as the reader will press it.
 */
export async function outcomeOf(ctx: AppContext, f: Found, e: ActEffect, what: 'answer' | 'note' | 'move', now = Date.now()): Promise<Outcome> {
  const { done, ...o } = await reachOf(ctx, f, e, what, now);
  if (e.type !== 'moved' || done) return o;
  // A move says what the item becomes, who works next, and whether it comes back to the reader (VANR-392).
  const s = f.item;
  const def = f.kind.definition;
  const ahead = aheadOf({ ...def, moves: shapedMoves(def, f.caller) }, e.to, (role) => (role === 'owner' && isOwner(s.owner, f.caller)) || (role === 'asker' && askersMoving(s).includes(f.caller.userId)));
  const who = ahead.kind === 'proof' && o.reach !== 'run' ? [] : [o.before];
  return { ...o, before: [becomes(def, e.to), ...who, aheadLine(def, ahead)].join(' ') };
}

/**
 * Where an answer goes when no run holds the item (VAN-3146): back to the
 * agent that asked. The session that asked wakes once its last question
 * closes (ORC-1021), and one that is gone gives way to a new one, which
 * starts with the answer (answer-go.ts). Where the reader's answer starts
 * nobody, the item waits first in that agent's queue, or, when the hub
 * asked, in the owner's agents'. A person who asked is told, and the
 * answer reaches no agent.
 */
async function answerGoes(ctx: AppContext, f: Found, word: string): Promise<Outcome | undefined> {
  const s = f.item;
  const q = s.questions.at(-1);
  if (!q) return undefined;
  // A yes starts the work, and Not now takes the start back (tracking/start-asks.ts).
  if (q.gate) return { reach: 'queue', before: `Yes starts ${q.gate.items.length === 1 ? 'this work' : `this and ${q.gate.items.length - 1} more`} in your name. A builder takes ${q.gate.items.length === 1 ? 'it' : 'each'} as soon as one is free.`, after: `Answered. If you said yes, a builder takes ${q.gate.items.length === 1 ? 'it' : 'each'} as soon as one is free.` };
  // An approver's yes is read by the accept, and their no declines the request (tracking/approvals.ts).
  if (q.approval?.draft !== undefined) return { reach: 'queue', before: 'Approve lets the team send this reply once every approver has said yes. Decline keeps it a draft, and the team reads your reason.', after: 'Answered. The team can read it.' };
  if (q.approval) return { reach: 'queue', before: `Approve lets the team accept this request once every approver has said yes. Decline turns it down now, and whoever asked reads your reason.`, after: 'Answered. The team and whoever asked can read it.' };
  // The Sprout conversation that asked hears it as its next message (sprout/answer-back.ts).
  const chat = await chatThatAsked(ctx.dbRead, s, q);
  if (chat?.left) return { reach: 'run', before: `${word} is kept for the Sprout chat that asked. It goes on once its other ${chat.left === 1 ? 'question is' : `${chat.left} questions are`} answered.`, after: 'Kept. Sprout goes on once the rest is answered.' };
  if (chat) return { reach: 'run', before: `${word} goes back to the Sprout chat that asked, and Sprout goes on there.`, after: 'Sent. Sprout goes on in the chat that asked.' };
  const carried = !!s.go && !s.go.walkIn && !s.go.paused;
  const starts = carried || (await answerStarts(ctx.dbRead, f, s, q, { ...f.caller, orgId: s.orgId }));
  const left = s.questions.length - 1;
  if (left && starts) return { reach: 'queue', before: `${word} is kept. The work goes on once the ${left === 1 ? 'other question on it is' : `other ${left} questions on it are`} answered.`, after: 'Kept. The work goes on once the rest is answered.' };
  if (q.agent) {
    const who = await saysAgent(ctx.dbRead, s.orgId, { agent: q.agent, run: q.run }, f.caller.userId);
    if (s.waiter?.run === q.run && !left) return { reach: 'run', before: `${word} goes back to ${who}, which asked, and it goes on from there. ${starts ? 'If it is gone, a new agent starts with your answer.' : 'If it is gone, this waits for the next one.'}`, after: 'Sent. The agent that asked goes on with this.' };
    if (starts) return begins(word, 'The agent that asked is gone. ');
    return { reach: 'queue', before: `${word} goes back to ${who}, which asked. It reads your answer the next time it starts, and takes this up first.`, after: `Sent back to ${who}. It takes this up first the next time it starts.` };
  }
  if (q.by === null && starts) return begins(word);
  if (q.by === null && s.owner) return { reach: 'queue', before: `${word} goes to the agents of whoever owns this. They read it the next time one starts, and take this up first.`, after: "Sent. The owner's agents take this up first, the next time one starts." };
  return undefined;
}

/** An answer that starts a new session on the item, as that session's first words. */
const begins = (word: string, why = ''): Outcome => ({ reach: 'run', before: `${why}${word} starts ${why ? 'a new one' : 'an agent'} on this, and it reads your answer first.`, after: 'Sent. An agent starts on this with your answer.' });

/** Whether an agent that does not hold the item now goes on with it by itself: it asked and waits for the answer, or a Start opened its conversation, which has not begun or waits on its person. It reads the item's notes when it goes on. */
async function agentComesBack(db: Db, s: ItemState): Promise<boolean> {
  if (s.waiter) return true;
  return !!s.go && !!(await maybe(db, `select 1 as x from item_rows i where i.id = $1 and ${START_LIVE}`, [s.id]));
}

/** Where the act's words go and who works next; `done` when the move ends the item. */
async function reachOf(ctx: AppContext, f: Found, e: ActEffect, what: 'answer' | 'note' | 'move', now: number): Promise<Outcome & { readonly done?: true }> {
  const s = f.item;
  const word = what === 'answer' ? 'Your answer' : what === 'note' ? 'Your note' : 'This';
  if (e.type === 'released') return { reach: 'nobody', before: 'The agent stops working on this.', after: 'The agent stopped.' };
  const worker = workerOf(s, live(s, now) ? s.updatedAt : undefined);
  if (worker?.kind === 'run' && live(s, now)) {
    const run = worker.who.startsWith('user:') ? undefined : runHref(worker.who);
    return { reach: 'run', before: `${word} goes to the agent working on this.`, after: 'Sent to the agent working on this.', ...(run ? { href: run } : {}) };
  }
  if (worker?.kind === 'run' && s.live) return { reach: 'run', before: `${word} goes to the agent working on this.`, after: 'Sent to the agent working on this.', href: runHref(worker.who) };
  const fires = await routineFor(ctx, f, e);
  if (fires) return { reach: 'routine', before: `${word} starts ${fires.agent} on this now, by ${fires.r.name}.`, after: `${fires.agent} starts on this. Watch it on Orchestrate, under Builders.`, href: buildersHref() };
  if (e.type === 'answered') {
    const back = await answerGoes(ctx, f, word);
    if (back) return back;
  }
  const ends = e.type === 'moved' ? classOf(f.kind.definition, e.to) : undefined;
  if (ends === 'done' || ends === 'parked') {
    const to = stateOf(f.kind.definition, (e as Extract<ActEffect, { type: 'moved' }>).to)?.text ?? 'closed';
    // What waits on it alone goes on once it closes (VAN-3139), so the card says what finishing frees.
    const frees = await freesOnClose(ctx.dbRead, s.id);
    const freed = frees.length ? `, and frees "${frees[0]!.title}"${frees.length > 1 ? ` and ${frees.length - 1} more` : ''}` : '';
    const held = frees.filter((x) => x.held);
    const goes = held.length ? `; the ${held.length === 1 ? 'agent that waits hears it and goes' : 'agents that wait hear it and go'} on` : ', and no agent starts';
    return { reach: held.length ? 'run' : 'nobody', before: `It moves to ${to}${freed}${goes}.`, after: `It is ${to} now${freed}.`, done: true };
  }
  if (e.type === 'noted' && (await agentComesBack(ctx.dbRead, s))) return { reach: 'run', before: `${word} is kept here. The agent reads it when it goes on.`, after: 'Kept here. The agent reads it when it goes on.' };
  if (queued(f, e)) return { reach: 'queue', before: `${word} is kept here. Your agents read it when one picks this up. None starts now.`, after: 'Kept here. Your agents read it when one picks this up.' };
  return { reach: 'nobody', before: `${word} is kept here. No agent will read it: none is set to pick this up.`, after: 'Kept here. No agent reads it until one picks this up.' };
}

/**
 * What each new item a person files from this one will cause (VAN-3135
 * point 7): it goes to the agents this item is handed to, and a run starts
 * at once only where a routine starts one when its agent is handed work.
 */
export async function partsOutcome(ctx: AppContext, f: Found): Promise<string> {
  const s = f.item;
  const agent = s.delegate?.agentId;
  const fires = agent ? await routineFor(ctx, f, { type: 'delegated', agentId: agent }) : undefined;
  if (fires) return `Each becomes a new item, linked to this one, and goes to ${fires.agent}, which starts on each now. Watch it under Agents.`;
  return `Each becomes a new item, linked to this one, and goes to your agents. None starts now; your agents pick them up next time.`;
}

/**
 * The moves the reader may expect and may not make, each with the gate's
 * own reason: every move out of where the item stands that the reader's
 * role draws, checked as if they sent a note with it, that the gate still
 * refuses (an approval of their own submission, a need the item lacks, a
 * review of work they did). A move that was never theirs is not named.
 */
export function closedMoves(def: KindDef, item: ItemState, caller: Caller, members: Members, ground: Ground): Closed[] {
  const out: Closed[] = [];
  for (const m of shapedMoves(def, caller).filter((x) => x.from === item.state)) {
    if (!mayMake({ ...m, approval: false }, item, caller, members)) continue;
    const gate = checkMove(def, item, m.to, caller, members, { note: 'a note', ground, starts: true });
    if (!gate.ok) out.push({ label: m.label ?? `to ${m.to}`, why: gate.reason });
  }
  return out;
}
