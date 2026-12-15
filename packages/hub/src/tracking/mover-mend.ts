/**
 * Nobody is a fault, never a state (ORC-4026 point 2). The check that
 * carries orders reads who moves next on each open item its pass touched,
 * and mends or raises each fault in the same pass:
 *
 * - unowned: the steward of the scope it serves becomes its owner, as a
 *   new item takes one; with no steward, its space's owner is asked who
 *   answers for it. An item a tracker mirrors is never mended here: its
 *   owner is set in the tracker, and Vantage cannot change it (VAN-3076).
 * - orphan: its owner is asked whether its shipped work is done or what is
 *   left, so the answer closes it or writes its next line (VAN-3129).
 *
 * Either act makes someone its mover, so the same fault is never raised
 * twice. A fault nobody can be told of is logged, and stays counted.
 *
 * The check withdraws its own owner question once it is settled: the item
 * has an owner now, or a tracker mirrors it. It looks at every open item
 * that holds one, not only those the pass touched, so a question raised
 * before a rule changed closes too.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { liveMirrors } from './mirrored.ts';
import type { Nobody } from './mover.ts';
import { moversOf } from './movers.ts';
import { stewardOf } from './owner.ts';
import { hubAsksOf } from './questions.ts';
import type { ItemState, Owner, Question } from './state.ts';
import { append, HUB, stateById, statesByIds } from './store.ts';

/** What the check did about one fault, or about its own owner question once settled. */
export type Mend = 'owned' | 'raised' | 'untold' | 'withdrawn';

/** The header of the question that asks who owns an item: how the check knows its own ask. */
const OWNER_ASK = 'Who owns it?';

/** The check's own owner question on an item, when one is open. */
const ownerAsk = (item: ItemState): Question | undefined => item.questions.find((q) => q.header === OWNER_ASK && q.by === null && q.agent === null);

/** Open items that hold the check's own owner question. */
async function askedOwners(ctx: AppContext, orgId: string): Promise<string[]> {
  const rows = await ctx.dbRead.query<{ id: string }>("select id from items where org_id = $1 and class not in ('done', 'parked') and questions <> '[]'::jsonb and questions @> $2::jsonb", [orgId, JSON.stringify([{ header: OWNER_ASK }])]);
  return rows.map((r) => r.id);
}

/** Withdraws the check's owner question on each item where it is settled; answers the keys it withdrew on. */
async function settleOwnerAsks(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<string[]> {
  const asked = (await statesByIds(ctx.dbRead, [...new Set([...ids, ...(await askedOwners(ctx, orgId))])])).filter((s) => s.class !== 'done' && s.class !== 'parked' && ownerAsk(s));
  if (!asked.length) return [];
  const mirrors = await liveMirrors(ctx.dbRead, asked.map((s) => s.workspaceId));
  const out: string[] = [];
  for (const item of asked) {
    const mirrored = mirrors.has(item.workspaceId);
    if (!item.owner && !mirrored) continue;
    const kind = await kindById(ctx.dbRead, item.kindId);
    if (!kind) continue;
    await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, item.id, true);
      const q = s && ownerAsk(s);
      if (!s || !q) return;
      const members = await membersOf(tx, orgId, kind.definition);
      const note = mirrored ? `${s.key} is mirrored from its tracker, so its owner is set there.` : `${s.key} has an owner now.`;
      await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'withdrawn', asked: q.id, note }, actor: HUB, key: undefined, answer: `${s.key}: withdrew its owner question`, named: (x) => namedBy(kind.definition, x, members) });
      out.push(s.key);
    });
  }
  return out;
}

/** The owner a rule gives an item with none: its scope's steward. */
async function ruledOwner(ctx: AppContext, item: ItemState): Promise<Owner | null> {
  const scope = item.scope ?? (await maybe<{ scope: string | null }>(ctx.dbRead, 'select scope from workspaces where id = $1', [item.workspaceId]))?.scope;
  return scope ? stewardOf(ctx.dbRead, item.orgId, scope) : null;
}

/** Who is told of a fault no rule mends: the item's owner, else its space's owner. */
async function toldOf(ctx: AppContext, item: ItemState): Promise<Owner | null> {
  if (item.owner) return item.owner;
  const w = await maybe<{ owner: string | null }>(ctx.dbRead, 'select owner_user_id as owner from workspaces where id = $1', [item.workspaceId]);
  return w?.owner ? { kind: 'user', id: w.owner } : null;
}

/** The question that raises a fault to a person, in the chat's shape (VAN-3147). */
function raise(item: ItemState, fault: Nobody['fault']): { readonly text: string; readonly shape: { header: string; why: string; choices?: { label: string; line: string; pick?: true; because?: string }[]; words?: true } } {
  if (fault === 'orphan') {
    return {
      text: `**Is ${item.key} done?** A release carries every commit that names it, and nothing says what is left, so nobody will move it. Close it, or say what is left as lines of its Done when.`,
      shape: { header: 'Done, or what is left?', why: 'Nobody moves it until you say.', choices: [{ label: 'It is done', line: 'Close it as shipped.', pick: true, because: 'Its commits all shipped.' }, { label: 'Work is left', line: 'Say what, and it becomes lines of its Done when.' }] },
    };
  }
  return { text: `**Who answers for ${item.key}?** It waits on its owner, and it has none, and no steward of its scope is named. Name its owner.`, shape: { header: 'Who owns it?', why: 'Nobody moves it until it has an owner.', words: true } };
}

/** Mends or raises each fault among the open items named; answers what it did, by item key. */
export async function mendMovers(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<Map<string, Mend>> {
  const done = new Map<string, Mend>();
  for (const key of await settleOwnerAsks(ctx, orgId, ids)) {
    done.set(key, 'withdrawn');
    ctx.log.info('mover.ask.withdrawn', { item: key });
  }
  const faulty = (await moversOf(ctx, orgId, ids)).filter((m) => m.mover.kind === 'nobody');
  const mirrors = await liveMirrors(ctx.dbRead, faulty.map((m) => m.item.workspaceId));
  for (const { item, kind, mover } of faulty) {
    if (mover.kind !== 'nobody' || mirrors.has(item.workspaceId)) continue;
    const owner = mover.fault === 'unowned' ? await ruledOwner(ctx, item) : null;
    const told = owner ? null : await toldOf(ctx, item);
    if (!owner && !told) {
      done.set(item.key, 'untold');
      ctx.log.warn('mover.fault.untold', { item: item.key, fault: mover.fault, workspace: item.workspaceId });
      continue;
    }
    await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, item.id, true);
      if (!s || s.class === 'done' || s.class === 'parked' || s.questions.length) return;
      const members = await membersOf(tx, orgId, kind.definition);
      const named = (x: ItemState) => namedBy(kind.definition, x, members);
      if (owner && !s.owner) {
        await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'assigned', owner }, actor: HUB, key: undefined, answer: `${s.key}: its scope's steward owns it, since nobody moved it`, named });
        done.set(s.key, 'owned');
        return;
      }
      const { text, shape } = raise(s, mover.fault);
      await hubAsksOf(tx, orgId, s, [told!], text, named, shape);
      done.set(s.key, 'raised');
    });
    ctx.log.info('mover.fault.mended', { item: item.key, fault: mover.fault, mend: done.get(item.key) ?? 'moved' });
  }
  return done;
}
