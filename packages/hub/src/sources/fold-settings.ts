/**
 * What a team set up in its mirror, moved with its work (VAN-3209): the
 * boards' named views, each list's display, what each person chose there,
 * dashboards, saved queries, record registries, apps, and bundles. Where
 * the team's own space says something for the same place, the space's word
 * stands. Text that names a type by its old address names the new one.
 */
import type { Db } from '../db/db.ts';
import type { AppContext } from '../context.ts';
import type { WorkspaceRow } from '../authz.ts';
import { LanesSchema } from '@vantage/model';
import { BOARD_VIEWS_MAX, SpaceBoardsSchema, VIEW_NOTE_MAX, columnsProblem, type BoardView } from '../prefs/board-views.ts';
import { SpaceDisplaysSchema } from '../prefs/display.ts';
import { carryRegistry, type Carrier } from '../areas/carry.ts';
import { spaceTags, saveSpaceTags, SPACE_TAGS_MAX } from '../tracking/tags.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { dashboardMoves } from './fold-plan.ts';

/** Each address of the mirror that names something in the team's space now, to where it is: `shop-jira/shop` to `shop/work`. */
export type Readdress = ReadonlyMap<string, string>;

/** The addresses that moved, read from what the hub kept as they did, so a move that goes on after a stop knows them all. */
export async function readdressed(db: Db, mirror: Pick<WorkspaceRow, 'id' | 'slug'>, sister: Pick<WorkspaceRow, 'id' | 'slug'>): Promise<Readdress> {
  const kinds = await db.query<{ address: string; was: string[] }>('select address, was from item_kinds where workspace_id = $1 and was && (select coalesce(array_agg(x), $3) from unnest(was) x where starts_with(x, $2))', [sister.id, `${mirror.slug}/`, []]);
  const docs = await db.query<{ was: string; slug: string }>("select a.name as was, d.slug from thing_aliases a join documents d on d.id = a.thing_id where a.kind = 'document' and a.home_id = $1 and d.workspace_id = $2 order by a.created_at", [mirror.id, sister.id]);
  return new Map([...docs.map((d) => [`${mirror.slug}/${d.was}`, `${sister.slug}/${d.slug}`] as const), ...kinds.flatMap((k) => k.was.filter((w) => w.startsWith(`${mirror.slug}/`)).map((w) => [w, k.address] as const))]);
}

const quoted = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Text with each address that moved written as it is now, a list's (`shop-jira/work/shop`) and a type's alike. */
export function addressText(text: string, mirror: string, to: Readdress): string {
  return text.replace(new RegExp(`(?<![a-z0-9/-])${quoted(mirror)}/(work/)?([a-z0-9][a-z0-9-]*)`, 'g'), (all: string, work: string | undefined, slug: string) => {
    const now = to.get(`${mirror}/${slug}`);
    return now === undefined ? all : work ? now.replace('/', '/work/') : now;
  });
}

/** A widget's or a view's settings with every address and every name of the mirror itself written as they are now. */
function addressDeep(value: unknown, mirror: string, sister: string, to: Readdress): unknown {
  if (typeof value === 'string') return value === mirror ? sister : addressText(value, mirror, to);
  if (Array.isArray(value)) return value.map((v) => addressDeep(v, mirror, sister, to));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, addressDeep(v, mirror, sister, to)]));
  return value;
}

/** A place of the mirror as the team's space names it, its view after an `@` kept: undefined for a place that did not move. */
function placeNow(place: string, mirror: string, sister: string, to: Readdress): string | undefined {
  if (!place.startsWith(`${mirror}/`)) return undefined;
  const [list, view] = place.split('@') as [string, string | undefined];
  const now = list === `${mirror}/*` ? `${sister}/*` : to.get(list);
  return now === undefined ? undefined : view === undefined ? now : `${now}@${view}`;
}

