/**
 * Nobody is a fault, never a state (ORC-4026 point 2). The check that
 * carries orders reads who moves next on each open item its pass touched,
 * and mends or raises each fault in the same pass:
 *
 * - unowned: the steward of the scope it serves becomes its owner, as a
 *   new item takes one; with no steward, its space's owner is asked who
 *   answers for it.
 * - orphan: its owner is asked whether its shipped work is done or what is
 *   left, so the answer closes it or writes its next line (VAN-3129).
 *
 * Either act makes someone its mover, so the same fault is never raised
 * twice. A fault nobody can be told of is logged, and stays counted.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import type { Nobody } from './mover.ts';
import { moversOf } from './movers.ts';
import { stewardOf } from './owner.ts';
import { hubAsksOf } from './questions.ts';
import type { ItemState, Owner } from './state.ts';
import { append, HUB, stateById } from './store.ts';

/** What the check did about one fault. */
export type Mend = 'owned' | 'raised' | 'untold';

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
  for (const { item, kind, mover } of await moversOf(ctx, orgId, ids)) {
    if (mover.kind !== 'nobody') continue;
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
