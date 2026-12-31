/**
 * The three writes of a go (VAN-3211 point 12, VAN-3006): giving one,
 * taking it back, and what is kept on it as the item is carried. Each is
 * an event on the item, in the transaction given, so its history says who
 * started it, when, and in what words. Only a person gives a go, or an
 * agent a person asked in their own conversation; an agent working by
 * itself gives none, except the walk-in its own claim makes (walk-in.ts).
 */
import { maybe, type Db } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { startReach, whoStarts, noStart } from '../starters.ts';
import { inPersonsConversation } from './filing.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { dropGate } from './start-asks.ts';
import { append, HUB, stateById, type Actor } from './store.ts';
import { runOf } from '../sprout/on-item.ts';
import { renewRunBudget } from '../sprout/run-budget.ts';
import { defaultSeat, templateOf, type Seated } from '../sprout/start-places.ts';
import { keptEntries } from '../toolshed/handed.ts';
import type { EventData, ItemState } from './state.ts';
import { MACHINE, type GoGiven, type GoKept } from './go.ts';

/** What an agent working by itself is told when it tries to start work. */
export const AGENT_GIVES_NO_GO = 'only a person starts work (VAN-3211): a person presses Start, runs a plan, or asks for it in their own conversation. Say what should start in a note on the item you serve';

/** Appends one event of a go to an item, as the actor, and answers its state after; none when the item is gone. */
async function write(tx: Db, orgId: string, itemId: string, data: EventData, actor: Actor, answer: (s: ItemState) => string): Promise<ItemState | undefined> {
  let s = await stateById(tx, itemId, true);
  // The question for the yes a start waits on goes with that start: the check asks again for whatever still waits.
  if (s && (data.type === 'go' || data.type === 'go-off')) s = await dropGate(tx, s, data.type === 'go' ? 'It was started anew.' : 'Its start was taken back.');
  const kind = s && (await kindById(tx, s.kindId));
  if (!s || !kind) return undefined;
  const members = await membersOf(tx, orgId, kind.definition);
  return append(tx, { orgId, itemId: s.id, before: s, data, actor, key: undefined, answer: answer(s), named: (x) => namedBy(kind.definition, x, members) });
}

/**
 * Gives an item a go, as the actor: a new go, so what the check kept on the
 * last (its tries, a pause, a fuse) is gone. An agent working by itself is
 * refused, unless `walkIn` says its own claim gives it.
 *
 * Every start passes here, so here is where the right is asked first
 * (VAN-2045). Someone who may start builders in the item's space gives
 * a start. Someone who changes the item, or owns it, and may not gives an
 * ask: the go stands, and the check holds it for a yes. Someone who only
 * reads it gives nothing: they are refused, and the hub, giving many as
 * one person, passes over it.
 *
 * Here is also where a start that picks no place takes its kind's default
 * agent, or its space's builder (ORC-0077 point 10), so a start by an agent, a plan, or an answer
 * runs where the page's own Start would. One a session builds itself is at
 * that session already.
 */
export async function giveGo(tx: Db, orgId: string, itemId: string, given: GoGiven, actor: Actor): Promise<ItemState | undefined> {
  if (!given.walkIn && !(await inPersonsConversation(tx, orgId, actor))) throw new HttpError(403, AGENT_GIVES_NO_GO);
  if (!given.walkIn && !(await startReach(tx, given.by, [itemId])).has(itemId)) {
    if (actor.kind === 'system') return undefined;
    const s = await stateById(tx, itemId);
    throw new HttpError(403, noStart(s?.key ?? 'it', s ? (await whoStarts(tx, [s.workspaceId])).get(s.workspaceId) : undefined));
  }
  // A new start gives its runs their budget anew.
  await renewRunBudget(tx, itemId);
  const at = given.seat || given.builder || given.walkIn || given.handed ? {} : await seatFor(tx, orgId, given.by, itemId);
  return write(tx, orgId, itemId, { type: 'go', ...given, ...(at.template ? { seat: at.template } : {}), ...(at.builder ? { builder: at.builder } : {}) }, actor, (s) => `${s.key}: started${given.words ? `: ${given.words}` : ''}`);
}

/** Where the item runs for this person with no pick, and as which builder: where their run of it is already, else its space's default builder, or the agent template its kind names; no template runs it on their machine. */
async function seatFor(tx: Db, orgId: string, by: string, itemId: string): Promise<Seated> {
  const s = await stateById(tx, itemId);
  if (!s) return {};
  const run = await runOf(tx, { orgId, userId: by }, itemId);
  if (run) {
    const at = await maybe<{ host: string | null; template: string | null; builder: string | null }>(tx, 'select host, template, builder from sprout_conversations where id = $1', [run.id]);
    return { template: (at && templateOf(at)) ?? MACHINE, builder: at?.builder ?? undefined };
  }
  return defaultSeat(tx, by, { workspaceId: s.workspaceId, named: (await kindById(tx, s.kindId))?.definition.template }, await keptEntries(tx, orgId));
}

/** Marks the item started under its go, as the check marks a start it makes: a builder is on its way, so the check starts no second one beside it. */
export async function markStarted(tx: Db, orgId: string, itemId: string, news: string): Promise<void> {
  await write(tx, orgId, itemId, { type: 'told', news, quiet: true, started: [itemId] }, HUB, (s) => `${s.key}: started`);
}

/** Takes an item's go back, as the actor, with why; nothing when it has none. Answers whether it took one. */
export async function takeGo(tx: Db, orgId: string, itemId: string, note: string, actor: Actor): Promise<boolean> {
  const s = await stateById(tx, itemId, true);
  if (!s?.go) return false;
  return !!(await write(tx, orgId, itemId, { type: 'go-off', note }, actor, (x) => `${x.key}: no longer started: ${note}`));
}

/** Keeps facts on an item's go, as the actor; nothing when it has none, or when each fact already says so. Answers whether it changed one. */
export async function keepGo(tx: Db, orgId: string, itemId: string, kept: GoKept, actor: Actor): Promise<boolean> {
  const s = await stateById(tx, itemId, true);
  if (!s?.go) return false;
  const go = s.go as unknown as Readonly<Record<string, unknown>>;
  const change = Object.fromEntries(Object.entries(kept).filter(([k, v]) => (v === null || v === false || v === undefined ? go[k] !== undefined : go[k] !== v))) as GoKept;
  if (!Object.keys(change).length) return false;
  return !!(await write(tx, orgId, itemId, { type: 'go-kept', ...change }, actor, (x) => `${x.key}: ${Object.entries(change).map(([k, v]) => `${k} ${v ?? 'none'}`).join(', ')}`));
}
