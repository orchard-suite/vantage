/**
 * Who may start builders in a space (VAN-2045): one right, given space by space,
 * beside the author role and never a role of its own. The space's owner
 * always has it, as do an area's steward and a Platform admin. The owner
 * or a Platform admin gives it to a person or a team that writes the space
 * by name, and takes it back; it ends with their grant, and when they stop
 * writing the space (the grant's own trigger). Nothing else gives it: not
 * a role that reads the estate, not a grant to the organization, and not
 * the scope tree, which sets roles alone.
 *
 * Whoever changes an item, or owns it, and lacks the right in its space may
 * ask: their start waits for a yes from someone who has it
 * (tracking/start-asks.ts). Whoever only reads it may neither start nor ask.
 *
 * The rule is said twice, once over the facts a request holds and once in
 * SQL for a write or a pass, and the test beside this file holds them to
 * one answer.
 */
import type { Db } from './db/db.ts';
import { maybe } from './db/db.ts';
import type { Principal } from './auth/principal.ts';
import type { WorkspaceRow } from './authz.ts';
import { overrides } from './roles.ts';
import { grants } from './shared/facts.ts';
import type { Owner } from './tracking/state.ts';

type Space = Pick<WorkspaceRow, 'id' | 'owner_user_id' | 'steward_user_id'>;

/** Whether the space is the person's own to say who starts builders in it: its owner, an area's steward, or a Platform admin. */
export const givesStarts = (p: Pick<Principal, 'userId' | 'system'>, ws: Pick<Space, 'owner_user_id' | 'steward_user_id'>): boolean => overrides(p) || ws.owner_user_id === p.userId || ws.steward_user_id === p.userId;

/** For the request's reader: whether they may start builders in a space, from the grants the request holds. An app and a connector start nothing. */
export async function startsIn(db: Db, p: Principal): Promise<(ws: Space) => boolean> {
  if (p.module || p.connector) return () => false;
  const held = await grants(db, p.orgId);
  const teams = new Set(p.teamIds);
  return (ws) => givesStarts(p, ws) || (held.get(ws.id) ?? []).some((g) => g.starts && (g.subject_kind === 'user' ? g.subject_id === p.userId : g.subject_kind === 'team' && teams.has(g.subject_id)));
}

/** SQL: the person whose id is the SQL `person` is one the grant aliased `g` names, as themselves or through a team. */
const names = (person: string): string => `((g.subject_kind = 'user' and g.subject_id = ${person}) or (g.subject_kind = 'team' and g.subject_id in (select tm.team_id from team_members tm where tm.user_id = ${person})))`;

/** SQL: the person whose id is the SQL `person` may start builders in the space aliased `w`. */
export const STARTS = (person: string): string =>
  `exists (select 1 from users su where su.id = ${person} and su.disabled_at is null and (w.owner_user_id = su.id or w.steward_user_id = su.id or su.system_role = 'platform'
     or exists (select 1 from grants g where g.workspace_id = w.id and g.starts and ${names(person)})))`;

/** SQL: the person may change the item aliased `i` in the space aliased `w`, or owns it, so they may ask for its start. */
const ASKS = (person: string): string =>
  `((i.owner_kind = 'user' and i.owner_id = ${person}) or (i.owner_kind = 'team' and i.owner_id in (select tm.team_id from team_members tm where tm.user_id = ${person}))
     or exists (select 1 from grants g where g.workspace_id = w.id and g.role = 'author' and (${names(person)} or (g.subject_kind = 'org' and g.subject_id = w.org_id))))`;

/** What one person's start of an item does: it starts, or it asks someone who may; none when they may do neither. */
export type StartReach = 'starts' | 'asks';

