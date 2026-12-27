/**
 * What a delegation says an agent never does (VAN-2010): an act its terms
 * list as never is refused even in a proposal. A background run's proposal
 * names each change's act, and a change whose every covering delegation
 * lists that act as never is refused before the proposal is filed.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { forbidden } from '../http.ts';
import { ACT_WORDS, boundAgent, covering, DELEGATIONS, type PolicyAct, type Reached } from './standing.ts';
import type { Resolved } from './proposal.ts';

/** The act a proposed change would make. */
export function proposedAct(r: Resolved): PolicyAct | undefined {
  const c = r.change;
  switch (c.do) {
    case 'create':
      return 'file';
    case 'label':
      return r.target?.kind.definition.labels.find((l) => l.name === c.label)?.type === 'date' ? 'dates' : undefined;
    case 'horizon':
      return 'horizon';
    case 'order':
    case 'plan':
    case 'arrange':
      return 'order';
    case 'link':
      return c.rel === 'part-of' ? 'split' : 'link';
    case 'promote':
    case 'split':
      return 'split';
    case 'drop':
    case 'report':
    case 'demote':
    case 'merge':
      return 'close';
    case 'kind':
    case 'board':
    case 'query':
    case 'dashboard':
      return undefined;
  }
}

/** Refuses a background run's proposal when a change makes an act every delegation that covers it lists as never. */
export async function refuseNever(ctx: AppContext, p: Principal, resolved: readonly Resolved[]): Promise<void> {
  const agentId = boundAgent(p);
  if (!agentId) return;
  for (const r of resolved) {
    const act = proposedAct(r);
    const at: Reached | undefined = r.target ? r.target.item : r.kind ? { orgId: p.orgId, kindId: r.kind.id, scope: null, workspaceId: r.kind.workspace_id } : undefined;
    if (!act || !at) continue;
    const cover = await covering(ctx.db, agentId, at);
    if (cover.length && cover.every((s) => s.never.includes(act))) throw forbidden(`change ${r.change.id}: ${DELEGATIONS}/${cover[0]!.number} says you never ${ACT_WORDS[act]}, not even in a proposal; leave it out, and tell your person`);
  }
}
