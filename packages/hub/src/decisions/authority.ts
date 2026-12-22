/**
 * Who rules a record, and the one gate every ruling passes (VAN-2016).
 *
 * A record's rulers come from the ruling policy its workspace's chain gives
 * (policy.ts). Where no layer names `rulers`, a record waits on the people
 * it names to decide it who are on the hub, never on its writer by default
 * (VAN-3197): else on its owner, else its workspace's owner,
 * else the admins. A pending promotion waits on its new owner alone. To the rulers the hub adds each one's deputy while the
 * deputy's date holds, and, once a proposal has waited past the policy's
 * `escalate_days`, the rulers of the layer above. Where the policy says
 * `separate`, nobody who wrote a revision of the proposal counts.
 *
 * `mustRule` is the gate: the rule act, a write that sets a status, a
 * supersede, an owner change, and an edit to an accepted record's decision
 * all call it, and it refuses anyone who is not a ruler, and an agent
 * where the policy keeps agents out.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { peopleByAddress } from '../auth/people.ts';
import { normalAddress } from '../auth/address.ts';
import { forbidden } from '../http.ts';
import { stewardOf } from '../tracking/owner.ts';
import { boundAgent, covering } from '../tracking/standing.ts';
import { personNamed } from './owner.ts';
import { Policies, type Effective, type Layer } from './policy.ts';
import type { PlacedRow } from './repo.ts';
import { overrides } from '../roles.ts';

export type Ruled = Pick<PlacedRow, 'id' | 'deciders' | 'workspace_id' | 'owner' | 'promotion' | 'status' | 'position'> & { readonly revision?: PlacedRow['revision'] };

/** The columns a ruling reads, from `decisions d` joined to `decision_registries r`. */
export const RULED = 'd.id, d.deciders, d.owner, d.promotion, d.revision, d.status, d.position, r.workspace_id';

/** The SQL condition, on `decisions d`, for a record that waits on someone now. */
export const WAITING_SQL = "(d.status = 'proposed' or (d.status = 'accepted' and (d.promotion is not null or d.revision is not null)))";

/** Whether the record waits on someone now: it is proposed, or accepted with a promotion or a revision pending (VAN-3087). */
export const waits = (r: Pick<Ruled, 'status' | 'promotion' | 'revision'>): boolean => r.status === 'proposed' || (r.status === 'accepted' && (r.promotion !== null || (r.revision ?? null) !== null));

/** The person a clashing revision went back to: it waits on its proposer, never its rulers (VAN-3087). null for any other record. */
export const backWith = (r: Pick<Ruled, 'status' | 'revision'>): string | null => (r.status === 'accepted' && r.revision?.clash ? r.revision.by : null);

/** The one person a record waits on before anyone else: a pending promotion's owner, else its own owner. */
export const ownerOf = (r: Pick<Ruled, 'status' | 'promotion' | 'owner'>): string | null => (r.status === 'accepted' && r.promotion ? r.promotion.owner : r.owner);

/** Who rules one record, and how. */
export interface Authority {
  /** Everyone who may rule now: rulers, their deputies, and the layer above once it escalated. */
  readonly rulers: readonly string[];
  /** For each deputy among the rulers, the ruler they stand for. */
  readonly deputyFor: ReadonlyMap<string, string>;
  readonly needs: number;
  readonly agents: boolean;
  /** The policy that applies; null for a pending promotion, which waits on its owner alone. */
  readonly policy: Effective | null;
  /** The writers kept out by `separate`. */
  readonly writers: ReadonlySet<string>;
  readonly escalated: boolean;
  /** Set when an admin who does not rule the record wrote it for its rulers: who they acted for. */
  readonly forAdmin?: string;
}

/** A proposed record's writers: whoever wrote a revision of it while it was proposed. */
const WRITERS = `select decision_id, array_agg(distinct author_user_id) as ids from decision_revisions
  where decision_id = any($1::text[]) and snapshot->>'status' = 'proposed' and author_user_id is not null group by decision_id`;

