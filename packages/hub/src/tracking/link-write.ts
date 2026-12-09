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
import { heldLink, linkTarget, refuseContributor } from './links.ts';
import { askCommitCheck, namedCommit } from './commit-check.ts';
import { membersOf, namedBy } from './gate.ts';
import { isGoal } from './goal.ts';
import type { KindRow } from './kinds.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';
import { isRunTarget, queueRunRead, runIdOf } from '../catalog/runs.ts';

/** Links an item to another item, a box, a view, or a decision record; `remove` takes the link away. */
export async function link(ctx: AppContext, p: Principal, ref: string, input: { rel: string; target: string; remove?: boolean | undefined; share?: number | undefined }, key: string | undefined): Promise<WriteAnswer> {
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
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const answer = await commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const has = s.links.some((l) => l.rel === rel && l.target === target);
    const named = (x: ItemState): ReturnType<typeof namedBy> => namedBy(f.kind.definition, x, members);
    if (input.remove || target === undefined) return has && target !== undefined ? { events: [{ id: s.id, data: { type: 'unlinked', rel, target } }], line: `${s.key} no longer ${rel} ${input.target}`, key: s.key, named } : { events: [], line: `unchanged: ${s.key} has no ${rel} link to ${input.target}`, key: s.key, named };
    const held = s.links.find((l) => l.rel === rel && l.target === target);
    const shareText = share !== undefined ? `, a share of ${share}` : '';
    if (held && (share === undefined || held.share === share)) return { events: [], line: `unchanged: ${s.key} already ${rel} ${input.target}${shareText}`, key: s.key, named };
    if (held) return { events: [{ id: s.id, data: { type: 'linked', rel, target, share: share! } }], line: `${s.key} ${rel} ${input.target}${shareText}`, key: s.key, named };
    const events: { id: string; data: EventData }[] = [];
    // Work keeps one parent, so a new one takes the old one's place; a goal adds the parent beside the ones it has.
    const old = rel === 'part-of' && !goalUp ? s.links.find((l) => l.rel === 'part-of') : undefined;
    if (old) events.push({ id: s.id, data: { type: 'unlinked', rel, target: old.target } });
    events.push({ id: s.id, data: { type: 'linked', rel, target, ...(share !== undefined ? { share } : {}) } });
    return { events, line: `${s.key} ${rel} ${input.target}${shareText}`, key: s.key, named };
  });
  // A run waited on is read at once, so the card says where it stands and who decides it (ORC-1019).
  const run = !input.remove && target && isRunTarget(target) ? runIdOf(target) : undefined;
  if (run) await queueRunRead(ctx.db, p.orgId, run, 'linked');
  return answer;
}

/** The goal kind of a kept item id, or undefined when it names no goal. */
async function goalKindOf(ctx: AppContext, id: string): Promise<Pick<KindRow, 'address' | 'definition'> | undefined> {
  const row = (await ctx.db.query<Pick<KindRow, 'address' | 'definition'>>('select k.address, k.definition from items i join item_kinds k on k.id = i.kind_id where i.id = $1', [id]))[0];
  return row && isGoal(row.definition) ? row : undefined;
}
