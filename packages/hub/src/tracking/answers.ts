/**
 * A request here whose work is built on another hub (VAN-3213). A
 * `vantage-hub` connector with `answers` reads the items there that came
 * from requests here; for each, the hub names that item as the request's
 * proof, `ticket:<connector>#<KEY>`, and accepts the request when its
 * accept move needs nothing else: the team that builds it took it on, and
 * the proof then resolves it once that work is done and runs here. An
 * item dropped there names nothing. A request whose accept still lacks
 * something, such as an alignment for an ask from outside the team, keeps
 * the proof and waits for a person. The hub writes both as itself.
 */
import type { Answer } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { SourceRow } from '../sources/repo.ts';
import { classOf, kindById, rootOf } from './kinds.ts';
import { membersOf, namedBy, namesWork, unmetNeeds, type Caller } from './gate.ts';
import { byAction } from './request-types.ts';
import { groundOf } from './ground.ts';
import { append, HUB, stateById } from './store.ts';
import { keptTicket } from './tickets.ts';

/** The gate's view of the hub as a mover: no person, no role, never an agent. */
const HUB_CALLER: Caller = { userId: '', teamIds: [], role: undefined, agent: false };

export interface Answered {
  /** Requests that now name their work as proof. */
  readonly linked: readonly string[];
  /** Requests the hub accepted on that proof. */
  readonly accepted: readonly string[];
  /** Requests that name their work and still wait on a person to accept, each with what it lacks. */
  readonly waiting: readonly string[];
}

/** Names each answer as the proof of the requests here it came from, and accepts each that needs nothing more. */
export async function applyAnswers(ctx: AppContext, source: Pick<SourceRow, 'id' | 'org_id' | 'workspace_id'>, answers: readonly Answer[]): Promise<Answered> {
  const out = { linked: [] as string[], accepted: [] as string[], waiting: [] as string[] };
  const live = answers.filter((a) => a.class !== 'parked');
  const keys = [...new Set(live.flatMap((a) => a.requests))];
  if (!keys.length) return out;
  // The work there names the key its request had then; one that came here from another space still answers to it.
  const found = await ctx.db.query<{ id: string; key: string }>('select i.id, k.key from item_keys k join items i on i.id = k.item_id where k.org_id = $1 and i.workspace_id = $2 and k.key = any($3::text[])', [source.org_id, source.workspace_id, keys]);
  const byKey = new Map(found.map((r) => [r.key, r.id]));
  for (const a of live) {
    const target = keptTicket(source.id, a.key);
    for (const key of a.requests) {
      const id = byKey.get(key);
      if (!id) continue;
      // The ground is read before the write locks the item, as a person's move reads it (write.ts).
      const seen = await stateById(ctx.db, id, false);
      if (!seen) continue;
      const ground = await groundOf(ctx, seen);
      await ctx.db.transaction(async (tx) => {
        let s = await stateById(tx, id, true);
        if (!s) return;
        const kind = await kindById(tx, s.kindId);
        if (!kind || rootOf(kind.definition) !== 'request') return;
        const def = kind.definition;
        const members = await membersOf(tx, source.org_id, def);
        const named = (x: typeof s & object) => namedBy(def, x, members);
        if (!s.links.some((l) => l.rel === 'proof' && l.target === target)) {
          s = await append(tx, { orgId: source.org_id, itemId: s.id, before: s, data: { type: 'linked', rel: 'proof', target }, actor: HUB, key: undefined, answer: `${s.key} names ${a.key} as its work`, named });
          out.linked.push(key);
        }
        const move = def.moves.find((m) => m.from === s!.state && namesWork(m));
        if (!move) return;
        // Its type is fulfilled by an action, which only an accept in a person's name starts (VAN-3163).
        if (byAction(def, s.labels)) {
          out.waiting.push(`${key} (its action)`);
          return;
        }
        const lacks = unmetNeeds(def, move, s, HUB_CALLER, members, ground);
        if (lacks.length) {
          out.waiting.push(`${key} (${lacks.join(', ')})`);
          return;
        }
        const note = `Taken on as ${a.key} (${a.title}) on the hub that builds it: ${a.url}. This request resolves once that work is done and runs here.`;
        await append(tx, { orgId: source.org_id, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to: move.to, class: classOf(def, move.to)!, note }, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${move.to}: ${note}`, named });
        out.accepted.push(key);
      });
    }
  }
  return out;
}
