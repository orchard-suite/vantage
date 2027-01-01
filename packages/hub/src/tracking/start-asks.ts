/**
 * A start that waits for a yes (VAN-2045). When the person who started
 * an item may not start builders in its space, the check holds the item
 * (`right`, go-check.ts), and the people who may are asked, once: one
 * question for each asker, plan, and space, on one of the items it covers,
 * naming every one. This keeps the questions in step with what is held:
 * it asks, puts one in new words as items join or leave, and takes it back
 * when nothing waits for it any more. So nothing is ever asked twice, and
 * an answer is never needed for work that moved on.
 *
 * A yes starts each item it covers in the name of whoever gave it, with
 * their machine and their spend. Not now takes the starts back. Either is
 * one write with the answer.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { forbidden } from '../http.ts';
import { mayStart, startsIn, whoStarts, type StartReach, type Yes } from '../starters.ts';
import { spaces as spacesOf } from '../shared/facts.ts';
import { reachOf, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { closed, named, type Goal } from './go-goals.ts';
import type { Go } from './go.ts';
import { mayStartQuestion, TRY_AGAIN } from './hub-questions.ts';
import { kindById } from './kinds.ts';
import { isOwner, ownerKey } from './owner.ts';
import { askedEvent } from './questions.ts';
import { retryAsked } from './retry.ts';
import { NOT_NOW, type HubQuestion } from './question-shape.ts';
import type { EventData, ItemState, Question } from './state.ts';
import { append, HUB, stateById, type Actor } from './store.ts';
import type { Pending } from './write.ts';

/** The question on an item that asks for the yes its start waits on. */
export const gateOn = (s: Pick<ItemState, 'questions'>): (Question & { readonly gate: NonNullable<Question['gate']> }) | undefined => s.questions.find((q): q is Question & { readonly gate: NonNullable<Question['gate']> } => q.gate !== undefined);

/** Refuses an act that puts a builder to work from someone who may not start builders in the space, with whom to ask. */
export async function onlyStarters(db: Db, p: Principal, workspaceId: string, does: string, next?: string): Promise<void> {
  if (await mayStart(db, p.userId, workspaceId)) return;
  const yes = (await whoStarts(db, [workspaceId])).get(workspaceId);
  throw forbidden(`only someone who may start builders in ${yes?.space ?? 'its space'} ${does}: ${yes?.who ?? 'a Platform admin'}${next ? `. ${next}` : ''}`);
}

/** The name a person goes by. */
async function nameOf(db: Db, userId: string): Promise<string> {
  return (await maybe<{ name: string }>(db, 'select coalesce(display_name, email, subject) as name from users where id = $1', [userId]))?.name ?? 'Someone';
}

/** Appends one event of a question to an item, as the actor. */
async function write(tx: Db, s: ItemState, data: EventData, actor: Actor, answer: string): Promise<void> {
  const kind = await kindById(tx, s.kindId);
  if (!kind) return;
  const members = await membersOf(tx, s.orgId, kind.definition);
  await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data, actor, key: undefined, answer, named: (x) => namedBy(kind.definition, x, members) });
}