/** When each proposal started waiting: its first proposed revision since it was last anything else. */
const SINCE = `select r.decision_id, min(r.created_at) as since from decision_revisions r
  where r.decision_id = any($1::text[]) and r.snapshot->>'status' = 'proposed'
    and r.created_at > coalesce((select max(x.created_at) from decision_revisions x where x.decision_id = r.decision_id and x.snapshot->>'status' <> 'proposed'), '-infinity'::timestamptz)
  group by r.decision_id`;

/** Resolves the people a policy's words name, remembering each answer for the rows of one call. */
class Names {
  private readonly memo = new Map<string, string[]>();
  constructor(
    private readonly db: Db,
    private readonly orgId: string,
  ) {}

  private async once(key: string, find: () => Promise<string[]>): Promise<string[]> {
    let v = this.memo.get(key);
    if (!v) this.memo.set(key, (v = await find()));
    return v;
  }

  person(name: string): Promise<string[]> {
    return this.once(`person:${name.trim().toLowerCase()}`, async () => {
      const id = await personNamed(this.db, this.orgId, name);
      return id ? [id] : [];
    });
  }

  team(name: string): Promise<string[]> {
    return this.once(`team:${name.toLowerCase()}`, async () =>
      (
        await this.db.query<{ user_id: string }>(
          `select m.user_id from teams t join team_members m on m.team_id = t.id join users u on u.id = m.user_id
            where t.org_id = $1 and u.disabled_at is null and (lower(t.slug) = $2 or lower(t.name) = $2 or lower(t.external_group) = $2 or t.id = $3) order by m.user_id`,
          [this.orgId, name.toLowerCase(), name],
        )
      ).map((r) => r.user_id),
    );
  }

  steward(workspaceId: string): Promise<string[]> {
    return this.once(`steward:${workspaceId}`, async () => {
      const scope = (await maybe<{ scope: string | null }>(this.db, 'select scope from workspaces where id = $1', [workspaceId]))?.scope;
      const s = scope ? await stewardOf(this.db, this.orgId, scope) : null;
      if (!s) return [];
      return s.kind === 'user' ? [s.id] : this.team(s.id);
    });
  }

  owner(workspaceId: string): Promise<string[]> {
    return this.once(`owner:${workspaceId}`, async () => {
      const id = (await maybe<{ owner_user_id: string | null }>(this.db, 'select owner_user_id from workspaces where id = $1', [workspaceId]))?.owner_user_id;
      return id ? [id] : [];
    });
  }

  /** The people a record's owner names: an address on the hub, else a name, also before they sign in. */
  recordOwner(owner: string): Promise<string[]> {
    return this.once(`record-owner:${owner}`, async () => {
      const byOwner = (await peopleByAddress(this.db, this.orgId, [owner])).get(normalAddress(owner) ?? '');
      if (byOwner) return [byOwner];
      return (await this.db.query<{ id: string }>('select id from users where org_id = $1 and disabled_at is null and lower(coalesce(display_name, subject)) = $2', [this.orgId, owner])).map((u) => u.id);
    });
  }

  admins(): Promise<string[]> {
    return this.once('admins', async () => (await this.db.query<{ id: string }>("select id from users where org_id = $1 and system_role = 'platform' and disabled_at is null order by id", [this.orgId])).map((u) => u.id));
  }

  /** The people one ruler word names for one record. */
  async ruler(word: string, r: Ruled): Promise<string[]> {
    if (word.startsWith('person:')) return this.person(word.slice('person:'.length));
    if (word.startsWith('team:')) return this.team(word.slice('team:'.length));
    if (word === 'steward') return this.steward(r.workspace_id);
    if (word === 'owner') return this.owner(r.workspace_id);
    if (word === 'record-owner') return r.owner ? this.person(r.owner) : [];
    if (word === 'deciders') return (await Promise.all(r.deciders.map((d) => this.person(d)))).flat();
    return [];
  }

  async rulers(words: readonly string[], r: Ruled): Promise<string[]> {
    return [...new Set((await Promise.all(words.map((w) => this.ruler(w, r)))).flat())];
  }
}

/**
 * The rulers when no layer names any (VAN-3197): each person on the hub the record names to decide it;
 * else its owner alone, also before they sign in; else the workspace's owner; else the admins.
 * A pending promotion waits on its new owner alone, whoever decided the record.
 */