/** A view on the type it stands on now: its columns stay when they still fold every state once, and its note says so when they do not. */
function viewOn(kind: KindRow | undefined, v: BoardView): BoardView {
  if (!kind || !columnsProblem(kind.definition, v.columns)) return v;
  const { columns: _columns, span: _span, ...rest } = v;
  return { ...rest, note: `Its columns did not come along, as ${kind.name} has other stages.${v.note ? ` ${v.note}` : ''}`.slice(0, VIEW_NOTE_MAX) };
}

/** Two lists of views as one: the space's own first, then the mirror's under ids of their own. Views past the limit answer in `left`. */
function joinViews(ours: readonly BoardView[], theirs: readonly BoardView[]): { readonly views: BoardView[]; readonly left: string[] } {
  const views = [...ours];
  const left: string[] = [];
  for (const v of theirs) {
    let id = v.id;
    for (let n = 2; views.some((x) => x.id === id); n++) id = `${v.id.slice(0, 36)}-${n}`;
    if (views.length < BOARD_VIEWS_MAX) views.push({ ...v, id });
    else left.push(v.name);
  }
  return { views, left };
}

type Settings = Record<string, unknown>;
const object = (v: unknown): Settings => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Settings) : {});

/** Settings by place with the mirror's laid under the team's: what the team set for a place stands. */
function placed(ours: Settings, theirs: Settings, mirror: string, sister: string, to: Readdress, all: boolean): Settings {
  const out = { ...ours };
  for (const [place, v] of Object.entries(theirs)) {
    const now = !all && place.startsWith(`${mirror}/*`) ? undefined : placeNow(place, mirror, sister, to);
    if (now !== undefined && !(now in out)) out[now] = v;
  }
  return out;
}

/** The tables of what people chose, each keyed by the names that hold places. */
const PREFS = [
  ['person_prefs', 'user_id', 'user_id in (select id from users where org_id = $1)'],
  ['org_prefs', 'org_id', 'org_id = $1'],
] as const;

/** Each person's and the organization's own choices at a list that moved. */
async function movePrefs(tx: Db, orgId: string, mirror: string, sister: string, to: Readdress): Promise<void> {
  for (const [table, id, mine] of PREFS) {
    const rows = await tx.query<{ id: string; name: string; value: unknown }>(`select ${id} as id, name, value from ${table} where ${mine} and (starts_with(name, 'display.') or name = 'board.view') and exists (select 1 from jsonb_object_keys(case when jsonb_typeof(value) = 'object' then value else '{}'::jsonb end) k where starts_with(k, $2)) for update`, [orgId, `${mirror}/`]);
    for (const r of rows) {
      const held = object(r.value);
      const kept = Object.fromEntries(Object.entries(held).filter(([p]) => placeNow(p, mirror, sister, to) === undefined));
      await tx.query(`update ${table} set value = $3::jsonb where ${id} = $1 and name = $2`, [r.id, r.name, JSON.stringify(placed(kept, held, mirror, sister, to, false))]);
    }
  }
}

/** What could not come along, for the audit. */
export interface SettingsMoved {
  readonly dashboards: number;
  readonly queries: number;
  readonly registries: number;
  /** The board views past the most one board keeps, and the tags past the most a space keeps. */
  readonly left: readonly string[];
}