/** Takes back the question for a yes an item carries, when it carries one: its start was given anew, or taken back. The check asks again for whatever still waits. */
export async function dropGate(tx: Db, s: ItemState, note: string): Promise<ItemState> {
  const q = gateOn(s);
  if (!q) return s;
  await write(tx, s, { type: 'withdrawn', asked: q.id, note }, HUB, `${s.key}: no longer asks for a yes`);
  return (await stateById(tx, s.id, true)) ?? s;
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Keeps the questions of one group of starts in step with what waits: for
 * each space one question on one item, of the people who may start there.
 * `goals` is the whole group, `held` the ids that wait for a yes, and
 * `within` its plan with the space it sits in, named only to readers of
 * that space.
 */
export async function syncGates(tx: Db, by: string, goals: readonly Goal[], held: ReadonlySet<string>, yes: ReadonlyMap<string, Yes>, within?: { readonly name: string; readonly workspaceId: string }): Promise<void> {
  const waits = goals.filter((g) => held.has(g.id) && !closed(g));
  const carriers = goals.filter((g) => g.gated);
  if (!waits.length && !carriers.length) return;
  const bySpace = new Map<string, Goal[]>();
  for (const g of waits) bySpace.set(g.space, [...(bySpace.get(g.space) ?? []), g]);
  const kept = new Set<string>();
  for (const c of carriers) {
    const s = await stateById(tx, c.id, true);
    const q = s && gateOn(s);
    if (!s || !q) continue;
    const mine = bySpace.get(c.space) ?? [];
    const to = yes.get(c.space)?.to ?? [];
    const holds = !kept.has(c.space) && q.gate.by === by && mine.some((g) => g.id === c.id) && sameSet(q.to.map(ownerKey), to.map(ownerKey));
    if (!holds) {
      await write(tx, s, { type: 'withdrawn', asked: q.id, note: mine.length ? 'It is asked afresh, of the people who may start builders here now.' : 'Nothing waits for this yes any more.' }, HUB, `${s.key}: no longer asks for a yes`);
      continue;
    }
    kept.add(c.space);
    if (sameSet(q.gate.items, mine.map((g) => g.id))) continue;
    const asked = questionOf(await nameOf(tx, by), yes.get(c.space)!, by, mine, c.space, within);
    await write(tx, s, { type: 'reworded', asked: q.id, text: asked.text, ...asked.shape }, HUB, `${s.key}: its question names what waits now`);
  }
  for (const [space, mine] of bySpace) {
    const ask = yes.get(space);
    if (kept.has(space) || !ask?.to.length) continue;
    const s = await stateById(tx, mine[0]!.id, true);
    // Its start was given anew, or taken back, since the pass read it.
    if (!s || s.go?.by !== by || gateOn(s)) continue;
    const q = questionOf(await nameOf(tx, by), ask, by, mine, space, within);
    // The question is the asker's own: they are told its answer, as of any they ask.
    await write(tx, s, askedEvent({ userId: by }, q.text, ask.to, q.shape), HUB, `${s.key}: asked who may start builders for a yes`);
  }
}

/** The question for one space's items, as the hub words it. */
function questionOf(who: string, yes: Yes, by: string, items: readonly Goal[], space: string, within: { readonly name: string; readonly workspaceId: string } | undefined): HubQuestion {
  const q = mayStartQuestion(who, yes.space, items.map(named), within?.workspaceId === space ? within.name : undefined);
  return { text: q.text, shape: { ...q.shape, gate: { items: items.map((g) => g.id), by } } };
}

/**
 * The writes an answer to the question makes beside the answer itself: a
 * yes gives each item that still waits a start of the answerer's own, and
 * Not now takes each one back. Words with no choice start nothing and
 * leave the starts taken back too: the asker reads them. Refuses anyone
 * who may not start builders in the space.
 */
export async function gateAnswered(tx: Db, p: Principal, s: ItemState, q: Question, picked: string | undefined): Promise<{ readonly events: Pending[]; readonly line: string }> {
  const gate = q.gate!;
  await onlyStarters(tx, p, s.workspaceId, 'says yes to this');
  const starts = picked !== undefined && picked !== NOT_NOW;
  const events: Pending[] = [];
  const keys: string[] = [];
  for (const id of gate.items) {
    const item = id === s.id ? s : await stateById(tx, id, true);
    // One that started, ended, or was given another start since is no longer what this asks about.
    if (!item?.go || !waitsForYes(item.go, gate.by) || item.class === 'done' || item.class === 'parked' || item.workspaceId !== s.workspaceId) continue;
    const kind = await kindById(tx, item.kindId);
    if (!kind) continue;
    const members = await membersOf(tx, s.orgId, kind.definition);
    const { plan, seat, builder, past, words } = item.go;
    const data: EventData = starts ? { type: 'go', by: p.userId, ...(words ? { words } : {}), ...(plan ? { plan } : {}), ...(seat ? { seat } : {}), ...(builder ? { builder } : {}), ...(past ? { past: true as const } : {}) } : { type: 'go-off', note: 'Whoever may start builders here said not now.' };
    events.push({ id, data, named: (x) => namedBy(kind.definition, x, members) });
    keys.push(item.key);
  }
  if (!keys.length) return { events, line: 'nothing waited for it any more' };
  const list = keys.length > 6 ? `${keys.slice(0, 6).join(', ')} and ${keys.length - 6} more` : keys.join(', ');
  return { events, line: starts ? `${list} ${keys.length === 1 ? 'starts' : 'start'} in your name` : `${list} ${keys.length === 1 ? 'does' : 'do'} not start` };
}

/** Refuses Try again, on the hub's question of work that stopped twice, from someone who may not start builders there: it starts a builder as much as a Start does. */
export async function mayTryAgain(tx: Db, p: Principal, s: ItemState, q: Question, picked: string | undefined): Promise<void> {
  if (picked !== TRY_AGAIN || !s.go || retryAsked(s)?.id !== q.id) return;
  await onlyStarters(tx, p, s.workspaceId, `says to try ${s.key} again`, 'Press Start on it to ask them');
}

/** Whether a start waits for the yes this person asked for. */
const waitsForYes = (go: Go, by: string): boolean => go.by === by && go.held === 'right';

/** What a press on Start does for the reader of a space they may not start builders in: whose yes it waits for, and whether they only read the space, so it asks nobody for work that is not their own. */
export interface Press {
  readonly who: string;
  readonly reads: boolean;
}

/** Whether the reader may start builders in a space, by its id, from the facts the request holds. */
export async function startsAt(ctx: AppContext, p: Principal): Promise<(workspaceId: string) => boolean> {
  const [starts, held] = await Promise.all([startsIn(ctx.dbRead, p), spacesOf(ctx.dbRead, p.orgId)]);
  return (id) => {
    const ws = held.byId.get(id);
    return !!ws && starts(ws);
  };
}

/** What a press on Start does for the caller of an item they found, from the facts the request holds: a page asks it as often as it likes and pays no trip. A write reads the same answer where it writes. */
export async function startOf(ctx: AppContext, p: Principal, f: Pick<Found, 'item' | 'caller'>): Promise<StartReach | undefined> {
  if (p.module || p.connector) return undefined;
  if ((await startsAt(ctx, p))(f.item.workspaceId)) return 'starts';
  return f.caller.role === 'author' || isOwner(f.item.owner, f.caller) ? 'asks' : undefined;
}

/** What a press on Start does for the reader in each of these spaces; a space where they start builders themselves is left out. */
export async function pressIn(ctx: AppContext, p: Principal, workspaceIds: readonly string[]): Promise<ReadonlyMap<string, Press>> {
  const [starts, reach] = await Promise.all([startsAt(ctx, p), reachOf(ctx, p)]);
  const not = [...new Set(workspaceIds)].filter((id) => !starts(id));
  const yes = await whoStarts(ctx.dbRead, not);
  return new Map(not.map((id) => [id, { who: yes.get(id)?.who ?? 'a Platform admin', reads: reach.roles.get(id) !== 'author' }]));
}

/** Whom a start in this space asks, in a sentence's words, for an answer that says a start waits. */
export async function asksWho(ctx: Pick<AppContext, 'db'>, workspaceId: string): Promise<string> {
  return (await whoStarts(ctx.db, [workspaceId])).get(workspaceId)?.who ?? 'a Platform admin';
}
