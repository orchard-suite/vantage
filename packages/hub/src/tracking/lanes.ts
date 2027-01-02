/**
 * A space's lanes (VAN-3155 points 1 to 3): the groups of askers its owner
 * names in its settings, highest first, each with its holders and its gate.
 * Which lane a person enters is one rule in SQL (`laneSql`), read when it is
 * asked and kept nowhere. An item is in the lane of the person who asked for
 * it; work that came from a request is in that request's lane. The least a
 * lane's work takes for its plan and its check is laid with the space's and
 * the kind's, and the stricter holds (`stepsFor`).
 */
import { DEFAULT_LANES, LANE_GROUPS, LanesSchema, OWN_LANES, type Lane, type LaneGate, type LaneGroup, type LaneList, type LaneTargets } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { subjectOf } from '../auth/subjects.ts';
import { personByAddress } from '../auth/people.ts';
import { requireWorkspace } from '../authz.ts';
import type { WorkspaceRow } from '../authz.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { laneOf, requireFiles } from '../filers.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { byIds } from '../load/loader.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { appKindIds, requireApp } from './apps.ts';
import { kindById } from './kinds.ts';
import { listText } from './list-words.ts';
import { LANE_READS, laneSql } from './sql-rules.ts';
import { laySteps, stepsIn, type SomeLevels } from './steps.ts';

/** A space as its lanes are read. */
export type LanedSpace = Pick<WorkspaceRow, 'kind' | 'settings'>;

/** The lanes a space's settings name, or the three every space starts with; a list the settings do not say right reads as none named. A person's own space has its manager's alone, whatever its settings say (VAN-3155 point 19). */
export function spaceLanes(space: LanedSpace | undefined): readonly Lane[] {
  if (space?.kind === 'personal') return OWN_LANES;
  const r = LanesSchema.safeParse((space?.settings as { lanes?: unknown } | null | undefined)?.lanes);
  return r.success ? r.data : DEFAULT_LANES;
}

/** The lanes of these items, each as its request's or its own asker's, by item id; an item nobody asked for has none. */
export async function itemLanes(db: Db, ids: readonly string[]): Promise<Map<string, readonly Lane[]>> {
  return byIds('item-lanes', ids, ['item_rows', 'items', 'item_links', ...LANE_READS], async (some) => {
    const rows = await db.query<{ id: string; lanes: Lane[] | null }>(
      `select i.id, coalesce(
          (select jsonb_agg(${laneSql('src.workspace_id', 'src.asker_id')} order by src.created_at, src.id) from item_links cf join items src on src.id = cf.target where cf.item_id = i.id and cf.rel = 'came-from' and src.asker_id is not null),
          case when i.asker_id is not null then jsonb_build_array(${laneSql('i.workspace_id', 'i.asker_id')}) end) as lanes
        from item_rows i where i.id = any($1::text[])`,
      [[...some]],
    );
    return new Map(rows.flatMap((r) => (r.lanes ? [[r.id, r.lanes.filter((l) => l !== null)] as const] : [])));
  });
}

/** An item as its levels are worked out: with its links where the caller holds them, so work whose lane asks nothing costs no read. */
interface Laid {
  readonly id: string;
  readonly workspaceId: string;
  readonly links?: readonly { readonly rel: string }[];
}

/** The items whose lane could ask for a level: each that came from something, or whose own space has a lane that names one. */
async function mayAsk(db: Db, items: readonly Laid[]): Promise<string[]> {
  const spaces = new Set(items.filter((i) => i.links && !i.links.some((l) => l.rel === 'came-from')).map((i) => i.workspaceId));
  const asks = new Map(await Promise.all([...spaces].map(async (id) => [id, spaceLanes(await workspaceById(db, id)).some((l) => l.gate.plan || l.gate.check)] as const)));
  return items.filter((i) => !i.links || i.links.some((l) => l.rel === 'came-from') || asks.get(i.workspaceId)).map((i) => i.id);
}

