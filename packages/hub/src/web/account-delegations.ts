/**
 * The Delegations of Tokens and connections (VAN-2010): the standing
 * delegations a person granted and the ones their agents hold, each with
 * what it covers, how each act stands, and its end.
 */
import { personLabels } from '../auth/people.ts';
import type { Db } from '../db/db.ts';
import { agentLabels } from '../auth/agents.ts';
import { ACT_WORDS, standingsFor, standingState, type PolicyAct, type Standing } from '../tracking/standing.ts';

/** One delegation as Tokens and connections lists it. */
export interface DelegationRow {
  readonly number: number;
  readonly state: string;
  readonly agentId: string;
  readonly agent: string;
  readonly forPerson: string;
  readonly over: string;
  readonly policy: readonly PolicyAct[];
  readonly never: readonly PolicyAct[];
  readonly ends: string;
  readonly from: string;
}

export async function delegationRows(db: Db, orgId: string, userId: string): Promise<DelegationRow[]> {
  const { rows } = await standingsFor(db, orgId, userId, false);
  const people = await personLabels(db, rows.flatMap((s) => [s.grantedBy, s.agentUser]));
  const kinds = new Map((await db.query<{ id: string; prefix: string }>('select id, name as prefix from item_kinds where id = any($1::text[])', [rows.flatMap((s) => ('kindId' in s.over ? [s.over.kindId] : []))])).map((r) => [r.id, r.prefix]));
  const agents = await agentLabels(db, rows.map((s) => s.agentId));
  const over = (s: Standing): string => ('scope' in s.over ? `${s.over.scope} and everything in it` : `Kind ${kinds.get(s.over.kindId) ?? 'deleted'}`);
  return rows.map((s) => ({ number: s.number, state: standingState(s), agentId: s.agentId, agent: agents.get(s.agentId) ?? 'an agent', forPerson: people.get(s.agentUser) ?? 'a person', over: over(s), policy: s.policy, never: s.never, ends: s.ends, from: people.get(s.grantedBy) ?? 'a person' }));
}

/** How each act stands, in one line: what it does alone, and what never; every other act it asks first. */
export function termsText(d: DelegationRow): string {
  const words = (a: PolicyAct): string => ACT_WORDS[a].split(' (')[0]!;
  return `Without asking: ${d.policy.map(words).join(', ')}${d.never.length ? `. Never: ${d.never.map(words).join(', ')}` : ''}. Everything else it asks first`;
}
