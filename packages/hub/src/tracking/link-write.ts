/**
 * The link write (VAN-3006): an item links to another item, a box, a view,
 * a decision record, or proof, and takes a link away. A goal links up to
 * several goals, each link with its share of that parent (VAN-3104); work
 * keeps one parent. A personal goal links up only to a goal kind that takes
 * contributors (VAN-3108).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { LINK_RELS, type EventData, type ItemState, type LinkRel } from './state.ts';
import { findItem, requireAuthor } from './access.ts';
import { epicWork } from './epic-work.ts';
import { heldLink, linkTarget, refuseContributor } from './links.ts';
import { askCommitCheck, namedCommit } from './commit-check.ts';
import { membersOf, namedBy } from './gate.ts';
import { isGoal } from './goal.ts';
import type { KindRow } from './kinds.ts';
import { actorOf, commit, repeat, type WriteAnswer } from './write.ts';
import { inPersonsConversation } from './filing.ts';
import { HttpError } from '../http.ts';
import { takenAway } from './plan-graph.ts';
import { ordersHolding } from './order-items.ts';
import { maybe } from '../db/db.ts';
import { isRunTarget, queueRunRead, runIdOf } from '../catalog/runs.ts';
import { parseShipTarget, shipWords } from './ship-target.ts';
import { openShipWait, readShipSoon } from './ship-waits.ts';

/** The longest line of why a wait carries. */
export const WHY_MAX = 200;

/** What a run working by itself is told when it writes a wait a person took away. */
export const WAIT_TAKEN_AWAY = 'that wait was taken away by a person, or by an agent they asked, and it stays away (VAN-3211): a run working by itself never writes it again. Say why the item should wait in a note on it';

/** What a run working by itself is told when it takes a wait away from work an open order carries. */
export const WAIT_HOLDS_A_START = 'an agent working by itself takes no wait away from work an open order carries (VAN-3200): what it held would start, and a start is a person\'s. Propose it: a link change with remove: true, which the item\'s person accepts (guide#delegations-and-proposals)';