/** Moves what the mirror's settings say about its lists into the team's space's settings. */
async function moveSettings(tx: Db, mirror: WorkspaceRow, sister: WorkspaceRow, to: Readdress, deskMoved: boolean): Promise<string[]> {
  const rows = await tx.query<{ id: string; settings: Settings | null }>('select id, settings from workspaces where id = any($1::text[]) order by id for update', [[mirror.id, sister.id]]);
  const theirs = rows.find((r) => r.id === mirror.id)?.settings ?? {};
  const ours = rows.find((r) => r.id === sister.id)?.settings ?? {};
  const kinds = new Map((await tx.query<KindRow>('select * from item_kinds where workspace_id = $1', [sister.id])).map((k) => [k.address, k]));
  const left: string[] = [];
  const boards: Record<string, BoardView[]> = { ...(SpaceBoardsSchema.safeParse(ours['boards'] ?? {}).data ?? {}) };
  for (const [place, views] of Object.entries(SpaceBoardsSchema.safeParse(theirs['boards'] ?? {}).data ?? {})) {
    const now = placeNow(place, mirror.slug, sister.slug, to);
    if (now === undefined) continue;
    const moved = joinViews(boards[now] ?? [], views.map((v) => viewOn(kinds.get(now), addressDeep(v, mirror.slug, sister.slug, to) as BoardView)));
    boards[now] = moved.views;
    left.push(...moved.left.map((v) => `board view ${v}`));
  }
  const displays = placed(SpaceDisplaysSchema.safeParse(ours['displays'] ?? {}).data ?? {}, SpaceDisplaysSchema.safeParse(theirs['displays'] ?? {}).data ?? {}, mirror.slug, sister.slug, to, false);
  // A desk that moved whole brings the hours it promises; a team that had its own lanes keeps them.
  const lanes = deskMoved && ours['lanes'] === undefined ? LanesSchema.safeParse(theirs['lanes']).data : undefined;
  // Its help pages are a document that moved; a space that names its own keeps them.
  const help = ours['help'] === undefined && typeof theirs['help'] === 'string' ? theirs['help'] : undefined;
  // The address it takes mail at goes along, so mail sent there still lands; an address is in one space alone, so it leaves the mirror first.
  const mail = ours['mail'] === undefined && typeof theirs['mail'] === 'string' ? theirs['mail'] : undefined;
  await tx.query("update workspaces set settings = settings - 'boards' - 'displays' - 'help' - 'mail' where id = $1", [mirror.id]);
  await tx.query("update workspaces set settings = coalesce(settings, '{}'::jsonb) || $2::jsonb where id = $1", [sister.id, JSON.stringify({ ...(Object.keys(boards).length ? { boards } : {}), ...(Object.keys(displays).length ? { displays } : {}), ...(lanes ? { lanes } : {}), ...(help ? { help } : {}), ...(mail ? { mail } : {}) })]);
  const tags = await spaceTags(tx, sister.id);
  const more = (await spaceTags(tx, mirror.id)).filter((t) => !tags.some((x) => x.name === t.name));
  const fits = more.slice(0, Math.max(0, SPACE_TAGS_MAX - tags.length));
  if (fits.length) await saveSpaceTags(tx, sister.id, [...tags, ...fits]);
  return [...left, ...more.slice(fits.length).map((t) => `tag ${t.name}`)];
}

/** Moves the mirror's dashboards, each to its slug there. */
async function moveDashboards(tx: Db, mirror: WorkspaceRow, sister: WorkspaceRow): Promise<number> {
  const moves = await dashboardMoves(tx, mirror, sister);
  for (const d of moves) {
    await tx.query('update dashboards set workspace_id = $2, slug = $3, name = $4, origin = null, updated_at = clock_timestamp() where id = $1', [d.id, sister.id, d.to, d.name]);
    await tx.query("update bundle_members set workspace_id = $2, target = $3 where kind = 'dashboard' and workspace_id = $1 and target = $4", [mirror.id, sister.id, d.to, d.slug]);
  }
  return moves.length;
}

