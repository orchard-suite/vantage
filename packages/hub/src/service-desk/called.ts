/**
 * A call nobody answered (VAN-3223): what a desk does after it asked in
 * writing as often as its Playbook says. The team reads that someone
 * called, and the ticket waits once more before it closes.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { findItem, requireAuthor } from '../tracking/access.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { commit } from '../tracking/write.ts';
import { chaseAt } from './playbook/answers.ts';
import { ticketsOf, worked } from './queue.ts';

const SAID = 'I called, and nobody answered.';

export async function calledInVain(ctx: AppContext, p: Principal, ticket: string, key: string | undefined): Promise<{ readonly key: string; readonly line: string; readonly until: string }> {
  const f = await findItem(ctx, p, ticket);
  requireAuthor(f);
  const t = (await ticketsOf(ctx, p, await worked(ctx, p), Date.now(), [f.item.id])).tickets.get(f.item.id);
  if (t?.step.what !== 'chase' || t.step.then !== 'call') throw badRequest(`${f.item.key} does not wait for a call from your desk`);
  const at = new Date(await chaseAt(ctx.db, p.orgId, t.workspaceId, t.priority, Date.now())).toISOString();
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const a = await commit({ ctx, p, key }, t.id, async (_tx, before) => ({
    events: [{ id: t.id, data: { type: 'noted', text: SAID } }, { id: t.id, data: { type: 'next', step: { what: 'wait', at, called: true } } }],
    line: `${before!.key} closes by itself when nobody answers`,
    key: before!.key,
    named: (x) => namedBy(f.kind.definition, x, members),
  }));
  return { key: a.key, line: a.line, until: at };
}
