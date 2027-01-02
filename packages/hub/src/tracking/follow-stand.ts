/**
 * Where the follow-ups on a request stand (VAN-3163 point 5). A type may say
 * how long a question waits on whoever asked, and how many times the team
 * asks again. Nothing of it is kept: the request's own log says how long it
 * has waited and how often it was followed up, by the one reading the desk's
 * next step is worked out with (service-desk/step.ts). So a word from
 * whoever asked ends it all, and what the hub left standing, a draft or its
 * question to the owner, is taken back in that word's own write.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, HttpError } from '../http.ts';
import { openTickets, type Ticket } from '../service-desk/tickets.ts';
import { enqueueSooner } from '../worker/jobs.ts';
import type { namedBy } from './gate.ts';
import { ASK_AGAIN, isFollowAsk, RESOLVE_IT, WITHDRAW_IT } from './hub-questions.ts';
import { classOf, kindById, rootOf, type KindDef } from './kinds.ts';
import { STANDING_DRAFT } from './reply-approvals.ts';
import type { EventData, ItemState } from './state.ts';
import { append, HUB } from './store.ts';
import type { Pending } from './write.ts';

/** Whether any type of a kind follows up by itself. */
export const followsUp = (def: KindDef): boolean => rootOf(def) === 'request' && !!def.types?.some((t) => t.followUp);

/** How many requests one read takes. */
const AT_ONCE = 500;

/** These open requests, each with where its wait on whoever asked stands. */
export async function ticketsFor(db: Db, orgId: string, rows: readonly { readonly id: string; readonly workspace_id: string }[], now: number): Promise<Ticket[]> {
  const out: Ticket[] = [];
  for (let i = 0; i < rows.length; i += AT_ONCE) {
    const some = rows.slice(i, i + AT_ONCE);
    out.push(...(await openTickets(db, orgId, [...new Set(some.map((r) => r.workspace_id))], now, { only: some.map((r) => r.id) })));
  }
  return out;
}

/** One request whose type follows up, while it is open. */
export async function followedOne(db: Db, s: Pick<ItemState, 'id' | 'orgId' | 'workspaceId'>, now: number): Promise<Ticket | undefined> {
  const [t] = await ticketsFor(db, s.orgId, [{ id: s.id, workspace_id: s.workspaceId }], now);
  return t?.follow ? t : undefined;
}

/** What a request's time to answer, once it is up, calls for: one more follow-up, or its owner's word. */
export const dueNow = (t: Ticket | undefined): 'ask' | 'owner' | undefined => (t?.follow && t.step.what === 'chase' ? (t.step.then === 'owner' ? 'owner' : 'ask') : undefined);

/** Which follow-up the next one is, from 1. */
export const nextTry = (t: Ticket): number => (t.talk?.waits?.again ?? 0) + 1;

/** The follow-up that waits on a request for a person's Send, by its note. */
export const standingFollow = async (db: Db, itemId: string): Promise<number | undefined> => {
  const row = await maybe<{ position: string }>(db, `select e.position from item_events e where e.item_id = $1 and e.data ? 'follow' and ${STANDING_DRAFT('e')} order by e.position limit 1`, [itemId]);
  return row && Number(row.position);
};

/** Sets the job for the moment a request's time to answer is up, or brings the one that waits forward to it. */
export const setFollow = (db: Db, orgId: string, t: Ticket, now: number): Promise<void> => enqueueSooner(db, { orgId, kind: 'follow-up', payload: { item: t.id }, runAt: new Date(t.step.what === 'wait' ? t.step.at : now), dedupeKey: `follow:${t.id}` });

/** After writes on a request: its next follow-up is set again. */
export async function followWritten(ctx: AppContext, after: ItemState): Promise<void> {
  if (!after.askerId || after.class === 'done' || after.class === 'parked') return;
  const def = (await kindById(ctx.db, after.kindId))?.definition;
  if (!def || !followsUp(def)) return;
  const now = Date.now();
  const t = await followedOne(ctx.db, after, now);
  if (t?.step.what === 'wait' || dueNow(t)) await setFollow(ctx.db, after.orgId, t!, now);
}

