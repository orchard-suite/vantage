/**
 * Nobody is a fault, never a state (ORC-4026 point 2). The check that
 * carries orders reads who moves next on each open item its pass touched,
 * and mends or raises each fault in the same pass:
 *
 * - unowned: the hub works its owner out before it asks anyone (VAN-0014
 *   point 4): the steward of the scope it serves, then the person who
 *   asked for it, then its space's owner, then the one person its space
 *   has. Only when its space has several people and no rule picks one are
 *   they asked, with each of them as a choice, and the one picked owns it.
 *   An item a tracker mirrors is never mended here: its owner is set in
 *   the tracker, and Vantage cannot change it (VAN-3076).
 * - orphan: its owner is asked whether its shipped work is done or what is
 *   left, so the answer closes it or writes its next line (VAN-3129).
 *
 * Either act makes someone its mover, so the same fault is never raised
 * twice. A fault nobody can be told of is logged, and stays counted.
 *
 * The check withdraws its own question once it is settled: the owner's,
 * when the item has an owner now or a tracker mirrors it; the orphan's,
 * when an open line, an open part, a wait, or a gate says what is left, or
 * the item was closed or set aside. It looks at every item that holds one,
 * not only those the pass touched, so a question raised before a rule
 * changed closes too.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { LEFT_NAMED, SHIPS_AS_WORK, openPartsOf } from './facts.ts';
import { itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById, type KindDef } from './kinds.ts';
import { liveMirrors } from './mirrored.ts';
import type { Fault } from './mover.ts';
import { moversOf } from './movers.ts';
import { RULE_WORDS } from './owner.ts';
import { keepsDesk } from '../service-desk/roster.ts';
import { isRequest } from './risk.ts';
import { hubAsksOf } from './questions.ts';
import { CANDIDATES_MAX, ORPHAN_HEAD, orphanQuestion, type Candidate } from './hub-questions.ts';
import type { ItemState, Owner, Question } from './state.ts';
import { defaultsAt } from './took-on.ts';
import { append, HUB, stateById } from './store.ts';

/** What the check did about one fault, or about its own question once settled. */
export type Mend = 'owned' | 'raised' | 'untold' | 'withdrawn';

/** The header of the question that asks who owns an item: how the check knows its own ask. */
const OWNER_ASK = 'Who owns it?';

/** The check's own question of one header on an item, when one is open. */
const ownAsk = (item: ItemState, header: string): Question | undefined => item.questions.find((q) => q.header === header && q.by === null && q.agent === null);

/** Withdraws the check's question on one item when `settled`, read on the item locked, says why it no longer stands; answers whether it did. */
async function withdrawAsk(ctx: AppContext, orgId: string, itemId: string, header: string, what: string, settled: (tx: Db, s: ItemState) => Promise<string | undefined>): Promise<string | undefined> {
  return itemTransaction(ctx.db, async (tx) => {
    const s = await stateById(tx, itemId, true);
    const q = s && ownAsk(s, header);
    const kind = s && (await kindById(tx, s.kindId));
    if (!s || !q || !kind) return undefined;
    const note = await settled(tx, s);
    if (!note) return undefined;
    const members = await membersOf(tx, orgId, kind.definition);
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'withdrawn', asked: q.id, note }, actor: HUB, key: undefined, answer: `${s.key}: withdrew its ${what} question`, named: (x) => namedBy(kind.definition, x, members) });
    return s.key;
  });
}

/** Withdraws the check's owner question on each item where it is settled; answers the keys it withdrew on. */
async function settleOwnerAsks(ctx: AppContext, orgId: string): Promise<string[]> {
  const rows = await ctx.dbRead.query<{ id: string; workspace_id: string }>("select id, workspace_id from items where org_id = $1 and class not in ('done', 'parked') and questions <> '[]'::jsonb and questions @> $2::jsonb", [orgId, JSON.stringify([{ header: OWNER_ASK }])]);
  if (!rows.length) return [];
  const mirrors = await liveMirrors(ctx.dbRead, rows.map((r) => r.workspace_id));
  const out: string[] = [];
  for (const r of rows) {
    const key = await withdrawAsk(ctx, orgId, r.id, OWNER_ASK, 'owner', async (_tx, s) => (mirrors.has(s.workspaceId) ? `${s.key} is mirrored from its tracker, so its owner is set there.` : s.owner ? `${s.key} has an owner now.` : undefined));
    if (key) out.push(key);
  }
  return out;
}