/** What the person's start of each item does, by item id; an item they may neither start nor ask for is left out. */
export async function startReach(db: Db, person: string, itemIds: readonly string[]): Promise<Map<string, StartReach>> {
  if (!itemIds.length) return new Map();
  const rows = await db.query<{ id: string; starts: boolean; asks: boolean }>(`select i.id, ${STARTS('$1')} as starts, ${ASKS('$1')} as asks from items i join workspaces w on w.id = i.workspace_id where i.id = any($2::text[])`, [person, [...itemIds]]);
  return new Map(rows.flatMap((r): [string, StartReach][] => (r.starts ? [[r.id, 'starts']] : r.asks ? [[r.id, 'asks']] : [])));
}

/** Whether the person may start builders in the space, read where it is written. */
export async function mayStart(db: Db, person: string, workspaceId: string): Promise<boolean> {
  return !!(await maybe(db, `select 1 as x from workspaces w where w.id = $2 and ${STARTS('$1')}`, [person, workspaceId]));
}

/** The people and teams a start in a space asks, and how a sentence names them. */
export interface Yes {
  readonly to: readonly Owner[];
  /** "Ada", "Ada or Grace", or "Ada or 2 others". */
  readonly who: string;
  /** The space, by name. */
  readonly space: string;
}

/** How a sentence names whoever may say yes. */
function whoOf(names: readonly string[]): string {
  if (!names.length) return 'a Platform admin';
  if (names.length === 1) return names[0]!;
  return names.length === 2 ? `${names[0]} or ${names[1]}` : `${names[0]} or ${names.length - 1} others`;
}

/** Who may say yes to a start in each space, its owner first; a space with nobody asks the Platform admins. */
export async function whoStarts(db: Db, workspaceIds: readonly string[]): Promise<Map<string, Yes>> {
  if (!workspaceIds.length) return new Map();
  const name = "coalesce(u.display_name, u.email, u.subject)";
  const rows = await db.query<{ ws: string; space: string; kind: 'user' | 'team' | null; id: string | null; name: string | null }>(
    `with asked as (select w.id, w.org_id, w.name, w.owner_user_id, w.steward_user_id from workspaces w where w.id = any($1::text[])),
          named as (
            select a.id as ws, 0 as place, 'user' as kind, u.id, ${name} as name from asked a join users u on u.id in (a.owner_user_id, a.steward_user_id) where u.disabled_at is null
            union all select a.id, 1, 'user', u.id, ${name} from asked a join grants g on g.workspace_id = a.id and g.starts and g.subject_kind = 'user' join users u on u.id = g.subject_id where u.disabled_at is null and u.id is distinct from a.owner_user_id and u.id is distinct from a.steward_user_id
            union all select a.id, 2, 'team', t.id, t.name from asked a join grants g on g.workspace_id = a.id and g.starts and g.subject_kind = 'team' join teams t on t.id = g.subject_id),
          every as (
            select * from named
            union all select a.id, 3, 'user', u.id, ${name} from asked a join users u on u.org_id = a.org_id and u.system_role = 'platform' and u.disabled_at is null where not exists (select 1 from named n where n.ws = a.id))
     select a.id as ws, a.name as space, e.kind, e.id, e.name from asked a left join every e on e.ws = a.id order by e.place, e.name, e.id`,
    [[...new Set(workspaceIds)]],
  );
  const out = new Map<string, { to: Owner[]; names: string[]; space: string }>();
  for (const r of rows) {
    const at = out.get(r.ws) ?? { to: [], names: [], space: r.space };
    if (r.kind && r.id) {
      at.to.push({ kind: r.kind, id: r.id });
      at.names.push(r.name!);
    }
    out.set(r.ws, at);
  }
  return new Map([...out].map(([ws, x]) => [ws, { to: x.to, who: whoOf(x.names), space: x.space }]));
}

/** What a person who may neither start an item nor ask for its start is told, with whom to ask. */
export const noStart = (key: string, yes: Yes | undefined): string => `you read ${key} and change nothing in its space, so you start no builder on it. Ask ${yes?.who ?? 'a Platform admin'}, who may start builders in ${yes?.space ?? 'its space'}`;
