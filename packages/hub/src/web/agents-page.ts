/**
 * Agents as members (VAN-5017), as the app draws them: the list of every
 * agent the reader may see, what each holds now and how it stands, and one
 * agent's page: what it holds, its runs newest first (each folded to one
 * line), its spend this week, and the standing delegations people gave it.
 */
import { userWho, type Who } from '../auth/address.ts';
import type { AgentCard, AgentDelegation, AgentWhole } from '../floor/agents.ts';
import type { FloorRun } from '../floor/read.ts';
import { ACT_WORDS, actStands, type PolicyAct } from '../tracking/standing.ts';
import { whenText } from '../day.ts';
import { agentName, money, shortWhen } from '../floor/words.ts';
import type { FilterOption } from './floor-page.ts';

/** How an agent stands, as the list and its page say it. */
export type AgentStatus = 'working' | 'stopped' | 'idle';

export const statusOf = (a: Pick<AgentCard, 'working' | 'stopped'>): AgentStatus => (a.working ? 'working' : a.stopped ? 'stopped' : 'idle');

function statusText(a: AgentCard): string {
  if (a.working) return `working, ${a.working} run${a.working === 1 ? '' : 's'}`;
  if (a.stopped) return 'stopped before it finished';
  return a.lastRun ? `idle since ${shortWhen(a.lastRun)}` : 'idle, no work yet';
}

export interface AgentsInput {
  readonly cards: readonly AgentCard[];
  readonly owner: string;
  readonly status: '' | AgentStatus;
  readonly owners: readonly { readonly label: string; readonly value: string }[];
}

/** One agent in the list. */
export interface AgentRow {
  readonly id: string;
  readonly name: string;
  readonly client: string;
  readonly person: Who;
  readonly host: string;
  readonly status: AgentStatus;
  readonly statusText: string;
  /** Up to four keys it holds or was handed. */
  readonly holds: readonly string[];
  readonly month: string | null;
}

export interface AgentsView {
  readonly sentence: string;
  readonly owners: readonly FilterOption[];
  readonly statuses: readonly FilterOption[];
  readonly rows: readonly AgentRow[];
  /** Why the list is empty, when filters leave nothing. */
  readonly empty: string | null;
  /** No agent the reader may see exists yet: the page says what it holds and how it fills (VAN-5066). */
  readonly none: boolean;
}

export function agentsHref(v: Pick<AgentsInput, 'owner' | 'status'>, change: Partial<Record<'owner' | 'status', string>>): string {
  const next = { owner: v.owner, status: v.status, ...change };
  const q = Object.entries(next).filter(([, x]) => x).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&');
  return `/agents${q ? `?${q}` : ''}`;
}

/** The sentence under the list's title: how many agents, how they stand, and this month's spend. */
export function agentsSentence(cards: readonly AgentCard[]): string {
  const n = (s: AgentStatus): number => cards.filter((c) => statusOf(c) === s).length;
  const by = new Map<string, number>();
  for (const c of cards) if (c.month) by.set(c.month.currency, (by.get(c.month.currency) ?? 0) + c.month.amount);
  const spent = [...by].map(([cur, amount]) => money(amount, cur)).join(' and ');
  return `${cards.length} agent${cards.length === 1 ? '' : 's'}: ${n('working')} at work, ${n('stopped')} stopped, ${n('idle')} idle.${spent ? ` ${spent} spent this month.` : ''}`;
}

export function agentsView(v: AgentsInput): AgentsView {
  const shown = v.cards.filter((c) => (!v.status || statusOf(c) === v.status) && (!v.owner || c.person.id === v.owner));
  return {
    sentence: agentsSentence(v.cards),
    owners: [{ label: 'Anyone', href: agentsHref(v, { owner: '' }), pressed: !v.owner }, ...v.owners.map((o) => ({ label: o.label, href: agentsHref(v, { owner: o.value }), pressed: v.owner === o.value }))],
    statuses: (['', 'working', 'stopped', 'idle'] as const).map((s) => ({ label: s ? s.charAt(0).toUpperCase() + s.slice(1) : 'All', href: agentsHref(v, { status: s }), pressed: v.status === s })),
    rows: shown.map((a) => ({ id: a.id, name: agentName(a), client: a.client, person: userWho(a.person.id, a.person.name), host: a.host ?? 'Vantage', status: statusOf(a), statusText: statusText(a), holds: [...a.holds, ...a.handed.map((h) => h.key)].slice(0, 4), month: a.month ? money(a.month.amount, a.month.currency) : null })),
    empty: shown.length || !v.cards.length ? null : 'No agent matches these filters.',
    none: !v.cards.length,
  };
}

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

export function agentView(w: AgentWhole, reader: string, own: boolean): AgentView {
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
    ...(own ? { give: `/agents/${encodeURIComponent(a.id)}/delegations/new` } : {}),
    identity: { client: a.client, person: userWho(a.person.id, a.person.name), host: a.host ?? 'Vantage', since: whenText(a.since), lastCalled: a.lastCalled ? whenText(a.lastCalled) : 'never' },
  };
}
