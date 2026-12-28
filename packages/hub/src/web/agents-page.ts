/**
 * One agent's page (VAN-5017), as the app draws it: what it holds, its runs
 * newest first (each folded to one line), its spend this week, the standing
 * delegations people gave it, and its end. The list of them is agents-list.ts.
 */
import { userWho, type Who } from '../auth/address.ts';
import type { AgentCard, AgentDelegation, AgentWhole } from '../floor/agents.ts';
import type { FloorRun } from '../floor/read.ts';
import { ACT_WORDS, actStands, type PolicyAct } from '../tracking/standing.ts';
import { whenText } from '../day.ts';
import { agentName, money, shortWhen } from '../floor/words.ts';

/** How an agent stands, as the list and its page say it. */
export type AgentStatus = 'working' | 'stopped' | 'idle';

export const statusOf = (a: Pick<AgentCard, 'working' | 'stopped'>): AgentStatus => (a.working ? 'working' : a.stopped ? 'stopped' : 'idle');

/** One standing delegation as its card says it: what it covers, from whom, until when, and how each act stands. */
export interface DelegationCard {
  readonly number: number;
  readonly over: AgentDelegation['over'];
  readonly grantedBy: string;
  readonly grantedOn: string;
  readonly ends: string;
  readonly state: AgentDelegation['state'];
  readonly alone: readonly string[];
  readonly ask: readonly string[];
  readonly never: readonly string[];
  /** Its editor, for its agent's person or an admin while it is in force. */
  readonly edit?: string;
}

/** An act in the short words a chip says. */
export const actWords = (a: PolicyAct): string => ACT_WORDS[a].split(' (')[0]!;

export function delegationCard(d: AgentDelegation, agentId: string, editable: boolean): DelegationCard {
  const stands = actStands(d);
  return {
    number: d.number,
    over: d.over,
    grantedBy: d.grantedBy,
    grantedOn: whenText(d.grantedAt).split(', ')[0]!,
    ends: d.ends,
    state: d.state,
    alone: d.policy.map(actWords),
    ask: (Object.keys(stands) as PolicyAct[]).filter((a) => stands[a] === 'ask').map(actWords),
    never: d.never.map(actWords),
    ...(editable && d.state === 'in force' ? { edit: `/agents/${encodeURIComponent(agentId)}/delegations/${d.number}` } : {}),
  };
}

export interface AgentView {
  readonly id: string;
  readonly name: string;
  readonly status: AgentStatus;
  readonly sub: readonly string[];
  readonly reader: string;
  /** Its runs at work and stopped, as Floor cards; the runs Stop all stops. */
  readonly working: readonly FloorRun[];
  readonly stopAll: readonly string[];
  readonly handed: AgentCard['handed'];
  readonly runs: readonly FloorRun[];
  readonly week: { readonly bars: readonly { readonly day: string; readonly amount: string; readonly height: number }[]; readonly label: string; readonly note: string } | null;
  readonly delegations: readonly DelegationCard[];
  readonly active: number;
  /** Its editor for a new delegation, for its person or an admin. */
  readonly give?: string;
  /** What happens when the reader disconnects it, for its person or an admin. */
  readonly end?: string;
  readonly identity: { readonly client: string; readonly person: Who; readonly host: string; readonly since: string; readonly lastCalled: string };
}

/** Spend by day this week, as bars with their amounts. */
function week(w: AgentWhole): AgentView['week'] {
  const max = Math.max(...w.days.map((d) => d.amount), 0);
  const cur = w.currency;
  if (!max || !cur) return null;
  const total = money(w.days.reduce((a, d) => a + d.amount, 0), cur);
  return {
    bars: w.days.map((d) => ({ day: new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'narrow', timeZone: 'UTC' }), amount: d.amount ? money(d.amount, cur) : '', height: Math.max(2, Math.round((d.amount / max) * 64)) })),
    label: `${total} spent this week`,
    note: `${total} this week${w.card.month ? `, ${money(w.card.month.amount, w.card.month.currency)} this month` : ''}.`,
  };
}

export function agentView(w: AgentWhole, reader: string, own: boolean, end?: string): AgentView {
  const a = w.card;
  const working = w.runs.filter((r) => r.state !== 'finished');
  return {
    id: a.id,
    name: agentName(a),
    status: statusOf(a),
    sub: [`Acts for ${a.person.name}${a.host ? ` on ${a.host}` : ''}, through ${a.client}.`, `A member since ${whenText(a.since).split(', ')[0]!}.`],
    reader,
    working,
    stopAll: working.filter((r) => r.claimed).map((r) => r.id),
    handed: a.handed,
    runs: w.runs,
    week: week(w),
    delegations: w.delegations.map((d) => delegationCard(d, a.id, own)),
    active: w.delegations.filter((d) => d.state === 'in force').length,
    ...(own ? { give: `/agents/${encodeURIComponent(a.id)}/delegations/new`, ...(end ? { end } : {}) } : {}),
    identity: { client: a.client, person: userWho(a.person.id, a.person.name), host: a.host ?? 'Vantage', since: whenText(a.since), lastCalled: a.lastCalled ? whenText(a.lastCalled) : 'never' },
  };
}