/** The orphan's question on an item no longer stands: something on it says what is left, it is closed or set aside, or its kind is not work a release finishes. */
const ORPHAN_SETTLED = `(i.class in ('done', 'parked') or not ${SHIPS_AS_WORK} or ${LEFT_NAMED})`;

/** Withdraws the orphan's question on each item where it no longer stands; answers the keys it withdrew on. */
async function settleOrphanAsks(ctx: AppContext, orgId: string): Promise<string[]> {
  const rows = await ctx.dbRead.query<{ id: string }>(`select i.id from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.questions <> '[]'::jsonb and i.questions @> $2::jsonb and ${ORPHAN_SETTLED}`, [orgId, JSON.stringify([{ header: ORPHAN_HEAD }])]);
  const out: string[] = [];
  for (const r of rows) {
    const key = await withdrawAsk(ctx, orgId, r.id, ORPHAN_HEAD, 'done', async (tx, s) => {
      if (s.class === 'done' || s.class === 'parked') return `${s.key} is closed.`;
      const still = await maybe<{ parts: string | null; work: boolean }>(tx, `select ${SHIPS_AS_WORK} as work, (select string_agg(c.key, ', ' order by c.number) from (${openPartsOf('i.id')}) c) as parts from items i join item_kinds k on k.id = i.kind_id where i.id = $1 and ${ORPHAN_SETTLED}`, [s.id]);
      return still && (!still.work ? `A release does not finish ${s.key}.` : still.parts ? `Work is left on ${s.key}: its open parts are ${still.parts}.` : `${s.key} says itself what is left.`);
    });
    if (key) out.push(key);
  }
  return out;
}

/** Who is told of an orphan: the item's owner, else its space's owner. */
async function toldOf(db: Db, item: ItemState): Promise<Owner | null> {
  if (item.owner) return item.owner;
  const w = await maybe<{ owner: string | null }>(db, 'select owner_user_id as owner from workspaces where id = $1', [item.workspaceId]);
  return w?.owner ? { kind: 'user', id: w.owner } : null;
}

/**
 * The people who could own an item of a space: everyone the space grants
 * by name. The one who last changed the item comes first, as the hub's
 * pick; else the one who has been in the space longest.
 */
async function candidates(db: Db, item: ItemState): Promise<{ readonly people: Candidate[]; readonly because: string }> {
  const rows = await db.query<{ id: string; name: string; acted: Date | null }>(
    `select u.id, coalesce(nullif(u.display_name, ''), u.email, u.subject) as name,
            (select max(e.at) from item_events e where e.item_id = $3 and e.actor_id = u.id) as acted
       from users u join grants g on g.subject_kind = 'user' and g.subject_id = u.id and g.workspace_id = $2
      where u.org_id = $1 and u.disabled_at is null
      group by u.id
      order by acted desc nulls last, min(g.created_at), u.id
      limit ${CANDIDATES_MAX}`,
    [item.orgId, item.workspaceId, item.id],
  );
  const people = rows.map((r): Candidate => ({ owner: { kind: 'user', id: r.id }, name: r.name }));
  return { people, because: rows[0]?.acted ? 'the last person to change it' : 'the person longest in its space' };
}

/** Gives an item with no owner the one a rule names, else the hub's own pick from its space's people. */
async function mendUnowned(tx: Db, orgId: string, s: ItemState, def: KindDef, named: (x: ItemState) => ReturnType<typeof namedBy>): Promise<Mend> {
  const ruled = await defaultsAt(tx, def, orgId, s.workspaceId, s.scope, s.askerId);
  const own = (owner: Owner, why: string) => append(tx, { orgId, itemId: s.id, before: s, data: { type: 'assigned', owner }, actor: HUB, key: undefined, answer: `${s.key}: ${why} owns it, since nobody did`, named });
  if (ruled.owner && ruled.rule) {
    await own(ruled.owner, RULE_WORDS[ruled.rule]);
    return 'owned';
  }
  // Nobody has it yet, and a desk's people take it from their queue.
  if (!ruled.owner && isRequest(def) && (await keepsDesk(tx, orgId, s.workspaceId))) return 'untold';
  const { people, because } = await candidates(tx, s);
  if (!people.length) return 'untold';
  // The hub picks and says why (VAN-3186 point 2): whoever it picks moves the item on if it is not theirs. It never asks who owns one.
  await own(people[0]!.owner, people.length === 1 ? 'the one person in its space' : because);
  return 'owned';
}

