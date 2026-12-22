/**
 * Work its own team files is taken on by its filing (VAN-3214): nobody is
 * asked whether to do it, so it never waits in its kind's inbox. `startOf`
 * says where a new item starts; the rest says who the team is, and moves
 * on, once, the team's items that sat in an inbox from before.
 */
import type { LifecycleState } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { askerStanding } from '../filers.ts';
import { askedOutside } from './align-read.ts';
import { itemTransaction } from './feed.ts';
import { isInbox, kindAct, membersOf, namedBy } from './gate.ts';
import { kindById, startState, stateOf, type KindDef } from './kinds.ts';
import { append, HUB, stateById } from './store.ts';

/**
 * Where a new item starts (VAN-3214). Work a member of its space's team
 * files is taken on by its filing: on a kind whose first state is its
 * inbox, it starts where the inbox's one plain move on leads, and its
 * `created` event names the inbox it never waited in. A request from
 * anyone else stops in the inbox, as does every item of a kind that is a
 * front door itself, and of a kind whose inbox draws no one plain move on:
 * a board whose cards go anywhere has a backlog, which asks nobody.
 */
export function startOf(def: KindDef, byTeam: boolean): { readonly state: LifecycleState; readonly tookOn?: string } {
  const start = startState(def);
  if (!byTeam || kindAct(def) || !isInbox(def, start.id)) return { state: start };
  const on = def.moves.filter((m) => m.from === start.id && !m.free && !m.needs?.length && !m.job && !m.approval && !(m.who ?? []).includes('proof')).map((m) => stateOf(def, m.to));
  const plain = on.filter((st) => st?.class === 'not-started' && !st.aside && !st.rest);
  return plain.length === 1 && plain[0] ? { state: plain[0], tookOn: start.id } : { state: start };
}

/** Whether a new item's asker files as one of its space's team: a member of the space, read now. */
export async function filedByTeam(db: Db, workspaceId: string, askerId: string | null): Promise<boolean> {
  return !!askerId && (await askerStanding(db, workspaceId, askerId)) === 'member';
}

/** Moves one item on from its inbox, when its team filed it and it never left. Answers whether it did. */
async function takeOn(tx: Db, id: string): Promise<boolean> {
  const s = await stateById(tx, id, true);
  const kind = s ? await kindById(tx, s.kindId) : undefined;
  if (!s || !kind || s.discarded) return false;
  const def = kind.definition;
  const { state, tookOn } = startOf(def, (await filedByTeam(tx, s.workspaceId, s.askerId)) && !(await askedOutside(tx, s.id)));
  if (tookOn !== s.state) return false;
  const members = await membersOf(tx, s.orgId, def);
  const note = "Its own team filed it, so nobody is asked whether to do it (VAN-3214).";
  await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to: state.id, class: state.class, note }, actor: HUB, key: undefined, answer: `${s.key}: ${state.text ?? state.id}, taken on by its filing`, named: (x) => namedBy(def, x, members) });
  return true;
}

/** Takes on every item that still sits in the inbox it was filed into by its own team. Answers how many; it finds none once they have moved. */
export async function takeOnFiled(db: Db): Promise<number> {
  const rows = await db.query<{ id: string }>(
    `select i.id from items i join item_kinds k on k.id = i.kind_id
      where i.class = 'not-started' and i.asker_id is not null and i.state = k.definition->'states'->0->>'id'
        and not exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved')
      order by i.org_id, i.number`,
  );
  let moved = 0;
  for (const r of rows) if (await itemTransaction(db, (tx) => takeOn(tx, r.id))) moved++;
  return moved;
}
