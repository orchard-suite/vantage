/**
 * Who is on the other end of a card, and what an act on it will cause
 * (VAN-5039). Every word comes from what the hub holds: the item's claim
 * and its last release, the run a runtime reported on it, the routines in
 * force and the delegations that give their agents the item, and whether
 * the item is in its owner's agents' queue. Nothing here decides; it says
 * what the hub will do when the act lands, so a card never promises work
 * that will not happen.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { agentLabels } from '../auth/agents.ts';
import type { Found } from '../tracking/access.ts';
import { classOf, stateOf, type KindDef } from '../tracking/kinds.ts';
import { checkMove, mayMake, shapedMoves, type Caller, type Members } from '../tracking/gate.ts';
import type { Ground } from '../tracking/ground.ts';
import { working, type ItemState, type ReleaseHow } from '../tracking/state.ts';
import { liveRoutines, type Routine } from '../tracking/routine.ts';
import { covering, inForce, standingById } from '../tracking/standing.ts';
import { asAgentPerson, matching } from '../tracking/routine-fire.ts';
import { runHref } from '../floor/words.ts';
import type { Asker } from './queue.ts';
import { aheadLine, aheadOf, becomes } from './ahead.ts';
import { isOwner } from '../tracking/owner.ts';
import { freesOnClose } from '../tracking/facts.ts';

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
async function holderName(db: Db, s: ItemState, people: (ids: readonly string[]) => Promise<Map<string, string>>): Promise<string> {
  const c = s.claim!;
  if (c.agentId) return (await agentLabels(db, [c.agentId])).get(c.agentId) ?? 'an agent';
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
  if (live(s, now)) {
    const who = await holderName(ctx.dbRead, s, people);
    const run = s.claim!.run.startsWith('user:') ? undefined : s.claim!.run;
    if (!s.claim!.agentId) return { where: 'person', line: `${who} holds ${s.key}.` };
    return waits ? { where: 'waiting', line: `${who} holds ${s.key}, and its run waits for your answer.`, ...(run ? { run: runHref(run) } : {}) } : { where: 'running', line: `${who} holds ${s.key} and works on it now.`, ...(run ? { run: runHref(run) } : {}) };
  }
  if (working(s.live)) return { where: 'running', line: `A run on ${s.live.runtime} works on ${s.key} now.`, run: runHref(s.live.run) };
  if (asker?.kind === 'agent') {
    const how = await lastRelease(ctx.dbRead, s.id);
    const ended = how === 'exited' || how === 'lost' || how === 'lapsed';
    return ended ? { where: 'ended', line: `${asker.name} asked this, and then its session ended. No session holds ${s.key}.` } : { where: 'stopped', line: `${asker.name} asked this, then let go of ${s.key}. No session holds it.` };
  }
  if (asker?.kind === 'person') return { where: 'person', line: `${asker.name} asked this. No agent holds ${s.key}.` };
  return { where: 'nobody', line: `No one holds ${s.key}.` };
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

/** Keys in words: A, A and B, or A, B, and C. */
const list = (keys: readonly string[]): string => new Intl.ListFormat('en', { type: 'conjunction' }).format(keys);

const NOBODY_STARTS = 'Nothing starts a run. To start one, take it yourself, delegate it to your agents, or turn on a routine.';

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
  const ahead = aheadOf({ ...def, moves: shapedMoves(def, f.caller) }, e.to, (role) => (role === 'owner' && isOwner(s.owner, f.caller)) || (role === 'asker' && s.askerId === f.caller.userId));
  const who = ahead.kind === 'proof' && o.reach !== 'run' ? [] : [o.before];
  return { ...o, before: [becomes(def, s.key, e.to), ...who, aheadLine(def, s.key, ahead)].join(' ') };
}

/**
 * Where an answer goes when no run holds the item (VAN-3146): back to the
 * agent that asked. The session that asked wakes once its last question
 * closes (ORC-1021); otherwise the item waits first in that agent's queue.
 * When the hub asked, the owner's agents read it. A person who asked is
 * told, and the answer reaches no agent.
 */
