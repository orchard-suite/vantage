/**
 * A person's goals for one year (VAN-3108): every goal they own, in any
 * workspace, in two groups. Department goals live in team workspaces and
 * roll up their department's tree; personal goals live in their own
 * personal workspace. Each row has its review weight and its progress,
 * and the weights are summed against 100 for the owner. Dropped goals are
 * kept apart. The person reads it on their personal workspace's goals
 * page, and their manager reads the same, read only, on the report's.
 */
import type { WorkspaceKind } from '../authz.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { liveWorkspace } from '../in-service.ts';
import { reachOf, visibleWhere } from './access.ts';
import { goalOf, weightsText, type GoalView } from './goal.ts';
import { goalSettings, type GoalSettings } from './goal-settings.ts';
import { kindById } from './kinds.ts';
import type { ItemState, LabelValue } from './state.ts';
import { statesByIds } from './store.ts';

/** The most goals one person's year reads. */
export const PERSON_MAX = 200;

export interface PersonGoalRow {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: ItemState['class'];
  /** The slug of the workspace that keeps it. */
  readonly workspace: string;
  /** Its owner's review weight, 0 to 100. */
  readonly weight?: number;
  /** Its review category, as its label says it. */
  readonly category?: string;
  readonly goal: GoalView;
}

export interface PersonGoals {
  readonly person: { readonly id: string; readonly name: string };
  readonly year: number;
  /** Goals in team workspaces, heaviest first. */
  readonly department: readonly PersonGoalRow[];
  /** Goals in the person's own personal workspace, heaviest first. */
  readonly personal: readonly PersonGoalRow[];
  /** Dropped goals, which count for no weight; a page folds them away. */
  readonly dropped: readonly PersonGoalRow[];
  /** The review weights of the goals not dropped, added. */
  readonly weight: number;
  /** The review weights against 100, in words, when they miss it. */
  readonly weights?: string;
  /** The checkpoints of the person's review year, from the kinds the goals are kept in (VAN-3161). */
  readonly checkpoints: GoalSettings['checkpoints'];
  /** The reader is the person's manager, not the person: they change nothing. */
  readonly readOnly: boolean;
  /** On the person's own page: each direct report, with the personal workspace their goals are read at. */
  readonly reports: readonly { readonly name: string; readonly workspace: string }[];
  /** Goals the person owns that the reader may not open, counted. */
  readonly closed: number;
}

/** A kind built on the goal base, as SQL over `item_kinds k`. */
export const GOAL_ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'goal'";

const num = (v: LabelValue | undefined): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** The heaviest first, then by key. */
const heaviest = (a: PersonGoalRow, b: PersonGoalRow): number => (b.weight ?? -1) - (a.weight ?? -1) || a.key.localeCompare(b.key, 'en', { numeric: true });

/** A person's name as people read it. */
async function nameOf(ctx: AppContext, userId: string): Promise<string> {
  return (await maybe<{ name: string }>(ctx.dbRead, 'select coalesce(display_name, email, subject) as name from users where id = $1', [userId]))?.name ?? 'a person';
}

/** The direct reports of a manager, each with their personal workspace's slug. */
export async function reportsOf(ctx: AppContext, orgId: string, managerId: string): Promise<{ name: string; workspace: string }[]> {
  return ctx.dbRead.query<{ name: string; workspace: string }>(
    `select coalesce(u.display_name, u.email, u.subject) as name, w.slug as workspace
       from person_managers pm join users u on u.id = pm.user_id
       join workspaces w on w.org_id = pm.org_id and w.owner_user_id = pm.user_id and w.kind = 'personal' and ${liveWorkspace('w')}
      where pm.org_id = $1 and pm.manager_id = $2 order by 1`,
    [orgId, managerId],
  );
}

/** The kind that leads a review year, of a person's goals in key order: a department's goal kind before their own, of the goals they did not drop. */
export function leadKind(rows: readonly { readonly kindId: string; readonly own: boolean; readonly state: string }[]): string | undefined {
  const live = rows.filter((r) => r.state !== 'dropped');
  return (live.find((r) => !r.own) ?? live[0])?.kindId;
}

