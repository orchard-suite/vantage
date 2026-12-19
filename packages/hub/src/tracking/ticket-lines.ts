/**
 * The lines of a Done when that work proven on another hub meets
 * (VAN-3206). An item whose proof is a ticket another hub reports closed,
 * proven, with every line of its own Done when met, has the same proof:
 * the hub meets each of its open code lines from it, and opens a line it
 * met that way again when that ticket no longer reports so. A `(live)`,
 * `(picture)`, or `(parts)` line is proof of its own, met here. It runs
 * wherever the hub reworks an item, as `(parts)` lines are met.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { criteriaOf, EVIDENCE_MAX, lineHow } from './criteria.ts';
import { append, HUB } from './store.ts';
import type { ItemState } from './state.ts';
import type { namedBy } from './gate.ts';
import { isTicketTarget, parseTicket, ticketState } from './tickets.ts';

/** The words every tick it makes carries, so it opens only its own. */
const PROVEN_THERE = 'proven on its hub, every line met';

/** The tickets an item names as proof, when every one is closed and proven there with every line met; none otherwise. */
async function provenTickets(tx: Db, s: ItemState): Promise<string[] | undefined> {
  const named = s.links.filter((l) => l.rel === 'proof' && isTicketTarget(l.target));
  if (!named.length) return undefined;
  const keys: string[] = [];
  for (const l of named) {
    const t = await ticketState(tx, s.id, 'proof', l.target);
    const p = t.proof;
    if (t.state !== 'closed' || p?.grade !== 'proven' || !p.of || p.met !== p.of) return undefined;
    keys.push(`${parseTicket(l.target)?.key ?? l.target} (${p.met} of ${p.of})`);
  }
  return keys;
}

/** Meets or opens each code line of the item by the tickets that prove it; answers the item as it stands after. */
export async function ticketLines(tx: Db, orgId: string, s: ItemState, namer: () => Promise<(x: ItemState) => ReturnType<typeof namedBy>>): Promise<ItemState> {
  if (!s.bodyId || !s.links.some((l) => l.rel === 'proof' && isTicketTarget(l.target))) return s;
  const body = (await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '';
  const lines = criteriaOf(body, s.ticks).filter((c) => lineHow(c.text).how === 'code');
  if (!lines.length) return s;
  const proven = await provenTickets(tx, s);
  const check = proven ? `${proven.join(', ')} ${PROVEN_THERE}`.slice(0, EVIDENCE_MAX) : undefined;
  let state = s;
  for (const line of lines) {
    const ours = !!line.tick && 'check' in line.tick.evidence && line.tick.evidence.check.includes(PROVEN_THERE);
    if (check && !line.tick) {
      state = await append(tx, { orgId, itemId: s.id, before: state, data: { type: 'ticked', text: line.text, evidence: { check } }, actor: HUB, key: undefined, answer: `${s.key} criterion ${line.n} met: ${check}`, named: await namer() });
    } else if (!check && ours) {
      const note = 'the ticket that met it is no longer proven on its hub with every line met';
      state = await append(tx, { orgId, itemId: s.id, before: state, data: { type: 'unticked', text: line.text, note }, actor: HUB, key: undefined, answer: `${s.key} criterion ${line.n} open: ${note}`, named: await namer() });
    }
  }
  return state;
}