async function answerGoes(ctx: AppContext, s: ItemState, word: string): Promise<Outcome | undefined> {
  const q = s.questions.at(-1);
  if (!q) return undefined;
  if (q.agent) {
    const who = (await agentLabels(ctx.dbRead, [q.agent])).get(q.agent) ?? 'the agent that asked';
    if (s.waiter?.run === q.run && s.questions.length === 1) return { reach: 'run', before: `${word} wakes the session of ${who} that asked, and it goes on with ${s.key}. If that session cannot resume, ${s.key} waits first in ${who}'s queue.`, after: `Sent. The session that asked wakes and goes on with ${s.key}.` };
    return { reach: 'queue', before: `${word} goes back to ${who}, which asked. ${s.key} waits first in its queue, and its next session reads your answer.`, after: `Sent back to ${who}. ${s.key} waits first in its queue.` };
  }
  if (q.by === null && s.owner) return { reach: 'queue', before: `${word} goes to the owner's agents. ${s.key} waits first in their queue, and their next session reads your answer.`, after: `Sent to the owner's agents. ${s.key} waits first in their queue.` };
  return undefined;
}

/** Where the act's words go and who works next; `done` when the move ends the item. */
async function reachOf(ctx: AppContext, f: Found, e: ActEffect, what: 'answer' | 'note' | 'move', now: number): Promise<Outcome & { readonly done?: true }> {
  const s = f.item;
  const word = what === 'answer' ? 'Your answer' : what === 'note' ? 'Your note' : 'This';
  if (e.type === 'released') return { reach: 'nobody', before: `The agent stops and lets go of ${s.key}.`, after: `The agent let go of ${s.key}.` };
  if (live(s, now) && s.claim!.agentId) {
    const run = s.claim!.run.startsWith('user:') ? undefined : runHref(s.claim!.run);
    return { reach: 'run', before: `${word} goes to the run that holds ${s.key}, and it goes on.`, after: `Sent to the run that holds ${s.key}.`, ...(run ? { href: run } : {}) };
  }
  if (working(s.live)) return { reach: 'run', before: `${word} goes to the run on ${s.live.runtime} that works ${s.key}.`, after: `Sent to the run that works ${s.key}.`, href: runHref(s.live.run) };
  const fires = await routineFor(ctx, f, e);
  if (fires) return { reach: 'routine', before: `${word} starts a run: routine ${fires.r.number} (${fires.r.name}) hands ${s.key} to ${fires.agent}.`, after: `Routine ${fires.r.number} (${fires.r.name}) starts a run on ${s.key}. It shows on the Floor.`, href: '/floor' };
  if (e.type === 'answered') {
    const back = await answerGoes(ctx, s, word);
    if (back) return back;
  }
  const ends = e.type === 'moved' ? classOf(f.kind.definition, e.to) : undefined;
  if (ends === 'done' || ends === 'parked') {
    const to = stateOf(f.kind.definition, (e as Extract<ActEffect, { type: 'moved' }>).to)?.text ?? 'closed';
    // What waits on it alone goes on once it closes (VAN-3139), so the card says what finishing frees.
    const frees = await freesOnClose(ctx.dbRead, s.id);
    const freed = frees.length ? `, and frees ${list(frees.map((x) => x.key))}` : '';
    const held = frees.filter((x) => x.held).map((x) => x.key);
    const goes = held.length ? `; the run that holds ${list(held)} hears it on its next beat and goes on` : ', and no run starts';
    return { reach: held.length ? 'run' : 'nobody', before: `This moves ${s.key} to ${to}${freed}${goes}.`, after: `${s.key} is ${to}${freed}.`, done: true };
  }
  if (queued(f, e)) return { reach: 'queue', before: `${word} is kept on ${s.key}, and it waits in your agents' queue. No run starts now; the next agent session that takes ${s.key} reads it.`, after: `Kept on ${s.key}. It waits for your agents' next session.` };
  return { reach: 'nobody', before: `${word} is kept on ${s.key}, and no agent will read it. ${NOBODY_STARTS}`, after: `Kept on ${s.key}. No agent will read it until someone takes it.` };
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
  if (fires) return `Each becomes its own new item, linked back to ${s.key}, and goes to ${fires.agent}. Routine ${fires.r.number} (${fires.r.name}) starts a run on each at once; it shows on the Floor.`;
  return `Each becomes its own new item, linked back to ${s.key}, and goes to your agents. No run starts now: each waits in your agents' queue, and their next session takes it.`;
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
    const gate = checkMove(def, item, m.to, caller, members, { note: 'a note', ground });
    if (!gate.ok) out.push({ label: m.label ?? `to ${m.to}`, why: gate.reason });
  }
  return out;
}