/** Writes the new address wherever another part of the hub names a type or the mirror itself: a board that spans projects, a dashboard, a saved query, and what the mirror keeps for the site's others. */
async function rewriteNames(tx: Db, mirror: WorkspaceRow, sister: WorkspaceRow, to: Readdress): Promise<void> {
  const deep = (v: unknown): unknown => addressDeep(v, mirror.slug, sister.slug, to);
  for (const d of await tx.query<{ id: string; widgets: unknown; filters: unknown }>("select id, widgets, filters from dashboards where org_id = $1 and (strpos(widgets::text, $2) > 0 or strpos(filters::text, $2) > 0) for update", [mirror.org_id, mirror.slug])) {
    const [widgets, filters] = [deep(d.widgets), deep(d.filters)];
    if (JSON.stringify([widgets, filters]) !== JSON.stringify([d.widgets, d.filters])) await tx.query('update dashboards set widgets = $2::jsonb, filters = $3::jsonb where id = $1', [d.id, JSON.stringify(widgets), JSON.stringify(filters)]);
  }
  for (const w of await tx.query<{ id: string; boards: unknown }>("select id, settings -> 'boards' as boards from workspaces where org_id = $1 and id <> $3 and strpos((settings -> 'boards')::text, $2) > 0 for update", [mirror.org_id, `${mirror.slug}/`, mirror.id])) {
    // The keys are places, moved already: only what a view says is rewritten.
    await tx.query("update workspaces set settings = jsonb_set(settings, '{boards}', $2::jsonb) where id = $1", [w.id, JSON.stringify(Object.fromEntries(Object.entries(object(w.boards)).map(([p, v]) => [p, deep(v)])))]);
  }
  for (const q of await tx.query<{ id: string; text: string }>('select id, text from saved_queries where org_id = $1 and strpos(text, $2) > 0 for update', [mirror.org_id, `${mirror.slug}/`])) {
    const text = addressText(q.text, mirror.slug, to);
    if (text !== q.text) await tx.query('update saved_queries set text = $2 where id = $1', [q.id, text]);
  }
  await tx.query("update workspace_mirrors set setup = $2::jsonb where workspace_id = $1 and setup is not null", [mirror.id, JSON.stringify(deep((await tx.query<{ setup: unknown }>('select setup from workspace_mirrors where workspace_id = $1', [mirror.id]))[0]?.setup ?? {}))]);
}

/** Moves everything the team set up in the mirror, in one step: a second run finds nothing left of it. */
export async function foldSettings(ctx: AppContext, by: Carrier, mirror: WorkspaceRow, sister: WorkspaceRow, deskMoved: boolean): Promise<SettingsMoved> {
  const registries = await ctx.db.query<{ id: string }>('select id from decision_registries where workspace_id = $1 order by prefix', [mirror.id]);
  for (const r of registries) await carryRegistry(ctx, by, r.id, sister);
  return ctx.db.transaction(async (tx) => {
    const to = await readdressed(tx, mirror, sister);
    const left = await moveSettings(tx, mirror, sister, to, deskMoved);
    await movePrefs(tx, mirror.org_id, mirror.slug, sister.slug, to);
    const dashboards = await moveDashboards(tx, mirror, sister);
    const queries = await tx.query('update saved_queries set workspace_id = $2, origin = null where workspace_id = $1 returning id', [mirror.id, sister.id]);
    await rewriteNames(tx, mirror, sister, to);
    await tx.query('update item_apps set workspace_id = $2 where workspace_id = $1', [mirror.id, sister.id]);
    // A bundle that shows the space shows the team's; one that shows both shows it once.
    await tx.query("delete from bundle_members m where kind = 'workspace' and target = $1 and exists (select 1 from bundle_members o where o.bundle_id = m.bundle_id and o.kind = 'workspace' and o.target = $2)", [mirror.id, sister.id]);
    await tx.query("update bundle_members set target = $2, workspace_id = $2 where kind = 'workspace' and target = $1", [mirror.id, sister.id]);
    await tx.query("update bundle_members m set workspace_id = $2 from documents d where m.workspace_id = $1 and m.kind in ('document', 'page') and d.workspace_id = $2 and (m.target = d.id or m.target in (select t.id from things t where t.home_id = d.id and t.kind = 'page'))", [mirror.id, sister.id]);
    return { dashboards, queries: queries.length, registries: registries.length, left };
  });
}
