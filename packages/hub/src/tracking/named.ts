/**
 * Who an item names (VAN-2008), and what being named opens. On most items a
 * name opens it whole. On a request (VAN-3155) only its owner, its holders,
 * whom it is handed to, and the roles its moves name read it whole: its
 * askers, whom owning it makes no more than askers, a person a question
 * asks, and its watchers read its public view, and so does everyone who may
 * file in its space while it is open.
 */
import { BUILT_IN_ROLES } from '@vantage/model';
import type { Members } from './gate.ts';
import { isAsker } from './asker-shape.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { isOpen } from './request-types.ts';
import type { ItemState } from './state.ts';
import type { Named } from './store.ts';

/** Who an item names: its askers, its owner, the person whose agent it is delegated to, its holders, the people and teams an open question asks (VAN-3137), the people and teams a role on a move out of its state resolves to, and on a request its watchers and, while it is open, its space's filers. */
export function namedBy(def: KindDef, item: ItemState, members: Members): Named[] {
  const request = rootOf(def) === 'request';
  const seen = request ? { reads: 'public' as const } : {};
  const out: Named[] = [];
  if (item.askerId) out.push({ kind: 'user', id: item.askerId, why: 'asker', ...seen });
  for (const a of item.askers) out.push({ kind: 'user', id: a, why: 'asker', ...seen });
  if (item.owner) out.push({ kind: item.owner.kind, id: item.owner.id, why: 'owner', ...(item.owner.kind === 'user' && isAsker(item, item.owner.id) ? seen : {}) });
  if (item.delegate?.userId) out.push({ kind: 'user', id: item.delegate.userId, why: 'delegate' });
  for (const h of item.holders) out.push({ kind: 'user', id: h, why: 'holder' });
  for (const q of item.questions) for (const o of q.to) out.push({ kind: o.kind, id: o.id, why: 'asked', ...seen });
  for (const m of def.moves.filter((x) => x.from === item.state)) {
    for (const role of (m.who ?? []).filter((w) => !BUILT_IN_ROLES.includes(w))) {
      const r = members.get(role);
      r?.users.forEach((id) => out.push({ kind: 'user', id, why: `role:${role}` }));
      r?.teams.forEach((id) => out.push({ kind: 'team', id, why: `role:${role}` }));
    }
  }
  if (request) for (const w of item.watchers) out.push({ kind: 'user', id: w, why: 'watcher', ...seen });
  if (request && isOpen(def, item)) out.push({ kind: 'filers', id: item.workspaceId, why: 'open', ...seen });
  return out;
}