async function standing(names: Names, r: Ruled, may: (id: string) => boolean): Promise<string[]> {
  const promotion = r.status === 'accepted' && r.promotion !== null;
  if (!promotion) {
    const deciders = (await names.rulers(['deciders'], r)).filter(may);
    if (deciders.length) return deciders;
  }
  const owner = ownerOf(r)?.trim().toLowerCase();
  if (owner) {
    const them = await names.recordOwner(owner);
    if (!them.length || them.some(may)) return them.filter(may);
  }
  const keeper = (await names.owner(r.workspace_id)).filter(may);
  if (keeper.length) return keeper;
  return (await names.admins()).filter(may);
}

/** Each person's deputies whose date has not passed, by the person they stand for. */
async function deputiesOf(db: Db, orgId: string, ids: readonly string[]): Promise<Map<string, string[]>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ user_id: string; deputy_id: string }>(
    `select d.user_id, d.deputy_id from deputies d join users u on u.id = d.deputy_id
      where d.org_id = $1 and d.user_id = any($2::text[]) and d.until >= current_date and u.disabled_at is null`,
    [orgId, [...ids]],
  );
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.user_id, [...(out.get(r.user_id) ?? []), r.deputy_id]);
  return out;
}

const DAY = 86_400_000;

/** Who rules each record, by record id. */
export async function authorityOf(db: Db, orgId: string, rows: readonly Ruled[], now = Date.now()): Promise<Map<string, Authority>> {
  const out = new Map<string, Authority>();
  if (!rows.length) return out;
  const policies = new Policies(db, orgId);
  const names = new Names(db, orgId);
  const effective = new Map<string, Effective>();
  for (const r of rows) effective.set(r.id, await policies.effective(r.workspace_id, r.position !== null));
  const ids = rows.map((r) => r.id).filter(Boolean);
  const apart = rows.filter((r) => r.id && effective.get(r.id)!.separate).map((r) => r.id);
  const writers = new Map(apart.length ? (await db.query<{ decision_id: string; ids: string[] }>(WRITERS, [apart])).map((w) => [w.decision_id, new Set(w.ids)]) : []);
  const escalating = rows.some((r) => effective.get(r.id)!.escalateDays !== null);
  const since = new Map(escalating && ids.length ? (await db.query<{ decision_id: string; since: Date }>(SINCE, [ids])).map((s) => [s.decision_id, new Date(s.since).getTime()]) : []);
  // Each record's rulers first, then every ruler's deputies in one read.
  const ruled: { r: Ruled; policy: Effective | null; kept: Set<string>; rulers: string[]; escalated: boolean }[] = [];
  for (const r of rows) {
    const promotion = r.status === 'accepted' && r.promotion !== null;
    const policy = promotion ? null : effective.get(r.id)!;
    // Under separate, the writer of a pending revision counts for nothing in its ruling, as a proposal's writer does (VAN-3087).
    const kept = new Set([...(writers.get(r.id) ?? []), ...(policy?.separate && r.status === 'accepted' && r.revision ? [r.revision.by] : [])]);
    const may = (id: string): boolean => !kept.has(id);
    let rulers = policy?.rulers ? (await names.rulers(policy.rulers, r)).filter(may) : await standing(names, r, may);
    let escalated = false;
    const started = since.get(r.id);
    if (policy?.escalateDays && r.status === 'proposed' && started !== undefined && now - started >= policy.escalateDays * DAY) {
      const above = await policies.above(r.workspace_id, policy.from.rulers, r.position !== null);
      const more = above?.rulers ? await names.rulers(above.rulers, r) : await names.admins();
      rulers = [...new Set([...rulers, ...more.filter(may)])];
      escalated = true;
    }
    ruled.push({ r, policy, kept, rulers, escalated });
  }
  const deputies = await deputiesOf(db, orgId, [...new Set(ruled.flatMap((x) => x.rulers))]);
  for (const { r, policy, kept, rulers, escalated } of ruled) {
    const deputyFor = new Map<string, string>();
    for (const ruler of rulers) for (const d of deputies.get(ruler) ?? []) if (!kept.has(d) && !rulers.includes(d)) deputyFor.set(d, ruler);
    out.set(r.id, {
      rulers: [...rulers, ...deputyFor.keys()],
      deputyFor,
      needs: policy?.needs ?? 1,
      agents: policy?.agents ?? false,
      policy,
      writers: kept,
      escalated,
    });
  }
  return out;
}