/** Takes back the follow-up that waits for a Send, and the hub's question to the owner, once the request no longer waits for either. Answers the state after. */
export async function syncFollowUps(tx: Db, orgId: string, def: KindDef, s: ItemState, namer: () => Promise<(x: ItemState) => ReturnType<typeof namedBy>>): Promise<ItemState> {
  const q = s.questions.find(isFollowAsk);
  if (s.discarded || (!q && !followsUp(def))) return s;
  const note = await standingFollow(tx, s.id);
  if (!q && note === undefined) return s;
  const t = await followedOne(tx, s, Date.now());
  const calls = dueNow(t);
  const why = t && (t.step.what === 'reply' || t.step.what === 'first') ? 'They answered' : 'It no longer waits for them';
  if (q && calls !== 'owner') s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'withdrawn', asked: q.id, note: `${why}, so there is nothing left to decide.` }, actor: HUB, key: undefined, answer: `${s.key}: took back what becomes of it`, named: await namer() });
  if (note !== undefined && calls !== 'ask') s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'note-retracted', note, reason: `${why}, so this follow-up was not sent.` }, actor: HUB, key: undefined, answer: `${s.key}: took back follow-up ${note}`, named: await namer() });
  return s;
}

type Move = KindDef['moves'][number];
type End = typeof RESOLVE_IT | typeof WITHDRAW_IT;

/** How a request may end from where it stands when whoever asked stays silent: resolved by its team, or withdrawn for whoever asked. */
export function endsOf(def: KindDef, state: string): ReadonlyMap<End, Move> {
  // The hub has a note to give such a move and nothing else.
  const from = def.moves.filter((m) => m.from === state && (m.needs ?? []).every((n) => n === 'note'));
  const done = from.find((m) => classOf(def, m.to) === 'done' && !m.who?.includes('proof'));
  const withdrawn = from.find((m) => classOf(def, m.to) === 'parked' && m.who?.includes('asker'));
  return new Map<End, Move>([...(done ? [[RESOLVE_IT, done] as const] : []), ...(withdrawn ? [[WITHDRAW_IT, withdrawn] as const] : [])]);
}

/** What whoever asked reads when their request closes on their silence. */
const CLOSED: Readonly<Record<End, string>> = {
  [RESOLVE_IT]: 'We have not heard from you, so this is closed. If it is not solved, answer here and it opens again.',
  [WITHDRAW_IT]: 'We have not heard from you, so this is closed. If you still need it, ask again.',
};

/** What the owner's word on a request nobody answered writes beside the answer. Their own words stay with the team. */
export function followAnswered(def: KindDef, s: ItemState, picked: string | undefined): { readonly events: Pending[]; readonly line: string } {
  if (picked === ASK_AGAIN) return { events: [], line: 'one more follow-up is written as a draft, for a person to send' };
  if (picked !== RESOLVE_IT && picked !== WITHDRAW_IT) throw badRequest(`answer ${s.key} with "${ASK_AGAIN}", "${RESOLVE_IT}", or "${WITHDRAW_IT}"; your words go with it`);
  const move = endsOf(def, s.state).get(picked);
  if (!move) throw new HttpError(409, `${s.key} is ${s.state}, which has no such end; move it by hand`, { say: 'This request moved on since it was asked, so nothing was closed.', moved: true });
  const cls = classOf(def, move.to)!;
  const data: EventData = { type: 'moved', from: s.state, to: move.to, class: cls, note: CLOSED[picked], audience: 'public', quiet: true, ...(cls === 'done' ? { grade: 'attested' as const } : {}) };
  return { events: [{ id: s.id, data, move, fixed: true }], line: `it is ${move.to}, and whoever asked reads why` };
}