/** The levels each of these items' steps take from its space and its lane, the stricter of each, by item id; its kind's are laid on them by `levelsOf`. */
export async function stepsFor(db: Db, items: readonly Laid[]): Promise<Map<string, SomeLevels>> {
  const [spaces, lanes] = await Promise.all([stepsIn(db, items.map((i) => i.workspaceId)), mayAsk(db, items).then((ids) => itemLanes(db, ids))]);
  return new Map(
    items.flatMap((i) => {
      const laid = laySteps(spaces.get(i.workspaceId), ...(lanes.get(i.id) ?? []).map((l) => l.gate));
      return laid ? [[i.id, laid] as const] : [];
    }),
  );
}

/** The levels one item's steps take from its space and its lane. */
export const stepsOf = async (db: Db, item: Laid): Promise<SomeLevels | undefined> => (await stepsFor(db, [item])).get(item.id);

/** The lane an item is in, by name: a request's, or the one work took from the requests it came from. */
export async function laneName(db: Db, itemId: string): Promise<string | undefined> {
  const names = [...new Set(((await itemLanes(db, [itemId])).get(itemId) ?? []).map((l) => l.name))];
  return names.length ? names.join(', ') : undefined;
}

const isGroup = (h: string): h is LaneGroup => (LANE_GROUPS as readonly string[]).includes(h);

/** Lanes as an owner names them, each holder as the settings keep it: a person or a team by its id, a group by its word. */
export async function keptLanes(db: Db, orgId: string, lanes: readonly Lane[]): Promise<Lane[]> {
  const keep = async (h: string): Promise<string> => {
    if (isGroup(h)) return h;
    const kept = /^(user|team):(.+)$/.exec(h);
    if (kept && (await maybe(db, `select 1 as x from ${kept[1] === 'user' ? 'users' : 'teams'} where id = $1 and org_id = $2`, [kept[2], orgId]))) return h;
    if (!h.includes('@') && !h.startsWith('team:')) throw badRequest(`${h} is not someone a group of askers may name: an email, team:<slug>, or one of ${LANE_GROUPS.join(', ')}`);
    const s = await subjectOf(db, orgId, h, 'they can join a group once they have');
    return `${s.kind}:${s.id}`;
  };
  return Promise.all(lanes.map(async (l) => ({ ...l, holders: [...new Set(await Promise.all(l.holders.map(keep)))] })));
}

/** One holder of a lane as a person reads it: what they would write to name it, and its name. */
export interface HolderView {
  readonly ref: string;
  readonly name: string;
}

/** A lane with its holders by name; one whose person or team is gone is left out. */
export interface LaneView {
  readonly name: string;
  readonly holders: readonly HolderView[];
  /** The list in the catalog whose contacts are in it (VAN-3163). */
  readonly catalog?: LaneList;
  readonly gate: LaneGate;
  readonly targets?: LaneTargets;
  /** It takes everyone no other lane names: a space's last, and none of a person's own space. */
  readonly rest?: true;
}

const GROUP_WORDS: Readonly<Record<LaneGroup, string>> = { writers: 'its owner and writers', managers: "its owner's managers", stakeholders: 'its stakeholders', filers: 'the people it lets ask', org: 'everyone in the organization' };

/** A space's lanes with each holder's name. */
export async function lanesView(db: Db, space: LanedSpace | undefined): Promise<LaneView[]> {
  const lanes = spaceLanes(space);
  const own = space?.kind === 'personal';
  const words = own ? { ...GROUP_WORDS, managers: "the person's manager" } : GROUP_WORDS;
  const ids = lanes.flatMap((l) => l.holders).filter((h) => !isGroup(h));
  const rows = ids.length
    ? await db.query<{ id: string; ref: string; name: string }>(
        `select 'user:' || u.id as id, coalesce(u.email, 'user:' || u.id) as ref, coalesce(u.display_name, u.email, u.subject) as name from users u where 'user:' || u.id = any($1::text[])
          union all select 'team:' || t.id, 'team:' || t.slug, t.name from teams t where 'team:' || t.id = any($1::text[])`,
        [ids],
      )
    : [];
  const named = new Map(rows.map((r) => [r.id, { ref: r.ref, name: r.name }]));
  return lanes.map((l, i) => ({ name: l.name, gate: l.gate, ...(l.catalog ? { catalog: l.catalog } : {}), ...(!own && i === lanes.length - 1 ? { rest: true as const } : {}), ...(l.targets ? { targets: l.targets } : {}), holders: l.holders.flatMap((h) => (isGroup(h) ? [{ ref: h, name: words[h] }] : named.has(h) ? [named.get(h)!] : [])) }));
}

