/**
 * A request waits on the work it became (VAN-3155). Its proof resolves it;
 * this file keeps the two things proof cannot say: what happens when all
 * of that work was dropped, which the hub asks the request's owner, and the
 * one pass that settles requests accepted while accepting closed them.
 * Built work whose every part was dropped is the same: nothing shipped, so
 * the hub never makes it done, and asks its owner whether to drop it.
 */
import { maybe, type Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { classOf, rootOf, stateOf, type KindDef } from './kinds.ts';
import { membersOf, namedBy, namesWork } from './gate.ts';
import { endedItems } from './ended.ts';
import { DROPPED_HEAD, droppedPartsQuestion, droppedWorkQuestion, PARTS_DROPPED_HEAD, type DroppedWork } from './hub-questions.ts';
import { isWork } from './proof-close.ts';
import type { QuestionShape } from './question-shape.ts';
import { isTicketTarget, parseTicket, ticketState } from './tickets.ts';
import { hubAsksOf } from './questions.ts';
import { append, HUB, stateById } from './store.ts';
import { lockItems } from './feed.ts';
import type { ItemState } from './state.ts';
import { proofGrade, readProof, waitsOnProof, type Proof } from './worked.ts';

/** Whether an item stands where a request waits on its work: a state its kind's accept moves into. */
export const waitsOnWork = (def: KindDef, state: string): boolean => rootOf(def) === 'request' && def.moves.some((m) => m.to === state && namesWork(m));

/** Whether the work a request named, or the parts of an item, were all dropped: there were some, every piece is parked, and nothing else proves it. An action that did not finish is no dropped work: its own question asks what follows. */
export const allDropped = (p: Pick<Proof, 'items' | 'commits' | 'boxes' | 'verified'>): boolean => p.items.length > 0 && p.items.every((i) => i.class === 'parked' && !i.run) && !p.commits.length && !p.boxes.length && !p.verified.length;

/** Whether the hub may ask an item's owner to drop it with its parts: open built work nobody set aside. */
const asksToDrop = (def: KindDef, s: Pick<ItemState, 'class' | 'state'>): boolean => isWork(def) && (s.class === 'not-started' || s.class === 'in-progress') && !stateOf(def, s.state)?.aside;

const hasDroppedPart = async (tx: Db, s: Pick<ItemState, 'id'>): Promise<boolean> => !!(await maybe(tx, "select 1 as x from items where parent_id = $1 and class = 'parked' limit 1", [s.id]));

/** Whether an item may have to ask about its dropped parts, or take that question back, so its proof is read on a kind proof never moves. */
export const mayAskToDrop = async (tx: Db, def: KindDef, s: ItemState): Promise<boolean> => asksToDrop(def, s) && (s.questions.some((q) => q.header === PARTS_DROPPED_HEAD) || (await hasDroppedPart(tx, s)));

/** Whether nothing is left of what an item was to become: all of a request's work, or every part of any other item. */
export const nothingLeft = async (tx: Db, def: KindDef, s: ItemState, proof: Proof): Promise<boolean> => allDropped(proof) && (rootOf(def) === 'request' || (await hasDroppedPart(tx, s)));

/**
 * Whether a request somebody opened again still has only what closed it
 * before: no proof and no line met since. The one who asked said that was
 * not it, so the hub leaves it for a person to close, or for new proof.
 */
export async function onOldProof(tx: Db, def: KindDef, s: Pick<ItemState, 'id' | 'class'>, proofAt: string | null): Promise<boolean> {
  if (rootOf(def) !== 'request' || s.class === 'done' || s.class === 'parked') return false;
  const closed = def.states.filter((x) => x.class === 'done' || x.class === 'parked').map((x) => x.id);
  const back = await maybe<{ at: Date; ticked: boolean }>(
    tx,
    `select m.at, exists (select 1 from item_events t where t.item_id = m.item_id and t.position > m.position and t.type = 'ticked') as ticked
       from item_events m where m.item_id = $1 and m.type = 'moved' and m.data ->> 'from' = any($2::text[]) and m.data ->> 'class' in ('not-started', 'in-progress')
      order by m.position desc limit 1`,
    [s.id, closed],
  );
  return !!back && !back.ticked && (proofAt === null || Date.parse(proofAt) <= +new Date(back.at));
}

/**
 * Where an item goes back to when it waits only on proof and its every
 * part was dropped: the state it came from, as failed delivery goes back
 * (VAN-3064), since no proof will come and only from there can its owner
 * drop it.
 */
export function backFromProof(def: KindDef, s: Pick<ItemState, 'class' | 'state' | 'enteredFrom'>): string | undefined {
  const back = s.enteredFrom;
  if (!isWork(def) || s.class !== 'in-progress' || !waitsOnProof(def, s.state) || !back || back === s.state) return undefined;
  const to = stateOf(def, back);
  return to && (to.class === 'not-started' || to.class === 'in-progress') && !waitsOnProof(def, back) ? back : undefined;
}

/**
 * Each dropped piece of a request's work as its question names it: how it
 * ended and what took its place. A piece kept in another space of this hub
 * is named by its key alone, since the request's readers may not open it.
 */
async function droppedWork(db: Db, orgId: string, s: Pick<ItemState, 'id' | 'workspaceId' | 'links'>, proof: Proof): Promise<DroppedWork[]> {
  const mine = await db.query<{ id: string; key: string }>('select id, key from items where org_id = $1 and workspace_id = $2 and key = any($3::text[]) order by key', [orgId, s.workspaceId, proof.items.filter((i) => !i.ticket).map((i) => i.key)]);
  const ends = await endedItems(db, mine.map((r) => r.id), (next) => ({ sql: `i.workspace_id = $${next}`, params: [s.workspaceId] }));
  const byKey = new Map([...ends.values()].map((e) => [e.key, e]));
  const out: DroppedWork[] = proof.items.filter((i) => !i.ticket).map((i) => byKey.get(i.key) ?? { key: i.key, next: [] });
  for (const l of s.links.filter((x) => x.rel === 'proof' && isTicketTarget(x.target))) {
    const t = await ticketState(db, s.id, 'proof', l.target);
    out.push({ key: parseTicket(l.target)?.key ?? l.target, ...(t.title ? { title: t.title } : {}), ...(t.url ? { url: t.url } : {}), ...(t.ended ?? { next: [] }) });
  }
  return out;
}

/** What a question says, to tell whether the hub would say it otherwise now. */
const saying = (text: string, q: Pick<QuestionShape, 'before' | 'choices'>): string => JSON.stringify([text, q.before, q.choices?.map((c) => [c.label, c.line, c.then])]);

/**
 * Asks a request's owner what becomes of it when all its work was dropped
 * (VAN-3155), once for each time it was taken on: a question already
 * answered since its newest move stands. An open one follows the facts: it
 * is put in new words when the hub learns why the work was dropped or what
 * took its place, and taken back once some of the work is open again. Built
 * work whose every part was dropped is asked about the same way, once for
 * each time its last part is dropped.
 */
export async function askDropped(tx: Db, orgId: string, def: KindDef, s: ItemState, proof: Proof, dropped: boolean, named: (x: ItemState) => ReturnType<typeof namedBy>): Promise<ItemState> {
  const request = rootOf(def) === 'request';
  if (request ? !waitsOnWork(def, s.state) : !asksToDrop(def, s)) return s;
  const head = request ? DROPPED_HEAD : PARTS_DROPPED_HEAD;
  const ask = request ? droppedWorkQuestion : droppedPartsQuestion;
  const open = s.questions.find((x) => x.header === head && x.by === null);
  if (!dropped) {
    if (!open || !proof.items.some((i) => i.class !== 'parked')) return s;
    return append(tx, { orgId, itemId: s.id, before: s, data: { type: 'withdrawn', asked: open.id, note: `${s.key} has work again, so there is nothing to answer.` }, actor: HUB, key: undefined, answer: `${s.key}: withdrew its question`, named });
  }
  if (!s.owner) return s;
  if (!open) {
    // The hub moves work as people come and go, so work counts from its newest dropped part, and a request from its own newest move.
    const asked = await maybe(
      tx,
      `select 1 as x from item_events e where e.item_id = $1 and e.type = 'asked' and e.data ->> 'header' = $2 and e.position > coalesce((select max(m.position) from item_events m where m.type = 'moved' and ${request ? 'm.item_id = $1' : "m.data ->> 'class' = 'parked' and m.item_id in (select c.id from items c where c.parent_id = $1)"}), 0)`,
      [s.id, head],
    );
    return asked ? s : hubAsksOf(tx, orgId, s, [s.owner], ask(s.key, await droppedWork(tx, orgId, s, proof)), named);
  }
  const q = ask(s.key, await droppedWork(tx, orgId, s, proof));
  if (saying(open.text, open) === saying(q.text, q.shape)) return s;
  return append(tx, { orgId, itemId: s.id, before: s, data: { type: 'reworded', asked: open.id, text: q.text, ...q.shape }, actor: HUB, key: undefined, answer: `${s.key}: put its question in new words`, named });
}

/** The note on the quiet move that settles a request accepted before it waited on its work. */
const SETTLED = 'resolved quietly: it was accepted before a request stayed open until its work was done, and none of its work is open';

/** The ids of a request kind's items that the definition `def` takes out of done: they were accepted when accepting closed a request. */
export async function closedByAccept(tx: Db, kindId: string, def: KindDef): Promise<string[]> {
  if (rootOf(def) !== 'request') return [];
  const open = def.states.filter((x) => x.class !== 'done' && waitsOnWork(def, x.id)).map((x) => x.id);
  if (!open.length) return [];
  return (await tx.query<{ id: string }>("select id from items where kind_id = $1 and class = 'done' and state = any($2::text[]) order by number", [kindId, open])).map((r) => r.id);
}

/**
 * The one pass over requests accepted before they waited on their work
 * (VAN-3155): each whose work is all closed, or that named none, moves to
 * done by the hub's proof move and tells nobody; one whose work is open
 * stays under way, and its proof resolves it when that work is done. Runs
 * in the transaction that took them out of done, on the ids
 * `closedByAccept` read before it, so it runs once.
 */
export async function settleAccepted(tx: Db, orgId: string, def: KindDef, ids: readonly string[], log: Logger): Promise<number> {
  if (!ids.length) return 0;
  await lockItems(tx, ids);
  const members = await membersOf(tx, orgId, def);
  let settled = 0;
  for (const id of ids) {
    const s = await stateById(tx, id, true);
    if (!s || !waitsOnWork(def, s.state)) continue;
    const proof = await readProof(tx, s, true);
    if (proof.items.some((i) => i.class !== 'done' && i.class !== 'parked')) continue;
    const to = def.moves.find((m) => m.from === s.state && (m.who ?? []).includes('proof') && classOf(def, m.to) === 'done')?.to;
    if (!to) continue;
    const grade = proof.items.some((i) => i.class === 'done') ? proofGrade(proof) : 'attested';
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: 'done', note: SETTLED, grade }, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to}: ${SETTLED}`, named: (x) => namedBy(def, x, members) });
    settled++;
  }
  log.info('requests.settled', { items: ids.length, settled });
  return settled;
}
