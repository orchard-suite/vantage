/**
 * Work its own team files is taken on by its filing (VAN-3214): nobody is
 * asked whether to do it, so it never waits in its kind's inbox. `startOf`
 * says where a new item starts; the rest says who the team is, and moves
 * on, once, the team's items that sat in an inbox from before.
 */
import type { LifecycleState } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { takesOn } from '../filers.ts';
import { keepsDesk } from '../service-desk/roster.ts';
import { askedOutside } from './align-read.ts';
import { itemTransaction } from './feed.ts';
import { kindAct, membersOf, namedBy } from './gate.ts';
import { isInbox } from './triage-states.ts';
import { kindById, rootOf, startState, stateOf, type KindDef } from './kinds.ts';
import { defaultsFor, type Defaults } from './owner.ts';
import { append, HUB, stateById } from './store.ts';
import type { ItemState } from './state.ts';

/**
 * Where a new item starts (VAN-3214). Work someone who writes its space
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

/** Whether a new item's asker files as one of its space's team: they write the space, and their lane is not weighed, read now. */
export async function filedByTeam(db: Db, workspaceId: string, askerId: string | null): Promise<boolean> {
  return !!askerId && (await takesOn(db, workspaceId, askerId));
}

/** Who may own an item for having asked for it: anyone, and on a request only one of its team, since a person outside it reads the public view alone and cannot answer it (VAN-3155). */
async function askerWhoOwns(db: Db, def: KindDef, workspaceId: string, askerId: string | null): Promise<string | null> {
  return rootOf(def) !== 'request' || (await filedByTeam(db, workspaceId, askerId)) ? askerId : null;
}

/** A new item's scope and owner when its caller names neither. A request in a space that keeps a desk starts with nobody: it stands in the desk's queue until someone takes it (VAN-5108). */
export async function defaultsAt(db: Db, def: KindDef, orgId: string, workspaceId: string, scope: string | null, askerId: string | null): Promise<Defaults> {
  const at = await defaultsFor(db, orgId, workspaceId, scope, await askerWhoOwns(db, def, workspaceId, askerId));
  return at.owner && rootOf(def) === 'request' && (await keepsDesk(db, orgId, workspaceId)) ? { ...at, owner: null, rule: null } : at;
}

/** Where one item moves on to from its inbox, when its team filed it and it never left; read under the item's lock when `lock` says so. */
async function owed(db: Db, id: string, lock: boolean): Promise<{ readonly s: ItemState; readonly def: KindDef; readonly state: LifecycleState } | undefined> {
  const s = await stateById(db, id, lock);
  const kind = s ? await kindById(db, s.kindId) : undefined;
  if (!s || !kind || s.discarded) return undefined;
  const def = kind.definition;
  const { state, tookOn } = startOf(def, (await filedByTeam(db, s.workspaceId, s.askerId)) && !(await askedOutside(db, s.id)));
  return tookOn === s.state ? { s, def, state } : undefined;
}

/** Moves one item on from its inbox, read again under its lock. Answers whether it did. */
async function takeOn(tx: Db, id: string): Promise<boolean> {
  const due = await owed(tx, id, true);
  if (!due) return false;
  const { s, def, state } = due;
  const members = await membersOf(tx, s.orgId, def);
  const note = "Its own team filed it, so nobody is asked whether to do it (VAN-3214).";
  await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to: state.id, class: state.class, note }, actor: HUB, key: undefined, answer: `${s.key}: ${state.text ?? state.id}, taken on by its filing`, named: (x) => namedBy(def, x, members) });
  return true;
}

/**
 * Takes on every item that still sits in the inbox it was filed into by
 * its own team. Answers how many; it finds none once they have moved. An
 * item that rightly waits there (a request from outside the team, a kind
 * that takes nothing on) is read with no lock and left, so a release with
 * nothing to move locks no item.
 */
export async function takeOnFiled(db: Db): Promise<number> {
  const rows = await db.query<{ id: string; kind_id: string }>(
    `select i.id, i.kind_id from items i join item_kinds k on k.id = i.kind_id
      where i.class = 'not-started' and i.asker_id is not null and i.state = k.definition->'states'->0->>'id'
        and not exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved')
      order by i.org_id, i.number`,
  );
  const takes = new Map<string, boolean>();
  let moved = 0;
  for (const r of rows) {
    // A kind that takes nothing on, whoever filed it, holds nothing owed.
    if (!takes.has(r.kind_id)) {
      const kind = await kindById(db, r.kind_id);
      takes.set(r.kind_id, !!kind && startOf(kind.definition, true).tookOn !== undefined);
    }
    if (!takes.get(r.kind_id)) continue;
    if (!(await owed(db, r.id, false))) continue;
    if (await itemTransaction(db, (tx) => takeOn(tx, r.id))) moved++;
  }
  return moved;
}
