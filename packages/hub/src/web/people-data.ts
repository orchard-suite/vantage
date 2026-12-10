/**
 * What the People and agents room reads (VAN-5048 point 4): every grant,
 * team, token, delegation, and deputy as Access reads them; each person's
 * addresses, when they were first named, and whether the runtime holds
 * their grant (VAN-3114); and every agent that is not disconnected, with
 * its person, its tokens, the delegations it holds, the routines on them,
 * and when it last called the hub.
 */
import type { Db } from '../db/db.ts';
import { access, type Access } from '../governance/access.ts';
import { dayOf } from '../day.ts';

export interface PeoplePerson {
  readonly id: string;
  readonly createdAt: Date;
  readonly pendingSince: Date | null;
  /** Whether the runtime holds the person's grant; null when nobody asked it yet. */
  readonly runtime: 'held' | 'none' | null;
  /** Every address the person is known by, the first learned first. */
  readonly addresses: readonly string[];
}

export interface PeopleAgent {
  readonly id: string;
  readonly name: string;
  readonly host: string | null;
  readonly client: string;
  readonly userId: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
}

export interface PeopleFacts {
  readonly access: Access;
  readonly people: ReadonlyMap<string, PeoplePerson>;
  readonly agents: readonly PeopleAgent[];
  readonly tokens: readonly { readonly id: string; readonly name: string; readonly agentId: string; readonly lastUsedAt: Date | null; readonly expiresAt: Date | null }[];
  readonly delegations: readonly { readonly number: number; readonly agentId: string; readonly over: string; readonly ends: string }[];
  readonly routines: readonly { readonly number: number; readonly name: string; readonly delegation: number; readonly paused: boolean }[];
}

export async function peopleFacts(db: Db, orgId: string): Promise<PeopleFacts> {
  const [a, people, addresses, agents, tokens, delegations, routines] = await Promise.all([
    access(db, orgId),
    db.query<{ id: string; created_at: Date; pending_since: Date | null; runtime_grant: 'held' | 'none' | null }>('select id, created_at, pending_since, runtime_grant from users where org_id = $1', [orgId]),
    db.query<{ user_id: string; address: string }>('select user_id, address from person_addresses where org_id = $1 order by learned_at, address', [orgId]),
    db.query<{ id: string; name: string; host: string | null; client: string; user_id: string; created_at: Date; last_used_at: Date | null }>(
      `select a.id, a.name, a.host, a.client, a.user_id, a.created_at,
              greatest((select max(t.last_used_at) from tokens t where t.agent_id = a.id), (select max(g.last_used_at) from oauth_grants g where g.agent_id = a.id)) as last_used_at
         from agents a where a.org_id = $1 and a.revoked_at is null order by last_used_at desc nulls last, a.created_at desc`,
      [orgId],
    ),
    db.query<{ id: string; name: string; agent_id: string; last_used_at: Date | null; expires_at: Date | null }>(
      'select id, name, agent_id, last_used_at, expires_at from tokens where org_id = $1 and agent_id is not null and revoked_at is null and (expires_at is null or expires_at > now()) order by created_at',
      [orgId],
    ),
    db.query<{ number: number; agent_id: string; scope: string | null; kind: string | null; ends: string }>(
      `select s.number, s.agent_id, s.scope, k.address as kind, to_char(s.ends, 'YYYY-MM-DD') as ends from standing_delegations s left join item_kinds k on k.id = s.kind_id
        where s.org_id = $1 and s.revoked_at is null and s.ends >= $2::date order by s.number`,
      [orgId, dayOf()],
    ),
    db.query<{ number: number; name: string; delegation: number; paused: boolean }>(
      'select r.number, r.name, s.number as delegation, r.paused from routines r join standing_delegations s on s.id = r.delegation_id where r.org_id = $1 and r.ended_at is null order by r.number',
      [orgId],
    ),
  ]);
  const of = new Map<string, string[]>();
  for (const x of addresses) of.set(x.user_id, [...(of.get(x.user_id) ?? []), x.address]);
  return {
    access: a,
    people: new Map(people.map((u) => [u.id, { id: u.id, createdAt: new Date(u.created_at), pendingSince: u.pending_since ? new Date(u.pending_since) : null, runtime: u.runtime_grant, addresses: of.get(u.id) ?? [] }])),
    agents: agents.map((x) => ({ id: x.id, name: x.name, host: x.host, client: x.client, userId: x.user_id, createdAt: new Date(x.created_at), lastUsedAt: x.last_used_at ? new Date(x.last_used_at) : null })),
    tokens: tokens.map((t) => ({ id: t.id, name: t.name, agentId: t.agent_id, lastUsedAt: t.last_used_at ? new Date(t.last_used_at) : null, expiresAt: t.expires_at ? new Date(t.expires_at) : null })),
    delegations: delegations.map((d) => ({ number: d.number, agentId: d.agent_id, over: d.scope ? `area ${d.scope}` : `kind ${d.kind ?? 'unknown'}`, ends: d.ends })),
    routines,
  };
}