/** The kind whose settings lead a person's review year (VAN-3161), read for a write that holds none of their goals. */
export async function reviewKind(db: Db, orgId: string, personId: string, year: number): Promise<string | undefined> {
  const rows = await db.query<{ kindId: string; own: boolean; state: string }>(
    `select i.kind_id as "kindId", (w.kind = 'personal' and w.owner_user_id = $2) as own, i.state from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.owner_kind = 'user' and i.owner_id = $2 and ${GOAL_ROOT} and ${liveWorkspace('w')}
        and (i.labels ->> 'year' = $3 or (i.labels ->> 'start' <= $5 and i.labels ->> 'end' >= $4))
      order by i.key limit ${PERSON_MAX}`,
    [orgId, personId, String(year), `${year}-01-01`, `${year}-12-31`],
  );
  return leadKind(rows);
}

/** One person's goals for a year, as `p` may read them; `readOnly` when `p` reads them as the person's manager. */
export async function personGoals(ctx: AppContext, p: Principal, personId: string, year: number, readOnly: boolean): Promise<PersonGoals> {
  const vis = visibleWhere(await reachOf(ctx, p), 6);
  const rows = await ctx.dbRead.query<{ id: string; kind_id: string; state: string; wkind: WorkspaceKind; wowner: string | null; workspace: string; seen: boolean }>(
    `select i.id, i.kind_id, i.state, w.kind as wkind, w.owner_user_id as wowner, w.slug as workspace, ${vis.sql} as seen
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.owner_kind = 'user' and i.owner_id = $2 and ${GOAL_ROOT} and ${liveWorkspace('w')}
        and (i.labels ->> 'year' = $3 or (i.labels ->> 'start' <= $5 and i.labels ->> 'end' >= $4))
      order by i.key limit ${PERSON_MAX}`,
    [p.orgId, personId, String(year), `${year}-01-01`, `${year}-12-31`, ...vis.params],
  );
  const open = rows.filter((r) => r.seen);
  const states = new Map((await statesByIds(ctx.dbRead, open.map((r) => r.id))).map((s) => [s.id, s]));
  const made = await Promise.all(
    open.map(async (r) => {
      const s = states.get(r.id)!;
      const weight = num(s.labels['weight']);
      const category = s.labels['category'];
      const row: PersonGoalRow = { key: s.key, title: s.title, state: s.state, class: s.class, workspace: r.workspace, ...(weight !== undefined ? { weight } : {}), ...(typeof category === 'string' ? { category } : {}), goal: await goalOf(ctx, p, s) };
      return { row, own: r.wkind === 'personal' && r.wowner === personId };
    }),
  );
  const live = made.filter((m) => m.row.state !== 'dropped');
  const department = live.filter((m) => !m.own).map((m) => m.row).sort(heaviest);
  const personal = live.filter((m) => m.own).map((m) => m.row).sort(heaviest);
  const dropped = made.filter((m) => m.row.state === 'dropped').map((m) => m.row).sort(heaviest);
  const weights = live.map((m) => m.row.weight);
  const weight = Math.round(weights.reduce<number>((t, w) => t + (w ?? 0), 0) * 100) / 100;
  const words = weightsText(weights, `the review weights for ${year}`);
  // The checkpoints a department keeps lead; a person with only their own goals reads their own kind's.
  const kindId = leadKind(rows.map((r) => ({ kindId: r.kind_id, own: r.wkind === 'personal' && r.wowner === personId, state: r.state })));
  const kind = kindId ? await kindById(ctx.dbRead, kindId) : undefined;
  return {
    person: { id: personId, name: await nameOf(ctx, personId) },
    year,
    department,
    personal,
    dropped,
    weight,
    ...(words ? { weights: words } : {}),
    checkpoints: goalSettings(kind?.definition ?? {}).checkpoints,
    readOnly,
    reports: readOnly ? [] : await reportsOf(ctx, p.orgId, personId),
    closed: rows.length - open.length,
  };
}

/** The personal workspace a slug names, when the caller reads it only as its owner's manager (VAN-3108). */
export async function managedWorkspace(ctx: AppContext, p: Principal, slug: string): Promise<{ id: string; slug: string; name: string; owner: string } | undefined> {
  if (!(await reachOf(ctx, p)).manages) return undefined;
  return maybe<{ id: string; slug: string; name: string; owner: string }>(
    ctx.dbRead,
    `select w.id, w.slug, w.name, w.owner_user_id as owner from workspaces w join person_managers pm on pm.org_id = w.org_id and pm.user_id = w.owner_user_id
      where w.org_id = $1 and w.slug = $2 and w.kind = 'personal' and pm.manager_id = $3 and ${liveWorkspace('w')}`,
    [p.orgId, slug, p.userId],
  );
}