/** Links an item to another item, a box, a view, or a decision record; `remove` takes the link away. A wait may say `why` in one line. */
export async function link(ctx: AppContext, p: Principal, ref: string, input: { rel: string; target: string; remove?: boolean | undefined; share?: number | undefined; why?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  if (!(LINK_RELS as readonly string[]).includes(input.rel)) throw badRequest(`a link is one of ${LINK_RELS.join(', ')}`);
  const rel = input.rel as LinkRel;
  // A commit named by hand is checked by the git connector that reads it before it is proof (VAN-3037).
  const named = rel === 'proof' && !input.remove ? namedCommit(input.target) : undefined;
  if (named) return askCommitCheck(ctx, p, f, named);
  // Taking a link away finds the one the item holds, never the thing it names, which may be gone.
  const target = input.remove ? await heldLink(ctx, p, f, rel, input.target) : await linkTarget(ctx, p, f, rel, input.target);
  // A goal sits under several goals, each link up with its share of that parent (VAN-3104).
  const up = rel === 'part-of' && !input.remove && target !== undefined && isGoal(f.kind.definition) ? await goalKindOf(ctx, target) : undefined;
  const goalUp = up !== undefined;
  if (up) await refuseContributor(ctx.db, f.item.workspaceId, up, input.target);
  const share = input.share;
  if (share !== undefined && (input.remove || !goalUp)) throw badRequest('a share belongs only on a goal linked part-of a goal: its share of that parent, 0 to 100 (VAN-3104)');
  if (share !== undefined && !(Number.isFinite(share) && share >= 0 && share <= 100)) throw badRequest(`a share is a number from 0 to 100; got ${share}`);
  const why = input.why?.trim();
  if (why !== undefined && (input.remove || rel !== 'waits-on')) throw badRequest('why belongs only on a new wait (rel waits-on): one line that says why the item must wait');
  if (why !== undefined && (!why || why.length > WHY_MAX || why.includes('\n'))) throw badRequest(`why is one line of at most ${WHY_MAX} characters`);
  const alone = rel === 'waits-on' && target !== undefined && p.agent !== undefined && !(await inPersonsConversation(ctx.db, p.orgId, actorOf(p)));
  // A wait anyone but the hub took away is a person's word, and no run working by itself writes it again (VAN-3211).
  if (alone && !input.remove && (await takenAway(ctx.db, f.item.id, target!))) throw new HttpError(403, `${f.item.key} no longer waits on ${input.target}: ${WAIT_TAKEN_AWAY}`);
  // What a wait holds starts when the wait goes, and a start is a person's (VAN-3200).
  if (alone && input.remove && (await maybe(ctx.db, `select 1 as x where exists ${ordersHolding('$1')}`, [f.item.id]))) throw new HttpError(403, `${f.item.key} still waits on ${input.target}: ${WAIT_HOLDS_A_START}`);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  // An order that names an epic carries the epic's open work in its place, never the epic (VAN-3211).
  const work = rel === 'waits-on' && !input.remove && target !== undefined && f.kind.definition.root === 'order' ? await epicWork(ctx.db, target) : [];
  const ship = rel === 'waits-on' && !input.remove && target ? parseShipTarget(target) : undefined;
  const answer = await commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const has = s.links.some((l) => l.rel === rel && l.target === target);
    const named = (x: ItemState): ReturnType<typeof namedBy> => namedBy(f.kind.definition, x, members);
    if (work.length) {
      const fresh = work.filter((w) => !w.carried && !s.links.some((l) => l.rel === rel && l.target === w.id));
      if (!fresh.length) return { events: [], line: `unchanged: ${input.target} is an epic, and an order already carries each of its open parts`, key: s.key, named };
      const free = fresh.filter((w) => !w.waits).length;
      return { events: fresh.map((w) => ({ id: s.id, data: { type: 'linked' as const, rel, target: w.id } })), line: `${input.target} is an epic, so ${s.key} carries its open work, never the epic (VAN-3211): ${fresh.map((w) => w.key).join(', ')}. ${free} of ${fresh.length} wait on nothing and start at once, each with a builder of its own`, key: s.key, named };
    }
    if (input.remove || target === undefined) return has && target !== undefined ? { events: [{ id: s.id, data: { type: 'unlinked', rel, target } }], line: `${s.key} no longer ${rel} ${input.target}`, key: s.key, named } : { events: [], line: `unchanged: ${s.key} has no ${rel} link to ${input.target}`, key: s.key, named };
    const held = s.links.find((l) => l.rel === rel && l.target === target);
    const shareText = share !== undefined ? `, a share of ${share}` : '';
    // A release or a pipeline: the wait's own row is opened with its link, and one that ended is opened anew.
    if (ship) {
      const { again } = await openShipWait(tx, s.orgId, s.id, ship);
      const linked = { type: 'linked' as const, rel, target, ...(why ? { why } : {}) };
      if (held && !again) return { events: [], line: `unchanged: ${s.key} already waits on ${shipWords(ship)}`, key: s.key, named };
      const events: { id: string; data: EventData }[] = [...(held ? [{ id: s.id, data: { type: 'unlinked' as const, rel, target } }] : []), { id: s.id, data: linked }];
      return { events, line: `${s.key} waits on ${shipWords(ship)}${why ? `: ${why}` : ''}. End your turn when nothing else is left to do: the hub reads it, and wakes you here when it ends, well or not`, key: s.key, named };
    }
    if (held && (share === undefined || held.share === share)) return { events: [], line: `unchanged: ${s.key} already ${rel} ${input.target}${shareText}`, key: s.key, named };
    if (held) return { events: [{ id: s.id, data: { type: 'linked', rel, target, share: share! } }], line: `${s.key} ${rel} ${input.target}${shareText}`, key: s.key, named };
    const events: { id: string; data: EventData }[] = [];
    // Work keeps one parent, so a new one takes the old one's place; a goal adds the parent beside the ones it has.
    const old = rel === 'part-of' && !goalUp ? s.links.find((l) => l.rel === 'part-of') : undefined;
    if (old) events.push({ id: s.id, data: { type: 'unlinked', rel, target: old.target } });
    events.push({ id: s.id, data: { type: 'linked', rel, target, ...(share !== undefined ? { share } : {}), ...(why ? { why } : {}) } });
    return { events, line: `${s.key} ${rel} ${input.target}${shareText}${why ? `: ${why}` : ''}`, key: s.key, named };
  });
  // A run waited on is read at once, so the card says where it stands and who decides it (ORC-1019).
  const run = !input.remove && target && isRunTarget(target) ? runIdOf(target) : undefined;
  if (run) await queueRunRead(ctx.db, p.orgId, run, 'linked');
  // So is where a commit waited on stands: its connector runs now, so a wait already over ends at once.
  if (ship) await readShipSoon(ctx, p.orgId, ship.repository);
  return answer;
}

/** The goal kind of a kept item id, or undefined when it names no goal. */
async function goalKindOf(ctx: AppContext, id: string): Promise<Pick<KindRow, 'address' | 'definition'> | undefined> {
  const row = (await ctx.db.query<Pick<KindRow, 'address' | 'definition'>>('select k.address, k.definition from items i join item_kinds k on k.id = i.kind_id where i.id = $1', [id]))[0];
  return row && isGoal(row.definition) ? row : undefined;
}
