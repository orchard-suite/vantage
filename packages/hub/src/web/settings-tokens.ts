/**
 * Tokens and connections at /settings/tokens: what may act as the reader
 * on this hub. The agents acting for them, each to let work alone (the
 * Agents page lists and disconnects them), the standing delegations they granted or
 * their agents hold (each edited on its agent's page), the tokens that let
 * a script or an agent act as them (make one and see it once, revoke one),
 * the apps they let in by signing in, their machines (name one as a host
 * of their conversations, ORC-0077, where the hub lets them), how to
 * connect an agent, and the ID their sign-in service gave them.
 */
import type { TokenRow } from '../auth/tokens.ts';
import type { TokenScope } from '../auth/principal.ts';
import type { GrantRow } from '../auth/oauth.ts';
import { agentLabel, type AgentListed } from '../auth/agents.ts';
import { dayOf } from '../day.ts';
import type { Machine } from '../sprout/hosts.ts';
import { termsText, type DelegationRow } from './account-delegations.ts';
import type { GrantsModel } from '../grants/model.ts';
import { plural } from './library.ts';

export interface TokenLine {
  readonly id: string;
  readonly name: string;
  /** `Made <day>, used <day>`. */
  readonly made: string;
  readonly reach: string;
  /** Its end: a day, ended or not, or never. */
  readonly ends: { readonly day?: string; readonly ended: boolean };
}

export interface TokensModel {
  /** The ID the sign-in service gave the reader. */
  readonly subject: string;
  readonly agents: readonly { readonly id: string; readonly label: string; readonly line: string; readonly last: string }[];
  readonly delegations: readonly { readonly number: number; readonly agentId: string; readonly agent: string; readonly live: boolean; readonly state: string; readonly line: string; readonly from: string; readonly forPerson: string }[];
  /** The acts the reader may grant their agents, and what no grant reaches. */
  readonly grants: GrantsModel;
  readonly tokens: readonly TokenLine[];
  readonly apps: readonly { readonly id: string; readonly name: string; readonly line: string; readonly last: string }[];
  /** The reader's machines, each a host or not; absent where the hub does not let people name one. */
  readonly machines?: readonly MachineLine[];
}

export interface MachineLine {
  readonly machine: string;
  readonly host: boolean;
  /** What stands now: whether it hosts, whether the hub reaches it, and when its listener last beat. */
  readonly line: string;
}

/** How one machine reads in the list. */
export function machineLine(m: Machine): MachineLine {
  const heard = m.heard ? `Its listener beat ${dayOf(m.heard)}` : 'No listener has beat from it';
  const line = !m.host ? heard : m.here ? 'A host, holding its line now' : m.behind ? `A host that takes nothing now: ${m.behind}` : `A host, not reached now. ${heard}`;
  return { machine: m.machine, host: m.host, line };
}

/** What an automation token reaches, in a few words (VAN-2014). */
export function reachOf(s: TokenScope): string {
  const where = s.reach === 'estate' ? 'The whole organization' : s.reach === 'installs' ? 'Where its job is installed' : s.reach === 'maker' ? 'Every space' : s.workspaceIds ? plural(s.workspaceIds.length, 'space') : 'One space';
  return `${where}, ${s.role === 'author' ? 'author' : 'viewer'}`;
}

const used = (at: Date | null): string => (at ? `used ${dayOf(at)}` : 'not used yet');

export function tokensModel(o: { readonly subject: string; readonly tokens: readonly TokenRow[]; readonly connections: readonly GrantRow[]; readonly actors: readonly AgentListed[]; readonly delegations: readonly DelegationRow[]; readonly grants: GrantsModel; readonly machines?: readonly Machine[] | undefined }, now = Date.now()): TokensModel {
  // A token or a grant that signs in an agent is listed with the agent, and ends with it.
  const live = o.tokens.filter((t) => t.revoked_at === null && t.grant_id === null && t.agent_id === null);
  return {
    subject: o.subject,
    agents: o.actors.map((a) => ({ id: a.id, label: agentLabel(a), line: `Through ${a.client}, connected ${dayOf(a.created_at)}`, last: used(a.last_used_at).replace(/^u/, 'U').replace(/^n/, 'N') })),
    grants: o.grants,
    delegations: o.delegations.map((d) => ({ number: d.number, agentId: d.agentId, agent: d.agent, live: d.state === 'in force', state: d.state === 'revoked' ? 'Revoked' : 'Ended', line: `${d.over} · ${termsText(d)} · Ends ${d.ends}`, from: d.from, forPerson: d.forPerson })),
    tokens: live.map((t) => ({ id: t.id, name: t.name, made: `Made ${dayOf(t.created_at)}, ${used(t.last_used_at)}`, reach: t.kind === 'automation' ? reachOf(t.scope) : 'Everything you can', ends: t.expires_at ? { day: dayOf(t.expires_at), ended: t.expires_at.getTime() < now } : { ended: false } })),
    apps: o.connections.filter((g) => g.agent_id === null).map((g) => ({ id: g.id, name: g.client_name, line: `Connected ${dayOf(g.created_at)}`, last: g.last_used_at ? `Signed in ${dayOf(g.last_used_at)}` : 'Not used yet' })),
    ...(o.machines ? { machines: o.machines.map(machineLine) } : {}),
  };
}
