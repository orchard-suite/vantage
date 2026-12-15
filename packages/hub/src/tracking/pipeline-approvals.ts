/**
 * An approval given in a pipeline meets a gate (VAN-3171 point 5). A
 * deployment keeps who approved the run that made it, as its source read
 * them; where a kind's gate names a role, an approval that role's holder
 * gave in a run that carries every commit naming the item passes the gate,
 * read as proof. Self approval holds as at the gate: where the lane or the
 * space turns it off, the person who submitted the work never meets it.
 */
import type { LifecycleMove } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { normalAddress } from '../auth/address.ts';
import { peopleByAddress } from '../auth/people.ts';
import { membersOf, selfApprovalOff, selfApprovalOffIn } from './gate.ts';
import type { KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';
import type { CarriedProof, CommitProof } from './commit-target.ts';

/** One approval of the run that made a deployment: the person, by user id and address, and when. */
export interface PipelineApproval {
  readonly user: string;
  readonly by: string;
  readonly at: string;
}

/** What the walk asks of a gate: who approved a carrier's deployment, and whether one of them may meet a move. */
export interface GateReader {
  readonly approvedBy: (d: CarriedProof) => readonly PipelineApproval[];
  readonly mayApprove: (move: LifecycleMove, user: string) => boolean;
}

/** A deployment as a carrier names it: its repository, tier, and when it finished. A catalog runs one apply to a tier at a time, so two never share it. */
const carrierKey = (repository: string, tier: string, at: string): string => `${repository}@${tier}@${at}`;

/** The gate reader for an item, or nothing when its kind draws no approval or no deployment of its repositories was approved. */
export async function gateReader(db: Db, orgId: string, def: KindDef, item: Pick<ItemState, 'workspaceId' | 'submitted' | 'askerId' | 'askerAgent'>, commits: readonly CommitProof[]): Promise<GateReader | undefined> {
  const roles = new Set(def.moves.filter((m) => m.approval).flatMap((m) => (m.who ?? []).filter((w) => w in def.roles)));
  const repositories = [...new Set(commits.map((c) => c.repository))];
  if (!roles.size || !repositories.length) return undefined;
  const rows = await db.query<{ repository: string; tier: string; at: Date; approvals: { by: string; at: string }[] }>(
    "select repository, coalesce(tier, environment) as tier, at, approvals from deployments where org_id = $1 and repository = any($2::text[]) and status = 'succeeded' and approvals is not null",
    [orgId, repositories],
  );
  if (!rows.length) return undefined;
  const people = await peopleByAddress(db, orgId, rows.flatMap((r) => r.approvals.map((a) => a.by)));
  const byCarrier = new Map<string, PipelineApproval[]>();
  for (const r of rows) {
    const list = r.approvals.flatMap((a) => {
      const by = normalAddress(a.by) ?? '';
      const user = people.get(by);
      return user ? [{ user, by, at: new Date(a.at).toISOString() }] : [];
    });
    if (list.length) byCarrier.set(carrierKey(r.repository, r.tier, new Date(r.at).toISOString()), list);
  }
  if (!byCarrier.size) return undefined;
  const members = await membersOf(db, orgId, def);
  const teamIds = [...new Set([...members.values()].flatMap((m) => [...m.teams]))];
  const inTeam = new Map<string, Set<string>>();
  for (const t of teamIds.length ? await db.query<{ team_id: string; user_id: string }>('select team_id, user_id from team_members where team_id = any($1::text[])', [teamIds]) : []) inTeam.set(t.team_id, (inTeam.get(t.team_id) ?? new Set()).add(t.user_id));
  const holds = (role: string, user: string): boolean => {
    const m = members.get(role);
    return !!m && (m.users.has(user) || [...m.teams].some((t) => inTeam.get(t)?.has(user)));
  };
  const spaceOff = (await selfApprovalOffIn(db, [item.workspaceId])).has(item.workspaceId);
  const submitter = item.submitted ?? { userId: item.askerId, agentId: item.askerAgent };
  return {
    approvedBy: (d) => byCarrier.get(carrierKey(d.repository, d.name, new Date(d.at).toISOString())) ?? [],
    mayApprove: (move, user) => (move.who ?? []).some((r) => r in def.roles && holds(r, user)) && !(selfApprovalOff(move, spaceOff) && submitter.userId === user),
  };
}