/** The people each record waits on, by record id. */
export async function rulersOf(db: Db, orgId: string, rows: readonly Ruled[]): Promise<Map<string, string[]>> {
  return new Map([...(await authorityOf(db, orgId, rows))].map(([id, a]) => [id, [...a.rulers]]));
}

/** What a ruling does, for the refusal's words. */
export type RulingAct = 'accept' | 'decline' | 'retire' | 'amend' | 'owner' | 'send';

const DOING: Readonly<Record<RulingAct, string>> = {
  accept: 'accepting',
  decline: 'declining',
  retire: 'superseding or deprecating',
  amend: 'changing the decision of',
  owner: 'setting the owner of',
  send: 'changing who decides',
};

/** How the act reaches the hub: the rule act on a proposal, or a write that sets a status or a field. */
export type RulingPath = 'rule' | 'write';

/** The addresses of some people, for a refusal that names them. */
export async function labels(db: Db, ids: readonly string[]): Promise<string> {
  if (!ids.length) return 'nobody';
  const rows = await db.query<{ label: string }>('select coalesce(lower(email), display_name, subject) as label from users where id = any($1::text[]) order by 1 limit 6', [[...ids]]);
  const shown = rows.map((r) => r.label);
  return `${shown.slice(0, 5).join(', ')}${ids.length > 5 ? `, and ${ids.length - 5} more` : ''}`;
}

/** The layer that set a policy's rulers, in words. */
export const layerWords = (l: Layer | undefined): string => (l ? (l === 'estate' ? "the estate's policy" : `the policy at ${l}`) : 'the people it names to decide it, else its owner: VAN-3197');

/**
 * The gate. Refuses anyone who may not rule the record, and an agent where the policy keeps agents out.
 * An agent in a session for a ruler records its person's decision by writing it (VAN-3022) wherever its person rules,
 * whatever delegation it holds (VAN-2020); the rule act, and any ruling in a background run under a standing
 * delegation, need `agents: true` (VAN-2016).
 */
export async function mustRule(db: Db, p: Principal, r: Ruled, ref: string, act: RulingAct, path: RulingPath): Promise<Authority> {
  const a = (await authorityOf(db, p.orgId, [r])).get(r.id)!;
  const what = `${DOING[act]} ${ref}`;
  // An admin writes for the rulers as VAN-3073 lets them rule for an owner: a person, never through an agent, and the history says so.
  if (!a.rulers.includes(p.userId) && path === 'write' && overrides(p) && !p.agent) return { ...a, forAdmin: await labels(db, a.rulers) };
  if (!a.rulers.includes(p.userId)) {
    const kept = a.writers.has(p.userId) ? '; the policy keeps whoever wrote the proposal out of its ruling (separate)' : '';
    const owner = !a.policy?.rulers ? ownerOf(r) : null;
    const on = a.rulers.length ? await labels(db, a.rulers) : owner ? `its owner, ${owner}, once they sign in` : 'nobody yet';
    const who = `${ref} waits on ${on}, and only they rule on it (${layerWords(a.policy?.from.rulers)})`;
    throw forbidden(`${what} is refused: ${who}${kept}; write it as proposed and they rule on it`);
  }
  if (isAgent(p)) {
    const bound = boundAgent(p);
    const under = bound ? await covering(db, bound, { orgId: p.orgId, kindId: '', scope: null, workspaceId: r.workspace_id }) : [];
    if (under.length && !(a.agents && under.some((s) => s.policy.includes('rule')))) {
      throw forbidden(`${what} stays with people: under delegations/${under[0]!.number} an agent rules only where the ruling policy says agents: true and the delegation lists rule; write it as proposed`);
    }
    if (!under.length && path === 'rule' && !a.agents) throw forbidden(`${what} stays with people: an agent takes the rule act only where the ruling policy says agents: true (${layerWords(a.policy?.from.agents)}); tell the person it waits on`);
  }
  if (path === 'write' && act === 'accept' && a.needs > 1) throw forbidden(`${what} needs ${a.needs} rulers to accept the same revision; write it as proposed and they rule on it`);
  return a;
}