/** Mends or raises one fault on an item the caller holds locked. */
async function mend(tx: Db, orgId: string, s: ItemState, fault: Fault): Promise<Mend | undefined> {
  const kind = await kindById(tx, s.kindId);
  if (!kind) return undefined;
  const members = await membersOf(tx, orgId, kind.definition);
  const named = (x: ItemState) => namedBy(kind.definition, x, members);
  // The fault was read before the lock: an item another pass gave an owner since has no fault left, and is never asked the orphan's question.
  if (fault === 'unowned') return s.owner ? undefined : mendUnowned(tx, orgId, s, kind.definition, named);
  const told = await toldOf(tx, s);
  if (!told) return 'untold';
  await hubAsksOf(tx, orgId, s, [told], orphanQuestion(s.key), named);
  return 'raised';
}

/** Mends or raises each fault among the open items named; answers what it did, by item key. */
export async function mendMovers(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<Map<string, Mend>> {
  const done = new Map<string, Mend>();
  for (const key of [...(await settleOwnerAsks(ctx, orgId)), ...(await settleOrphanAsks(ctx, orgId))]) {
    done.set(key, 'withdrawn');
    ctx.log.info('mover.ask.withdrawn', { item: key });
  }
  const faulty = (await moversOf(ctx, orgId, ids)).filter((m) => m.mover.kind === 'nobody');
  const mirrors = await liveMirrors(ctx.dbRead, faulty.map((m) => m.item.workspaceId));
  for (const { item, mover } of faulty) {
    if (mover.kind !== 'nobody' || mirrors.has(item.workspaceId)) continue;
    const did = await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, item.id, true);
      if (!s || s.class === 'done' || s.class === 'parked' || s.questions.length) return undefined;
      return mend(tx, orgId, s, mover.fault);
    });
    if (did) done.set(item.key, did);
    if (did === 'untold') ctx.log.warn('mover.fault.untold', { item: item.key, fault: mover.fault, workspace: item.workspaceId });
    else ctx.log.info('mover.fault.mended', { item: item.key, fault: mover.fault, mend: did ?? 'moved' });
  }
  return done;
}

/** The header of the question the hub asked before it worked an owner out itself: words only, to one person, with no choices. */
const OLD_OWNER_HEADER = 'Who owns it?';

/**
 * Takes back every open "Who owns it?" question of the old kind, the one
 * with an empty box (VAN-0014 point 4), and gives its item the owner the
 * rule names; an item no rule covers takes the hub's pick from its
 * space's people. The hub runs it with its migrations; a second run
 * finds none.
 */
export async function retireOwnerQuestions(db: Db): Promise<number> {
  const rows = await db.query<{ id: string; org_id: string }>(`select id, org_id from items where class not in ('done', 'parked') and questions @> $1::jsonb order by org_id, number`, [JSON.stringify([{ header: OLD_OWNER_HEADER, words: true, by: null }])]);
  let retired = 0;
  for (const r of rows) {
    retired += await itemTransaction(db, async (tx) => {
      let s = await stateById(tx, r.id, true);
      const kind = s ? await kindById(tx, s.kindId) : undefined;
      if (!s || !kind) return 0;
      const members = await membersOf(tx, r.org_id, kind.definition);
      const named = (x: ItemState) => namedBy(kind.definition, x, members);
      const old = s.questions.filter((q) => q.header === OLD_OWNER_HEADER && q.words && q.by === null && !q.agent);
      for (const q of old) s = await append(tx, { orgId: r.org_id, itemId: s.id, before: s, data: { type: 'withdrawn', asked: q.id, note: 'The hub works the owner out itself now, and asks only when it cannot.' }, actor: HUB, key: undefined, answer: `${s.key}: took back its question of who owns it`, named });
      // A mirrored item's owner is set in its tracker.
      if (old.length && !s.owner && !s.questions.length && !(await liveMirrors(tx, [s.workspaceId])).size) await mendUnowned(tx, r.org_id, s, kind.definition, named);
      return old.length;
    });
  }
  return retired;
}