const PLAN_WORDS = { agent: 'an agent approves the plan', person: 'a person approves the plan' } as const;
const CHECK_WORDS = { proof: 'proof checks its work', agent: 'a second agent checks its work', person: 'a person checks its work' } as const;

/** What a lane's gate asks, in a few words. */
export const gateText = (g: LaneGate): string => [g.weigh ? 'weighed before an accept' : 'not weighed', ...(g.plan ? [PLAN_WORDS[g.plan]] : []), ...(g.check ? [CHECK_WORDS[g.check]] : [])].join(', ');

const hoursText = (n: number): string => `${n} working ${n === 1 ? 'hour' : 'hours'}`;

/** What a lane promises its askers, in a few words; empty when it promises nothing. */
export const promiseText = (t: LaneTargets | undefined): string => [...(t?.answer !== undefined ? [`first answer in ${hoursText(t.answer)}`] : []), ...(t?.resolve !== undefined ? [`resolved in ${hoursText(t.resolve)}`] : [])].join(', ');

/** A space's lanes in one line, highest first, as its outline says them. */
export function lanesText(lanes: readonly LaneView[]): string {
  return lanes.map((l) => `${l.name} (${[...l.holders.map((h) => (isGroup(h.ref) ? h.name : h.ref)), ...(l.catalog ? [listText(l.catalog)] : []), ...(l.rest ? ['everyone else'] : [])].join(', ') || 'nobody'}; ${[gateText(l.gate), promiseText(l.targets)].filter(Boolean).join('; ')})`).join(' > ');
}

/** Which lane a person enters in a space, and its gate: what a product asks before it files for them. */
export interface PersonLane {
  readonly person: string;
  readonly lane: string;
  readonly gate: LaneGate;
  readonly targets?: LaneTargets;
}

/**
 * The lanes of a space, and with `person` the one that person enters. A
 * module's app asks about the space it is set in and each space a kind of
 * its lives in; a person asks where they read the space, or about
 * themselves where they may file.
 */
export async function lanesAnswer(ctx: AppContext, p: Principal, slug: string, person?: string): Promise<{ readonly lanes?: readonly LaneView[] } & Partial<PersonLane>> {
  const at = async (): Promise<string> => {
    if (!p.module) return (await requireWorkspace(ctx.db, p, slug, 'viewer')).id;
    const app = await requireApp(ctx, p);
    const ws = await maybe<{ id: string }>(ctx.db, 'select id from workspaces where org_id = $1 and slug = $2 and disabled_at is null', [p.orgId, slug]);
    const kinds = ws && ws.id !== app.workspace_id ? await Promise.all((await appKindIds(ctx.db, app)).map((id) => kindById(ctx.db, id))) : [];
    if (!ws || (ws.id !== app.workspace_id && !kinds.some((k) => k?.workspace_id === ws.id))) throw notFound('space');
    return ws.id;
  };
  if (person === undefined) return { lanes: await lanesView(ctx.db, await workspaceById(ctx.db, await at())) };
  const who = await personByAddress(ctx.db, p.orgId, person);
  if (!who) throw badRequest(`${person} has not signed in to this hub`);
  let id: string;
  if (!p.module && who === p.userId) {
    const ws = await maybe<{ id: string }>(ctx.db, 'select id from workspaces where org_id = $1 and slug = $2 and disabled_at is null', [p.orgId, slug]);
    if (!ws) throw notFound('space');
    await requireFiles(ctx.db, p, ws.id);
    id = ws.id;
  } else id = await at();
  const lane = await laneOf(ctx.db, id, who);
  if (!lane) throw forbidden((await workspaceById(ctx.db, id))?.kind === 'personal' ? `${person} is in no group of ${slug}: a person's own space takes requests from their manager alone` : 'that space is gone');
  return { person, lane: lane.name, gate: lane.gate, ...(lane.targets ? { targets: lane.targets } : {}) };
}
