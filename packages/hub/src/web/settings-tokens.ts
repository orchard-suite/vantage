/**
 * Tokens and connections at /settings/tokens: what may act as the reader
 * on this hub. The agents acting for them (disconnect one; what each may
 * do alone is on its agent page), the standing delegations they granted or
 * their agents hold (each edited on its agent's page), the tokens that let
 * a script or an agent act as them (make one and see it once, revoke one),
 * the apps they let in by signing in, how to connect an agent, and the ID
 * their sign-in service gave them.
 */
import type { TokenRow } from '../auth/tokens.ts';
import type { TokenScope } from '../auth/principal.ts';
import type { GrantRow } from '../auth/oauth.ts';
import { agentLabel, type AgentListed } from '../auth/agents.ts';
import { dayOf } from '../day.ts';
import { termsText, type DelegationRow } from './account-delegations.ts';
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
  readonly tokens: readonly TokenLine[];
  readonly apps: readonly { readonly id: string; readonly name: string; readonly line: string; readonly last: string }[];
}

/** What an automation token reaches, in a few words (VAN-2014). */
export function reachOf(s: TokenScope): string {
  const where = s.reach === 'estate' ? 'The whole organization' : s.reach === 'installs' ? 'Where its job is installed' : s.reach === 'maker' ? 'Every workspace' : s.workspaceIds ? plural(s.workspaceIds.length, 'workspace') : 'One workspace';
  return `${where}, ${s.role === 'author' ? 'author' : 'viewer'}`;
}

const used = (at: Date | null): string => (at ? `used ${dayOf(at)}` : 'not used yet');

export function tokensModel(o: { readonly subject: string; readonly tokens: readonly TokenRow[]; readonly connections: readonly GrantRow[]; readonly actors: readonly AgentListed[]; readonly delegations: readonly DelegationRow[] }, now = Date.now()): TokensModel {
  // A token or a grant that signs in an agent is listed with the agent, and ends with it.
  const live = o.tokens.filter((t) => t.revoked_at === null && t.grant_id === null && t.agent_id === null);
  return {
    subject: o.subject,
    agents: o.actors.map((a) => ({ id: a.id, label: agentLabel(a), line: `Through ${a.client}, connected ${dayOf(a.created_at)}`, last: used(a.last_used_at).replace(/^u/, 'U').replace(/^n/, 'N') })),
    delegations: o.delegations.map((d) => ({ number: d.number, agentId: d.agentId, agent: d.agent, live: d.state === 'in force', state: d.state === 'revoked' ? 'Revoked' : 'Ended', line: `${d.over} · ${termsText(d)} · Ends ${d.ends}`, from: d.from, forPerson: d.forPerson })),
    tokens: live.map((t) => ({ id: t.id, name: t.name, made: `Made ${dayOf(t.created_at)}, ${used(t.last_used_at)}`, reach: t.kind === 'automation' ? reachOf(t.scope) : 'Everything you can', ends: t.expires_at ? { day: dayOf(t.expires_at), ended: t.expires_at.getTime() < now } : { ended: false } })),
    apps: o.connections.filter((g) => g.agent_id === null).map((g) => ({ id: g.id, name: g.client_name, line: `Connected ${dayOf(g.created_at)}`, last: g.last_used_at ? `Signed in ${dayOf(g.last_used_at)}` : 'Not used yet' })),
  };
}
